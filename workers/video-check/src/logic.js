// 영상 확인 Worker의 순수 계산(Phase 17d). Cloudflare 런타임 없이 node --test로 검사합니다(test/worker.test.mjs).
// 네트워크·KV는 여기서 다루지 않고 src/index.js가 맡습니다.

/** YouTube 영상 ID: 11자리, 영문·숫자·_·- */
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

/** 조회 결과를 KV에 두는 기간(초): 7일 */
export const STATUS_TTL_SECONDS = 7 * 24 * 60 * 60;
/** 찾지 못한 영상(삭제·비공개·잘못된 ID)을 KV에 두는 기간(초): 1시간. 같은 ID로 할당량을 거듭 쓰지 않게 */
export const NOT_FOUND_TTL_SECONDS = 60 * 60;
/** 하루 호출 수 키를 두는 기간(초): 이틀(그날이 끝난 뒤 저절로 지워짐) */
export const COUNT_TTL_SECONDS = 2 * 24 * 60 * 60;
/** DAILY_LIMIT 변수가 없거나 틀렸을 때의 하루 상한 */
export const DEFAULT_DAILY_LIMIT = 2000;
/** 성공한 조회 응답의 브라우저·중간 캐시 */
export const SUCCESS_CACHE_CONTROL = "public, max-age=600";

/** 영상 ID가 맞는 형식인지 */
export function isVideoId(value) {
  return typeof value === "string" && VIDEO_ID_PATTERN.test(value);
}

/** KV의 조회 결과 키 */
export function statusKey(videoId) {
  return `v:${videoId}`;
}

/** 하루 호출 수 키: count:YYYY-MM-DD(UTC). YouTube 할당량도 하루 단위(태평양 시각)라 UTC 날짜로 대략 맞춥니다. */
export function countKey(now) {
  return `count:${new Date(now).toISOString().slice(0, 10)}`;
}

/** DAILY_LIMIT 변수(문자열 또는 숫자)를 0 이상 정수로. 틀리면 기본값 */
export function parseDailyLimit(value) {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_DAILY_LIMIT;
}

/** ALLOWED_ORIGINS(쉼표로 나눈 문자열)를 목록으로 */
export function parseAllowedOrigins(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Origin이 허용 목록에 있는지. 항목은 정확한 출처("https://a.pages.dev")이거나, 하위 도메인 한 단계를 뜻하는 "*."가 붙은 것
 * ("https://*.a.pages.dev", Pages의 미리보기 배포 <해시>.a.pages.dev·<브랜치>.a.pages.dev)입니다. "*"는 점 없는 이름 한 칸만 받습니다.
 */
export function originAllowed(origin, allowed) {
  if (typeof origin !== "string" || origin === "") return false;
  for (const entry of allowed) {
    if (entry === origin) return true;
    const star = entry.indexOf("://*.");
    if (star < 0) continue;
    const scheme = entry.slice(0, star + 3);
    const suffix = entry.slice(star + 4); // ".a.pages.dev"
    if (!origin.startsWith(scheme) || !origin.endsWith(suffix)) continue;
    const label = origin.slice(scheme.length, origin.length - suffix.length);
    if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return true;
  }
  return false;
}

/** 이 응답에 붙일 CORS 헤더. 허용하지 않는 출처면 Vary만 */
export function corsHeaders(origin, allowed) {
  const headers = { Vary: "Origin" };
  if (originAllowed(origin, allowed)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

/** OPTIONS(사전 요청)에 답할 헤더 */
export function preflightHeaders(origin, allowed) {
  return {
    ...corsHeaders(origin, allowed),
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

/** 상태를 모를 때의 응답 본문(상한 넘음·API 실패·찾지 못함) */
export function unknownStatus(videoId, extra = {}) {
  return { videoId, madeForKids: null, embeddable: null, ...extra };
}

/**
 * videos.list(part=status)의 응답을 저장·응답할 모양으로. 그 ID의 항목이 없으면 null(찾지 못함).
 * 값이 boolean이 아니면 null로 둡니다(모르는 것을 아는 척하지 않음).
 */
export function shapeStatus(videoId, apiBody, now) {
  const items = Array.isArray(apiBody?.items) ? apiBody.items : [];
  const item = items.find((entry) => entry?.id === videoId);
  if (!item) return null;
  const status = item.status ?? {};
  return {
    videoId,
    madeForKids: typeof status.madeForKids === "boolean" ? status.madeForKids : null,
    embeddable: typeof status.embeddable === "boolean" ? status.embeddable : null,
    privacyStatus: typeof status.privacyStatus === "string" ? status.privacyStatus : null,
    checkedAt: new Date(now).toISOString(),
  };
}

/** YouTube Data API 주소. 키는 넣지 않습니다(X-Goog-Api-Key 헤더로만 보냄). */
export function videosListUrl(videoId) {
  const params = new URLSearchParams({
    part: "status",
    id: videoId,
    fields: "items(id,status(madeForKids,embeddable,privacyStatus))",
  });
  return `https://www.googleapis.com/youtube/v3/videos?${params}`;
}
