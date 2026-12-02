// 영상 목록의 계약. 탑·하늘의 Trend 화면과 필드 TV가 쓰는 영상은 모두 이 모양 하나로 들어옵니다.
// 지금은 빌드 때 lib/trends.ts가 YouTube Data API 검색으로 받아 이 모양으로 만들고 HTML에 굽습니다. 나중에 별도 서버가
// 실행 중에 JSON으로 내려줄 때도 같은 모양이면 되고, 그 JSON은 parseFeed로 검사한 뒤에 씁니다(계약은 docs/deploy.md의 "영상 목록의 계약").
// node --test로 검증하므로 config/trends.ts 말고는 import하지 않습니다.
import { TRENDS, type TrendVideo } from "../config/trends.ts";

/** 계약의 판 번호. 모양을 바꾸면 올립니다. */
export const FEED_VERSION = 1;

export interface VideoFeed {
  version: typeof FEED_VERSION;
  /** 어디서 왔는지(로그·보고용). 예: "youtube:search:KR", "fallback" */
  source: string;
  /** 출처 이름(개인정보처리방침 판에 그대로 적음). 예: "검색어 'AI generated video' · 'AI 영상' · '쇼츠 자동 생성'의 결과" */
  label: string;
  /** HUD 한 줄에 적는 짧은 이름(없으면 label). 예: "검색어 3개의 결과". 판 번호를 올리지 않는 선택 칸입니다. */
  shortLabel?: string;
  /** 목록을 받은 시각(ISO 8601). 모르면 null. 화면의 "… 기준" 날짜이고, 30일 안에 새로 받아야 합니다(III.E.4). */
  fetchedAt: string | null;
  /** 탑·하늘의 Trend 화면에 쓰는 영상(받은 차례 그대로, 다시 줄 세우지 않음) */
  videos: TrendVideo[];
  /** 목록 밖에서 화면에 쓰는 고정 영상(필드 TV의 기본 영상, 고정 목록)의 아동용 여부 */
  fixed: TrendVideo[];
}

const VIDEO_ID = /^[\w-]{11}$/;

/** 화면에 적는 제목: 앞뒤 공백을 떼고 config/trends.ts의 titleFixes 구절을 바꿈. 빈 제목이면 영상 ID */
export function tidyTitle(title: unknown, videoId: string, fixes: readonly (readonly [string, string])[] = TRENDS.titleFixes): string {
  if (typeof title !== "string" || title.trim() === "") return videoId;
  let out = title.trim();
  for (const [from, to] of fixes) out = out.split(from).join(to);
  return out;
}

function readVideo(value: unknown): TrendVideo | null {
  const item = value as { videoId?: unknown; title?: unknown; madeForKids?: unknown } | null;
  if (!item || typeof item.videoId !== "string" || !VIDEO_ID.test(item.videoId)) return null;
  const title = tidyTitle(item.title, item.videoId);
  const madeForKids = typeof item.madeForKids === "boolean" ? item.madeForKids : null;
  return { videoId: item.videoId, title, madeForKids };
}

function readVideos(value: unknown, limit: number): TrendVideo[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: TrendVideo[] = [];
  for (const raw of value) {
    if (out.length >= limit) break;
    const video = readVideo(raw);
    if (!video || seen.has(video.videoId)) continue;
    seen.add(video.videoId);
    out.push(video);
  }
  return out;
}

/**
 * 바깥에서 온 JSON을 계약에 맞는 목록으로 읽습니다. 판 번호가 다르거나 모양이 틀리면 null(부르는 쪽이 고정 목록을 씀).
 * 형식이 틀린 영상과 중복은 뺍니다. 아동용으로 표시된 영상(madeForKids true)도 그대로 두고 값만 읽습니다.
 * 남은 영상의 차례는 바꾸지 않습니다.
 */
export function parseFeed(payload: unknown, limit: number): VideoFeed | null {
  const feed = payload as Partial<Record<keyof VideoFeed, unknown>> | null;
  if (!feed || typeof feed !== "object" || feed.version !== FEED_VERSION) return null;
  if (typeof feed.source !== "string" || typeof feed.label !== "string" || feed.label.trim() === "") return null;
  const fetchedAt = typeof feed.fetchedAt === "string" && !Number.isNaN(Date.parse(feed.fetchedAt)) ? feed.fetchedAt : null;
  const shortLabel = typeof feed.shortLabel === "string" && feed.shortLabel.trim() !== "" ? feed.shortLabel.trim() : undefined;
  return {
    version: FEED_VERSION,
    source: feed.source,
    label: feed.label.trim(),
    ...(shortLabel ? { shortLabel } : {}),
    fetchedAt,
    videos: readVideos(feed.videos, limit),
    fixed: readVideos(feed.fixed, Number.POSITIVE_INFINITY),
  };
}

/** 받은 날짜(한국 시각, YYYY-MM-DD). 모르면 null */
export function feedDate(fetchedAt: string | null): string | null {
  if (!fetchedAt) return null;
  const ms = Date.parse(fetchedAt);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 화면에 적는 한 줄: "검색어 3개의 결과 · 2026-11-28 기준". 날짜를 모르면 이름만.
 * short가 true이면(HUD) 짧은 이름을, 아니면(개인정보처리방침 판) 전체 이름을 씁니다.
 */
export function feedCaption(feed: Pick<VideoFeed, "label" | "fetchedAt" | "shortLabel">, short = false): string {
  const label = short && feed.shortLabel ? feed.shortLabel : feed.label;
  const date = feedDate(feed.fetchedAt);
  return date ? `${label} · ${date} 기준` : label;
}

/** 받은 지 며칠 지났는지(내림). 모르면 null. 30일을 넘기면 목록을 새로 받거나 지워야 합니다. */
export function feedAgeDays(fetchedAt: string | null, now: number): number | null {
  if (!fetchedAt) return null;
  const ms = Date.parse(fetchedAt);
  return Number.isNaN(ms) ? null : Math.floor((now - ms) / 86_400_000);
}

/** 영상 ID → 아동용 여부(목록과 고정 영상 모두). 없는 ID는 맵에 없습니다(= 모름). */
export function madeForKidsIndex(feed: Pick<VideoFeed, "videos" | "fixed">): Map<string, boolean | null> {
  const index = new Map<string, boolean | null>();
  for (const video of [...feed.fixed, ...feed.videos]) index.set(video.videoId, video.madeForKids);
  return index;
}
