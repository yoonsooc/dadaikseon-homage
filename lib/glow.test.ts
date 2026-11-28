import assert from "node:assert/strict";
import { test } from "node:test";
import { ESCAPE } from "../config/escape.ts";
import { NOISE } from "../config/noise.ts";
import { SKY } from "../config/sky.ts";
import { PLAYER_GLOW } from "../config/world.ts";
import { glowTarget, lightLevel, stepGlow } from "./glow.ts";

const NIGHT = SKY.anchors.find((a) => a.phase === "night")!.palette;
const DAY = SKY.anchors.find((a) => a.phase === "day")!.palette;
const glowAt = (factor: number, dawn: number, palette = NIGHT) => glowTarget(lightLevel(factor, dawn, palette, ESCAPE.dawn));

test("어둠 속 빛(Phase 17f): 7a·7b의 낮과 밤에는 꺼져 있고, 7c의 꺼진 조명에서는 낮·밤 모두 다 켜짐", () => {
  assert.equal(glowAt(1, 0, DAY), 0);
  assert.equal(glowAt(1, 0, NIGHT), 0);
  assert.ok(Math.abs(lightLevel(1, 0, DAY, ESCAPE.dawn) - 1) < 0.05, "낮의 밝기 몫이 약 1(reference)");
  assert.equal(glowAt(NOISE.quiet.light, 0, DAY), 1);
  assert.equal(glowAt(NOISE.quiet.light, 0, NIGHT), 1);
  // 그 사이는 0~1이고 어두울수록 셈
  let last = 1;
  for (let f = 0; f <= 1.0001; f += 0.02) {
    const g = glowAt(f, 0);
    assert.ok(g >= 0 && g <= 1 && g <= last + 1e-9, `factor ${f}`);
    last = g;
  }
});

test("탈출의 새벽이 밝아 오면 빛이 줄어 사라짐(어둡게 한 뒤 새벽으로 섞음)", () => {
  const dim = NOISE.quiet.light;
  assert.equal(glowAt(dim, 0), 1);
  let last = 1;
  for (let d = 0; d <= 1.0001; d += 0.05) {
    const g = glowAt(dim, d);
    assert.ok(g <= last + 1e-9, `dawn ${d}`);
    last = g;
  }
  assert.equal(glowAt(dim, 1), 0);
});

test("켜고 끄기는 튀지 않음: 한 프레임의 변화가 rate × dt 이하이고 넘치지 않으며 목표에 닿음", () => {
  let g = 0;
  for (let i = 0; i < 600; i++) {
    const next = stepGlow(g, 1, 1 / 60);
    assert.ok(next >= g && next <= 1);
    assert.ok(next - g <= PLAYER_GLOW.rate / 60 + 1e-9);
    g = next;
  }
  assert.equal(g, 1);
  // 긴 프레임(멈췄다 돌아옴)도 목표를 넘지 않음
  const big = stepGlow(0, 1, 30);
  assert.ok(big <= 1 && big > 0.99);
  assert.equal(stepGlow(0.5, 0.5, 1 / 60), 0.5);
  assert.ok(stepGlow(1, 0, 1 / 60) < 1);
});
