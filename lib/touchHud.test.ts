import assert from "node:assert/strict";
import { test } from "node:test";
import { FEATURES } from "../config/features.ts";
import { TOUCH_HUD } from "../config/world.ts";
import { coverage, hintVisible, hudPlacement, touchControlsOpacity } from "./touchHud.ts";

test("Feed URL은 기능을 끄면 어느 기기에서도 없고, 지금은 꺼져 있다", () => {
  assert.equal(FEATURES.pasteUrl, false);
  for (const touch of [false, true]) assert.equal(hudPlacement({ touch, pasteUrl: false }).feedUrl, "hidden");
  // 메뉴가 없어진 뒤(Phase 17c)에는 켜면 두 기기 모두 화면 띠
  for (const touch of [false, true]) assert.equal(hudPlacement({ touch, pasteUrl: true }).feedUrl, "bar");
});

test("메뉴 버튼이 없다: 어느 항목도 메뉴 자리에 가지 않는다(Phase 17c)", () => {
  for (const touch of [false, true])
    for (const pasteUrl of [false, true]) {
      const place = hudPlacement({ touch, pasteUrl });
      for (const slot of [place.status, place.keys, place.legal, place.feedUrl, place.tvList, place.help]) assert.ok(["bar", "keyboard", "hidden"].includes(slot), slot);
    }
});

test("상태 정보와 TV 목록은 키로만 열고, 약관·개인정보 링크는 두 기기 모두 화면에 늘 보인다(Phase 17c)", () => {
  const desk = hudPlacement({ touch: false, pasteUrl: false });
  assert.deepEqual([desk.wordmark, desk.tagline, desk.status, desk.keys, desk.legal, desk.tvList, desk.help, desk.rail], ["full", true, "keyboard", "bar", "bar", "keyboard", "hidden", "full"]);
  const touch = hudPlacement({ touch: true, pasteUrl: false });
  assert.deepEqual([touch.wordmark, touch.tagline, touch.status, touch.legal, touch.tvList, touch.help, touch.rail], ["mark", false, "keyboard", "bar", "keyboard", "bar", "thin"]);
  assert.notEqual(touch.keys, "bar");
});

test("YouTube 로고는 어느 기기에서도 화면 띠에 있다(정책)", () => {
  for (const touch of [false, true]) for (const pasteUrl of [false, true]) assert.equal(hudPlacement({ touch, pasteUrl }).youtubeMark, "bar");
});

test("터치 조작은 만지지 않은 채 idleMs가 지나면 흐려지고, 누르고 있으면 흐려지지 않는다", () => {
  assert.equal(touchControlsOpacity(0, false, TOUCH_HUD), TOUCH_HUD.restOpacity);
  assert.equal(touchControlsOpacity(TOUCH_HUD.idleMs - 1, false, TOUCH_HUD), TOUCH_HUD.restOpacity);
  assert.equal(touchControlsOpacity(TOUCH_HUD.idleMs, false, TOUCH_HUD), TOUCH_HUD.idleOpacity);
  assert.equal(touchControlsOpacity(60_000, true, TOUCH_HUD), TOUCH_HUD.restOpacity);
  // 반투명이되 흐려진 뒤에도 자리는 보인다
  assert.ok(TOUCH_HUD.restOpacity < 1 && TOUCH_HUD.idleOpacity >= 0.2 && TOUCH_HUD.idleOpacity < TOUCH_HUD.restOpacity);
  assert.ok(TOUCH_HUD.idleMs >= 2000 && TOUCH_HUD.idleMs <= 6000);
});

test("한 줄 안내는 터치 기기에서만 몇 초 뒤 숨는다", () => {
  assert.equal(hintVisible(0, true, TOUCH_HUD.hintMs), true);
  assert.equal(hintVisible(TOUCH_HUD.hintMs, true, TOUCH_HUD.hintMs), false);
  assert.equal(hintVisible(60_000, false, TOUCH_HUD.hintMs), true);
  assert.ok(TOUCH_HUD.hintMs >= 2500 && TOUCH_HUD.hintMs <= 8000);
});

test("덮는 몫: 겹친 곳은 한 번만, 화면 밖은 빼고 센다", () => {
  assert.equal(coverage([], 100, 100), 0);
  assert.equal(coverage([{ left: 0, top: 0, right: 50, bottom: 100 }], 100, 100), 0.5);
  const overlap = coverage(
    [
      { left: 0, top: 0, right: 50, bottom: 50 },
      { left: 25, top: 25, right: 75, bottom: 75 },
    ],
    100,
    100,
  );
  assert.ok(Math.abs(overlap - (2500 + 2500 - 625) / 10000) < 1e-9);
  assert.equal(coverage([{ left: -50, top: -50, right: 150, bottom: 150 }], 100, 100), 1);
});
