import assert from "node:assert/strict";
import { test } from "node:test";
import { activateScreen, assignVideo, canFocus, powerOff, powerOn, resetScreen, type ScreenBook } from "./screenActions.ts";
import { isBroken, sameScreen, type ScreenState } from "./screens.ts";

const NOW = 1_000;
const VIDEO = "dQw4w9WgXcQ";

/** TV 한 대(id "tv")만 있는 상태 */
function book(screen: ScreenState, extra: Partial<ScreenBook> = {}): ScreenBook {
  return { screens: { tv: screen }, defaults: { tv: screen }, wake: {}, streamSince: {}, ...extra };
}
const apply = (state: ScreenBook, patch: Partial<ScreenBook> | null): ScreenBook => ({ ...state, ...patch });

test("깨진 화면은 어떤 조작도 받지 않는다: 줌인, 영상 지정, 처음 화면으로, 전원 끄기·켜기", () => {
  const broken = book({ kind: "broken", pattern: 2 });
  assert.equal(isBroken(broken.screens.tv), true);
  assert.equal(canFocus(broken, "tv"), false);
  assert.equal(assignVideo(broken, "tv", VIDEO, NOW), null);
  assert.equal(resetScreen(broken, "tv"), null);
  assert.equal(powerOff(broken, "tv"), null);
  assert.equal(powerOn(broken, "tv", NOW), null);
  assert.equal(activateScreen(broken, "tv", NOW), null);
  // 처음 화면이 깨진 화면이 아니었더라도(있을 수 없는 조합이지만) 지금 깨져 있으면 되돌리지 않습니다.
  assert.equal(resetScreen({ ...broken, defaults: { tv: { kind: "static" } } }, "tv"), null);
  // 꺼진 TV의 "켰을 때 화면"이 깨진 화면이면 켜지지 않습니다.
  assert.equal(powerOn(book({ kind: "off" }, { wake: { tv: { kind: "broken", pattern: 0 } } }), "tv", NOW), null);
});

test("지지직 화면은 동작하는 TV다: 줌인, 전원 끄기 → 켜기, 영상 지정 → 처음 화면으로", () => {
  const start = book({ kind: "static" });
  assert.equal(isBroken(start.screens.tv), false);
  assert.equal(canFocus(start, "tv"), true);
  // 줌인해 도착해도 스트리밍은 시작하지 않습니다(영상이 아님).
  assert.equal(activateScreen(start, "tv", NOW), null);

  const off = apply(start, powerOff(start, "tv"));
  assert.deepEqual(off.screens.tv, { kind: "off" });
  assert.deepEqual(off.wake.tv, { kind: "static" });
  const on = apply(off, powerOn(off, "tv", NOW));
  assert.deepEqual(on.screens.tv, { kind: "static" });
  assert.deepEqual(on.streamSince, {});

  const playing = apply(on, assignVideo(on, "tv", VIDEO, NOW));
  assert.deepEqual(playing.screens.tv, { kind: "youtube", videoId: VIDEO });
  assert.deepEqual(playing.streamSince, { tv: NOW });
  const back = apply(playing, resetScreen(playing, "tv"));
  assert.deepEqual(back.screens.tv, { kind: "static" });
  assert.deepEqual(back.streamSince, {});
});

test("꺼져 있던 TV는 배정해 둔 화면으로 켜지고, 이미 꺼진 TV를 끄거나 켜진 TV를 켜는 것은 아무 일도 아니다", () => {
  const off = book({ kind: "off" }, { wake: { tv: { kind: "gradient", gradientId: "blobs" } } });
  assert.equal(canFocus(off, "tv"), true);
  assert.equal(powerOff(off, "tv"), null);
  const on = apply(off, powerOn(off, "tv", NOW));
  assert.deepEqual(on.screens.tv, { kind: "gradient", gradientId: "blobs" });
  assert.equal(powerOn(on, "tv", NOW), null);
  // 켰을 때 띄울 화면이 없으면 켜지지 않습니다.
  assert.equal(powerOn(book({ kind: "off" }), "tv", NOW), null);
});

test("영상 화면: 도착하면 스트리밍을 시작하고, 끄면 멈추며, 다시 켜면 이어서 스트리밍한다", () => {
  const poster = book({ kind: "youtube", videoId: VIDEO });
  const playing = apply(poster, activateScreen(poster, "tv", NOW));
  assert.deepEqual(playing.streamSince, { tv: NOW });
  // 이미 스트리밍 중이면 시작 시각을 유지합니다.
  assert.equal(activateScreen(playing, "tv", NOW + 500)?.streamSince, playing.streamSince);
  const off = apply(playing, powerOff(playing, "tv"));
  assert.deepEqual(off.streamSince, {});
  const on = apply(off, powerOn(off, "tv", NOW + 900));
  assert.deepEqual(on.streamSince, { tv: NOW + 900 });
});

test("화면 비교: 지지직끼리는 같고, 깨진 화면은 무늬까지 같아야 같다", () => {
  assert.equal(sameScreen({ kind: "static" }, { kind: "static" }), true);
  assert.equal(sameScreen({ kind: "static" }, { kind: "off" }), false);
  assert.equal(sameScreen({ kind: "broken", pattern: 1 }, { kind: "broken", pattern: 1 }), true);
  assert.equal(sameScreen({ kind: "broken", pattern: 1 }, { kind: "broken", pattern: 2 }), false);
});
