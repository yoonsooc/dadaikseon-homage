// Phase 13c의 순수 계산: 깨기(X 길게)의 게이지와 금이 번지는 거리, 봇 점령 잠금, 안테나의 "신호 끊기" 뒤 탈출 결말의 시간표
// (화면이 위에서부터 깨짐 → 암전 → 탑이 무너짐 → 갇혀 있던 사람들이 나옴 → 봇이 하나씩 사라짐 → 질문), 무너진 TV 더미의 자세와 충돌체,
// 쓰러진 TV의 기울어진 상자를 걷기 충돌체(요 상자)로 어림하기, NPC의 안내 자리, 탈출 연출의 카메라.
// 탈출의 모든 모습은 연출 시작부터의 시각 E만의 함수라 건너뛰기·동작 줄이기(바로 끝 상태)·되감기(7b 앞에서 모두 지움)가 저절로 맞습니다.
// three.js·DOM에 기대지 않아 node --test로 검증합니다. 값은 config/escape.ts.

import { BREAK, ESCAPE, GUIDE, OCCUPY, PEOPLE } from "../config/escape.ts";
import type { Collider } from "./character.ts";
import { clamp01, hash01, lerp, rotate, smooth, type Quat, type Vec3 } from "./quat.ts";

export type EscapePhase = "idle" | "running" | "done";

const GRAVITY = 9.81;

// ---------- 깨기: 길게 누르기 ----------

export interface HoldState {
  /** 게이지(0~1) */
  value: number;
  /** 한 번 터진 뒤 손을 뗄 때까지 다시 차지 않음 */
  latched: boolean;
}

export const HOLD_IDLE: HoldState = { value: 0, latched: false };

/**
 * 한 프레임의 길게 누르기. 대상이 있고(available) 누르고 있으면 holdSeconds 동안 0 → 1로 차고, 1에 닿는 프레임에 fired가 참입니다.
 * 떼거나 대상이 없어지면 바로 0. 터진 뒤에는 손을 뗄 때까지 다시 차지 않습니다(누른 채 다음 화면으로 걸어가도 저절로 깨지 않음).
 */
export function stepHold(state: HoldState, held: boolean, available: boolean, dt: number, holdSeconds: number = BREAK.holdSeconds): { state: HoldState; fired: boolean } {
  if (!held) return { state: HOLD_IDLE, fired: false };
  if (state.latched || !available) return { state: { value: 0, latched: state.latched }, fired: false };
  const value = Math.min(1, state.value + Math.max(0, dt) / holdSeconds);
  if (value >= 1) return { state: { value: 0, latched: true }, fired: true };
  return { state: { value, latched: false }, fired: false };
}

/** 깬 화면에서 since초 뒤 금이 번진 거리(m). 버블의 근원이면 더 멀리 번집니다. */
export function crackRadius(since: number, source: boolean, config = BREAK): number {
  if (!(since >= 0)) return -1;
  return Math.min(source ? config.sourceRadius : config.radius, config.spreadSpeed * since);
}

// ---------- 봇 점령 잠금 ----------

export interface OccupyState {
  locked: boolean;
  /** 둘러싸인 채 서 있던 시간(s) */
  dwell: number;
}

export const OCCUPY_IDLE: OccupyState = { locked: false, dwell: 0 };

/**
 * 점령 잠금의 한 스텝. 노이즈가 없으면(7b 앞으로 되감음, 미래 전환·탈출 중) 바로 풀리고, 잠긴 뒤에는 그때까지 풀리지 않습니다(시나리오 0절:
 * "스크롤로 이전 탑 버전으로 되돌려야 풀린다"). 잠기려면 점령 비율이 lockAt 이상인 채 캐릭터가 stillSpeed보다 느리게 dwell초 있어야 합니다
 * (부지런히 걷는 사람은 봇이 걷기보다 느려 피할 수 있음).
 */
export function stepOccupation(
  state: OccupyState,
  sample: { active: boolean; ratio: number; speed: number; dt: number },
  config = OCCUPY,
): OccupyState {
  if (!sample.active) return OCCUPY_IDLE;
  if (state.locked) return state;
  const surrounded = sample.ratio >= config.lockAt && sample.speed < config.stillSpeed;
  const dwell = surrounded ? state.dwell + Math.max(0, sample.dt) : 0;
  return { locked: dwell >= config.dwell, dwell };
}

// ---------- 안테나 ----------

export interface TierLike {
  yMin: number;
  yMax: number;
  outerRadius: number;
}

/** 캐릭터가 안테나(첨탑 끝, 맨 위 단의 턱 위)에 닿았는지 */
export function atAntenna(x: number, y: number, z: number, tiers: readonly TierLike[], config = ESCAPE.antenna): boolean {
  const top = tiers.at(-1);
  if (!top) return false;
  return y >= top.yMax - config.minDrop && Math.hypot(x, z) <= Math.min(config.reach, top.outerRadius + 0.3);
}

// ---------- 시간표 ----------

const window01 = (e: number, [a, b]: readonly [number, number]) => clamp01((e - a) / (b - a));

/** 화면 전체 암전(0~1): 암전 구간의 앞 0.3초에 덮고 끝 0.35초에 걷힘 */
export function escapeShade(e: number, config = ESCAPE): number {
  const [a, b] = config.blackout;
  if (e <= a || e >= b) return 0;
  if (e < a + 0.3) return (e - a) / 0.3;
  if (e > b - 0.35) return (b - e) / 0.35;
  return 1;
}

/** 캐릭터를 땅으로 옮기고 카메라를 넓은 자리로 컷하는 시각(암전의 한가운데) */
export const escapeCutAt = (config = ESCAPE) => (config.blackout[0] + config.blackout[1]) / 2;

/** 탑(TvTower)을 숨기고 무너지는 더미로 바꾸는 시각 */
export const towerDownAt = (config = ESCAPE) => config.collapse[0];

/** 높이 y(꼭대기 top)의 화면이 깨지는 시각. 위에서부터 */
export function shatterAt(y: number, top: number, config = ESCAPE): number {
  const [a, b] = config.shatter;
  return a + (b - a) * clamp01(1 - y / Math.max(1e-6, top));
}

/** 땅의 자리: 캐릭터가 있던 방위로 groundDistance만큼(시작 화면처럼 탑을 바라봄) */
export function escapeGroundSpot(x: number, z: number, config = ESCAPE): { x: number; z: number; yaw: number } {
  const azimuth = Math.hypot(x, z) > 1e-3 ? Math.atan2(x, z) : 0;
  const d = config.groundDistance;
  return { x: Math.sin(azimuth) * d, z: Math.cos(azimuth) * d, yaw: azimuth + Math.PI };
}

// ---------- 무너지는 TV 더미 ----------

export interface TowerTvLike {
  position: Vec3;
  /** 화면이 보는 방위(rad) */
  yaw: number;
  scale: number;
  /** 몇 칸짜리 TV인지(보통 1, 큰 TV 2·3) */
  size: number;
}

export interface ChassisLike {
  width: number;
  height: number;
  depth: number;
}

/** 내려앉은 모습: 0 똑바로 섬, 1 화면이 하늘을 봄(뒤로 누움), 2 옆으로 누움 */
export type RestOrient = 0 | 1 | 2;

export interface RubblePlan {
  index: number;
  start: Vec3;
  yaw0: number;
  /** 떨어지기 시작하는 E */
  at: number;
  velocity: Vec3;
  /** 내려앉는 데 걸리는 시간(s) */
  duration: number;
  rest: { position: Vec3; yaw: number; pitch: number; roll: number; orient: RestOrient };
  /** 내려앉은 상자의 반 치수(요 회전 좌표계: x, 세로, z) */
  half: Vec3;
}

/** 내려앉은 모습에 따른 요 좌표계의 반 치수 */
export function restHalf(chassis: ChassisLike, scale: number, size: number, orient: RestOrient): Vec3 {
  const w = (chassis.width * size * scale) / 2;
  const h = (chassis.height * size * scale) / 2;
  const d = (chassis.depth * scale) / 2;
  if (orient === 1) return [w, d, h];
  if (orient === 2) return [h, w, d];
  return [w, h, d];
}

/** 무너진 단의 턱 판 높이: 단 i(0이 밑)가 주저앉은 뒤의 윗면 */
export const plateTop = (i: number, config = ESCAPE) => (i + 1) * config.plateStack;

/** 축에서 r만큼 떨어진 곳의 주저앉은 판 높이(그 반지름을 덮는 단 수 × 판 두께) */
export function plateHeightAt(r: number, tiers: readonly TierLike[], config = ESCAPE): number {
  let count = 0;
  for (const tier of tiers) if (tier.outerRadius >= r) count++;
  return count * config.plateStack;
}

/**
 * 탑의 TV마다 떨어지는 계획: 위의 TV부터 collapse 구간 안에 떨어지기 시작해, 바깥(축에서 먼 쪽)으로 kick만큼 튀어 탄도로 내려앉습니다.
 * 내려앉는 자리는 격자 칸(cell)마다 앞에 내려앉은 TV 위에 쌓이고(무너진 판 위면 판 위에서부터), 모습은 셋 가운데 하나(고정 난수)입니다.
 * 결정적이라 되감기·새로 고침에도 같습니다.
 */
export function rubblePlans(tvs: readonly TowerTvLike[], tiers: readonly TierLike[], chassis: ChassisLike, config = ESCAPE): RubblePlan[] {
  const top = Math.max(1e-6, ...tvs.map((tv) => tv.position[1]));
  const [c0, c1] = config.collapse;
  const [k0, k1] = config.kick;
  const draft = tvs.map((tv, index) => {
    const [x, y, z] = tv.position;
    const r = Math.hypot(x, z) || 1;
    const out: Vec3 = [x / r, 0, z / r];
    const tangent: Vec3 = [out[2], 0, -out[0]];
    const kick = lerp(k0, k1, hash01(index * 7 + 3));
    const side = (hash01(index * 11 + 5) - 0.5) * 0.7;
    const velocity: Vec3 = [out[0] * kick + tangent[0] * side, 0.6 + hash01(index * 13 + 1) * 0.6, out[2] * kick + tangent[2] * side];
    const at = c0 + (c1 - c0) * (0.82 * clamp01(1 - y / top) + 0.18 * hash01(index * 17 + 9));
    const pick = hash01(index * 19 + 2);
    // 큰 TV(2×2·3×3)는 눕혀서(서 있으면 더미 위로 2m 넘게 솟음)
    const orient: RestOrient = tv.size > 1 ? 1 : pick < 0.34 ? 0 : pick < 0.72 ? 1 : 2;
    const half = restHalf(chassis, tv.scale, tv.size, orient);
    const t0 = fallTime(y, velocity[1], half[1]);
    return { index, tv, velocity, at, orient, half, land: [x + velocity[0] * t0, z + velocity[2] * t0] as const, t0 };
  });
  // 내려앉는 차례대로 칸마다 쌓음. 한 칸이 pileMax보다 높아지면 바깥쪽 칸으로 밀려 굴러감(같은 열의 TV가 한 칸에 탑처럼 쌓이지 않게)
  const columns = new Map<string, number>();
  const rests = new Array<{ x: number; z: number; y: number }>(draft.length);
  const order = draft.map((_, i) => i).sort((a, b) => draft[a].at + draft[a].t0 - (draft[b].at + draft[b].t0) || a - b);
  for (const i of order) {
    const d = draft[i];
    const r0 = Math.hypot(d.land[0], d.land[1]) || 1;
    const ux = d.land[0] / r0;
    const uz = d.land[1] / r0;
    let x = d.land[0];
    let z = d.land[1];
    let floor = 0;
    let key = "";
    for (let k = 0; k < 24; k++) {
      x = d.land[0] + ux * config.cell * k;
      z = d.land[1] + uz * config.cell * k;
      key = `${Math.round(x / config.cell)},${Math.round(z / config.cell)}`;
      const base = plateHeightAt(Math.hypot(x, z), tiers, config);
      floor = Math.max(columns.get(key) ?? 0, base);
      if (floor - base < config.pileMax) break;
    }
    rests[i] = { x, z, y: floor + d.half[1] };
    columns.set(key, floor + d.half[1] * 2);
  }
  return draft.map((d, i) => {
    const rest = rests[i];
    const duration = fallTime(d.tv.position[1] - rest.y + d.half[1], d.velocity[1], d.half[1]);
    // 수평 빠르기는 내려앉을 자리에 닿도록 맞춤(밀려 굴러간 만큼)
    const velocity: Vec3 = [(rest.x - d.tv.position[0]) / duration, d.velocity[1], (rest.z - d.tv.position[2]) / duration];
    const yaw = d.tv.yaw + (hash01(i * 23 + 7) - 0.5) * 2.4;
    return {
      index: d.index,
      start: d.tv.position,
      yaw0: d.tv.yaw,
      at: d.at,
      velocity,
      duration,
      rest: {
        position: [rest.x, rest.y, rest.z],
        yaw,
        pitch: d.orient === 1 ? -Math.PI / 2 : 0,
        roll: d.orient === 2 ? Math.PI / 2 : 0,
        orient: d.orient,
      },
      half: d.half,
    };
  });
}

/** 가운데 높이 y에서 처음 위 빠르기 vy로 던졌을 때 가운데가 half(바닥 위 반 높이)에 닿기까지의 시간 */
function fallTime(y: number, vy: number, half: number): number {
  const h = Math.max(0, y - half);
  return (vy + Math.sqrt(vy * vy + 2 * GRAVITY * h)) / GRAVITY;
}

export interface RubblePose {
  position: Vec3;
  /** Euler YXZ */
  yaw: number;
  pitch: number;
  roll: number;
  /** 0 제자리, 0~1 떨어지는 중, 1 내려앉음 */
  progress: number;
}

/** E에서 TV 하나의 자세. 떨어지기 전에는 탑의 제자리, 내려앉은 뒤에는 쉬는 자세 */
export function rubblePose(plan: RubblePlan, e: number): RubblePose {
  const t = e - plan.at;
  if (t <= 0) return { position: plan.start, yaw: plan.yaw0, pitch: 0, roll: 0, progress: 0 };
  if (t >= plan.duration) return { ...plan.rest, progress: 1 };
  const k = t / plan.duration;
  const [x, y, z] = plan.start;
  const [vx, vy, vz] = plan.velocity;
  const spin = smooth(k);
  return {
    position: [x + vx * t, Math.max(plan.rest.position[1], y + vy * t - 0.5 * GRAVITY * t * t), z + vz * t],
    yaw: lerp(plan.yaw0, plan.rest.yaw, spin),
    pitch: lerp(0, plan.rest.pitch, spin),
    roll: lerp(0, plan.rest.roll, spin),
    progress: k,
  };
}

/** 내려앉은 TV의 걷기 충돌체(요 상자) */
export function rubbleCollider(plan: RubblePlan): Collider {
  const [x, y, z] = plan.rest.position;
  return { kind: "box", x, z, halfX: plan.half[0], halfZ: plan.half[2], yaw: plan.rest.yaw, yMin: y - plan.half[1], yMax: y + plan.half[1] };
}

/** 단 i(0이 밑)의 주저앉는 정도(0~1). 위의 단부터 */
export function tierSink(i: number, count: number, e: number, config = ESCAPE): number {
  const [a, b] = config.sink;
  const span = b - a;
  const start = a + span * 0.6 * (1 - i / Math.max(1, count - 1));
  return smooth((e - start) / (span * 0.4));
}

/** 주저앉은 단의 걷기 충돌체: 판 두께만큼 겹친 원기둥 */
export function plateColliders(tiers: readonly TierLike[], config = ESCAPE): Collider[] {
  return tiers.map((tier, i) => ({ kind: "cylinder", x: 0, z: 0, radius: tier.outerRadius, yMin: i * config.plateStack, yMax: plateTop(i, config) }));
}

// ---------- 갇혀 있던 사람들 ----------

export interface PersonPlan {
  /** 나오는 방위(rad) */
  azimuth: number;
  /** 걷기 시작하는 E */
  at: number;
  from: number;
  to: number;
  scale: number;
}

/** 사람 n명의 계획: 방위를 고르게 나누고 조금씩 흔들어, people 구간 앞쪽에 차례로 밑동의 더미에서 나와 고리까지 걷습니다. */
export function peoplePlans(n: number, config = ESCAPE, people = PEOPLE): PersonPlan[] {
  const [p0, p1] = config.people;
  return Array.from({ length: n }, (_, j) => ({
    azimuth: (j / Math.max(1, n)) * Math.PI * 2 + (hash01(j * 31 + 4) - 0.5) * (Math.PI / Math.max(1, n)),
    at: p0 + (p1 - p0) * 0.5 * hash01(j * 37 + 8),
    from: people.emerge,
    to: lerp(people.ring[0], people.ring[1], hash01(j * 41 + 6)),
    scale: lerp(people.scale[0], people.scale[1], hash01(j * 43 + 1)),
  }));
}

/** E에서 사람 하나의 자리. 나오기 전에는 보이지 않고, 다 걸은 뒤에는 탑(더미) 쪽을 돌아보고 섭니다. */
export function personPose(plan: PersonPlan, e: number, people = PEOPLE): { x: number; z: number; heading: number; walking: boolean; visible: boolean } {
  const t = e - plan.at;
  const sin = Math.sin(plan.azimuth);
  const cos = Math.cos(plan.azimuth);
  if (t < 0) return { x: sin * plan.from, z: cos * plan.from, heading: plan.azimuth, walking: false, visible: false };
  const r = Math.min(plan.to, plan.from + people.walkSpeed * t);
  const walking = r < plan.to;
  return { x: sin * r, z: cos * r, heading: walking ? plan.azimuth : plan.azimuth + Math.PI, walking, visible: true };
}

// ---------- 봇이 하나씩 사라짐 ----------

/** 차례 rank(0이 캐릭터에게 가장 가까움)의 봇이 사라지기 시작하는 E. n마리를 bots 구간에 고르게 */
export function botVanishAt(rank: number, n: number, config = ESCAPE): number {
  const [a, b] = config.bots;
  return a + ((b - a) * rank) / Math.max(1, n - 1);
}

/** 사라지는 봇의 크기 배율(1 → 0, 0.25초) */
export const vanishScale = (e: number, at: number) => 1 - clamp01((e - at) / 0.25);

// ---------- 카메라 ----------

export interface Shot {
  position: Vec3;
  target: Vec3;
  fov: number;
}

/**
 * 탈출 연출의 카메라(E의 함수). 처음(컷 전)에는 추적 자세에서 캐릭터 바깥 위로 물러나 아래로 깨져 내려가는 화면을 내려다보고,
 * 암전 한가운데(escapeCutAt)에 넓은 자리(땅의 자리 뒤, 탑 전체가 보임)로 컷해 천천히 돌며, cameraBack 구간에 추적 자세로 돌아옵니다.
 * follow는 그 프레임의 추적 자세, spot은 땅의 자리 방위(rad), player는 캐릭터 발.
 */
export function escapeShot(e: number, follow: Shot, azimuth: number, player: Vec3, top: number, config = ESCAPE): { shot: Shot; weight: number } {
  const cut = escapeCutAt(config);
  if (e < cut) {
    // 탑 바깥(복제·하늘 판보다 먼 반지름)의 꼭대기 높이에서, 깨짐이 내려가는 탑 몸통을 내려다봄
    const k = smooth(e / Math.max(0.1, config.blackout[0]));
    const high: Shot = {
      position: [Math.sin(azimuth) * config.high.distance, top + config.high.lift, Math.cos(azimuth) * config.high.distance],
      target: [0, Math.max(0, top - config.high.drop), 0],
      fov: config.wide.fov,
    };
    return { shot: blendShot(follow, high, k), weight: k };
  }
  const { distance, height, aim, orbit, fov, near } = config.wide;
  const spin = orbit * smooth((e - cut) / (config.cameraBack[0] - cut));
  const a = azimuth + spin;
  // 무너진 뒤에는 낮아진 더미와 걸어 나오는 사람들 쪽으로 다가감
  const dolly = smooth((e - config.collapse[1]) / (config.cameraBack[0] - config.collapse[1]));
  const d = lerp(distance, near.distance, dolly);
  const wide: Shot = { position: [Math.sin(a) * d, lerp(height, near.height, dolly), Math.cos(a) * d], target: [0, lerp(aim, near.aim, dolly), 0], fov };
  const back = smooth(window01(e, config.cameraBack));
  return { shot: blendShot(wide, follow, back), weight: 1 - back };
}

function blendShot(a: Shot, b: Shot, t: number): Shot {
  return {
    position: [lerp(a.position[0], b.position[0], t), lerp(a.position[1], b.position[1], t), lerp(a.position[2], b.position[2], t)],
    target: [lerp(a.target[0], b.target[0], t), lerp(a.target[1], b.target[1], t), lerp(a.target[2], b.target[2], t)],
    fov: lerp(a.fov, b.fov, t),
  };
}

// ---------- 쓰러진 TV를 걷기 충돌체로 ----------

/**
 * 돌아간 상자(가운데 center, 사원수 q, 반 치수 half)를 걷기 충돌체(요 상자 + 높이 구간)로 어림합니다. 가장 수직에 가까운 축을 세로로 보고,
 * 나머지 축 하나의 수평 방향을 요로 둔 뒤, 그 방향과 직각 방향으로 상자가 덮는 폭(지지 함수)을 반 치수로 씁니다. 높이는 상자의 세로 경계입니다.
 * 기울어진 TV는 실제보다 조금 크게 막습니다(위에 서면 가장 높은 모서리 높이에 섬).
 */
export function restingBox(center: Vec3, q: Quat, half: Vec3): Collider {
  const axes: Vec3[] = [rotate(q, [1, 0, 0]), rotate(q, [0, 1, 0]), rotate(q, [0, 0, 1])];
  let up = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(axes[k][1]) > Math.abs(axes[up][1])) up = k;
  const extentY = axes.reduce((sum, axis, k) => sum + Math.abs(axis[1]) * half[k], 0);
  const along = up === 0 ? 1 : 0;
  let dx = axes[along][0];
  let dz = axes[along][2];
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) {
    dx = 1;
    dz = 0;
  } else {
    dx /= length;
    dz /= length;
  }
  // 요 θ: 상자의 로컬 X가 (cos θ, 0, −sin θ)
  const yaw = Math.atan2(-dz, dx);
  const px: Vec3 = [dx, 0, dz];
  const pz: Vec3 = [-dz, 0, dx];
  // 로컬 Z = (sin θ, 0, cos θ) = (−dz, 0, dx)
  const support = (dir: Vec3) => axes.reduce((sum, axis, k) => sum + Math.abs(axis[0] * dir[0] + axis[2] * dir[2]) * half[k], 0);
  return { kind: "box", x: center[0], z: center[2], halfX: support(px), halfZ: support(pz), yaw, yMin: center[1] - extentY, yMax: center[1] + extentY };
}

// ---------- NPC 안내 ----------

/**
 * 7b에서 NPC가 서는 자리: 캐릭터에서 안테나로 오르는 길(계단 어귀) 쪽으로 distance만큼, 그 길을 바라봄. 캐릭터가 탑 위에 올라가 있으면 계단 어귀에서 기다림.
 */
export function guideSpot(player: { x: number; y: number; z: number }, entrance: { x: number; z: number }, config = GUIDE): { x: number; z: number; yaw: number } {
  const dx = entrance.x - player.x;
  const dz = entrance.z - player.z;
  const d = Math.hypot(dx, dz);
  if (player.y > 0.6 || d < config.distance + 0.4) return { x: entrance.x, z: entrance.z, yaw: Math.atan2(-entrance.x, -entrance.z) };
  const ux = dx / d;
  const uz = dz / d;
  // 길에서 옆으로 비켜 서(side) 추적 카메라에서 캐릭터에 가리지 않게
  return { x: player.x + ux * config.distance - uz * config.side, z: player.z + uz * config.distance + ux * config.side, yaw: Math.atan2(ux, uz) };
}

/** NPC에게 말을 걸었을 때의 한 줄 */
export function guideLine(context: { escape: EscapePhase; noise: boolean; broke: boolean; atAntenna: boolean }, lines = GUIDE.lines): string | null {
  if (context.escape === "done") return lines.done;
  if (context.escape === "running") return lines.escape;
  if (!context.noise) return null;
  if (context.atAntenna) return lines.atAntenna;
  return context.broke ? lines.toAntenna : lines.breakFirst;
}

/** 목록에서 (x, z)를 둘레로 반지름 radius 안에 걸치는 충돌체만(캐릭터 둘레만 걷기·카메라 가림 판정에 넣어 비용을 줄임) */
export function collidersNear(list: readonly Collider[], x: number, z: number, radius: number): Collider[] {
  return list.filter((c) => {
    const reach = c.kind === "cylinder" ? c.radius : Math.hypot(c.halfX, c.halfZ);
    return Math.hypot(c.x - x, c.z - z) <= radius + reach;
  });
}
