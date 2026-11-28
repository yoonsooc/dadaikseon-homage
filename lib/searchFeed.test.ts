import assert from "node:assert/strict";
import { test } from "node:test";
import { TRENDS, type TrendVideo } from "../config/trends.ts";
import {
  batches,
  mayUseCache,
  mergeQueryResults,
  parseSearchIds,
  playableVideos,
  readSearchCache,
  SEARCH_CACHE_VERSION,
  searchCacheEntry,
  searchLabel,
  searchQueries,
  searchShortLabel,
} from "./searchFeed.ts";
import { FEED_VERSION, feedCaption, type VideoFeed } from "./videoFeed.ts";

const id = (n: number) => `vid${String(n).padStart(8, "0")}`;
const v = (n: number, madeForKids: boolean | null = false): TrendVideo => ({ videoId: id(n), title: `t${n}`, madeForKids });
const hit = (videoId: string) => ({ id: { kind: "youtube#video", videoId }, snippet: { title: "&quot;escaped&quot;" } });
const status = (videoId: string, overrides: Record<string, unknown> = {}) => ({
  id: videoId,
  snippet: { title: `title ${videoId}` },
  status: { embeddable: true, privacyStatus: "public", madeForKids: false, ...overrides },
});

test("검색 결과의 ID를 받은 차례대로 읽고, 영상이 아닌 것·틀린 ID·중복은 뺀다", () => {
  const payload = {
    items: [hit(id(3)), { id: { kind: "youtube#channel", channelId: "x" } }, hit(id(1)), hit("short"), hit(id(3)), { id: { videoId: id(2) } }, null],
  };
  assert.deepEqual(parseSearchIds(payload), [id(3), id(1), id(2)]);
  assert.deepEqual(parseSearchIds({}), []);
  assert.deepEqual(parseSearchIds(null), []);
});

test("videos.list는 50개씩 차례대로 나눈다", () => {
  const ids = Array.from({ length: 120 }, (_, n) => id(n));
  const parts = batches(ids);
  assert.deepEqual(parts.map((part) => part.length), [50, 50, 20]);
  assert.deepEqual(parts.flat(), ids);
  assert.deepEqual(batches([]), []);
});

test("임베드 불가·비공개·videos.list에 없는 영상은 빼고 아동용은 남기며(Phase 17c) 검색 차례를 지킨다", () => {
  const ids = [id(5), id(1), id(2), id(3), id(4), id(6), id(7)];
  const payloads = [
    { items: [status(id(1)), status(id(2), { madeForKids: true }), status(id(3), { embeddable: false })] },
    { items: [status(id(4), { privacyStatus: "unlisted" }), status(id(5)), status(id(6), { madeForKids: undefined })] },
  ];
  assert.deepEqual(playableVideos(ids, payloads), [
    { videoId: id(5), title: `title ${id(5)}`, madeForKids: false },
    { videoId: id(1), title: `title ${id(1)}`, madeForKids: false },
    { videoId: id(2), title: `title ${id(2)}`, madeForKids: true },
    // 아동용 여부를 모르면 남기되 null(플레이어를 띄우지 않음)
    { videoId: id(6), title: `title ${id(6)}`, madeForKids: null },
  ]);
  assert.deepEqual(playableVideos(ids, [null, { items: "x" }]), []);
});

test("검색어 차례대로 이어 붙이고, 앞 검색어에서 쓴 영상은 뒤에서 건너뛴다(처음 나온 자리를 남김)", () => {
  const first = [v(1), v(2), v(3)];
  const second = [v(2), v(4), v(1), v(5)];
  const third = [v(6), v(3), v(7)];
  assert.deepEqual(
    mergeQueryResults([first, second, third], 30).map((video) => video.videoId),
    [id(1), id(2), id(3), id(4), id(5), id(6), id(7)],
  );
  // 한 검색어 안의 차례는 바꾸지 않습니다.
  assert.deepEqual(mergeQueryResults([[v(9), v(8), v(7)]], 10).map((video) => video.videoId), [id(9), id(8), id(7)]);
});

test("검색어마다 같은 몫까지만 써서 첫 검색어가 탑을 다 채우지 않는다", () => {
  const lists = [0, 100, 200].map((base) => Array.from({ length: 50 }, (_, n) => v(base + n)));
  const merged = mergeQueryResults(lists, 50);
  assert.equal(merged.length, 48); // 50 ÷ 3 = 16편씩
  assert.deepEqual(merged.slice(0, 16), lists[0].slice(0, 16));
  assert.deepEqual(merged.slice(16, 32), lists[1].slice(0, 16));
  assert.deepEqual(merged.slice(32), lists[2].slice(0, 16));
  // 중복을 건너뛰면 그 검색어의 다음 영상으로 몫을 채웁니다.
  const dup = mergeQueryResults([[v(1), v(2)], [v(1), v(3), v(4)]], 4);
  assert.deepEqual(dup.map((video) => video.videoId), [id(1), id(2), id(3), id(4)]);
  assert.deepEqual(mergeQueryResults([], 50), []);
  assert.deepEqual(mergeQueryResults([[v(1)]], 0), []);
});

test("표시 이름은 검색어를 그대로 적고, HUD용은 짧다", () => {
  const queries = TRENDS.search.queries;
  assert.equal(searchLabel(queries), "검색어 'AI generated video' · 'AI 영상' · '쇼츠 자동 생성'의 결과");
  assert.equal(searchShortLabel(queries), "검색어 3개의 결과");
  assert.equal(searchShortLabel(["하나"]), "검색어 '하나'의 결과");
  for (const label of [searchLabel(queries), searchShortLabel(queries)]) {
    assert.doesNotMatch(label, /slop|진보|보수|좌파|우파/i);
  }
  // HUD 한 줄(날짜 포함)은 휴대폰에서도 한 줄에 들어가는 길이
  const caption = feedCaption({ label: searchLabel(queries), shortLabel: searchShortLabel(queries), fetchedAt: "2026-11-28T03:00:00Z" }, true);
  assert.equal(caption, "검색어 3개의 결과 · 2026-11-28 기준");
  assert.ok(caption.length <= 30);
});

test("CI에서는 캐시를 쓰지 않는다", () => {
  assert.equal(mayUseCache({}), true);
  assert.equal(mayUseCache({ CI: "" }), true);
  assert.equal(mayUseCache({ CI: "false" }), true);
  assert.equal(mayUseCache({ CI: "true" }), false);
  assert.equal(mayUseCache({ CI: "1" }), false);
});

const queries = ["a", "b"];
const feed = (fetchedAt: string | null, source = "youtube:search:KR"): VideoFeed => ({
  version: FEED_VERSION,
  source,
  label: searchLabel(queries),
  shortLabel: searchShortLabel(queries),
  fetchedAt,
  videos: [v(1), v(2)],
  fixed: [v(9)],
});

test("캐시는 12시간 안, 같은 검색어, 검색으로 받은 목록일 때만 쓰고 받은 시각을 그대로 둔다", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  const opts = { queries, now, maxAgeMs: TRENDS.cache.maxAgeMs, limit: 50 };
  const fresh = searchCacheEntry(feed("2026-11-28T01:00:00Z"), queries);
  const read = readSearchCache(JSON.parse(JSON.stringify(fresh)), opts);
  assert.ok(read);
  assert.equal(read.fetchedAt, "2026-11-28T01:00:00Z");
  assert.equal(read.shortLabel, "검색어 2개의 결과");
  assert.deepEqual(read.videos, [v(1), v(2)]);

  assert.equal(TRENDS.cache.maxAgeMs, 12 * 3600 * 1000);
  assert.equal(readSearchCache(searchCacheEntry(feed("2026-11-27T23:59:59Z"), queries), opts), null); // 12시간 넘음
  assert.equal(readSearchCache(searchCacheEntry(feed("2026-11-28T13:00:00Z"), queries), opts), null); // 앞날
  assert.equal(readSearchCache(searchCacheEntry(feed(null), queries), opts), null);
  assert.equal(readSearchCache(searchCacheEntry(feed("2026-11-28T01:00:00Z", "fallback"), queries), opts), null);
  assert.equal(readSearchCache(searchCacheEntry(feed("2026-11-28T01:00:00Z"), ["a"]), opts), null); // 검색어가 바뀜
  assert.equal(readSearchCache({ ...fresh, version: SEARCH_CACHE_VERSION + 1 }, opts), null);
  assert.equal(readSearchCache(null, opts), null);
  assert.equal(readSearchCache("x", opts), null);
});

test("캐시에 쓰는 내용은 판 번호·검색어·목록뿐이다(키 칸 없음)", () => {
  const entry = searchCacheEntry(feed("2026-11-28T01:00:00Z"), queries);
  assert.deepEqual(Object.keys(entry).sort(), ["feed", "queries", "version"]);
  assert.deepEqual(Object.keys(entry.feed).sort(), ["fetchedAt", "fixed", "label", "shortLabel", "source", "version", "videos"]);
});

test("검색어: VIDEO_QUERIES가 있으면 그것, 없거나 비면 기본값", () => {
  const base = TRENDS.search.queries;
  assert.deepEqual(searchQueries({}, base), [...base]);
  assert.deepEqual(searchQueries({ VIDEO_QUERIES: "   " }, base), [...base]);
  assert.deepEqual(searchQueries({ VIDEO_QUERIES: " | |" }, base), [...base]);
  assert.deepEqual(searchQueries({ VIDEO_QUERIES: "딥페이크 | AI 뉴스|딥페이크\n쇼츠 " }, base), ["딥페이크", "AI 뉴스", "쇼츠"]);
  assert.deepEqual(searchQueries({ VIDEO_QUERIES: "a|b|c|d|e|f|g" }, base, { max: 5 }), ["a", "b", "c", "d", "e"], "개수 상한(할당량)");
  assert.equal(searchQueries({ VIDEO_QUERIES: "x".repeat(200) }, base, { maxLength: 80 })[0].length, 80, "글자 수 상한");
});
