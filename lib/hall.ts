// 홀과 나선 경사로의 판정: 경사로 높이(해석식), 설 수 있는 바닥, 막는 면, 카메라 가림, 홀 밖에서 돌아올 때 옮길 자리.
// three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 치수는 config/hall.ts.
//
// 경사로는 축 둘레를 도는 띠(반지름 innerRadius ~ innerRadius + width)이고, 바닥에서 시작한 방위로부터 돈 각(sweep)에
// 비례해 오릅니다. 위에서 보면 한 자리(x, z) 위에 바퀴가 여러 겹(6m 간격) 겹치므로, 높이는 바퀴마다 하나씩 나옵니다.
// 캐릭터가 설 바닥은 "발 높이(+ 턱)보다 낮거나 같은 면 가운데 가장 높은 것"이라 겹친 바퀴 중 바로 아래 바퀴가 골라집니다.

import { ERA_SWITCH, HALL, HALL_SHAFT, RAMP } from "../config/hall.ts";
import type { Collider, WalkArea } from "./character.ts";
import { hash01 } from "./quat.ts";

const TAU = Math.PI * 2;

/** 경사로가 시작에서 끝까지 도는 각(라디안) */
export const RAMP_SWEEP = TAU * RAMP.turns;
export const RAMP_OUTER = RAMP.innerRadius + RAMP.width;

/** 방위: +z가 0, +x가 π/2(atan2(x, z)). config/hall.ts의 startAngle과 같은 기준입니다. */
export function azimuth(x: number, z: number): number {
  return Math.atan2(x, z);
}

/** 돈 각(sweep, 0 ~ RAMP_SWEEP)의 경사로 윗면 높이 */
export function rampHeightAt(sweep: number): number {
  return (RAMP.rise * Math.min(RAMP_SWEEP, Math.max(0, sweep))) / RAMP_SWEEP;
}

/** 이 방위가 시작 방위에서 오르는 쪽으로 몇 라디안 떨어져 있는지(0 이상 2π 미만). 첫 바퀴의 sweep입니다. */
export function baseSweep(x: number, z: number): number {
  const turned = (azimuth(x, z) - RAMP.startAngle) * RAMP.direction;
  return ((turned % TAU) + TAU) % TAU;
}

/** (x, z) 위의 경사로 바퀴마다의 sweep(아래 바퀴부터). 방위만 보므로 반지름과는 상관이 없습니다. */
export function rampSweeps(x: number, z: number): number[] {
  const sweeps: number[] = [];
  for (let s = baseSweep(x, z); s <= RAMP_SWEEP + 1e-9; s += TAU) sweeps.push(s);
  return sweeps;
}

/** 단단한 구간 하나(세로 [lo, hi]). 경사로 판이나 난간벽입니다. */
export interface Solid {
  lo: number;
  hi: number;
}

/**
 * (x, z)에 반지름 bodyRadius인 몸이 서 있을 때 겹치는 경사로의 단단한 구간들. 판은 띠 안쪽 끝~바깥 끝, 난간벽은 안쪽 끝(탑 쪽)의
 * parapetThickness 폭입니다. 바깥 끝은 홀 벽에 붙어 있어 난간벽이 없습니다(벽이 걷는 경계, 미래 세계에서는 열린 끝).
 * 몸의 반지름만큼 띠를 넓혀 보므로 가장자리에 반쯤 걸쳐도 그 위에 서거나 막힙니다(상자 충돌과 같은 규칙).
 * 방위는 몸 가운데의 것만 봅니다(경사로가 아주 완만해서 몸 폭 안의 높이 차는 2cm 안쪽).
 */
export function rampSolids(x: number, z: number, bodyRadius = 0): Solid[] {
  const r = Math.hypot(x, z);
  const near = r - bodyRadius;
  const far = r + bodyRadius;
  if (far < RAMP.innerRadius || near > RAMP_OUTER) return [];
  const onInner = far >= RAMP.innerRadius && near <= RAMP.innerRadius + RAMP.parapetThickness;
  const solids: Solid[] = [];
  for (const sweep of rampSweeps(x, z)) {
    const h = rampHeightAt(sweep);
    const top = onInner ? h + RAMP.parapetHeight : h;
    solids.push({ lo: h - RAMP.thickness, hi: top });
  }
  return solids;
}

/**
 * 경사로에서 설 수 있는 가장 높은 면: 발 높이 feet + 턱(step)보다 높지 않은 면 가운데 가장 높은 것. 없으면 -Infinity입니다.
 * 겹친 바퀴가 있으면 캐릭터의 지금 높이 바로 아래 바퀴가 골라집니다(위 바퀴는 머리 위, 아래 바퀴는 그 밑).
 */
export function rampFloor(x: number, z: number, feet: number, step: number, bodyRadius = 0): number {
  return solidsFloor(rampSolids(x, z, bodyRadius), feet, step);
}

/** 발 높이 feet, 키 height인 몸이 (x, z)에서 경사로의 옆면(판의 가장자리, 난간벽)에 막히는지 */
export function rampBlocks(x: number, z: number, feet: number, step: number, height: number, bodyRadius = 0): boolean {
  return solidsBlock(rampSolids(x, z, bodyRadius), feet, step, height);
}

/** 단단한 구간들 가운데 발 높이 feet + 턱보다 높지 않은 가장 높은 윗면(없으면 -Infinity) */
export function solidsFloor(solids: readonly Solid[], feet: number, step: number): number {
  let best = -Infinity;
  for (const solid of solids) if (solid.hi <= feet + step && solid.hi > best) best = solid.hi;
  return best;
}

/** 단단한 구간이 몸(발 + 턱 ~ 발 + 키)과 세로로 겹치는지 */
export function solidsBlock(solids: readonly Solid[], feet: number, step: number, height: number): boolean {
  return solids.some((solid) => solid.hi > feet + step && solid.lo < feet + height);
}

/** 경사로 끝(15m)의 막이 벽 위치: 끝 방위의 띠 가운데 */
export function rampEnd(): { x: number; z: number; yaw: number; height: number } {
  const angle = RAMP.startAngle + RAMP.direction * RAMP_SWEEP;
  const r = RAMP.innerRadius + RAMP.width / 2;
  return { x: Math.sin(angle) * r, z: Math.cos(angle) * r, yaw: angle, height: RAMP.rise };
}

/**
 * 경사로 끝의 막이 벽(상자 충돌체): 끝 방위 바로 다음에 띠 폭만큼 가로질러 세웁니다. 끝에서 걸어 나가 15m 아래로 떨어지지 않게 합니다.
 * 상자의 x축(Y축 회전 yaw로 돌린 (cos, −sin))이 끝 방위의 접선이 되도록 yaw를 끝 방위로 둡니다.
 */
export function rampEndCollider(): Collider {
  const end = rampEnd();
  const half = 0.15;
  const r = RAMP.innerRadius + RAMP.width / 2;
  const along = RAMP.direction * half;
  return {
    kind: "box",
    x: Math.sin(end.yaw) * r + Math.cos(end.yaw) * along,
    z: Math.cos(end.yaw) * r - Math.sin(end.yaw) * along,
    halfX: half,
    halfZ: RAMP.width / 2,
    yaw: end.yaw,
    yMin: end.height - RAMP.thickness,
    yMax: end.height + RAMP.endWallHeight,
  };
}

/** 캐릭터 이동에 넘기는 걷는 영역. 홀 벽 안(반지름 wallRadius)이고 경사로가 바닥과 막는 면을 더합니다. */
export interface HallTuning {
  radius: number;
  height: number;
  stepHeight: number;
}

/**
 * extra는 시기에 따라 생기는 다른 면(복원 중 비계 발판, lib/restoration의 scaffoldSolids)입니다. 경사로와 같은 규칙으로 서고 막힙니다.
 * 처음부터 그 안에 있으면 막지 않는 규칙(lib/character의 stepCharacter)도 같습니다.
 */
export function hallWalkArea(
  character: HallTuning,
  withWall: boolean,
  worldRadius: number,
  extra?: (x: number, z: number, bodyRadius: number) => Solid[],
): WalkArea {
  const solids = (x: number, z: number) => {
    const ramp = rampSolids(x, z, character.radius);
    return extra ? ramp.concat(extra(x, z, character.radius)) : ramp;
  };
  return {
    radius: withWall ? HALL.wallRadius : worldRadius,
    floor: (x, z, feet) => solidsFloor(solids(x, z), feet, character.stepHeight),
    blocks: (x, z, feet) => solidsBlock(solids(x, z), feet, character.stepHeight, character.height),
  };
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * from(시선 목표)에서 to(카메라 자리)까지 가는 선분이 홀(벽·천장)과 경사로에 막히는지. lib/character의 clearFraction과 같은 방식으로
 * 막히지 않으면 1, 막히면 막히기 직전까지의 비율입니다. withWall이 false면(미래 세계) 경사로만 봅니다.
 */
export function hallClearFraction(from: Point, to: Point, withWall: boolean, withRamp: boolean, margin = 0.2, samples = 16): number {
  for (let index = 1; index <= samples; index++) {
    const t = index / samples;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;
    const z = from.z + (to.z - from.z) * t;
    if (withWall) {
      const r = Math.hypot(x, z);
      if (r > HALL.wallRadius - margin || y > HALL.ceiling - margin) return (index - 1) / samples;
    }
    if (withRamp && rampSolids(x, z, margin).some((solid) => y >= solid.lo - margin && y <= solid.hi + margin)) {
      return (index - 1) / samples;
    }
  }
  return 1;
}

/** 미래 세계에서 홀로 돌아올 때, 캐릭터가 홀 벽 밖에 있는지(몸이 벽에 걸쳐도 밖으로 봄) */
export function outsideHall(x: number, z: number, bodyRadius: number): boolean {
  return Math.hypot(x, z) > HALL.wallRadius - bodyRadius;
}

/**
 * 홀 밖의 캐릭터를 옮길 홀 안쪽 바닥(y = 0): 같은 방위의 탑과 경사로 사이 빈 바닥(rescueRadius). 이 자리는 미래 탑의 밑동·디딤돌(약 9.3m)과
 * 경사로 안쪽 끝(13.5m) 사이라 경사로에 막히지 않고 되감기 연출 중에도 탑에 박히지 않습니다. 벽 가까이(경사로 아래)로 옮기면 추적 카메라가
 * 벽에 붙어 화면이 벽으로 찼습니다.
 */
export function rescuePoint(x: number, z: number): { x: number; z: number } {
  const angle = Math.hypot(x, z) > 1e-6 ? azimuth(x, z) : 0;
  return { x: Math.sin(angle) * ERA_SWITCH.rescueRadius, z: Math.cos(angle) * ERA_SWITCH.rescueRadius };
}

/** 발 높이 feet로 (x, z)에 선 몸이 경사로 판 위에 있는지(띠 안이고, 어느 바퀴의 윗면과 tolerance 안). 추적 카메라의 시점 따라 돌기가 씁니다. */
export function onRamp(x: number, z: number, feet: number, tolerance = 0.15): boolean {
  const r = Math.hypot(x, z);
  if (r < RAMP.innerRadius || r > RAMP_OUTER) return false;
  return rampSweeps(x, z).some((sweep) => Math.abs(rampHeightAt(sweep) - feet) <= tolerance);
}

// ---------- 천창의 빛기둥 ----------

/**
 * 빛기둥 안의 한 점. s는 높이 몫(0 천창 = 천장 높이, 1 바닥), u·v는 가로 몫(−1 ~ 1, 천창의 x·z 변 방향).
 * 단면은 늘 x·z에 나란한 정사각형이고, 가운데는 내려갈수록 azimuth 쪽으로 ceiling × tan(tilt)만큼 밀리며 폭은 천창에서 천창 × spread로 넓어집니다.
 */
export function shaftPoint(s: number, u: number, v: number, config = HALL_SHAFT, hall = HALL): [number, number, number] {
  const shift = hall.ceiling * Math.tan((config.tilt * Math.PI) / 180) * s;
  const half = (hall.skylight / 2) * (1 + (config.spread - 1) * s);
  return [Math.sin(config.azimuth) * shift + u * half, hall.ceiling * (1 - s), Math.cos(config.azimuth) * shift + v * half];
}

/** 먼지 한 알의 고정 값(번호만의 함수) */
export interface DustMote {
  /** 처음 높이 몫(band 안), 가로 몫 */
  s: number;
  u: number;
  v: number;
  /** 맴도는 빠르기(rad/s)와 위상 둘, 지름(m) */
  speed: number;
  phase: number;
  glint: number;
  size: number;
}

export function dustMotes(config = HALL_SHAFT.dust): DustMote[] {
  const pick = (i: number, k: number) => hash01(config.seed * 131 + i * 17 + k);
  const between = ([a, b]: readonly [number, number], t: number) => a + (b - a) * t;
  return Array.from({ length: config.count }, (_, i) => ({
    s: between(config.band, pick(i, 1)),
    u: between([-0.85, 0.85], pick(i, 2)),
    v: between([-0.85, 0.85], pick(i, 3)),
    speed: between(config.speed, pick(i, 4)),
    phase: pick(i, 5) * Math.PI * 2,
    glint: pick(i, 6) * Math.PI * 2,
    size: between(config.size, pick(i, 7)),
  }));
}

/**
 * 시각 t(초)의 먼지 한 알: 높이 몫 s(천천히 가라앉다 band 아래 끝에서 위 끝으로 돌아감), 가로 몫 u·v(제자리에서 맴돎, ±0.95 안),
 * 빛 glow(0~1: 반짝임 × band 끝에서 스러짐). 시각만의 함수라 동작 줄이기에서는 t = 0으로 멈춥니다.
 */
export function dustAt(mote: DustMote, t: number, config = HALL_SHAFT.dust, hall = HALL): { s: number; u: number; v: number; glow: number } {
  const [b0, b1] = config.band;
  const length = b1 - b0;
  const fallen = (config.fall * t) / hall.ceiling;
  const s = b0 + ((((mote.s - b0 + fallen) % length) + length) % length);
  const half = hall.skylight / 2;
  const swirl = config.drift / half;
  const clampU = (n: number) => Math.max(-0.95, Math.min(0.95, n));
  const u = clampU(mote.u + swirl * Math.sin(mote.speed * t + mote.phase));
  const v = clampU(mote.v + swirl * Math.cos(mote.speed * 0.83 * t + mote.phase * 1.7));
  const edge = Math.min(1, (s - b0) / 0.06, (b1 - s) / 0.06);
  const twinkle = 1 - config.twinkle * (0.5 + 0.5 * Math.sin(mote.speed * 9 * t + mote.glint));
  return { s, u, v, glow: Math.max(0, edge) * twinkle };
}
