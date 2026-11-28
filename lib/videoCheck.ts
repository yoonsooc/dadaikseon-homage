// 붙여 넣은 영상의 상태를 사이트의 영상 확인 서버(Cloudflare Worker, workers/video-check)에 묻는 쪽의 순수 계산(Phase 17d).
// 재생해도 되는지는 여기서 정하지 않고 lib/youtubePolicy의 checkedEmbedAllowed가 정합니다.
// node --test로 검증하므로 상대 경로 .ts만 import합니다.
import type { VideoStatus } from "./youtubePolicy.ts";

/** Worker 응답에 바로 답이 없을 때(상한·실패·찾지 못함·형식 틀림)의 상태 */
export const UNKNOWN_STATUS: VideoStatus = { madeForKids: null, embeddable: null };

/**
 * 빌드 설정 NEXT_PUBLIC_VIDEO_CHECK_URL을 쓸 수 있는 주소로. 비었거나 틀리면 null(기능 끔).
 * https만 받고, 로컬 확인용으로 http://localhost·127.0.0.1만 예외입니다. 끝의 "/"는 뗍니다.
 */
export function normalizeCheckUrl(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (raw === "") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  if (url.search || url.hash || url.username || url.password) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** 영상 하나를 묻는 주소: <base>/video?id=<id> */
export function videoCheckRequestUrl(base: string, videoId: string): string {
  return `${base}/video?id=${encodeURIComponent(videoId)}`;
}

/**
 * Worker 응답 본문을 상태로. 다른 영상의 답이거나 형식이 틀리면 모름. boolean이 아닌 값은 null(모르는 것을 아는 척하지 않음).
 */
export function parseVideoCheck(body: unknown, videoId: string): VideoStatus {
  if (typeof body !== "object" || body === null) return UNKNOWN_STATUS;
  const record = body as Record<string, unknown>;
  if (record.videoId !== videoId) return UNKNOWN_STATUS;
  return {
    madeForKids: typeof record.madeForKids === "boolean" ? record.madeForKids : null,
    embeddable: typeof record.embeddable === "boolean" ? record.embeddable : null,
  };
}

/** Worker를 기다리는 최대 시간(ms). 넘으면 모름으로 두고 썸네일·링크만 */
export const VIDEO_CHECK_TIMEOUT_MS = 5000;

/**
 * 브라우저에서 Worker에 묻습니다. 실패·시간 초과·오류 응답은 모두 모름. 영상 ID 말고는 보내지 않습니다
 * (쿠키·리퍼러 없음, 브라우저가 붙이는 Origin만).
 */
export async function fetchVideoStatus(
  base: string,
  videoId: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = VIDEO_CHECK_TIMEOUT_MS,
): Promise<VideoStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(videoCheckRequestUrl(base, videoId), {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) return UNKNOWN_STATUS;
    return parseVideoCheck(await response.json(), videoId);
  } catch {
    return UNKNOWN_STATUS;
  } finally {
    clearTimeout(timer);
  }
}
