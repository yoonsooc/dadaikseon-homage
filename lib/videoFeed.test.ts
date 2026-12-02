import assert from "node:assert/strict";
import { test } from "node:test";
import { FEED_VERSION, feedAgeDays, feedCaption, feedDate, madeForKidsIndex, parseFeed, tidyTitle } from "./videoFeed.ts";

const feed = (overrides: Record<string, unknown> = {}) => ({
  version: FEED_VERSION,
  source: "server:query",
  label: "검색어 'AI generated'의 결과",
  fetchedAt: "2026-11-27T21:30:00Z",
  videos: [
    { videoId: "aaaaaaaaaaa", title: "A", madeForKids: false },
    { videoId: "bbbbbbbbbbb", title: "B", madeForKids: true },
    { videoId: "ccccccccccc", title: " ", madeForKids: null },
    { videoId: "aaaaaaaaaaa", title: "A again", madeForKids: false },
    { videoId: "bad", title: "short id" },
    { videoId: "ddddddddddd", title: "D" },
  ],
  fixed: [{ videoId: "eeeeeeeeeee", title: "E", madeForKids: false }],
  ...overrides,
});

test("계약에 맞는 JSON을 읽고 중복·형식 오류를 빼며 아동용은 남긴다(Phase 17c, 차례는 그대로)", () => {
  const parsed = parseFeed(feed(), 10);
  assert.ok(parsed);
  assert.deepEqual(
    parsed.videos.map((video) => [video.videoId, video.title, video.madeForKids]),
    [
      ["aaaaaaaaaaa", "A", false],
      ["bbbbbbbbbbb", "B", true],
      ["ccccccccccc", "ccccccccccc", null],
      ["ddddddddddd", "D", null],
    ],
  );
  assert.equal(parsed.fixed.length, 1);
  assert.equal(parseFeed(feed(), 1)?.videos.length, 1);
});

test("판 번호·출처 이름이 틀리면 읽지 않는다", () => {
  for (const payload of [null, "x", {}, feed({ version: 2 }), feed({ label: "" }), feed({ source: 3 })]) {
    assert.equal(parseFeed(payload, 10), null);
  }
  assert.equal(parseFeed(feed({ fetchedAt: "not a date" }), 10)?.fetchedAt, null);
  assert.deepEqual(parseFeed(feed({ videos: "none", fixed: undefined }), 10)?.videos, []);
});

test("받은 날짜는 한국 시각으로 적는다", () => {
  assert.equal(feedDate("2026-11-27T21:30:00Z"), "2026-11-28");
  assert.equal(feedDate("2026-11-28T03:00:00Z"), "2026-11-28");
  assert.equal(feedDate(null), null);
  assert.equal(feedCaption({ label: "YouTube 인기 급상승", fetchedAt: "2026-11-28T03:00:00Z" }), "YouTube 인기 급상승 · 2026-11-28 기준");
  assert.equal(feedCaption({ label: "고정 목록", fetchedAt: null }), "고정 목록");
});

test("받은 지 며칠 지났는지(30일 규칙)", () => {
  const at = "2026-11-01T00:00:00Z";
  assert.equal(feedAgeDays(at, Date.parse("2026-11-01T12:00:00Z")), 0);
  assert.equal(feedAgeDays(at, Date.parse("2026-12-01T00:00:00Z")), 30);
  assert.equal(feedAgeDays(null, Date.now()), null);
});

test("아동용 여부 찾기는 목록과 고정 영상을 함께 본다", () => {
  const parsed = parseFeed(feed(), 10);
  assert.ok(parsed);
  const index = madeForKidsIndex(parsed);
  assert.equal(index.get("aaaaaaaaaaa"), false);
  assert.equal(index.get("eeeeeeeeeee"), false);
  assert.equal(index.get("ccccccccccc"), null);
  assert.equal(index.get("bbbbbbbbbbb"), true);
  assert.equal(index.has("zzzzzzzzzzz"), false);
});

test("짧은 이름(shortLabel)은 HUD에서만 쓰고, 계약을 읽을 때 남긴다(Phase 17b)", () => {
  const feed = { label: "검색어 'A' · 'B'의 결과", shortLabel: "검색어 2개의 결과", fetchedAt: "2026-11-28T03:00:00Z" };
  assert.equal(feedCaption(feed), "검색어 'A' · 'B'의 결과 · 2026-11-28 기준");
  assert.equal(feedCaption(feed, true), "검색어 2개의 결과 · 2026-11-28 기준");
  assert.equal(feedCaption({ label: "고정 목록", fetchedAt: null }, true), "고정 목록");
  const parsed = parseFeed({ version: FEED_VERSION, source: "youtube:search:KR", ...feed, videos: [], fixed: [] }, 50);
  assert.equal(parsed?.shortLabel, "검색어 2개의 결과");
  const plain = parseFeed({ version: FEED_VERSION, source: "fallback", label: "x", shortLabel: "  ", fetchedAt: null, videos: [], fixed: [] }, 50);
  assert.equal(plain && "shortLabel" in plain, false);
});

test("tidyTitle: titleFixes 구절만 바꾸고(단어를 잇는 '·' → 쉼표) 다른 제목은 그대로, 빈 제목은 영상 ID", () => {
  assert.equal(tidyTitle(" AI로 제작하기｜대본·영상·자막·음성까지 ", "abcdefghijk"), "AI로 제작하기｜대본, 영상, 자막, 음성까지");
  assert.equal(tidyTitle("편집·자막까지", "abcdefghijk"), "편집·자막까지");
  assert.equal(tidyTitle("  ", "abcdefghijk"), "abcdefghijk");
  assert.equal(tidyTitle(undefined, "abcdefghijk"), "abcdefghijk");
});
