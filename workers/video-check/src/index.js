// 붙여 넣은 YouTube 주소의 상태를 확인하는 Worker(Phase 17d). 영상 목록은 사이트 빌드 때 검색하므로 /feed는 없습니다.
// - GET /video?id=<11자리>: KV v:<id>에 있으면 그것, 없으면 하루 상한 안에서 videos.list(part=status, 1단위)를 한 번 불러 7일 보관
// - GET /health: {ok:true}
// 키(env.YOUTUBE_API_KEY)는 wrangler secret으로만 넣고 X-Goog-Api-Key 헤더로만 보냅니다(주소에 넣지 않음).
// 순수 계산은 ./logic.js, 검사는 ../test/worker.test.mjs(node --test, 실제 API를 부르지 않음).
import {
  COUNT_TTL_SECONDS,
  NOT_FOUND_TTL_SECONDS,
  STATUS_TTL_SECONDS,
  SUCCESS_CACHE_CONTROL,
  corsHeaders,
  countKey,
  isVideoId,
  originAllowed,
  parseAllowedOrigins,
  parseDailyLimit,
  preflightHeaders,
  shapeStatus,
  statusKey,
  unknownStatus,
  videosListUrl,
} from "./logic.js";

function json(body, status, headers, cacheControl = "no-store") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl },
  });
}

/** KV에서 그 ID의 조회 결과(없으면 null) */
async function readCached(kv, videoId) {
  const raw = await kv.get(statusKey(videoId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 하루 상한 안이면 수를 하나 올리고 true. KV는 원자적 증가가 없어 동시에 오면 조금 넘을 수 있습니다(어림 상한). */
async function takeQuota(kv, limit, now) {
  const key = countKey(now);
  const used = Number.parseInt((await kv.get(key)) ?? "0", 10) || 0;
  if (used >= limit) return false;
  await kv.put(key, String(used + 1), { expirationTtl: COUNT_TTL_SECONDS });
  return true;
}

/** videos.list를 한 번 부릅니다. 실패하면 null */
async function lookup(env, videoId, fetchImpl) {
  if (!env.YOUTUBE_API_KEY) return null;
  try {
    const response = await fetchImpl(videosListUrl(videoId), {
      headers: { "X-Goog-Api-Key": env.YOUTUBE_API_KEY, Accept: "application/json" },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

/** /video?id=… */
async function handleVideo(url, env, cors, now, fetchImpl) {
  const videoId = url.searchParams.get("id") ?? "";
  if (!isVideoId(videoId)) return json({ error: "invalid id" }, 400, cors);
  const kv = env.VIDEO_CACHE;

  const cached = await readCached(kv, videoId);
  if (cached) {
    // 찾지 못한 결과도 짧게 보관하지만, 성공한 조회가 아니므로 브라우저 캐시는 두지 않습니다.
    return cached.found === false ? json(cached, 200, cors) : json(cached, 200, cors, SUCCESS_CACHE_CONTROL);
  }

  if (!(await takeQuota(kv, parseDailyLimit(env.DAILY_LIMIT), now))) {
    return json(unknownStatus(videoId, { limited: true }), 200, cors);
  }

  const body = await lookup(env, videoId, fetchImpl);
  if (body === null) return json(unknownStatus(videoId, { error: "upstream" }), 502, cors);

  const status = shapeStatus(videoId, body, now);
  if (status === null) {
    const missing = unknownStatus(videoId, { found: false });
    await kv.put(statusKey(videoId), JSON.stringify(missing), { expirationTtl: NOT_FOUND_TTL_SECONDS });
    return json(missing, 200, cors);
  }
  await kv.put(statusKey(videoId), JSON.stringify(status), { expirationTtl: STATUS_TTL_SECONDS });
  return json(status, 200, cors, SUCCESS_CACHE_CONTROL);
}

/**
 * 요청 하나를 처리합니다. 검사에서 fetch와 시각을 바꿔 넣을 수 있게 따로 뺐습니다.
 * @param {Request} request
 * @param {{ VIDEO_CACHE: KVNamespace, YOUTUBE_API_KEY?: string, DAILY_LIMIT?: string, ALLOWED_ORIGINS?: string }} env
 */
export async function handle(request, env, { fetchImpl = fetch, now = Date.now() } = {}) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const cors = corsHeaders(origin, allowed);

  if (request.method === "OPTIONS") {
    if (!originAllowed(origin, allowed)) return new Response(null, { status: 403, headers: { Vary: "Origin" } });
    return new Response(null, { status: 204, headers: preflightHeaders(origin, allowed) });
  }
  if (request.method !== "GET") return json({ error: "method not allowed" }, 405, { ...cors, Allow: "GET, OPTIONS" });
  // 브라우저가 다른 사이트에서 부르면(Origin이 목록 밖) 할당량을 쓰기 전에 막습니다. Origin 없는 요청(curl 등)은 하루 상한이 막습니다.
  if (origin && !originAllowed(origin, allowed)) return json({ error: "origin not allowed" }, 403, cors);

  if (url.pathname === "/health") return json({ ok: true }, 200, cors);
  if (url.pathname === "/video") return handleVideo(url, env, cors, now, fetchImpl);
  return json({ error: "not found" }, 404, cors);
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
