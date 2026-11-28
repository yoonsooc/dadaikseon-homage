import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { TOWER } from "@/config/tower";
import { INITIAL_MONITORS } from "@/config/monitors";
import { FALLBACK_TRENDS, TRENDS, type TrendVideo } from "@/config/trends";
import { searchQueries,
  batches,
  mayUseCache,
  mergeQueryResults,
  parseSearchIds,
  playableVideos,
  readSearchCache,
  searchCacheEntry,
  searchLabel,
  searchShortLabel,
} from "./searchFeed";
import { parseMadeForKids } from "./trendList";
import { FEED_VERSION, type VideoFeed } from "./videoFeed";

/**
 * 타워·하늘의 Trend 화면에 쓸 영상 목록(서버 전용, 계약은 lib/videoFeed의 VideoFeed).
 * YouTube Data API v3에서 검색어 몇 개(config/trends.ts의 TRENDS.search)로 search.list → videos.list(status, snippet)를 부르고
 * (Phase 17b, docs/feed-worker.md 0단계), 키가 없거나 호출이 실패하면 config/trends.ts의 고정 목록을 씁니다.
 * 사이트는 정적 내보내기(next.config.ts의 `output: "export"`)라 이 함수는 `next build` 때만 돌고, 받은 목록이
 * 모든 페이지의 HTML에 고정됩니다. 목록을 새로 받으려면 다시 빌드합니다(docs/deploy.md의 예약 재빌드).
 *
 * 키(YOUTUBE_API_KEY)는 서버 환경 변수로만 읽습니다. 클라이언트로 가는 것은 영상 ID·제목·아동용 여부와 받은 시각뿐입니다.
 * 받은 목록은 30일 안에 새로 받거나 지워야 하므로(정책 III.E.4) 예약 재빌드가 날마다 다시 받습니다(docs/deploy.md).
 * 키는 요청 주소가 아니라 헤더로 보냅니다. Next의 fetch 캐시(.next/cache/fetch-cache)가 요청 주소를
 * 파일에 그대로 남기기 때문에, 주소에 넣으면 빌드 폴더에 키가 저장됩니다.
 *
 * 할당량: 빌드 한 번에 search.list 100 × 검색어 3개 + videos.list 1 × (50개씩 최대 3번) + 고정 영상 1 = 약 304단위(하루 기본 10,000).
 * 로컬에서는 12시간 안에 받은 결과를 캐시(TRENDS.cache.file, git 무시)에서 다시 쓰고, CI에서는 늘 새로 받습니다.
 */
export function getVideoFeed(): Promise<VideoFeed> {
  // 한 프로세스 안에서는 한 번만 받습니다(개발 서버에서는 서버를 다시 켤 때까지 같은 목록).
  memo ??= process.env.NEXT_PHASE === "phase-production-build" ? shareAcrossBuildWorkers(loadFeed) : loadFeed();
  return memo;
}

let memo: Promise<VideoFeed> | undefined;

// 목록의 출처는 이 파일 하나입니다(Phase 14e, 17b에서 인기 급상승 → 검색으로 바꿈). 나중에 별도 서버가 실행 중에 JSON을 내려주면, 같은 계약(lib/videoFeed의 VideoFeed)을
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

/** 키가 없거나 실패했을 때의 목록. 고정 영상 조회로 아동용 여부를 안 영상은 재생하고, 모르면(null) 플레이어를 띄우지 않고 썸네일만 보입니다. */
function fallbackFeed(fixed: TrendVideo[] = fixedVideos(new Map())): VideoFeed {
  const known = new Map(fixed.map((item) => [item.videoId, item.madeForKids]));
  return {
    version: FEED_VERSION,
    source: "fallback",
    label: TRENDS.fallbackLabel,
    fetchedAt: null,
    videos: FALLBACK_TRENDS.map((item) => ({ ...item, madeForKids: known.get(item.videoId) ?? null })),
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
    console.warn(`[trends] 고정 영상의 아동용 여부를 읽지 못했습니다 (${reasonOf(error)})`);
    return fixedVideos(new Map());
  }
}

/** 실패를 알리는 한 줄. 오류 객체를 통째로 찍으면 요청 정보가 딸려 나올 수 있어 이름과 메시지만 남깁니다. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : "알 수 없는 오류";
}

async function getJson(endpoint: "search" | "videos", params: Record<string, string>, key: string): Promise<unknown> {
  const response = await fetch(`https://www.googleapis.com/youtube/v3/${endpoint}?${new URLSearchParams(params)}`, {
    headers: { "X-Goog-Api-Key": key },
    signal: AbortSignal.timeout(TRENDS.timeoutMs),
  });
  if (!response.ok) throw new Error(`${endpoint} HTTP ${response.status}`);
  return response.json();
}

/** 검색어 하나의 결과 ID(받은 차례). strict가 너무 적으면 그 검색어만 moderate로 한 번 더 찾습니다. */
async function searchQuery(query: string, key: string): Promise<{ ids: string[]; safeSearch: string }> {
  const { relevanceLanguage, safeSearch, fallbackSafeSearch, minStrictResults } = TRENDS.search;
  const run = async (level: string) =>
    parseSearchIds(
      await getJson(
        "search",
        {
          part: "snippet",
          q: query,
          type: "video",
          videoEmbeddable: "true",
          regionCode: TRENDS.regionCode,
          relevanceLanguage,
          maxResults: String(TRENDS.maxResults),
          safeSearch: level,
        },
        key,
      ),
    );
  const strict = await run(safeSearch);
  if (strict.length >= minStrictResults) return { ids: strict, safeSearch };
  return { ids: await run(fallbackSafeSearch), safeSearch: `${fallbackSafeSearch}(${safeSearch} ${strict.length}편)` };
}

/** 이번 빌드의 검색어: VIDEO_QUERIES 환경 변수가 있으면 그것, 없으면 config/trends.ts의 기본값 */
function buildQueries(): string[] {
  const { queries, maxQueries, maxQueryLength } = TRENDS.search;
  return searchQueries(process.env, queries, { max: maxQueries, maxLength: maxQueryLength });
}

async function fetchFeed(key: string): Promise<VideoFeed> {
  const fixed = await lookupFixed(key);
  const queries = buildQueries();
  try {
    const found: { ids: string[]; safeSearch: string }[] = [];
    for (const query of queries) found.push(await searchQuery(query, key));
    const unique = [...new Set(found.flatMap((item) => item.ids))];
    const payloads: unknown[] = [];
    for (const ids of batches(unique)) payloads.push(await getJson("videos", { part: "status,snippet", id: ids.join(","), maxResults: "50" }, key));
    const lists = found.map((item) => playableVideos(item.ids, payloads));
    const videos = mergeQueryResults(lists, TOWER.maxTrends);
    if (videos.length === 0) throw new Error("임베드할 수 있는 영상이 없음");
    const used = new Map(videos.map((video, index) => [video.videoId, index]));
    // 빌드마다(개발 서버에서는 켤 때마다) 검색어마다 한 줄. 받은 수·걸러진 수·쓴 수를 빌드 로그에서 확인할 수 있습니다.
    queries.forEach((query, index) => {
      const shown = lists[index].filter((video) => used.has(video.videoId) && videos[used.get(video.videoId)!] === video).length;
      console.info(
        `[trends] 검색어 '${query}'(${TRENDS.regionCode}, safeSearch ${found[index].safeSearch}) ${found[index].ids.length}편 중 ` +
          `임베드 가능·공개 ${lists[index].length}편(아동용 ${lists[index].filter((video) => video.madeForKids === true).length}편 포함), 탑에 ${shown}편 사용`,
      );
    });
    console.info(
      `[trends] 탑에 모두 ${videos.length}편(아동용 ${videos.filter((video) => video.madeForKids === true).length}편), videos.list ${payloads.length}번, ` +
        `고정 영상 ${fixed.length}편 중 아동용 여부 확인 ${fixed.filter((item) => item.madeForKids !== null).length}편`,
    );
    return {
      version: FEED_VERSION,
      source: `youtube:search:${TRENDS.regionCode}`,
      label: searchLabel(queries),
      shortLabel: searchShortLabel(queries),
      fetchedAt: new Date().toISOString(),
      videos,
      fixed,
    };
  } catch (error) {
    console.warn(`[trends] YouTube Data API를 읽지 못해 고정 목록으로 대체합니다 (${reasonOf(error)})`);
    return fallbackFeed(fixed);
  }
}

/**
 * 키를 확인하고, 로컬이면 캐시를, 아니면 API를 씁니다. 캐시에는 받은 목록(VideoFeed)과 검색어만 쓰고 키는 쓰지 않습니다.
 * fetchedAt은 실제로 받은 시각 그대로라, 캐시를 써도 30일 규칙(feedAgeDays)과 화면의 기준일이 맞습니다.
 */
async function loadFeed(): Promise<VideoFeed> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return fallbackFeed();
  const queries = buildQueries();
  const file = path.join(process.cwd(), TRENDS.cache.file);
  const useCache = mayUseCache(process.env);
  if (useCache) {
    try {
      const cached = readSearchCache(JSON.parse(await readFile(file, "utf8")), {
        queries,
        now: Date.now(),
        maxAgeMs: TRENDS.cache.maxAgeMs,
        limit: TOWER.maxTrends,
      });
      if (cached) {
        console.info(`[trends] 로컬 캐시(${TRENDS.cache.file}, ${cached.fetchedAt} 받음)의 ${cached.videos.length}편을 다시 씁니다(API 호출 없음)`);
        return cached;
      }
    } catch {
      // 캐시가 없거나 읽을 수 없으면 새로 받습니다.
    }
  }
  const feed = await fetchFeed(key);
  if (useCache && feed.source.startsWith("youtube:search")) {
    try {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(`${file}.${process.pid}`, JSON.stringify(searchCacheEntry(feed, queries)));
      await rename(`${file}.${process.pid}`, file);
    } catch (error) {
      console.warn(`[trends] 로컬 캐시를 쓰지 못했습니다 (${reasonOf(error)})`);
    }
  }
  return feed;
}
