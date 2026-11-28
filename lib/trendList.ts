// YouTube Data API v3 `videos?chart=mostPopular` 응답에서 화면에 쓸 수 있는 영상만 고릅니다.
// 네트워크와 캐시는 lib/trends.ts가 맡고, 여기는 순수 함수라 node --test로 검증합니다.
// Phase 17b부터 빌드는 검색(lib/searchFeed)을 쓰므로 parseMostPopular는 부르지 않습니다(인기 급상승으로 되돌릴 때를 위해 테스트와 함께 남김).
// parseMadeForKids는 고정 영상의 아동용 조회에 그대로 씁니다.
import type { TrendVideo } from "../config/trends.ts";

const VIDEO_ID = /^[\w-]{11}$/;

interface ApiVideo {
  id?: unknown;
  snippet?: { title?: unknown };
  status?: { embeddable?: unknown; privacyStatus?: unknown; madeForKids?: unknown };
  contentDetails?: { contentRating?: { ytRating?: unknown } };
}

/**
 * 임베드가 막혔거나 공개 상태가 아니거나 연령 제한이 걸린 영상은 iframe에서 재생되지 않으므로 뺍니다.
 * 아동용 영상(`status.madeForKids` true)도 뺍니다(Phase 14e, 정책 III.E.4.j). 값이 없으면 null로 적고 플레이어를 띄우지 않습니다.
 * 같은 영상이 두 번 나오면 한 번만 쓰고, limit개까지만 돌려줍니다.
 */
export function parseMostPopular(payload: unknown, limit: number): TrendVideo[] {
  const items = (payload as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];

  const seen = new Set<string>();
  const videos: TrendVideo[] = [];
  for (const item of items as ApiVideo[]) {
    if (videos.length >= limit) break;
    const videoId = item?.id;
    if (typeof videoId !== "string" || !VIDEO_ID.test(videoId) || seen.has(videoId)) continue;
    if (item.status?.embeddable !== true || item.status.privacyStatus !== "public") continue;
    if (item.contentDetails?.contentRating?.ytRating === "ytAgeRestricted") continue;
    const madeForKids = typeof item.status.madeForKids === "boolean" ? item.status.madeForKids : null;
    if (madeForKids === true) continue;
    seen.add(videoId);
    const title = item.snippet?.title;
    videos.push({ videoId, title: typeof title === "string" && title.trim() !== "" ? title.trim() : videoId, madeForKids });
  }
  return videos;
}

/**
 * `videos?part=status&id=…` 응답에서 영상 ID → 아동용 여부를 읽습니다(목록 밖의 고정 영상용). 값이 없는 영상은 맵에 넣지 않습니다.
 */
export function parseMadeForKids(payload: unknown): Map<string, boolean> {
  const items = (payload as { items?: unknown } | null)?.items;
  const out = new Map<string, boolean>();
  if (!Array.isArray(items)) return out;
  for (const item of items as ApiVideo[]) {
    const videoId = item?.id;
    const value = item?.status?.madeForKids;
    if (typeof videoId === "string" && VIDEO_ID.test(videoId) && typeof value === "boolean") out.set(videoId, value);
  }
  return out;
}
