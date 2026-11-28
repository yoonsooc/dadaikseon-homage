import assert from "node:assert/strict";
import { test } from "node:test";
import { FEATURES, VIDEO_CHECK_URL } from "../config/features.ts";
import { UNKNOWN_STATUS, fetchVideoStatus, normalizeCheckUrl, parseVideoCheck, videoCheckRequestUrl } from "./videoCheck.ts";
import { checkedEmbedAllowed } from "./youtubePolicy.ts";

test("설정 주소: https와 로컬 http만, 끝의 /는 뗌, 비면 끔", () => {
  assert.equal(normalizeCheckUrl("https://dadaikseon-video-check.example.workers.dev/"), "https://dadaikseon-video-check.example.workers.dev");
  assert.equal(normalizeCheckUrl("  https://check.example.com/api// "), "https://check.example.com/api");
  assert.equal(normalizeCheckUrl("http://localhost:8787"), "http://localhost:8787");
  assert.equal(normalizeCheckUrl("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
  for (const bad of [undefined, null, "", "   ", "not a url", "http://check.example.com", "ftp://x.example", "https://x.example/?a=1", "https://x.example/#h", "https://u:p@x.example"]) {
    assert.equal(normalizeCheckUrl(bad), null, String(bad));
  }
});

test("테스트 환경(설정 없음)에서는 Feed URL이 꺼져 있다: 설정이 없을 때의 동작은 Phase 17c와 같음", () => {
  assert.equal(process.env.NEXT_PUBLIC_VIDEO_CHECK_URL ?? "", "");
  assert.equal(VIDEO_CHECK_URL, null);
  assert.equal(FEATURES.pasteUrl, false);
});

test("묻는 주소는 <base>/video?id=<id>", () => {
  assert.equal(videoCheckRequestUrl("https://c.example", "dQw4w9WgXcQ"), "https://c.example/video?id=dQw4w9WgXcQ");
  assert.equal(videoCheckRequestUrl("https://c.example", "a&b=c"), "https://c.example/video?id=a%26b%3Dc");
});

test("응답 읽기: 그 영상의 답이고 boolean일 때만 값, 아니면 모름", () => {
  assert.deepEqual(parseVideoCheck({ videoId: "dQw4w9WgXcQ", madeForKids: true, embeddable: true, privacyStatus: "public" }, "dQw4w9WgXcQ"), {
    madeForKids: true,
    embeddable: true,
  });
  assert.deepEqual(parseVideoCheck({ videoId: "dQw4w9WgXcQ", madeForKids: null, embeddable: null, limited: true }, "dQw4w9WgXcQ"), UNKNOWN_STATUS);
  assert.deepEqual(parseVideoCheck({ videoId: "other000000", madeForKids: false, embeddable: true }, "dQw4w9WgXcQ"), UNKNOWN_STATUS);
  assert.deepEqual(parseVideoCheck({ videoId: "dQw4w9WgXcQ", madeForKids: "false", embeddable: 1 }, "dQw4w9WgXcQ"), UNKNOWN_STATUS);
  for (const body of [null, undefined, "x", 3, []]) assert.deepEqual(parseVideoCheck(body, "dQw4w9WgXcQ"), UNKNOWN_STATUS);
});

function reply(body: unknown, status = 200): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
}

test("브라우저 쪽 묻기: 성공·상한·실패·시간 초과와 재생 판정", async () => {
  let seen: { url: string; init?: RequestInit } | undefined;
  const ok: typeof fetch = (async (url: string, init?: RequestInit) => {
    seen = { url: String(url), init };
    return new Response(JSON.stringify({ videoId: "dQw4w9WgXcQ", madeForKids: false, embeddable: true }), { status: 200 });
  }) as typeof fetch;
  const status = await fetchVideoStatus("https://c.example", "dQw4w9WgXcQ", ok);
  assert.equal(checkedEmbedAllowed(status), true);
  assert.equal(seen?.url, "https://c.example/video?id=dQw4w9WgXcQ");
  assert.equal(seen?.init?.credentials, "omit");
  assert.equal(seen?.init?.referrerPolicy, "no-referrer");

  const limited = await fetchVideoStatus("https://c.example", "dQw4w9WgXcQ", reply({ videoId: "dQw4w9WgXcQ", madeForKids: null, embeddable: null, limited: true }));
  assert.equal(checkedEmbedAllowed(limited), false);
  const notEmbeddable = await fetchVideoStatus("https://c.example", "dQw4w9WgXcQ", reply({ videoId: "dQw4w9WgXcQ", madeForKids: false, embeddable: false }));
  assert.equal(checkedEmbedAllowed(notEmbeddable), false);
  assert.deepEqual(await fetchVideoStatus("https://c.example", "dQw4w9WgXcQ", reply({ error: "upstream" }, 502)), UNKNOWN_STATUS);
  assert.deepEqual(await fetchVideoStatus("https://c.example", "dQw4w9WgXcQ", (async () => Promise.reject(new TypeError("cors"))) as typeof fetch), UNKNOWN_STATUS);
  const hang: typeof fetch = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
  assert.deepEqual(await fetchVideoStatus("https://c.example", "dQw4w9WgXcQ", hang, 20), UNKNOWN_STATUS);
});
