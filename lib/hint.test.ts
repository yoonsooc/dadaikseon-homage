import { test } from "node:test";
import assert from "node:assert/strict";
import { contextHint, type HintContext } from "./hint.ts";

const BASE: HintContext = {
  control: true,
  touch: false,
  mode: "walk",
  occupied: false,
  future: true,
  noise: true,
  quiet: false,
  nearNpc: false,
  zoomable: false,
  tvLocked: false,
  blocked: false,
  breakable: null,
};

test("지금 할 수 있는 일 하나: 점령 > 안테나 > NPC > 깨기 > 줌인 > 고장", () => {
  assert.equal(contextHint({ ...BASE, control: false }), null, "연출 중에는 안내 없음");
  assert.equal(contextHint({ ...BASE, occupied: true, breakable: "antenna" })!.id, "occupied");
  assert.equal(contextHint({ ...BASE, breakable: "antenna", nearNpc: true })!.id, "antenna");
  assert.match(contextHint({ ...BASE, breakable: "antenna" })!.text, /신호 끊기/);
  assert.equal(contextHint({ ...BASE, nearNpc: true, breakable: "screen", zoomable: true })!.id, "npc");
  assert.equal(contextHint({ ...BASE, breakable: "screen", zoomable: true })!.id, "break");
  assert.equal(contextHint({ ...BASE, zoomable: true, noise: false })!.text, "화면 앞에 섰습니다 · 줌인");
  assert.equal(contextHint({ ...BASE, blocked: true })!.text, "고장 난 화면입니다");
  assert.equal(contextHint({ ...BASE, noise: false })!.text, "화면 앞에 서면 줌인");
});

test("데스크톱은 키 이름, 터치는 버튼 이름으로 말함", () => {
  const desktop = contextHint({ ...BASE, breakable: "screen" })!;
  assert.equal(desktop.keys, "X 길게");
  const touch = contextHint({ ...BASE, breakable: "screen", touch: true })!;
  assert.equal(touch.keys, null);
  assert.match(touch.text, /깨기를 길게/);
  assert.match(contextHint({ ...BASE, occupied: true, touch: true })!.text, /위로 밀어 이전 시기로/);
  assert.match(contextHint({ ...BASE, future: false, noise: false, touch: true })!.text, /왼쪽을 끌어 걷기/);
});
