// 빌드 때 검색(Phase 17b, docs/feed-worker.md 0단계)의 순수 계산. 네트워크·파일은 lib/trends.ts가 맡고, 여기는 node --test로 검증합니다.
// search.list(검색어마다) → videos.list(status, snippet, 50개씩)로 아동용·임베드 여부를 받아, 받은 차례를 바꾸지 않고 이어 붙입니다.
// node --test로 검증하므로 config/trends.ts와 lib/videoFeed.ts 말고는 import하지 않습니다.
import type { TrendVideo } from "../config/trends.ts";
import { parseFeed, type VideoFeed } from "./videoFeed.ts";

const VIDEO_ID = /^[\w-]{11}$/;

/** videos.list 한 번에 넣을 수 있는 ID 수(API 상한) */
export const VIDEOS_BATCH = 50;

/**
 * 캐시 파일의 판 번호. 모양이나 거르는 규칙을 바꾸면 올립니다(다른 판의 캐시는 쓰지 않고 새로 받음).
 * 2(Phase 17c): 아동용 영상을 더는 빼지 않으므로, 아동용을 뺀 채 저장된 1판 캐시를 버리고 다시 받습니다.
 */
export const SEARCH_CACHE_VERSION = 2;

/** 화면과 개인정보처리방침 판에 적는 전체 출처 이름: "검색어 'A' · 'B'의 결과". 검색어를 그대로 적고 꼬리표를 달지 않습니다. */
/**
 * 빌드 때 쓸 검색어(Phase 17b 뒤): 환경 변수 VIDEO_QUERIES가 있으면 "|"(또는 줄바꿈)로 나눠 앞뒤 공백을 지우고, 빈 것·겹친 것을 빼고,
 * 글자 수가 maxLength를 넘는 것은 자르고, 앞에서 max개까지만 씁니다(검색어 하나에 할당량 100). 남는 것이 없으면 기본값(fallback).
 * 코드를 고치지 않고 GitHub Actions 변수나 Pages 빌드 변수로 검색어를 바꾸기 위한 것입니다.
 */
export function searchQueries(
  env: Record<string, string | undefined>,
  fallback: readonly string[],
  { max = 5, maxLength = 80 }: { max?: number; maxLength?: number } = {},
): string[] {
  const raw = env.VIDEO_QUERIES;
  if (!raw || !raw.trim()) return [...fallback];
  const out: string[] = [];
  for (const part of raw.split(/[|\n]/)) {
    const query = part.trim().slice(0, maxLength).trim();
    if (!query || out.includes(query)) continue;
    out.push(query);
    if (out.length >= max) break;
  }
  return out.length > 0 ? out : [...fallback];
}

export function searchLabel(queries: readonly string[]): string {
  return `검색어 ${queries.map((query) => `'${query}'`).join(" · ")}의 결과`;
}

/** HUD 한 줄에 맞는 짧은 이름. 검색어가 하나면 전체 이름과 같습니다. */
export function searchShortLabel(queries: readonly string[]): string {
  return queries.length === 1 ? searchLabel(queries) : `검색어 ${queries.length}개의 결과`;
}

/** search.list 응답에서 영상 ID를 받은 차례대로 읽습니다(형식이 틀린 것·영상이 아닌 것·같은 검색 안의 중복은 뺌). */
export function parseSearchIds(payload: unknown): string[] {
  const items = (payload as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of items as { id?: { kind?: unknown; videoId?: unknown } }[]) {
    const id = item?.id;
    if (!id || (id.kind !== undefined && id.kind !== "youtube#video")) continue;
    if (typeof id.videoId !== "string" || !VIDEO_ID.test(id.videoId) || seen.has(id.videoId)) continue;
    seen.add(id.videoId);
    ids.push(id.videoId);
  }
  return ids;
}

/** ID를 videos.list 한 번에 넣을 크기로 나눕니다(차례 그대로). */
export function batches(ids: readonly string[], size = VIDEOS_BATCH): string[][] {
  const out: string[][] = [];
  for (let start = 0; start < ids.length; start += size) out.push(ids.slice(start, start + size));
  return out;
}

interface ApiVideo {
  id?: unknown;
  snippet?: { title?: unknown };
  status?: { embeddable?: unknown; privacyStatus?: unknown; madeForKids?: unknown };
}

/**
 * 검색 결과 ID(받은 차례)를 videos.list 응답(여러 번 나눠 받은 것)과 맞춰 화면에 쓸 수 있는 영상만 남깁니다.
 * 임베드할 수 없거나(`embeddable` true가 아님) 공개가 아니면 뺍니다. videos.list에 없는 ID(지워진 영상 등)도 뺍니다.
 * 아동용(`madeForKids` true)은 Phase 17c부터 빼지 않고 그 값을 적어 둡니다(조회는 정책 III.E.4.j로 계속 함, 재생은 lib/youtubePolicy).
 * 아동용 여부가 없으면 null로 두고(조회하지 못한 영상이라 플레이어를 띄우지 않음), 차례는 바꾸지 않습니다.
 * 제목은 videos.list의 snippet에서 씁니다(search.list의 제목은 HTML 이스케이프가 되어 옵니다).
 */
export function playableVideos(ids: readonly string[], payloads: readonly unknown[]): TrendVideo[] {
  const byId = new Map<string, ApiVideo>();
  for (const payload of payloads) {
    const items = (payload as { items?: unknown } | null)?.items;
    if (!Array.isArray(items)) continue;
    for (const item of items as ApiVideo[]) if (typeof item?.id === "string") byId.set(item.id, item);
  }
  const out: TrendVideo[] = [];
  for (const videoId of ids) {
    const item = byId.get(videoId);
    if (!item || item.status?.embeddable !== true || item.status.privacyStatus !== "public") continue;
    const madeForKids = typeof item.status.madeForKids === "boolean" ? item.status.madeForKids : null;
    const title = item.snippet?.title;
    out.push({ videoId, title: typeof title === "string" && title.trim() !== "" ? title.trim() : videoId, madeForKids });
  }
  return out;
}

/**
 * 검색어마다 걸러 낸 목록을 검색어 차례대로 이어 붙입니다. 한 검색어 안의 차례는 받은 그대로입니다(다시 줄 세우지 않음, 정책 III.C.5).
 * 탑의 Trend 화면은 limit대(TOWER.maxTrends)라 그냥 이어 붙여 자르면 첫 검색어만 보이므로, 검색어마다 앞에서부터 같은 몫(limit ÷ 검색어 수, 내림)까지만 씁니다.
 * 앞 검색어에서 이미 쓴 영상은 뒤 검색어에서 건너뛰고(처음 나온 자리를 남김) 그 검색어의 다음 영상으로 몫을 채웁니다.
 */
export function mergeQueryResults(lists: readonly (readonly TrendVideo[])[], limit: number): TrendVideo[] {
  if (lists.length === 0 || limit <= 0) return [];
  const share = Math.max(1, Math.floor(limit / lists.length));
  const seen = new Set<string>();
  const out: TrendVideo[] = [];
  for (const list of lists) {
    let taken = 0;
    for (const video of list) {
      if (taken >= share || out.length >= limit) break;
      if (seen.has(video.videoId)) continue;
      seen.add(video.videoId);
      out.push(video);
      taken++;
    }
  }
  return out;
}

/** 이 환경에서 로컬 캐시를 써도 되는지. CI(GitHub Actions는 CI=true)에서는 늘 새로 받습니다. */
export function mayUseCache(env: Record<string, string | undefined>): boolean {
  const ci = env.CI?.trim().toLowerCase();
  return !ci || ci === "false" || ci === "0";
}

export interface SearchCache {
  version: typeof SEARCH_CACHE_VERSION;
  /** 이 결과를 만든 검색어(바뀌면 캐시를 쓰지 않음) */
  queries: string[];
  /** 받은 목록 그대로(fetchedAt은 실제로 받은 시각). 키는 담지 않습니다. */
  feed: VideoFeed;
}

/** 캐시 파일에 쓸 내용. 받은 목록과 검색어만 담습니다. */
export function searchCacheEntry(feed: VideoFeed, queries: readonly string[]): SearchCache {
  return { version: SEARCH_CACHE_VERSION, queries: [...queries], feed };
}

/**
 * 캐시 파일을 읽어 아직 쓸 수 있으면 목록을, 아니면 null(새로 받음)을 돌려줍니다.
 * 판 번호·검색어가 같고, 검색으로 받은 목록이며(고정 목록은 캐시하지 않음), 받은 시각이 지금보다 앞이고 maxAgeMs보다 덜 지났을 때만 씁니다.
 */
export function readSearchCache(
  payload: unknown,
  { queries, now, maxAgeMs, limit }: { queries: readonly string[]; now: number; maxAgeMs: number; limit: number },
): VideoFeed | null {
  const cache = payload as Partial<SearchCache> | null;
  if (!cache || typeof cache !== "object" || cache.version !== SEARCH_CACHE_VERSION) return null;
  if (!Array.isArray(cache.queries) || cache.queries.length !== queries.length || cache.queries.some((query, index) => query !== queries[index])) return null;
  const feed = parseFeed(cache.feed, limit);
  if (!feed || !feed.source.startsWith("youtube:search") || !feed.fetchedAt || feed.videos.length === 0) return null;
  const age = now - Date.parse(feed.fetchedAt);
  return age >= 0 && age < maxAgeMs ? feed : null;
}
