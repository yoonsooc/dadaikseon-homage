// 영상 확인 Worker 검사(Phase 17d). 실제 YouTube API·Cloudflare를 부르지 않고, fetch와 KV를 메모리의 가짜로 바꿔 넣습니다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { handle } from "../src/index.js";
import {
  countKey,
  isVideoId,
  originAllowed,
  parseAllowedOrigins,
  parseDailyLimit,
  shapeStatus,
  videosListUrl,
} from "../src/logic.js";

const ORIGINS = "https://dadaikseon-homage.pages.dev,https://*.dadaikseon-homage.pages.dev,http://localhost:3211";
const SITE = "https://dadaikseon-homage.pages.dev";
const FAKE_KEY = "test-key-not-real";
const NOW = Date.parse("2026-11-28T12:00:00Z");

/** KV의 get·put만 흉내 냅니다(TTL은 적어 두기만). */
function memoryKv(initial = {}) {
  const data = new Map(Object.entries(initial));
  const ttl = new Map();
  return {
    data,
    ttl,
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async put(key, value, options = {}) {
      data.set(key, value);
      ttl.set(key, options.expirationTtl);
    },
  };
}

/** 부른 주소·헤더를 적는 가짜 fetch */
function fakeFetch(reply) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers ?? {} });
    return reply(String(url));
  };
  return { calls, impl };
}

const okReply = (status) => () =>
  new Response(JSON.stringify({ items: [{ id: "dQw4w9WgXcQ", status }] }), { status: 200, headers: { "Content-Type": "application/json" } });

function env(kv, extra = {}) {
  return { VIDEO_CACHE: kv, YOUTUBE_API_KEY: FAKE_KEY, DAILY_LIMIT: "2000", ALLOWED_ORIGINS: ORIGINS, ...extra };
}

function get(path, origin = SITE) {
  return new Request(`https://worker.example${path}`, { headers: origin ? { Origin: origin } : {} });
}

test("영상 ID는 11자리 영문·숫자·_·-만", () => {
  assert.equal(isVideoId("dQw4w9WgXcQ"), true);
  assert.equal(isVideoId("a-b_c-d_e-f"), true);
  for (const bad of ["", "dQw4w9WgXc", "dQw4w9WgXcQQ", "dQw4w9WgXc!", "dQw4w9WgXc ", null, undefined, 12345678901]) {
    assert.equal(isVideoId(bad), false, String(bad));
  }
});

test("허용 출처: 정확한 것, 미리보기 하위 도메인 한 칸, 로컬", () => {
  const allowed = parseAllowedOrigins(ORIGINS);
  assert.equal(allowed.length, 3);
  for (const ok of [SITE, "https://abc123.dadaikseon-homage.pages.dev", "https://update-1126.dadaikseon-homage.pages.dev", "http://localhost:3211"]) {
    assert.equal(originAllowed(ok, allowed), true, ok);
  }
  for (const bad of [
    "http://dadaikseon-homage.pages.dev",
    "https://evil.com",
    "https://dadaikseon-homage.pages.dev.evil.com",
    "https://a.b.dadaikseon-homage.pages.dev",
    "https://evil.com/.dadaikseon-homage.pages.dev",
    "https://-x.dadaikseon-homage.pages.dev",
    "https://xdadaikseon-homage.pages.dev",
    "http://localhost:3000",
    "null",
    "",
    null,
  ]) {
    assert.equal(originAllowed(bad, allowed), false, String(bad));
  }
});

test("하루 수 키는 UTC 날짜", () => {
  assert.equal(countKey(Date.parse("2026-11-28T23:59:59Z")), "count:2026-11-28");
  assert.equal(countKey(Date.parse("2026-11-29T00:00:00Z")), "count:2026-11-29");
  // 한국 시각 11-29 08:00은 UTC 11-28 23:00
  assert.equal(countKey(Date.parse("2026-11-29T08:00:00+09:00")), "count:2026-11-28");
});

test("DAILY_LIMIT 읽기: 틀리면 2000", () => {
  assert.equal(parseDailyLimit("2000"), 2000);
  assert.equal(parseDailyLimit("5"), 5);
  assert.equal(parseDailyLimit(0), 0);
  assert.equal(parseDailyLimit(undefined), 2000);
  assert.equal(parseDailyLimit("abc"), 2000);
  assert.equal(parseDailyLimit("-1"), 2000);
});

test("응답 모양: boolean이 아닌 값은 null, 그 ID가 없으면 null", () => {
  const shaped = shapeStatus("dQw4w9WgXcQ", { items: [{ id: "dQw4w9WgXcQ", status: { madeForKids: true, embeddable: false, privacyStatus: "public" } }] }, NOW);
  assert.deepEqual(shaped, { videoId: "dQw4w9WgXcQ", madeForKids: true, embeddable: false, privacyStatus: "public", checkedAt: "2026-11-28T12:00:00.000Z" });
  const partial = shapeStatus("dQw4w9WgXcQ", { items: [{ id: "dQw4w9WgXcQ", status: { embeddable: "yes" } }] }, NOW);
  assert.equal(partial.madeForKids, null);
  assert.equal(partial.embeddable, null);
  assert.equal(shapeStatus("dQw4w9WgXcQ", { items: [] }, NOW), null);
  assert.equal(shapeStatus("dQw4w9WgXcQ", { items: [{ id: "other000000" }] }, NOW), null);
  assert.equal(shapeStatus("dQw4w9WgXcQ", null, NOW), null);
});

test("API 주소에는 키가 없고 part=status", () => {
  const url = new URL(videosListUrl("dQw4w9WgXcQ"));
  assert.equal(url.origin + url.pathname, "https://www.googleapis.com/youtube/v3/videos");
  assert.equal(url.searchParams.get("part"), "status");
  assert.equal(url.searchParams.get("id"), "dQw4w9WgXcQ");
  assert.equal(url.searchParams.has("key"), false);
});

test("처음 조회: API 한 번(키는 헤더로만), KV에 7일, 성공 캐시와 CORS", async () => {
  const kv = memoryKv();
  const api = fakeFetch(okReply({ madeForKids: false, embeddable: true, privacyStatus: "public" }));
  const res = await handle(get("/video?id=dQw4w9WgXcQ"), env(kv), { fetchImpl: api.impl, now: NOW });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    videoId: "dQw4w9WgXcQ",
    madeForKids: false,
    embeddable: true,
    privacyStatus: "public",
    checkedAt: "2026-11-28T12:00:00.000Z",
  });
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.equal(res.headers.get("Vary"), "Origin");
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=600");
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].url.includes(FAKE_KEY), false);
  assert.equal(api.calls[0].headers["X-Goog-Api-Key"], FAKE_KEY);
  assert.equal(kv.ttl.get("v:dQw4w9WgXcQ"), 7 * 24 * 60 * 60);
  assert.equal(kv.data.get("count:2026-11-28"), "1");
});

test("두 번째 조회는 KV에서(API를 부르지 않고 수도 늘지 않음)", async () => {
  const kv = memoryKv();
  const api = fakeFetch(okReply({ madeForKids: true, embeddable: true, privacyStatus: "public" }));
  await handle(get("/video?id=dQw4w9WgXcQ"), env(kv), { fetchImpl: api.impl, now: NOW });
  const again = await handle(get("/video?id=dQw4w9WgXcQ"), env(kv), { fetchImpl: api.impl, now: NOW + 1000 });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).madeForKids, true);
  assert.equal(api.calls.length, 1);
  assert.equal(kv.data.get("count:2026-11-28"), "1");
});

test("하루 상한을 넘으면 limited와 null들, API를 부르지 않음", async () => {
  const kv = memoryKv({ "count:2026-11-28": "2000" });
  const api = fakeFetch(okReply({ madeForKids: false, embeddable: true }));
  const res = await handle(get("/video?id=dQw4w9WgXcQ"), env(kv), { fetchImpl: api.impl, now: NOW });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { videoId: "dQw4w9WgXcQ", madeForKids: null, embeddable: null, limited: true });
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(api.calls.length, 0);
  // 다음 날(UTC)에는 다시 됨
  const next = await handle(get("/video?id=dQw4w9WgXcQ"), env(kv), { fetchImpl: api.impl, now: Date.parse("2026-11-29T00:00:01Z") });
  assert.equal((await next.json()).embeddable, true);
});

test("API 실패: null들, KV에 남기지 않음", async () => {
  for (const reply of [() => new Response("quota", { status: 403 }), () => Promise.reject(new Error("network"))]) {
    const kv = memoryKv();
    const res = await handle(get("/video?id=dQw4w9WgXcQ"), env(kv), { fetchImpl: fakeFetch(reply).impl, now: NOW });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.madeForKids, null);
    assert.equal(body.embeddable, null);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(kv.data.has("v:dQw4w9WgXcQ"), false);
  }
});

test("키가 없으면 API를 부르지 않고 실패로", async () => {
  const kv = memoryKv();
  const api = fakeFetch(okReply({ madeForKids: false, embeddable: true }));
  const res = await handle(get("/video?id=dQw4w9WgXcQ"), env(kv, { YOUTUBE_API_KEY: undefined }), { fetchImpl: api.impl, now: NOW });
  assert.equal(res.status, 502);
  assert.equal(api.calls.length, 0);
});

test("찾지 못한 영상: null들과 found:false, KV에 1시간만, 브라우저 캐시 없음", async () => {
  const kv = memoryKv();
  const api = fakeFetch(() => new Response(JSON.stringify({ items: [] }), { status: 200 }));
  const res = await handle(get("/video?id=AAAAAAAAAAA"), env(kv), { fetchImpl: api.impl, now: NOW });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { videoId: "AAAAAAAAAAA", madeForKids: null, embeddable: null, found: false });
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(kv.ttl.get("v:AAAAAAAAAAA"), 60 * 60);
  const again = await handle(get("/video?id=AAAAAAAAAAA"), env(kv), { fetchImpl: api.impl, now: NOW });
  assert.equal((await again.json()).found, false);
  assert.equal(again.headers.get("Cache-Control"), "no-store");
  assert.equal(api.calls.length, 1);
});

test("틀린 ID는 400, API·KV를 건드리지 않음", async () => {
  const kv = memoryKv();
  const api = fakeFetch(okReply({}));
  for (const path of ["/video", "/video?id=short", "/video?id=dQw4w9WgXcQ%22", "/video?id=dQw4w9WgXcQx"]) {
    const res = await handle(get(path), env(kv), { fetchImpl: api.impl, now: NOW });
    assert.equal(res.status, 400, path);
  }
  assert.equal(api.calls.length, 0);
  assert.equal(kv.data.size, 0);
});

test("CORS: 사전 요청, 허용 밖 출처는 403, Origin 없는 요청은 받음", async () => {
  const kv = memoryKv();
  const preflight = await handle(new Request("https://worker.example/video?id=dQw4w9WgXcQ", { method: "OPTIONS", headers: { Origin: "http://localhost:3211" } }), env(kv));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "http://localhost:3211");
  assert.match(preflight.headers.get("Access-Control-Allow-Methods"), /GET/);
  assert.equal(preflight.headers.get("Vary"), "Origin");

  const badPreflight = await handle(new Request("https://worker.example/video", { method: "OPTIONS", headers: { Origin: "https://evil.com" } }), env(kv));
  assert.equal(badPreflight.status, 403);
  assert.equal(badPreflight.headers.get("Access-Control-Allow-Origin"), null);

  const api = fakeFetch(okReply({ madeForKids: false, embeddable: true }));
  const bad = await handle(get("/video?id=dQw4w9WgXcQ", "https://evil.com"), env(kv), { fetchImpl: api.impl, now: NOW });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(api.calls.length, 0);

  const preview = await handle(get("/health", "https://abc123.dadaikseon-homage.pages.dev"), env(kv));
  assert.equal(preview.headers.get("Access-Control-Allow-Origin"), "https://abc123.dadaikseon-homage.pages.dev");

  const noOrigin = await handle(get("/health", null), env(kv));
  assert.equal(noOrigin.status, 200);
  assert.equal(noOrigin.headers.get("Access-Control-Allow-Origin"), null);
});

test("/health는 {ok:true}, 다른 경로는 404, POST는 405", async () => {
  const kv = memoryKv();
  const health = await handle(get("/health"), env(kv));
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  assert.equal((await handle(get("/feed"), env(kv))).status, 404);
  assert.equal((await handle(new Request("https://worker.example/video?id=dQw4w9WgXcQ", { method: "POST", headers: { Origin: SITE } }), env(kv))).status, 405);
});
