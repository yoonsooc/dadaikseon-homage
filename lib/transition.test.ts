import { test } from "node:test";
import assert from "node:assert/strict";
import { SHIFT } from "../config/transition.ts";
import { followProgress } from "./era.ts";
import { FUTURE_START } from "./eraTower.ts";
import {
  SHIFT_HOLD,
  SHIFT_IDLE,
  SHIFT_SETTLE,
  beginShift,
  gateShown,
  settleAfter,
  shiftAmount,
  shiftCaption,
  shiftFlash,
  shiftLocks,
  shiftShade,
  skipShift,
  stepShift,
  type ShiftPhase,
  type ShiftState,
} from "./transition.ts";

/** EraScroll과 장면(EraWorld)이 하는 일을 한 프레임씩 흉내: 따라가기 → 문지기 → 연출 시간 → 끝나면 스크롤을 옮김 */
function simulate(start: number, target: number, seconds: number, reduced = false, skipAt?: number) {
  const dt = 1 / 60;
  let shown = start;
  let goal = target;
  let shift: ShiftState = SHIFT_IDLE;
  const starts: ShiftPhase[] = [];
  const amounts: number[] = [];
  let lockedFrames = 0;
  for (let t = 0; t < seconds; t += dt) {
    if (shift.phase === "idle") {
      const next = reduced ? goal : followProgress(shown, goal, dt);
      const gate = gateShown(shown, next, shift.phase, reduced);
      shown = gate.shown;
      if (gate.start) {
        shift = beginShift(gate.start);
        starts.push(gate.start);
      }
    } else {
      shown = gateShown(shown, goal, shift.phase, reduced).shown;
      const phase = shift.phase;
      const step = skipAt !== undefined && t >= skipAt ? skipShift(shift) : stepShift(shift, dt);
      shift = step.state;
      if (step.finished) {
        const settle = settleAfter(phase);
        // 앞으로 끝났으면 스크롤을 7a의 시작으로 옮김(target도 그 자리)
        if (settle !== null) {
          goal = settle;
          shown = settle;
        }
      }
    }
    if (shiftLocks(shift.phase)) lockedFrames++;
    amounts.push(shiftAmount(shift, shown));
  }
  return { shown, shift, starts, amounts, lockedFrames, goal };
}

test("앞으로: 경계를 넘는 프레임에 연출이 시작되고 shown은 경계 앞에 붙잡힘, 끝나면 7a의 시작에 섬", () => {
  const gate = gateShown(FUTURE_START - 0.001, FUTURE_START + 0.002, "idle", false);
  assert.equal(gate.start, "forward");
  assert.equal(gate.shown, SHIFT_HOLD);
  assert.ok(SHIFT_HOLD < FUTURE_START && SHIFT_SETTLE > FUTURE_START);
  // 경계에 딱 닿아도(눈금 "미래" 누르기) 시작
  assert.equal(gateShown(FUTURE_START - 0.01, FUTURE_START, "idle", false).start, "forward");
  // 경계를 넘지 않으면 그대로
  assert.deepEqual(gateShown(0.3, 0.31, "idle", false), { shown: 0.31, start: null });

  const run = simulate(0.6, 0.65, 14);
  assert.deepEqual(run.starts, ["forward"]);
  assert.equal(run.shift.phase, "idle");
  assert.equal(run.shown, SHIFT_SETTLE);
  assert.equal(shiftAmount(run.shift, run.shown), 1);
  // 연출은 forwardSeconds 동안 잠김(프레임 반올림 ±2)
  assert.ok(Math.abs(run.lockedFrames - SHIFT.forwardSeconds * 60) <= 2, `잠긴 프레임 ${run.lockedFrames}`);
  // A는 0에서 1로 줄지 않고 늘어남
  const during = run.amounts.filter((a) => a > 0 && a < 1);
  for (let i = 1; i < during.length; i++) assert.ok(during[i] >= during[i - 1]);
});

test("뒤로: 경계를 거꾸로 넘으면 짧은 되감기, 끝나면 붙잡은 자리에서 다시 target을 따라감", () => {
  assert.equal(gateShown(FUTURE_START + 0.001, FUTURE_START - 0.002, "idle", false).start, "reverse");
  const run = simulate(SHIFT_SETTLE, 0.5, 8);
  assert.deepEqual(run.starts, ["reverse"]);
  assert.equal(run.shift.phase, "idle");
  assert.ok(Math.abs(run.shown - 0.5) < 1e-3, `되감은 뒤 ${run.shown}`);
  assert.equal(shiftAmount(run.shift, run.shown), 0);
  assert.ok(Math.abs(run.lockedFrames - SHIFT.reverseSeconds * 60) <= 2);
  // A는 1에서 0으로
  const during = run.amounts.filter((a) => a > 0 && a < 1);
  for (let i = 1; i < during.length; i++) assert.ok(during[i] <= during[i - 1]);
});

test("건너뛰기: 바로 끝, 끝 상태는 끝까지 돌았을 때와 같음", () => {
  const full = simulate(0.6, 0.65, 14);
  const skipped = simulate(0.6, 0.65, 14, false, 1.5);
  assert.deepEqual(skipped.starts, ["forward"]);
  assert.equal(skipped.shown, full.shown);
  assert.equal(shiftAmount(skipped.shift, skipped.shown), shiftAmount(full.shift, full.shown));
  assert.ok(skipped.lockedFrames < full.lockedFrames);
  assert.deepEqual(skipShift(SHIFT_IDLE), { state: SHIFT_IDLE, finished: false });
});

test("동작 줄이기: 연출 없이 0.6초 암전, 가운데에서 세계가 바뀜. 자막은 바뀐 뒤 7a", () => {
  assert.equal(gateShown(0.61, 0.63, "idle", true).start, "fade-forward");
  assert.equal(gateShown(0.63, 0.61, "idle", true).start, "fade-reverse");
  const before = { phase: "fade-forward" as const, elapsed: SHIFT.fadeSeconds * 0.25 };
  const after = { phase: "fade-forward" as const, elapsed: SHIFT.fadeSeconds * 0.75 };
  assert.equal(shiftAmount(before, SHIFT_HOLD), 0);
  assert.equal(shiftAmount(after, SHIFT_HOLD), 1);
  assert.ok(Math.abs(shiftShade({ phase: "fade-forward", elapsed: SHIFT.fadeSeconds / 2 }) - 1) < 1e-9);
  assert.equal(shiftShade({ phase: "forward", elapsed: 1 }), 0);
  assert.equal(shiftCaption(before), null);
  assert.equal(shiftCaption(after), "7a");
  // 번쩍임은 동작 줄이기에서 없음
  assert.equal(shiftFlash(after, SHIFT.swapAt), 0);
  const run = simulate(0.6, 0.65, 3, true);
  assert.deepEqual(run.starts, ["fade-forward"]);
  assert.equal(run.shown, SHIFT_SETTLE);
  assert.ok(Math.abs(run.lockedFrames - SHIFT.fadeSeconds * 60) <= 2);
});

test("큰 점프(맨 위 → 맨 끝): 연출은 한 번만 돌고 7a의 시작에 섬. 그다음 스크롤은 거기서 이어짐", () => {
  const run = simulate(0, 1, 20);
  assert.deepEqual(run.starts, ["forward"]);
  assert.equal(run.shown, SHIFT_SETTLE);
  assert.equal(run.goal, SHIFT_SETTLE);
  assert.equal(shiftAmount(run.shift, run.shown), 1);
  // 맨 끝 → 맨 위: 되감기 한 번
  const back = simulate(1, 0, 12);
  assert.deepEqual(back.starts, ["reverse"]);
  assert.ok(back.shown < 0.01);
});

test("자막: 앞으로 갈 때는 먼 자리의 제목 구간에만 7a, 되감기는 비움, 연출이 없으면 덮어쓰지 않음", () => {
  const at = (p: number): ShiftState => ({ phase: "forward", elapsed: p * SHIFT.forwardSeconds });
  assert.equal(shiftCaption(at(0.1)), null);
  assert.equal(shiftCaption(at(SHIFT.title[0] - 0.01)), null);
  assert.equal(shiftCaption(at(SHIFT.title[0] + 0.01)), "7a");
  assert.equal(shiftCaption(at(SHIFT.title[1] + 0.01)), null);
  assert.equal(shiftCaption({ phase: "reverse", elapsed: 1 }), null);
  assert.equal(shiftCaption(SHIFT_IDLE), undefined);
});

test("잠금: idle만 풀림. 세계 모습은 idle에서 진행률만의 함수", () => {
  assert.equal(shiftLocks("idle"), false);
  for (const phase of ["forward", "reverse", "fade-forward", "fade-reverse"] as const) assert.equal(shiftLocks(phase), true);
  assert.equal(shiftAmount(SHIFT_IDLE, FUTURE_START - 1e-6), 0);
  assert.equal(shiftAmount(SHIFT_IDLE, FUTURE_START), 1);
  // 연출 중 다른 경계 넘기는 무시(붙잡힌 채)
  assert.deepEqual(gateShown(SHIFT_HOLD, 0.95, "forward", false), { shown: SHIFT_HOLD, start: null });
  // 흰 번쩍임: 꼭대기 유지 구간(그 안에 탑을 바꾸는 swapAt)은 불투명 1, 그 밖은 0. 충돌의 흰 막은 crashFlash.opacity에서 꺼짐
  const flashState = beginShift("forward");
  const { start, rise, hold, decay } = SHIFT.flash;
  assert.equal(shiftFlash(flashState, SHIFT.swapAt), 1);
  assert.ok(SHIFT.swapAt > start + rise && SHIFT.swapAt < start + rise + hold);
  assert.equal(shiftFlash(flashState, 0.5), 0);
  assert.equal(shiftFlash(flashState, start + rise + hold + decay + 1e-6), 0);
  assert.ok(shiftFlash(flashState, start + rise / 2) > 0.4 && shiftFlash(flashState, start + rise / 2) < 0.6);
  assert.equal(shiftFlash(flashState, 0.3, 0.3), SHIFT.crashFlash.opacity);
  assert.equal(shiftFlash(flashState, 0.3 + SHIFT.crashFlash.seconds / SHIFT.forwardSeconds + 1e-6, 0.3), 0);
  // 되감기에는 번쩍임이 없고, 처음 reverseBlackout초 암전(앞 절반 1)
  assert.equal(shiftFlash({ phase: "reverse", elapsed: 1 }, SHIFT.swapAt), 0);
  assert.equal(shiftShade({ phase: "reverse", elapsed: 0 }), 1);
  assert.equal(shiftShade({ phase: "reverse", elapsed: SHIFT.reverseBlackout * 0.45 }), 1);
  assert.ok(shiftShade({ phase: "reverse", elapsed: SHIFT.reverseBlackout * 0.75 }) > 0);
  assert.equal(shiftShade({ phase: "reverse", elapsed: SHIFT.reverseBlackout }), 0);
});
