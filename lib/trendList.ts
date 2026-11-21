// YouTube Data API v3 `videos?chart=mostPopular` 응답에서 화면에 쓸 수 있는 영상만 고릅니다.
// 네트워크와 캐시는 lib/trends.ts가 맡고, 여기는 순수 함수라 node --test로 검증합니다.
import type { TrendVideo } from "../config/trends.ts";

const VIDEO_ID = /^[\w-]{11}$/;

interface ApiVideo {
  id?: unknown;
  snippet?: { title?: unknown };
  status?: { embeddable?: unknown; privacyStatus?: unknown };
  contentDetails?: { contentRating?: { ytRating?: unknown } };
}

/**
 * 임베드가 막혔거나 공개 상태가 아니거나 연령 제한이 걸린 영상은 iframe에서 재생되지 않으므로 뺍니다.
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
    seen.add(videoId);
    const title = item.snippet?.title;
    videos.push({ videoId, title: typeof title === "string" && title.trim() !== "" ? title.trim() : videoId });
  }
  return videos;
}
