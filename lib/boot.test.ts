import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOT_LABELS, BOOT_STEPS, bootProgress, bootVerdict } from "./boot.ts";

test("진행 정도: 끝난 단계 수와 아직 남은 첫 단계", () => {
  assert.deepEqual(bootProgress({}), { done: 0, total: 6, ratio: 0, current: "script" });
  assert.deepEqual(bootProgress({ script: 10, renderer: 20, environment: 30 }), { done: 3, total: 6, ratio: 0.5, current: "models" });
  // 순서가 어긋나도 끝난 수로 셈
  assert.equal(bootProgress({ screens: 5 }).current, "script");
  const all = Object.fromEntries(BOOT_STEPS.map((step, i) => [step, i]));
  assert.deepEqual(bootProgress(all), { done: 6, total: 6, ratio: 1, current: null });
  for (const step of BOOT_STEPS) assert.ok(BOOT_LABELS[step].length > 0);
});

test("판정: 모두 끝나면 ready, 상한 전에는 loading, 상한 뒤에는 렌더러 유무로 timeout/failed, 오류는 failed", () => {
  const all = Object.fromEntries(BOOT_STEPS.map((step, i) => [step, i]));
  assert.equal(bootVerdict(all, false, 0, 15000), "ready");
  assert.equal(bootVerdict({ script: 1 }, false, 14999, 15000), "loading");
  assert.equal(bootVerdict({ script: 1, renderer: 2 }, false, 15000, 15000), "timeout");
  assert.equal(bootVerdict({ script: 1 }, false, 15000, 15000), "failed");
  assert.equal(bootVerdict(all, true, 0, 15000), "failed");
});
