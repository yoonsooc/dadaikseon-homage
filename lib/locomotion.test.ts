import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARACTER, LOCOMOTION } from "../config/world.ts";
import {
  GAIT_IDLE,
  STRIDE_CLIPS,
  advancePhase,
  clipTimeScale,
  gaitWeights,
  leanTarget,
  locomotionWeights,
  phaseRate,
  stepGait,
  strideTime,
  type GaitState,
} from "./locomotion.ts";

const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);

test("걸음 몫은 합이 1이고 제 빠르기에서는 그 클립만", () => {
  for (let s = 0; s <= 8; s += 0.1) assert.ok(Math.abs(sum(locomotionWeights(s)) - 1) < 1e-9, `빠르기 ${s}`);
  assert.equal(locomotionWeights(0).Idle, 1);
  assert.equal(locomotionWeights(LOCOMOTION.clips.Walk[1]).Walk, 1);
  assert.equal(locomotionWeights(LOCOMOTION.clips.Run[1]).Run, 1);
  assert.equal(locomotionWeights(LOCOMOTION.clips.Sprint[1]).Sprint, 1);
  assert.equal(locomotionWeights(9).Sprint, 1);
});

test("걸음 몫은 이웃한 두 클립만 섞고 빠르기에 따라 이어진다", () => {
  const order = ["Idle", "Walk", "Run", "Sprint"] as const;
  let prev = locomotionWeights(0);
  for (let s = 0.01; s <= 7; s += 0.01) {
    const w = locomotionWeights(s);
    const on = order.filter((c) => w[c] > 1e-9);
    assert.ok(on.length <= 2);
    if (on.length === 2) assert.equal(order.indexOf(on[1]) - order.indexOf(on[0]), 1);
    for (const c of order) assert.ok(Math.abs(w[c] - prev[c]) < 0.02, `${c} 끊김 없음 @${s.toFixed(2)}`);
    prev = w;
  }
});

test("캐릭터의 걷기(3.2m/s)는 Run, 달리기(6m/s)는 Sprint의 제 빠르기라 timeScale 1", () => {
  assert.equal(locomotionWeights(CHARACTER.walkSpeed).Run, 1);
  assert.equal(locomotionWeights(CHARACTER.runSpeed).Sprint, 1);
  assert.equal(clipTimeScale("Run", CHARACTER.walkSpeed), 1);
  assert.equal(clipTimeScale("Sprint", CHARACTER.runSpeed), 1);
  assert.equal(clipTimeScale("Walk", 0.6), 0.5);
});

test("하나의 위상: 한 클립만 쓰면 그 클립의 위상 빠르기(timeScale / 길이)이고, 섞으면 그 사이", () => {
  const atRun = phaseRate(locomotionWeights(3.2), 3.2);
  assert.ok(Math.abs(atRun - 1 / LOCOMOTION.clips.Run[0]) < 1e-9);
  const s = 4.6;
  const r = phaseRate(locomotionWeights(s), s);
  const run = clipTimeScale("Run", s) / LOCOMOTION.clips.Run[0];
  const sprint = clipTimeScale("Sprint", s) / LOCOMOTION.clips.Sprint[0];
  assert.ok(r > Math.min(run, sprint) - 1e-9 && r < Math.max(run, sprint) + 1e-9);
  assert.equal(phaseRate(locomotionWeights(0), 0), 0);
});

test("섞는 동안 클립마다 시각이 달라도 같은 위상이라 왼발(0)·오른발(0.5) 딛는 순간이 같다", () => {
  let phase = 0;
  for (let i = 0; i < 600; i++) {
    const speed = 1 + 5 * (0.5 + 0.5 * Math.sin(i / 40));
    phase = advancePhase(phase, phaseRate(locomotionWeights(speed), speed), 1 / 60);
    assert.ok(phase >= 0 && phase < 1);
    const phases = STRIDE_CLIPS.map((c) => strideTime(c, phase) / LOCOMOTION.clips[c][0]);
    for (const p of phases) assert.ok(Math.abs(p - phase) < 1e-9);
  }
});

function run(state: GaitState, frames: number, speed: number | ((i: number) => number), airborne = false, reduced = false): GaitState {
  let s = state;
  for (let i = 0; i < frames; i++) s = stepGait(s, { speed: typeof speed === "number" ? speed : speed(i), airborne, reduced }, 1 / 60);
  return s;
}

test("쉬다가 출발하면 Start, 달리다 서면 Stop, 공중에서 내려앉으면 Land", () => {
  let s = run(GAIT_IDLE, 30, 0);
  s = run(s, 2, 3.2);
  assert.equal(s.oneShot, "Start");
  s = run(s, 60, 3.2);
  assert.equal(s.oneShot, null);
  s = run(s, 2, 0);
  assert.equal(s.oneShot, "Stop");
  s = run(s, 60, 0);
  assert.equal(s.oneShot, null);
  s = run(s, 30, 0, true);
  assert.equal(s.air, 1);
  s = run(s, 1, 0, false);
  assert.equal(s.oneShot, "Land");
});

test("걷다가 천천히 서는 것(빠르기 < Stop.from)은 Stop이 아니고, 아주 짧은 공중(턱 내려가기)은 Land가 아니다", () => {
  let s = run(GAIT_IDLE, 60, 1.2);
  s = run(s, 10, 0);
  assert.notEqual(s.oneShot, "Stop");
  s = run(s, 60, 1.2);
  s = run(s, 3, 1.2, true);
  s = run(s, 1, 1.2, false);
  assert.notEqual(s.oneShot, "Land");
});

test("최종 몫은 늘 합이 1이고, 한 번 클립은 짧게 오르내린다", () => {
  let s = run(GAIT_IDLE, 30, 0);
  for (let i = 0; i < 200; i++) {
    const speed = i < 100 ? 4 : 0;
    s = stepGait(s, { speed, airborne: i > 150 && i < 170 }, 1 / 60);
    const w = gaitWeights(s, speed);
    assert.ok(Math.abs(sum(w) - 1) < 1e-9, `프레임 ${i}`);
  }
});

test("동작 줄이기: Start·Stop·Land를 하지 않고 기울지 않는다", () => {
  let s = run(GAIT_IDLE, 30, 0, false, true);
  s = run(s, 5, 6, false, true);
  assert.equal(s.oneShot, null);
  s = run(s, 5, 0, false, true);
  assert.equal(s.oneShot, null);
  assert.deepEqual(leanTarget({ accel: 30, speed: 6, turnRate: 3, reduced: true }), { pitch: 0, roll: 0 });
});

test("기울기: 가속에 앞으로, 도는 쪽 안으로, 몇 도(상한 max) 안", () => {
  const forward = leanTarget({ accel: 5, speed: 3, turnRate: 0 });
  assert.ok(forward.pitch > 0 && forward.roll === 0);
  const braking = leanTarget({ accel: -5, speed: 3, turnRate: 0 });
  assert.ok(braking.pitch < 0);
  const left = leanTarget({ accel: 0, speed: 3, turnRate: 2 });
  assert.ok(left.roll < 0, "요가 느는 쪽(+X)으로 기울면 Z 회전은 음수");
  const huge = leanTarget({ accel: 1000, speed: 6, turnRate: 100 });
  assert.ok(Math.abs(huge.pitch) <= LOCOMOTION.lean.max && Math.abs(huge.roll) <= LOCOMOTION.lean.max);
  assert.ok(LOCOMOTION.lean.max <= (8 * Math.PI) / 180, "8도 아래");
});

test("높은 데서 움직이며 떨어져 내려앉으면 Roll, 낮거나 서 있거나 모형에 Roll이 없으면 Land", () => {
  /** 발 높이 top에서 떠 ground로 내려앉음(공중 0.6초), 내려앉는 빠르기 speed */
  const fall = (top: number, ground: number, speed: number, canRoll = true): GaitState => {
    let s: GaitState = { ...GAIT_IDLE, airTop: top };
    s = stepGait(s, { speed, airborne: false, y: top, canRoll }, 1 / 60);
    for (let i = 0; i < 36; i++) s = stepGait(s, { speed, airborne: true, y: top - ((top - ground) * i) / 35, canRoll }, 1 / 60);
    return stepGait(s, { speed, airborne: false, y: ground, canRoll }, 1 / 60);
  };
  const { minDrop, minSpeed } = LOCOMOTION.roll;
  assert.equal(fall(minDrop + 0.5, 0, minSpeed + 1).oneShot, "Roll");
  assert.equal(fall(minDrop - 0.5, 0, minSpeed + 1).oneShot, "Land");
  assert.equal(fall(minDrop + 0.5, 0, minSpeed * 0.5).oneShot, "Land");
  assert.equal(fall(minDrop + 0.5, 0, minSpeed + 1, false).oneShot, "Land");
  // 높은 턱에서 뛰어올랐다가 같은 높이에 내려앉으면 떨어진 높이는 점프 높이뿐
  assert.equal(fall(5.6, 5, minSpeed + 1).oneShot, "Land");
  // Roll도 한 번 클립이라 몫이 짧게 오르내리고 합은 1
  const rolled = fall(minDrop + 1, 0, minSpeed + 1);
  const w = gaitWeights(rolled, minSpeed + 1);
  assert.ok(Math.abs(sum(w) - 1) < 1e-9);
  // 동작 줄이기에서는 하지 않음
  let r: GaitState = { ...GAIT_IDLE, airTop: minDrop + 1, wasAirborne: true, airborneFor: 0.6 };
  r = stepGait(r, { speed: 3, airborne: false, y: 0, canRoll: true, reduced: true }, 1 / 60);
  assert.equal(r.oneShot, null);
});
