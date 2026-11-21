// 캐릭터 이동과 충돌. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다.
//
// 충돌체는 모두 "세로 기둥"입니다. 위에서 본 모양(요 회전한 직사각형 또는 원)과 높이 구간만 있으면
// 옆으로 막는 것과 위에 올라서는 것을 따로 풀 수 있어서 물리 엔진 없이도 충분합니다.

export type Collider =
  | {
      kind: "box";
      x: number;
      z: number;
      halfX: number;
      halfZ: number;
      /** Y축 회전(라디안) */
      yaw: number;
      yMin: number;
      yMax: number;
    }
  | { kind: "cylinder"; x: number; z: number; radius: number; yMin: number; yMax: number };

export interface CharacterTuning {
  radius: number;
  height: number;
  walkSpeed: number;
  runSpeed: number;
  groundResponse: number;
  airResponse: number;
  turnResponse: number;
  gravity: number;
  jumpSpeed: number;
  maxJumps: number;
  stepHeight: number;
}

export interface CharacterState {
  x: number;
  /** 발의 높이 */
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  /** 땅을 떠난 뒤 쓴 점프 횟수 */
  jumpsUsed: number;
}

export interface CharacterInput {
  /** 월드 좌표의 이동 의도. 길이 1이 최고 속도입니다. */
  moveX: number;
  moveZ: number;
  run: boolean;
  /** 이번 스텝에 점프 키가 새로 눌렸는지 */
  jump: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * 반지름 r인 원이 충돌체를 위에서 본 모양과 겹치면, 겹치지 않게 되는 최소 이동량을 돌려줍니다.
 * 겹치지 않으면 null입니다.
 */
export function separation(collider: Collider, x: number, z: number, r: number): { dx: number; dz: number } | null {
  const dx = x - collider.x;
  const dz = z - collider.z;

  if (collider.kind === "cylinder") {
    const reach = collider.radius + r;
    const distance = Math.hypot(dx, dz);
    if (distance >= reach) return null;
    if (distance < 1e-6) return { dx: reach, dz: 0 };
    const push = (reach - distance) / distance;
    return { dx: dx * push, dz: dz * push };
  }

  // 상자의 로컬 좌표로 옮겨 축에 정렬된 직사각형과 비교합니다.
  const cos = Math.cos(collider.yaw);
  const sin = Math.sin(collider.yaw);
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  let pushX = localX - clamp(localX, -collider.halfX, collider.halfX);
  let pushZ = localZ - clamp(localZ, -collider.halfZ, collider.halfZ);
  const distance = Math.hypot(pushX, pushZ);
  if (distance >= r) return null;

  if (distance > 1e-6) {
    const push = (r - distance) / distance;
    pushX *= push;
    pushZ *= push;
  } else {
    // 원의 중심이 직사각형 안에 있으면 가장 얕게 박힌 면으로 내보냅니다.
    const outX = collider.halfX - Math.abs(localX) + r;
    const outZ = collider.halfZ - Math.abs(localZ) + r;
    if (outX < outZ) {
      pushX = (localX < 0 ? -1 : 1) * outX;
      pushZ = 0;
    } else {
      pushX = 0;
      pushZ = (localZ < 0 ? -1 : 1) * outZ;
    }
  }
  return { dx: pushX * cos + pushZ * sin, dz: -pushX * sin + pushZ * cos };
}

/** 각도를 가까운 쪽으로 돌려 목표에 다가갑니다. */
function approachAngle(current: number, target: number, amount: number): number {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * amount;
}

/**
 * 한 스텝(dt초) 뒤의 캐릭터 상태. dt는 1/60초 안팎이어야 하고, 긴 프레임은 호출하는 쪽에서 나눠 넣습니다.
 * 순서: 수평 속도 → 점프 → 수평 이동과 옆면 충돌 → 수직 이동과 착지.
 */
export function stepCharacter(
  state: CharacterState,
  input: CharacterInput,
  colliders: readonly Collider[],
  tuning: CharacterTuning,
  worldRadius: number,
  dt: number,
): CharacterState {
  const next = { ...state };

  const magnitude = Math.hypot(input.moveX, input.moveZ);
  const normalize = magnitude > 1 ? 1 / magnitude : 1;
  const speed = input.run ? tuning.runSpeed : tuning.walkSpeed;
  const response = 1 - Math.exp(-(state.grounded ? tuning.groundResponse : tuning.airResponse) * dt);
  next.vx += (input.moveX * normalize * speed - next.vx) * response;
  next.vz += (input.moveZ * normalize * speed - next.vz) * response;
  if (magnitude > 0.05) {
    next.yaw = approachAngle(state.yaw, Math.atan2(input.moveX, input.moveZ), 1 - Math.exp(-tuning.turnResponse * dt));
  }

  if (input.jump && next.jumpsUsed < tuning.maxJumps) {
    // 올라가는 중에 다시 뛰면 남은 상승분을 잃지 않게 에너지를 더합니다.
    // 그래서 더블점프의 최고 높이는 두 번째를 언제 누르든(상승 중이라면) 한 번 점프의 두 배입니다.
    next.vy = next.vy > 0 ? Math.hypot(next.vy, tuning.jumpSpeed) : tuning.jumpSpeed;
    next.jumpsUsed += 1;
    next.grounded = false;
  }
  next.vy -= tuning.gravity * dt;

  // 수평 이동. 몸통 높이에 걸치는 충돌체만 옆으로 막습니다(발아래의 윗면은 막지 않습니다).
  next.x += next.vx * dt;
  next.z += next.vz * dt;
  for (let pass = 0; pass < 2; pass++) {
    for (const collider of colliders) {
      if (collider.yMax <= next.y + tuning.stepHeight || collider.yMin >= next.y + tuning.height) continue;
      const push = separation(collider, next.x, next.z, tuning.radius);
      if (push) {
        next.x += push.dx;
        next.z += push.dz;
      }
    }
  }
  const limit = worldRadius - tuning.radius;
  const fromCenter = Math.hypot(next.x, next.z);
  if (fromCenter > limit) {
    next.x *= limit / fromCenter;
    next.z *= limit / fromCenter;
  }

  // 수직 이동. 이동 전 발 높이보다 낮거나 같은 윗면 중 가장 높은 것이 지금 설 수 있는 바닥입니다.
  const feetBefore = next.y;
  next.y += next.vy * dt;
  let ground = 0;
  for (const collider of colliders) {
    if (collider.yMax <= ground || collider.yMax > feetBefore + tuning.stepHeight) continue;
    if (separation(collider, next.x, next.z, tuning.radius)) ground = collider.yMax;
  }
  if (next.y <= ground) {
    next.y = ground;
    next.vy = 0;
    next.grounded = true;
    next.jumpsUsed = 0;
  } else {
    next.grounded = false;
    // 뛰지 않고 가장자리에서 떨어졌다면 공중 점프는 한 번만 남깁니다.
    if (next.jumpsUsed === 0) next.jumpsUsed = 1;
  }
  return next;
}

/** 한 번에 적분하는 가장 긴 시간. 긴 프레임은 이 크기로 나눠 충돌을 놓치지 않게 합니다. */
export const MAX_STEP = 1 / 60;
/** 탭이 멈췄다 돌아온 뒤의 긴 프레임은 여기까지만 따라잡습니다. */
export const MAX_FRAME = 0.1;

/**
 * 한 프레임(delta초)을 maxStep 이하의 스텝으로 나눠 돌린 뒤의 상태.
 * 점프는 스텝마다 takeJump()로 하나씩 가져옵니다. 프레임 사이에 두 번 눌렸다면 첫 스텝과 둘째 스텝에 차례로 들어가
 * 더블점프가 되고, 스텝이 모자라 가져가지 못한 입력은 호출한 쪽의 대기열에 남아 다음 프레임에 쓰입니다.
 */
export function advanceCharacter(
  state: CharacterState,
  move: Omit<CharacterInput, "jump">,
  takeJump: () => boolean,
  colliders: readonly Collider[],
  tuning: CharacterTuning,
  worldRadius: number,
  delta: number,
  maxStep: number = MAX_STEP,
  maxFrame: number = MAX_FRAME,
): CharacterState {
  let next = state;
  for (let remaining = Math.min(delta, maxFrame); remaining > 1e-5; remaining -= maxStep) {
    const input = { ...move, jump: takeJump() };
    next = stepCharacter(next, input, colliders, tuning, worldRadius, Math.min(remaining, maxStep));
  }
  return next;
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * from(시선 목표)에서 to(카메라 자리)까지 가는 선분이 충돌체에 막히는지 봅니다.
 * 막히지 않으면 1, 막히면 막히기 직전까지의 비율(0~1)을 돌려줍니다.
 */
export function clearFraction(
  from: Point,
  to: Point,
  colliders: readonly Collider[],
  margin = 0.2,
  samples = 12,
): number {
  for (let index = 1; index <= samples; index++) {
    const t = index / samples;
    const y = from.y + (to.y - from.y) * t;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    for (const collider of colliders) {
      if (y < collider.yMin - margin || y > collider.yMax + margin) continue;
      if (separation(collider, x, z, margin)) return (index - 1) / samples;
    }
  }
  return 1;
}
