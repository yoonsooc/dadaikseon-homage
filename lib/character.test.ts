import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARACTER, WORLD } from "../config/world.ts";
import {
  advanceCharacter,
  clearFraction,
  separation,
  stepCharacter,
  type CharacterInput,
  type CharacterState,
  type Collider,
} from "./character.ts";

const DT = 1 / 60;
const IDLE: CharacterInput = { moveX: 0, moveZ: 0, run: false, jump: false };

// 필드 TV와 같은 크기의 상자: 폭 1.1, 깊이 0.93, 윗면 0.92m
const TV: Collider = { kind: "box", x: 0, z: 0, halfX: 0.55, halfZ: 0.465, yaw: 0, yMin: 0, yMax: 0.92 };
const TALLEST_TV: Collider = { ...TV, yMax: 1.1 };

function standing(x: number, z: number): CharacterState {
  return { x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
}

/** 입력을 프레임마다 정해 주며 seconds초 동안 돌립니다. */
function simulate(
  start: CharacterState,
  seconds: number,
  colliders: Collider[],
  inputAt: (frame: number, state: CharacterState) => Partial<CharacterInput>,
) {
  let state = start;
  let peak = start.y;
  for (let frame = 0; frame < Math.round(seconds / DT); frame++) {
    state = stepCharacter(state, { ...IDLE, ...inputAt(frame, state) }, colliders, CHARACTER, WORLD.radius, DT);
    peak = Math.max(peak, state.y);
  }
  return { state, peak };
}

test("상자를 향해 걸어가면 앞면에서 멈춘다", () => {
  const { state } = simulate(standing(0, 3), 3, [TV], () => ({ moveZ: -1 }));
  assert.ok(Math.abs(state.z - (TV.halfZ + CHARACTER.radius)) < 0.01, `z = ${state.z}`);
  assert.equal(state.y, 0);
});

test("벽에 비스듬히 부딪히면 벽을 따라 미끄러진다", () => {
  // 모서리를 지나기 전(0.4초)까지: 벽에 막혀 z는 멈추고 x로만 계속 나아갑니다.
  const { state } = simulate(standing(-0.3, 1.2), 0.4, [TV], () => ({ moveX: 1, moveZ: -1 }));
  assert.ok(state.x > 0.2 && state.x < TV.halfX, `x = ${state.x}`);
  assert.ok(state.z >= TV.halfZ + CHARACTER.radius - 0.01, `z = ${state.z}`);
});

test("돌아간 상자와 원기둥도 통과하지 못한다", () => {
  const turned: Collider = { ...TV, yaw: Math.PI / 4 };
  const pillar: Collider = { kind: "cylinder", x: 0, z: 0, radius: 1, yMin: 0, yMax: 3 };
  for (const collider of [turned, pillar]) {
    // 모서리를 돌아 지나갈 수는 있어도, 어느 프레임에서도 안으로 파고들면 안 됩니다.
    simulate(standing(0.2, 4), 3, [collider], (_, state) => {
      assert.equal(separation(collider, state.x, state.z, CHARACTER.radius - 0.01), null);
      return { moveZ: -1, run: true };
    });
  }
  // 정면으로 부딪힌 원기둥은 돌아 나가지 못하고 멈춥니다.
  const { state } = simulate(standing(0, 4), 3, [pillar], () => ({ moveZ: -1, run: true }));
  assert.ok(Math.abs(state.z - (1 + CHARACTER.radius)) < 0.01, `z = ${state.z}`);
});

test("한 번 점프는 TV 윗면보다 낮다", () => {
  const { peak, state } = simulate(standing(0, 0.9), 2, [TV], (frame) => ({ moveZ: -1, jump: frame === 0 }));
  assert.ok(peak < TV.yMax - CHARACTER.stepHeight, `peak = ${peak}`);
  assert.equal(state.y, 0);
});

test("더블점프는 가장 큰 TV 위에도 올라선다", () => {
  // 두 번째 점프를 빨리 눌러도(연타) 높이가 같아야 하므로 0.1초 뒤에 누릅니다.
  const { state, peak } = simulate(standing(0, 1.1), 2, [TALLEST_TV], (frame, current) => ({
    moveZ: current.grounded && current.y > 0 ? 0 : -1, // 올라선 뒤에는 멈춥니다
    jump: frame === 0 || frame === 6,
  }));
  assert.ok(peak > TALLEST_TV.yMax + 0.1, `peak = ${peak}`);
  assert.equal(state.y, TALLEST_TV.yMax);
  assert.ok(state.grounded);
});

test("세 번째 점프는 없다", () => {
  const { peak } = simulate(standing(5, 5), 2, [], (frame) => ({ jump: frame === 0 || frame === 6 || frame === 20 }));
  const double = CHARACTER.jumpSpeed ** 2 / CHARACTER.gravity; // 한 번 점프 높이의 두 배
  assert.ok(peak < double + 0.02, `peak = ${peak}`);
});

/** n번 눌린 점프를 하나씩 내주는 대기열(lib/input의 consume("jump")과 같은 역할) */
function presses(count: number) {
  let left = count;
  return {
    take: () => left > 0 && left-- > 0,
    left: () => left,
  };
}

/** 입력 없이 착지할 때까지 돌렸을 때의 최고 높이 */
function peakFrom(start: CharacterState): number {
  let state = start;
  let peak = start.y;
  for (let frame = 0; frame < 240 && !state.grounded; frame++) {
    state = stepCharacter(state, IDLE, [], CHARACTER, WORLD.radius, DT);
    peak = Math.max(peak, state.y);
  }
  return peak;
}

const STILL = { moveX: 0, moveZ: 0, run: false };
const SINGLE_JUMP = CHARACTER.jumpSpeed ** 2 / (2 * CHARACTER.gravity);

test("긴 프레임 하나에 점프가 두 번 들어오면 나눈 스텝에 차례로 적용되어 더블점프가 된다", () => {
  const jumps = presses(2);
  // 0.1초짜리 프레임(스텝 6개) 사이에 Space가 두 번 눌린 경우
  const state = advanceCharacter(standing(5, 5), STILL, jumps.take, [], CHARACTER, WORLD.radius, 0.1);
  assert.equal(state.jumpsUsed, 2);
  assert.equal(jumps.left(), 0);
  const peak = peakFrom(state);
  assert.ok(peak > TALLEST_TV.yMax + 0.1 && peak < SINGLE_JUMP * 2 + 0.02, `peak = ${peak}`);
});

test("한 번만 눌렸으면 긴 프레임에서도 한 번만 뛴다", () => {
  const jumps = presses(1);
  const state = advanceCharacter(standing(5, 5), STILL, jumps.take, [], CHARACTER, WORLD.radius, 0.1);
  assert.equal(state.jumpsUsed, 1);
  const peak = peakFrom(state);
  assert.ok(Math.abs(peak - SINGLE_JUMP) < 0.06, `peak = ${peak}`);
});

test("스텝이 모자라 쓰지 못한 점프는 대기열에 남아 다음 프레임에 쓰인다", () => {
  const jumps = presses(2);
  // 120Hz 화면의 한 프레임은 스텝 하나입니다.
  let state = advanceCharacter(standing(5, 5), STILL, jumps.take, [], CHARACTER, WORLD.radius, 1 / 120);
  assert.equal(state.jumpsUsed, 1);
  assert.equal(jumps.left(), 1);
  state = advanceCharacter(state, STILL, jumps.take, [], CHARACTER, WORLD.radius, 1 / 120);
  assert.equal(state.jumpsUsed, 2);
  // 시간이 흐르지 않은 프레임은 입력을 가져가지 않습니다.
  const waiting = presses(1);
  advanceCharacter(standing(5, 5), STILL, waiting.take, [], CHARACTER, WORLD.radius, 0);
  assert.equal(waiting.left(), 1);
});

test("한 프레임에 두 번 누른 더블점프로도 가장 큰 TV 위에 올라선다", () => {
  const jumps = presses(2);
  let state = standing(0, 1.1);
  for (let frame = 0; frame < 120; frame++) {
    const onTop = state.grounded && state.y > 0;
    const move = { moveX: 0, moveZ: onTop ? 0 : -1, run: false };
    // 첫 프레임만 길고(0.1초) 나머지는 60Hz입니다.
    state = advanceCharacter(state, move, jumps.take, [TALLEST_TV], CHARACTER, WORLD.radius, frame === 0 ? 0.1 : DT);
  }
  assert.equal(state.y, TALLEST_TV.yMax);
  assert.ok(state.grounded);
});

test("멈췄다 돌아온 긴 프레임은 0.1초까지만 따라잡는다", () => {
  const move = { moveX: 0, moveZ: -1, run: true };
  const state = advanceCharacter(standing(0, 3), move, () => false, [], CHARACTER, WORLD.radius, 5);
  assert.ok(state.z < 3 && 3 - state.z <= CHARACTER.runSpeed * 0.1 + 1e-9, `z = ${state.z}`);
});

test("윗면에서 걸어 나가면 바닥으로 떨어지고 공중 점프는 한 번만 남는다", () => {
  const onTop: CharacterState = { ...standing(0, 0), y: TV.yMax };
  const walkedOff = simulate(onTop, 0.5, [TV], () => ({ moveX: 1 }));
  assert.ok(walkedOff.state.y < TV.yMax, `y = ${walkedOff.state.y}`);
  const { state, peak } = simulate(onTop, 3, [TV], (frame, current) => ({
    moveX: frame < 30 ? 1 : 0,
    jump: !current.grounded && (frame === 20 || frame === 24),
  }));
  assert.equal(state.y, 0);
  assert.ok(peak < TV.yMax + CHARACTER.jumpSpeed ** 2 / (2 * CHARACTER.gravity) + 0.02, `peak = ${peak}`);
});

test("세계 경계를 넘지 못한다", () => {
  const { state } = simulate(standing(0, 14), 3, [], () => ({ moveZ: 1, run: true }));
  assert.ok(Math.hypot(state.x, state.z) <= WORLD.radius - CHARACTER.radius + 1e-9);
});

test("이동 방향으로 몸을 돌린다", () => {
  const { state } = simulate(standing(3, 3), 1, [], () => ({ moveX: 1 }));
  assert.ok(Math.abs(state.yaw - Math.PI / 2) < 0.01, `yaw = ${state.yaw}`);
});

test("카메라 시선이 막히면 막히기 전까지만 물러난다", () => {
  const wall: Collider = { kind: "box", x: 0, z: 2, halfX: 2, halfZ: 0.2, yaw: 0, yMin: 0, yMax: 3 };
  const head = { x: 0, y: 1.2, z: 0 };
  assert.equal(clearFraction(head, { x: 0, y: 2, z: -4 }, [wall]), 1);
  const blocked = clearFraction(head, { x: 0, y: 2, z: 4 }, [wall]);
  assert.ok(blocked > 0.2 && blocked < 0.45, `fraction = ${blocked}`);
  // 낮은 장애물 위로 지나가는 시선은 막히지 않습니다.
  assert.equal(clearFraction(head, { x: 0, y: 2.4, z: 4 }, [{ ...wall, yMax: 0.9 }]), 1);
});

// ---------- Phase 15b: 디딤 턱(step 표시)을 걸어서 올라서기 ----------

const STEP_LOW: Collider = { kind: "cylinder", x: 0, z: 0, radius: 2, yMin: 0, yMax: 0.25, step: true };

test("디딤 턱(0.25m, step)은 점프 없이 걸어서 올라선다", () => {
  const { state } = simulate(standing(0, 4), 1, [STEP_LOW], () => ({ moveZ: -1 }));
  assert.ok(Math.hypot(state.x, state.z) < 2, "턱 안으로 들어감");
  assert.equal(state.y, 0.25);
  assert.equal(state.grounded, true);
});

test("같은 높이라도 step 표시가 없으면 걸어서는 못 올라선다(옛 규칙 stepHeight 0.05m)", () => {
  const plain: Collider = { ...STEP_LOW, step: undefined };
  const { state } = simulate(standing(0, 4), 2, [plain], () => ({ moveZ: -1 }));
  assert.ok(Math.hypot(state.x, state.z) >= 2 + CHARACTER.radius - 1e-6, "턱 앞에서 막힘");
  assert.equal(state.y, 0);
});

test("stepUp보다 높은 디딤 턱은 step 표시가 있어도 막는다", () => {
  const high: Collider = { ...STEP_LOW, yMax: CHARACTER.stepUp + 0.05 };
  const { state } = simulate(standing(0, 4), 2, [high], () => ({ moveZ: -1 }));
  assert.ok(Math.hypot(state.x, state.z) >= 2 + CHARACTER.radius - 1e-6);
  assert.equal(state.y, 0);
});

test("stepUp(0.27m)은 한 번 점프 높이보다 훨씬 낮고, 받침의 한 단(0.25m)은 넘는다", () => {
  const single = CHARACTER.jumpSpeed ** 2 / (2 * CHARACTER.gravity);
  assert.ok(CHARACTER.stepUp < single / 2);
  assert.ok(CHARACTER.stepUp >= 0.25);
});
