import assert from "node:assert/strict";
import { test } from "node:test";
import { FALLBACK_TRENDS } from "../config/trends.ts";
import { parseMadeForKids, parseMostPopular } from "./trendList.ts";

const video = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  snippet: { title: `title ${id}` },
  status: { embeddable: true, privacyStatus: "public", madeForKids: false },
  contentDetails: { contentRating: {} },
  ...overrides,
});

test("임베드할 수 있는 공개 영상만 순서대로 고른다", () => {
  const payload = {
    items: [
      video("aaaaaaaaaaa"),
      video("bbbbbbbbbbb", { status: { embeddable: false, privacyStatus: "public" } }),
      video("ccccccccccc", { status: { embeddable: true, privacyStatus: "unlisted" } }),
      video("ddddddddddd", { contentDetails: { contentRating: { ytRating: "ytAgeRestricted" } } }),
      video("aaaaaaaaaaa"), // 중복
      video("too-short"),
      { id: { videoId: "eeeeeeeeeee" } }, // search 응답 모양은 받지 않습니다
      video("fffffffffff", { snippet: {} }),
    ],
  };
  assert.deepEqual(parseMostPopular(payload, 10), [
    { videoId: "aaaaaaaaaaa", title: "title aaaaaaaaaaa", madeForKids: false },
    { videoId: "fffffffffff", title: "fffffffffff", madeForKids: false },
  ]);
});

test("limit개까지만 돌려준다", () => {
  const items = Array.from({ length: 8 }, (_, index) => video(`video-${index}`.padEnd(11, "x")));
  assert.equal(parseMostPopular({ items }, 3).length, 3);
});

test("모양이 다른 응답은 빈 목록이다", () => {
  for (const payload of [null, undefined, "error", {}, { items: "none" }, { error: { code: 403 } }]) {
    assert.deepEqual(parseMostPopular(payload, 5), []);
  }
});

test("고정 목록의 ID는 형식이 맞고 겹치지 않는다", () => {
  assert.ok(FALLBACK_TRENDS.length >= 4);
  for (const { videoId, title } of FALLBACK_TRENDS) {
    assert.match(videoId, /^[\w-]{11}$/);
    assert.ok(title.length > 0);
  }
  assert.equal(new Set(FALLBACK_TRENDS.map((item) => item.videoId)).size, FALLBACK_TRENDS.length);
});

test("아동용 영상도 남기고(Phase 17c) 그 값을 적으며, 아동용 여부가 없으면 null로 적는다", () => {
  const payload = {
    items: [
      video("aaaaaaaaaaa", { status: { embeddable: true, privacyStatus: "public", madeForKids: true } }),
      video("bbbbbbbbbbb", { status: { embeddable: true, privacyStatus: "public" } }),
      video("ccccccccccc"),
    ],
  };
  assert.deepEqual(
    parseMostPopular(payload, 10).map((item) => [item.videoId, item.madeForKids]),
    [
      ["aaaaaaaaaaa", true],
      ["bbbbbbbbbbb", null],
      ["ccccccccccc", false],
    ],
  );
});

test("고정 영상의 아동용 여부를 읽는다", () => {
  const map = parseMadeForKids({
    items: [
      { id: "aaaaaaaaaaa", status: { madeForKids: false } },
      { id: "bbbbbbbbbbb", status: { madeForKids: true } },
      { id: "ccccccccccc", status: {} },
      { id: "bad", status: { madeForKids: false } },
    ],
  });
  assert.deepEqual([...map.entries()], [
    ["aaaaaaaaaaa", false],
    ["bbbbbbbbbbb", true],
  ]);
  assert.equal(parseMadeForKids(null).size, 0);
});

test("고정 목록은 아동용 여부를 모른다고 적어 둔다(빌드 때 조회로 채움)", () => {
  for (const item of FALLBACK_TRENDS) assert.equal(item.madeForKids, null);
});
