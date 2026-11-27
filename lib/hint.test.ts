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
  assert.match(touch.text, /깨기 버튼을 꾹/);
  assert.equal(desktop.text, "화면 깨기", "키 칩이 '길게'를 말하므로 글은 되풀이하지 않음");
  assert.match(contextHint({ ...BASE, breakable: "antenna", touch: true })!.text, /끊기 버튼을 꾹/);
  assert.match(contextHint({ ...BASE, occupied: true, touch: true })!.text, /위로 밀어 이전 시기로/);
  assert.match(contextHint({ ...BASE, future: false, noise: false, touch: true })!.text, /왼쪽을 끌어 걷기/);
});

test("안내 글은 키 칩을 되풀이하지 않고, 한 줄 안에서 같은 낱말을 두 번 쓰지 않음(Phase 13d-3)", () => {
  const flags = [false, true];
  const seen = new Set<string>();
  for (const touch of flags)
    for (const occupied of flags)
      for (const mode of ["walk", "zoom"] as const)
        for (const breakable of [null, "screen", "antenna"] as const)
          for (const nearNpc of flags)
            for (const zoomable of flags)
              for (const tvLocked of flags)
                for (const blocked of flags)
                  for (const [future, noise, quiet] of [[false, false, false], [true, false, false], [true, true, false], [true, true, true]] as const) {
                    const hint = contextHint({ ...BASE, touch, occupied, mode, breakable, nearNpc, zoomable, tvLocked, blocked, future, noise, quiet });
                    if (!hint || seen.has(`${touch}:${hint.text}`)) continue;
                    seen.add(`${touch}:${hint.text}`);
                    if (hint.keys?.includes("길게")) assert.doesNotMatch(hint.text, /길게/, hint.text);
                    if (hint.keys?.includes("Wheel")) assert.doesNotMatch(hint.text, /휠|스크롤/, hint.text);
                    const words = hint.text.split(/[\s·]+/).filter((word) => word.length >= 2);
                    assert.equal(new Set(words).size, words.length, `같은 낱말이 두 번: ${hint.text}`);
                    assert.ok(hint.text.length <= 26, `한 줄로 짧게: ${hint.text}`);
                  }
  assert.ok(seen.size >= 20, "데스크톱·터치의 안내를 모두 돌아봄");
});
