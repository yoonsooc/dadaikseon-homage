import assert from "node:assert/strict";
import { test } from "node:test";
import { NOISE_START, QUIET_START } from "./noise.ts";
import {
  PLAYER_FIT_SLACK,
  PLAYER_MIN_PX,
  checkedEmbedAllowed,
  checkedMadeForKids,
  embedAllowed,
  fieldMayShowThumbnail,
  mayShowThumbnail,
  pasteBlock,
  playbackAllowed,
  playerFits,
  readNoticeDismissed,
  renderedScreenSize,
  substituteTile,
  writeNoticeDismissed,
  youtubeCaptureOff,
  youtubeVisible,
  youtubeWatchUrl,
} from "./youtubePolicy.ts";

const calm = { progress: 0.65, shift: "idle", escape: "idle" };

test("캡처 모드는 주소 인자 youtube=off일 때만 켜진다(Phase 17g)", () => {
  assert.equal(youtubeCaptureOff("?youtube=off"), true);
  assert.equal(youtubeCaptureOff("?intro=off&youtube=off"), true);
  assert.equal(youtubeCaptureOff("youtube=OFF"), true);
  assert.equal(youtubeCaptureOff("?youtube=0"), true);
  assert.equal(youtubeCaptureOff("?youtube=false"), true);
  assert.equal(youtubeCaptureOff(""), false);
  assert.equal(youtubeCaptureOff("?intro=off"), false);
  assert.equal(youtubeCaptureOff("?youtube=on"), false);
  assert.equal(youtubeCaptureOff("?youtube"), false);
  assert.equal(youtubeCaptureOff("?ytube=off"), false);
});

test("캡처 모드에서는 효과가 없어도 YouTube를 띄우지 않는다", () => {
  assert.equal(youtubeVisible({ captureOff: false, fresh: true, effects: calm }), true);
  assert.equal(youtubeVisible({ captureOff: true, fresh: true, effects: calm }), false);
  assert.equal(youtubeVisible({ captureOff: true, fresh: true, effects: { ...calm, progress: 0 } }), false);
  // 오래된 목록과 효과 구간은 캡처 모드와 상관없이 막습니다.
  assert.equal(youtubeVisible({ captureOff: false, fresh: false, effects: calm }), false);
  assert.equal(youtubeVisible({ captureOff: false, fresh: true, effects: { ...calm, progress: 1 } }), false);
  assert.equal(youtubeVisible({ captureOff: false, fresh: true, effects: { ...calm, shift: "flash" } }), false);
});

test("효과가 없는 동안만 썸네일을 그대로 보여 준다", () => {
  assert.equal(mayShowThumbnail(calm), true);
  assert.equal(mayShowThumbnail({ ...calm, progress: 0 }), true);
  // 7b 노이즈(깜빡임·색조·복제·버블·깨기)부터는 우리 그림으로 바꿈
  assert.equal(mayShowThumbnail({ ...calm, progress: NOISE_START }), false);
  assert.equal(mayShowThumbnail({ ...calm, progress: NOISE_START - 1e-6 }), true);
  // 7c 꺼짐(어두운 덮개)
  assert.equal(mayShowThumbnail({ ...calm, progress: QUIET_START }), false);
  assert.equal(mayShowThumbnail({ ...calm, progress: 1 }), false);
  // 미래 장면(번쩍임·암전)과 탈출 결말(깨짐·무너짐·더미)
  for (const shift of ["flash", "running", "cinema"]) assert.equal(mayShowThumbnail({ ...calm, shift }), false);
  for (const escape of ["running", "done"]) assert.equal(mayShowThumbnail({ ...calm, escape }), false);
});

test("필드 TV는 탈출 결말이 끝난 뒤에 다시 YouTube를 보여 준다", () => {
  // 효과가 없는 동안은 탑과 같음
  assert.equal(fieldMayShowThumbnail(calm), true);
  assert.equal(fieldMayShowThumbnail({ ...calm, progress: NOISE_START }), false);
  assert.equal(fieldMayShowThumbnail({ ...calm, progress: QUIET_START }), false);
  // 탈출이 도는 동안(번쩍임·암전·무너짐)은 막고, 끝나면 7b·7c 어디서든 보여 줌
  assert.equal(fieldMayShowThumbnail({ ...calm, progress: 0.8, escape: "running" }), false);
  assert.equal(fieldMayShowThumbnail({ ...calm, progress: 0.8, escape: "done" }), true);
  assert.equal(fieldMayShowThumbnail({ ...calm, progress: 1, escape: "done" }), true);
  assert.equal(fieldMayShowThumbnail({ ...calm, progress: 0.8, escape: "done", shift: "flash" }), false);
  // 탑·하늘 화면은 탈출 뒤에도 우리 그림
  assert.equal(mayShowThumbnail({ ...calm, progress: 0.8, escape: "done" }), false);
  const done = { progress: 0.8, shift: "idle", escape: "done" };
  assert.equal(youtubeVisible({ captureOff: false, fresh: true, effects: done, field: true }), true);
  assert.equal(youtubeVisible({ captureOff: false, fresh: true, effects: done }), false);
  // 캡처 모드·오래된 목록은 필드도 막음
  assert.equal(youtubeVisible({ captureOff: true, fresh: true, effects: done, field: true }), false);
  assert.equal(youtubeVisible({ captureOff: false, fresh: false, effects: done, field: true }), false);
});

test("깨기·노이즈가 시작되는 경계는 7b의 시작이다", () => {
  assert.ok(NOISE_START < QUIET_START);
  assert.equal(mayShowThumbnail({ ...calm, progress: 0.5 }, 0.5), false);
});

test("아동용 여부를 조회한 영상만 플레이어를 띄운다(아동용도 띄움, Phase 17c)", () => {
  assert.equal(embedAllowed(false), true);
  assert.equal(embedAllowed(true), true);
  assert.equal(embedAllowed(null), false);
  assert.equal(embedAllowed(undefined), false);
});

test("플레이어는 줌인한 TV에서, 켠 영상이고, 효과가 없고, 크기가 되고, 아동용 여부를 조회했을 때만", () => {
  const ok = { focused: true, streaming: true, thumbnails: true, madeForKids: false, fits: true };
  assert.equal(playbackAllowed(ok), true);
  for (const key of ["focused", "streaming", "thumbnails", "fits"] as const) {
    assert.equal(playbackAllowed({ ...ok, [key]: false }), false, key);
  }
  // 아동용 영상도 재생: 추적·분석·광고가 없고 youtube-nocookie.com
  assert.equal(playbackAllowed({ ...ok, madeForKids: true }), true);
  // 붙여 넣은 주소(아동용 여부를 모름)는 띄우지 않음
  assert.equal(playbackAllowed({ ...ok, madeForKids: null }), false);
});

test("붙여 넣은 영상은 서버가 상태를 조회했고 임베드할 수 있을 때만 재생(Phase 17d)", () => {
  // 아동용 여부가 true·false로 조회됐고 embeddable === true일 때만
  assert.equal(checkedEmbedAllowed({ madeForKids: false, embeddable: true }), true);
  assert.equal(checkedEmbedAllowed({ madeForKids: true, embeddable: true }), true);
  // 임베드 불가, 모름(상한·실패·찾지 못함), 묻지 않음
  for (const status of [
    { madeForKids: false, embeddable: false },
    { madeForKids: true, embeddable: false },
    { madeForKids: false, embeddable: null },
    { madeForKids: null, embeddable: true },
    { madeForKids: null, embeddable: null },
    null,
    undefined,
  ]) {
    assert.equal(checkedEmbedAllowed(status), false, JSON.stringify(status));
    assert.equal(checkedMadeForKids(status), null, JSON.stringify(status));
  }
  assert.equal(checkedMadeForKids({ madeForKids: true, embeddable: true }), true);
  assert.equal(checkedMadeForKids({ madeForKids: false, embeddable: true }), false);
  // 판정은 playbackAllowed 한 곳을 지남: 임베드 불가면 아동용 여부를 알아도 띄우지 않음
  const ok = { focused: true, streaming: true, thumbnails: true, fits: true };
  assert.equal(playbackAllowed({ ...ok, madeForKids: checkedMadeForKids({ madeForKids: false, embeddable: true }) }), true);
  assert.equal(playbackAllowed({ ...ok, madeForKids: checkedMadeForKids({ madeForKids: false, embeddable: false }) }), false);
  assert.equal(playbackAllowed({ ...ok, madeForKids: checkedMadeForKids({ madeForKids: null, embeddable: null }) }), false);
  // 효과·크기 규칙은 붙여 넣은 영상에도 그대로
  assert.equal(playbackAllowed({ ...ok, fits: false, madeForKids: checkedMadeForKids({ madeForKids: true, embeddable: true }) }), false);
});

test("플레이어 최소 크기 200×200과 경계의 여유", () => {
  assert.equal(PLAYER_MIN_PX, 200);
  // 4:3 화면은 높이가 짧은 쪽
  assert.equal(playerFits(300, 199, true), false);
  assert.equal(playerFits(300, 200, true), true);
  // 아직 띄우지 않았으면 여유만큼 더 커야 띄움
  assert.equal(playerFits(300, 200, false), false);
  assert.equal(playerFits(300, 200 + PLAYER_FIT_SLACK, false), true);
  assert.equal(playerFits(199, 400, true), false);
});

test("기기 화소 폭에서 CSS 크기를 구한다", () => {
  assert.deepEqual(renderedScreenSize(1280, 2), { width: 640, height: 480 });
  assert.deepEqual(renderedScreenSize(400, 1), { width: 400, height: 300 });
});

test("대신 띄울 그림은 TV마다 고정이고 목록 안에 있다", () => {
  const tiles = ["a:0", "b:0", "c:1"];
  assert.equal(substituteTile("tw-1", []), undefined);
  for (const id of ["tw-1", "tw-2", "sky-3", "crt-04"]) {
    const tile = substituteTile(id, tiles);
    assert.ok(tile && tiles.includes(tile));
    assert.equal(substituteTile(id, tiles), tile);
  }
  const used = new Set(Array.from({ length: 40 }, (_, i) => substituteTile(`tw-${i}`, tiles)));
  assert.equal(used.size, tiles.length);
});

test("YouTube로 돌아가는 링크", () => {
  assert.equal(youtubeWatchUrl("aqz-KE-bpKQ"), "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
});

test("고지 닫힘 기억은 저장소가 막혀도 예외가 없다", () => {
  const memory = new Map<string, string>();
  const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };
  assert.equal(readNoticeDismissed(() => storage), false);
  assert.equal(writeNoticeDismissed(() => storage), true);
  assert.equal(readNoticeDismissed(() => storage), true);
  const blocked = () => {
    throw new Error("SecurityError");
  };
  assert.equal(readNoticeDismissed(blocked), false);
  assert.equal(writeNoticeDismissed(blocked), false);
  assert.equal(writeNoticeDismissed(() => null), false);
});

test("영상 주소로 바꾸기를 막는 까닭: 화면에 YouTube를 띄울 수 없을 때만", () => {
  const base = { captureOff: false, fresh: true };
  assert.equal(pasteBlock({ ...base, effects: calm }), null);
  assert.equal(pasteBlock({ ...base, effects: calm, field: true }), null);
  assert.equal(pasteBlock({ ...base, effects: { ...calm, progress: NOISE_START } }), "effects");
  assert.equal(pasteBlock({ ...base, effects: { ...calm, progress: NOISE_START }, field: true }), "effects");
  // 탈출이 끝나면 필드 TV만 다시 됨
  const done = { progress: 0.8, shift: "idle", escape: "done" };
  assert.equal(pasteBlock({ ...base, effects: done, field: true }), null);
  assert.equal(pasteBlock({ ...base, effects: done }), "effects");
  assert.equal(pasteBlock({ captureOff: true, fresh: true, effects: calm }), "capture");
  assert.equal(pasteBlock({ captureOff: false, fresh: false, effects: calm }), "stale");
  // youtubeVisible과 늘 맞음(막는 까닭이 없으면 보임)
  for (const progress of [0.5, 0.69, 0.7, 0.8, 0.95]) {
    for (const escape of ["idle", "running", "done"]) {
      for (const field of [false, true]) {
        const input = { ...base, effects: { progress, shift: "idle", escape }, field };
        assert.equal(pasteBlock(input) === null, youtubeVisible(input));
      }
    }
  }
});
