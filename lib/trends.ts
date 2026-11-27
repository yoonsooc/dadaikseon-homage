import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { TOWER } from "@/config/tower";
import { INITIAL_MONITORS } from "@/config/monitors";
import { FALLBACK_TRENDS, TRENDS, type TrendVideo } from "@/config/trends";
import { parseMadeForKids, parseMostPopular } from "./trendList";
import { FEED_VERSION, type VideoFeed } from "./videoFeed";

/**
 * 타워·하늘의 Trend 화면에 쓸 영상 목록(서버 전용, 계약은 lib/videoFeed의 VideoFeed).
 * YouTube Data API v3의 인기 급상승 차트를 읽고, 키가 없거나 호출이 실패하면 config/trends.ts의 고정 목록을 씁니다.
 * 사이트는 정적 내보내기(next.config.ts의 `output: "export"`)라 이 함수는 `next build` 때만 돌고, 받은 목록이
 * 모든 페이지의 HTML에 고정됩니다. 목록을 새로 받으려면 다시 빌드합니다(docs/deploy.md의 예약 재빌드).
 *
 * 키(YOUTUBE_API_KEY)는 서버 환경 변수로만 읽습니다. 클라이언트로 가는 것은 영상 ID·제목·아동용 여부와 받은 시각뿐입니다.
 * 받은 목록은 30일 안에 새로 받거나 지워야 하므로(정책 III.E.4) 예약 재빌드가 날마다 다시 받습니다(docs/deploy.md).
 * 키는 요청 주소가 아니라 헤더로 보냅니다. Next의 fetch 캐시(.next/cache/fetch-cache)가 요청 주소를
 * 파일에 그대로 남기기 때문에, 주소에 넣으면 빌드 폴더에 키가 저장됩니다.
 */
export function getVideoFeed(): Promise<VideoFeed> {
  // 한 프로세스 안에서는 한 번만 받습니다(개발 서버에서는 서버를 다시 켤 때까지 같은 목록).
  memo ??= process.env.NEXT_PHASE === "phase-production-build" ? shareAcrossBuildWorkers(fetchFeed) : fetchFeed();
  return memo;
}

let memo: Promise<VideoFeed> | undefined;

// 목록의 출처는 이 파일 하나입니다(Phase 14e). 나중에 별도 서버가 실행 중에 JSON을 내려주면, 같은 계약(lib/videoFeed의 VideoFeed)을
// parseFeed로 읽어 이 함수의 결과 자리에 넣으면 됩니다. 계약은 docs/deploy.md 7절.

/** 목록 밖에서 화면에 쓰는 고정 영상: 필드 TV의 기본 영상과 고정 목록. 아동용 여부를 빌드 때 함께 조회합니다. */
const FIXED_IDS = [...new Set([...INITIAL_MONITORS.map((monitor) => monitor.defaultVideoId), ...FALLBACK_TRENDS.map((item) => item.videoId)])];

function fixedVideos(status: Map<string, boolean>): TrendVideo[] {
  const titles = new Map(FALLBACK_TRENDS.map((item) => [item.videoId, item.title]));
  return FIXED_IDS.map((videoId) => ({ videoId, title: titles.get(videoId) ?? videoId, madeForKids: status.get(videoId) ?? null }));
}

/**
 * `next build`는 페이지를 여러 워커 프로세스에서 나눠 그리고, 레이아웃은 페이지마다 그려집니다. 그대로 두면
 * 페이지 수만큼 API를 부르므로, 먼저 잠금 파일을 만든 워커 하나만 받고 나머지는 그 결과 파일을 읽습니다.
 * 두 파일은 `.next/` 바로 아래에 두는데, `next build`가 시작할 때 이 자리를 비우므로(cache·dev 폴더는 남김)
 * 빌드마다 새로 받습니다.
 */
async function shareAcrossBuildWorkers(load: () => Promise<VideoFeed>): Promise<VideoFeed> {
  const dir = path.join(process.cwd(), ".next");
  const result = path.join(dir, "grid-trends.json");
  try {
    await mkdir(dir, { recursive: true });
    const lock = await open(path.join(dir, "grid-trends.lock"), "wx");
    await lock.close();
  } catch {
    // 다른 워커가 받는 중입니다. 결과 파일이 생길 때까지 기다리고, 시간 안에 없으면 직접 받습니다.
    const deadline = Date.now() + TRENDS.timeoutMs + 5000;
    while (Date.now() < deadline) {
      try {
        return JSON.parse(await readFile(result, "utf8")) as VideoFeed;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    return load();
  }
  const videos = await load();
  // 다른 워커가 반쯤 쓴 파일을 읽지 않도록 임시 이름으로 쓴 뒤 옮깁니다.
  await writeFile(`${result}.${process.pid}`, JSON.stringify(videos));
  await rename(`${result}.${process.pid}`, result);
  return videos;
}

/** 키가 없거나 실패했을 때의 목록. 아동용 여부는 모르므로(null) 플레이어를 띄우지 않고 썸네일만 보입니다. */
function fallbackFeed(fixed: TrendVideo[] = fixedVideos(new Map())): VideoFeed {
  const known = new Map(fixed.map((item) => [item.videoId, item.madeForKids]));
  return {
    version: FEED_VERSION,
    source: "fallback",
    label: TRENDS.fallbackLabel,
    fetchedAt: null,
    videos: FALLBACK_TRENDS.map((item) => ({ ...item, madeForKids: known.get(item.videoId) ?? null })).filter((item) => item.madeForKids !== true),
    fixed,
  };
}

/** 고정 영상의 아동용 여부(videos.list part=status, 할당량 1). 실패하면 빈 맵(모름) */
async function lookupFixed(key: string): Promise<TrendVideo[]> {
  try {
    const query = new URLSearchParams({ part: "status", id: FIXED_IDS.slice(0, 50).join(","), maxResults: "50" });
    const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${query}`, {
      headers: { "X-Goog-Api-Key": key },
      signal: AbortSignal.timeout(TRENDS.timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return fixedVideos(parseMadeForKids(await response.json()));
  } catch (error) {
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : "알 수 없는 오류";
    console.warn(`[trends] 고정 영상의 아동용 여부를 읽지 못했습니다 (${reason})`);
    return fixedVideos(new Map());
  }
}

async function fetchFeed(): Promise<VideoFeed> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return fallbackFeed();
  const fixed = await lookupFixed(key);

  try {
    const query = new URLSearchParams({
      part: "snippet,status,contentDetails",
      chart: "mostPopular",
      regionCode: TRENDS.regionCode,
      maxResults: String(TRENDS.maxResults),
    });
    const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${query}`, {
      headers: { "X-Goog-Api-Key": key },
      signal: AbortSignal.timeout(TRENDS.timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload: unknown = await response.json();
    const items = (payload as { items?: unknown } | null)?.items;
    const usable = parseMostPopular(payload, Number.POSITIVE_INFINITY);
    if (usable.length === 0) throw new Error("임베드할 수 있는 영상이 없음");
    const videos = usable.slice(0, TOWER.maxTrends);
    // 빌드마다(개발 서버에서는 켤 때마다) 한 줄. 받은 수와 걸러진 수를 빌드 로그에서 확인할 수 있습니다.
    console.info(
      `[trends] 인기 급상승(${TRENDS.regionCode}) ${Array.isArray(items) ? items.length : 0}편 중 ` +
        `임베드 가능·아동용 아님 ${usable.length}편, 타워에 ${videos.length}편 사용, ` +
        `고정 영상 ${fixed.length}편 중 아동용 아님 확인 ${fixed.filter((item) => item.madeForKids === false).length}편`,
    );
    return {
      version: FEED_VERSION,
      source: `youtube:mostPopular:${TRENDS.regionCode}`,
      label: TRENDS.label,
      fetchedAt: new Date().toISOString(),
      videos,
      fixed,
    };
  } catch (error) {
    // 오류 객체를 통째로 찍으면 요청 정보가 딸려 나올 수 있어 이름과 메시지만 남깁니다.
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : "알 수 없는 오류";
    console.warn(`[trends] YouTube Data API를 읽지 못해 고정 목록으로 대체합니다 (${reason})`);
    return fallbackFeed(fixed);
  }
}
