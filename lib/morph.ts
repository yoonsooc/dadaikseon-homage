// 원작 탑(1,003대) → 미래 탑(901대)의 변형. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/transition.ts의 MORPH.
//
// - 짝짓기: 두 탑의 TV를 높이 순으로 늘어놓고(아래가 먼저), 원작에서 고르게 102대를 뺀 901대를 미래의 901칸에 차례로 줍니다.
//   높이 순서를 30개 띠로 나누고 띠 안에서는 방위 순으로 짝을 지어, 아래 TV는 아래로, 같은 쪽의 TV는 같은 쪽으로 가며 탑이 부풀어 오르듯 자랍니다.
// - 시간: 연출의 A(0~1)마다 TV 한 대의 자세(가운데, 회전, 크기)와 화면(가운데, 크기)이 정해집니다(morphPose). 아래 TV부터 조금씩 늦게 출발합니다.
// - 화면: 처음 지지직 → 한 대씩 미래 그림 → 이웃 넷이 그림 하나를 2×2로 → 이웃 아홉이 3×3으로 → 다시 한 대씩(screenStage).
//   묶음은 미래 탑의 칸(단·줄·열)으로 정하므로 TV가 제자리에 가까워질수록 한 장의 큰 그림으로 읽힙니다.
// - 빠지는 102대는 그 높이대가 움직이기 시작할 때 탑에서 튕겨 나가 떨어집니다(물리는 components/canvas/Collapse의 Rapier, 없으면 lib/collapse의 탄도).

import { CRT_SPECS, type CrtSize } from "../config/originalTower.ts";
import { MORPH } from "../config/transition.ts";
import type { TowerUnit } from "./originalTower.ts";
import {
  add3,
  clamp01,
  cross3,
  hash01,
  lerp,
  lerp3,
  quatFromBasis,
  quatYaw,
  rotate,
  scale3,
  slerp,
  smoother,
  type Quat,
  type Vec3,
} from "./quat.ts";

/** 미래 탑의 칸 하나(lib/tower의 TowerTv에서 필요한 것만) */
export interface FutureSlot {
  position: Vec3;
  rotation: Vec3;
  scale: number;
  size: number;
  tier: number;
  row: number;
  column: number;
}

/** 섀시와 화면 개구부의 치수(scale 1, config/monitors.ts) */
export interface FutureLook {
  chassis: { width: number; height: number; depth: number };
  screen: { width: number; height: number; centerX: number; centerY: number; centerZ: number };
}

interface Endpoint {
  /** 본체 가운데 */
  center: Vec3;
  quat: Quat;
  /** 본체의 폭·높이·깊이 */
  dims: Vec3;
  /** 화면 가운데(본체 가운데 기준, 본체 좌표)와 화면의 폭·높이 */
  screenOffset: Vec3;
  screenSize: [number, number];
}

/** 2×2·3×3 묶음 안의 자리: 묶음 번호와 칸(열 cx는 바깥에서 볼 때 오른쪽으로, 줄 cy는 위로) */
export interface MergeCell {
  group: number;
  cx: number;
  cy: number;
  tile: number;
}

export interface MorphUnit {
  /** 원작 탑의 TV 번호(lib/originalTower의 index) */
  index: number;
  size: CrtSize;
  /** 높이 순위(0 맨 아래 ~ 1 맨 위) */
  rank: number;
  from: Endpoint;
  /** 미래 탑의 칸 번호(lib/tvs의 TOWER_TVS 순서). 떨어지는 TV는 -1 */
  target: number;
  to: Endpoint | null;
  /** 움직이는 A 구간 */
  start: number;
  end: number;
  /** 한 대씩 보일 때의 미래 그림(0 ~ tiles − 1) */
  tile: number;
  merge2: MergeCell | null;
  merge3: MergeCell | null;
  /** 떨어지는 TV: 떨어져 나가는 A와 처음 빠르기(m/s)·도는 빠르기(rad/s) */
  drop: { at: number; velocity: Vec3; spin: Vec3 } | null;
}

export interface MorphPlan {
  units: MorphUnit[];
  /** 탑 꼭대기가 처음으로 이 높이를 넘는 A를 구하는 데 쓰는 표(A 0~1을 samples칸) */
  topTable: number[];
  /** 캐릭터 높이(0 ~ 1.2m) 안에 걸친 TV가 축에서 가장 멀리 나온 거리(A 0~1을 samples칸) */
  reachTable: number[];
  samples: number;
}

export interface MorphPose {
  center: Vec3;
  quat: Quat;
  dims: Vec3;
  screenCenter: Vec3;
  screenSize: [number, number];
  /** 본체 모양: 원작 브라운관(crt) 또는 미래 TV 섀시(future) */
  body: "crt" | "future";
  /** 움직임 안의 진행(0~1) */
  progress: number;
}

/** 원작 TV 한 대의 끝 자세(자리에 있을 때) */
function originalEndpoint(unit: TowerUnit): Endpoint {
  const spec = CRT_SPECS[unit.size];
  const [w, h] = spec.size;
  const right = cross3(unit.up, unit.front);
  const center = add3(unit.origin, scale3(unit.up, h / 2));
  // 화면 판: 모델 화면 자리(본체 원점 기준)를 가운데 기준으로 옮기고, 볼록한 유리보다 조금 앞에 둡니다.
  const [sx, sy, sz] = spec.screenCenter;
  const screenW = Math.min(0.8 * w, (0.8 * h) / 0.75);
  return {
    center,
    quat: quatFromBasis(right, unit.up, unit.front),
    dims: [...spec.size] as Vec3,
    screenOffset: [sx, sy - h / 2, sz + 0.018],
    screenSize: [screenW, screenW * 0.75],
  };
}

/** 미래 칸 하나의 끝 자세 */
function futureEndpoint(slot: FutureSlot, look: FutureLook): Endpoint {
  const { chassis, screen } = look;
  const s = slot.scale;
  return {
    center: [...slot.position] as Vec3,
    quat: quatYaw(slot.rotation[1]),
    dims: [chassis.width * s, chassis.height * s, chassis.depth * s],
    screenOffset: [screen.centerX * s, screen.centerY * s, (screen.centerZ + 0.012) * s],
    screenSize: [screen.width * s, screen.height * s],
  };
}

const azimuthOf = (p: Vec3) => {
  const a = Math.atan2(p[0], p[2]);
  return a < 0 ? a + Math.PI * 2 : a;
};

/** 비트를 뒤집은 수(0~1): 0, 1/2, 1/4, 3/4, … 앞에서부터 몇 개를 골라도 고르게 흩어집니다. */
function radicalInverse(n: number): number {
  let x = 0;
  let f = 0.5;
  for (let k = n; k > 0; k = Math.floor(k / 2), f /= 2) x += (k % 2) * f;
  return x;
}

/** 같은 key(높이)끼리 방위 순으로 번호를 매긴 뒤 그 번호의 radicalInverse: 한 고리 안의 고른 순서 */
function spreadOrder(items: ReadonlyArray<{ key: number; a: number }>): number[] {
  const groups = new Map<number, number[]>();
  items.forEach((item, i) => groups.set(item.key, [...(groups.get(item.key) ?? []), i]));
  const out = new Array<number>(items.length).fill(0);
  for (const members of groups.values()) {
    members.sort((p, q) => items[p].a - items[q].a).forEach((i, j) => (out[i] = radicalInverse(j)));
  }
  return out;
}

/** 묶음 하나(단·열 묶음)의 그림: 묶음 번호로 정한 고정 난수 */
const tileOf = (key: number) => Math.floor(hash01(key * 7 + 3) * MORPH.tiles) % MORPH.tiles;

/**
 * 변형 계획. original은 원작 탑의 TV(1,003대), future는 미래 탑의 칸(901, lib/tvs의 TOWER_TVS 순서), columns는 단마다 한 줄의 칸 수입니다.
 */
export function buildMorph(original: readonly TowerUnit[], future: readonly FutureSlot[], look: FutureLook, samples = 100): MorphPlan {
  const ends = original.map(originalEndpoint);
  // 높이 순. 같은 높이(한 고리)의 TV는 방위를 골고루 섞은 순서(spread)로 늘어놓아, 높이 순서를 몇 대씩 끊어도 그 묶음이 고리를 한 바퀴 고르게 덮습니다.
  // 그래야 아래의 방위 짝짓기에서 같은 쪽의 TV끼리 만납니다(한 고리를 방위 순으로 늘어놓으면 띠 하나가 반 바퀴만 덮어 TV가 반대쪽으로 돕니다).
  const origSpread = spreadOrder(original.map((unit, i) => ({ key: Math.round(ends[i].center[1] * 1000), a: azimuthOf(ends[i].center) })));
  const byHeight = original
    .map((unit, i) => ({ unit, i, y: ends[i].center[1], a: azimuthOf(ends[i].center), spread: origSpread[i] }))
    .sort((p, q) => p.y - q.y || p.spread - q.spread);
  const total = byHeight.length;
  const dropCount = Math.max(0, total - future.length);
  // 빠지는 TV: 높이 순서 위에 고르게
  const dropRanks = new Set(Array.from({ length: dropCount }, (_, k) => Math.floor(((k + 0.5) * total) / dropCount)));
  const keep = byHeight.filter((_, r) => !dropRanks.has(r));
  const slotSpread = spreadOrder(future.map((slot) => ({ key: Math.round(slot.position[1] * 1000), a: azimuthOf(slot.position) })));
  const slots = future
    .map((slot, i) => ({ slot, i, y: slot.position[1], a: azimuthOf(slot.position), spread: slotSpread[i] }))
    .sort((p, q) => p.y - q.y || p.spread - q.spread);

  const targetOf = new Map<number, number>();
  const bands = 30;
  for (let b = 0; b < bands; b++) {
    const lo = Math.floor((b * keep.length) / bands);
    const hi = Math.floor(((b + 1) * keep.length) / bands);
    const from = keep.slice(lo, hi).sort((p, q) => p.a - q.a);
    const to = slots.slice(lo, hi).sort((p, q) => p.a - q.a);
    from.forEach((entry, k) => targetOf.set(entry.i, to[k].i));
  }

  const rankOf = new Map(byHeight.map((entry, r) => [entry.i, total > 1 ? r / (total - 1) : 0]));
  const units: MorphUnit[] = original.map((unit, i) => {
    const rank = rankOf.get(i) ?? 0;
    const start = MORPH.start + rank * MORPH.stagger + unit.noise * MORPH.jitter;
    const end = start + MORPH.duration;
    const target = targetOf.get(i) ?? -1;
    const slot = target >= 0 ? future[target] : null;
    let merge2: MergeCell | null = null;
    let merge3: MergeCell | null = null;
    if (slot && slot.size === 1) {
      if (slot.row <= 1) {
        const group = slot.tier * 1000 + Math.floor(slot.column / 2);
        merge2 = { group, cx: slot.column % 2, cy: slot.row, tile: tileOf(group) };
      }
      const group3 = 100000 + slot.tier * 1000 + Math.floor(slot.column / 3);
      merge3 = { group: group3, cx: slot.column % 3, cy: slot.row, tile: tileOf(group3) };
    }
    let drop: MorphUnit["drop"] = null;
    if (!slot) {
      const out = azimuthOf(ends[i].center);
      const n1 = hash01(i * 13 + 1);
      const n2 = hash01(i * 13 + 2);
      const n3 = hash01(i * 13 + 3);
      const speed = lerp(MORPH.dropSpeed[0], MORPH.dropSpeed[1], n1);
      const tangent = (n2 - 0.5) * 1.2;
      drop = {
        at: start,
        velocity: [Math.sin(out) * speed + Math.cos(out) * tangent, MORPH.dropUp * n3, Math.cos(out) * speed - Math.sin(out) * tangent],
        spin: [(n1 - 0.5) * 6, (n2 - 0.5) * 4, (n3 - 0.5) * 6],
      };
    }
    return {
      index: unit.index,
      size: unit.size,
      rank,
      from: ends[i],
      target,
      to: slot ? futureEndpoint(slot, look) : null,
      start,
      end,
      tile: Math.floor(hash01(i * 5 + 11) * MORPH.tiles) % MORPH.tiles,
      merge2,
      merge3,
      drop,
    };
  });

  const plan: MorphPlan = { units, topTable: [], reachTable: [], samples };
  for (let s = 0; s <= samples; s++) {
    const a = s / samples;
    let top = 0;
    let reach = 0;
    for (const unit of units) {
      if (unit.drop) continue;
      const pose = morphPose(unit, a);
      const half = pose.dims[1] / 2;
      top = Math.max(top, pose.center[1] + half);
      if (pose.center[1] - half < 1.2) reach = Math.max(reach, Math.hypot(pose.center[0], pose.center[2]) + pose.dims[2] / 2);
    }
    plan.topTable.push(top);
    // 밑동은 줄지 않는 것으로 둡니다(위로 부풀며 날아가는 TV가 잠깐 1.2m 위로 올라가도 밀어내는 면은 그대로).
    plan.reachTable.push(Math.max(reach, plan.reachTable.at(-1) ?? 0));
  }
  return plan;
}

/** 움직임 안의 진행(0~1): A가 그 TV의 [start, end] 안에서 어디인지 */
export function unitProgress(unit: MorphUnit, a: number): number {
  return clamp01((a - unit.start) / (unit.end - unit.start));
}

/**
 * 자리에 남는 TV의 A에서의 자세. 떨어지는 TV는 떨어져 나가기 전의 자세(원작 자리)를 돌려줍니다(떨어진 뒤는 물리·탄도).
 * 가운데는 끝 자세 사이를 5차 곡선으로 옮기되 가운데쯤에서 lift만큼 위로 부풀고, 회전은 구면 보간, 크기는 선형입니다.
 */
export function morphPose(unit: MorphUnit, a: number): MorphPose {
  const { from } = unit;
  const to = unit.to ?? from;
  const u = unit.to ? unitProgress(unit, a) : 0;
  const e = smoother(u);
  const center = lerp3(from.center, to.center, e);
  center[1] += MORPH.lift * Math.sin(Math.PI * e) * (1 - unit.rank * 0.6);
  const quat = slerp(from.quat, to.quat, e);
  const dims = lerp3(from.dims, to.dims, e);
  const offset = lerp3(from.screenOffset, to.screenOffset, e);
  const screenCenter = add3(center, rotate(quat, offset));
  const screenSize: [number, number] = [lerp(from.screenSize[0], to.screenSize[0], e), lerp(from.screenSize[1], to.screenSize[1], e)];
  return { center, quat, dims, screenCenter, screenSize, body: u < MORPH.swapBody ? "crt" : "future", progress: u };
}

/** 화면에 띄울 것 */
export type ScreenStage =
  | { kind: "static" }
  | { kind: "tile"; tile: number }
  | { kind: "merge"; span: 2 | 3; cell: MergeCell }
  | { kind: "off" };

/** A에서 TV 한 대의 화면: 처음 지지직, 그다음 한 대씩, 2×2, 3×3, 다시 한 대씩. 떨어진 TV는 떨어져 나간 뒤 꺼짐 */
export function screenStage(unit: MorphUnit, a: number): ScreenStage {
  if (unit.drop && a >= unit.drop.at) return { kind: "off" };
  if (a < MORPH.glitchEnd) return { kind: "static" };
  if (unit.drop) return { kind: "static" };
  if (a >= MORPH.merge2[0] && a < MORPH.merge2[1] && unit.merge2) return { kind: "merge", span: 2, cell: unit.merge2 };
  if (a >= MORPH.merge3[0] && a < MORPH.merge3[1] && unit.merge3) return { kind: "merge", span: 3, cell: unit.merge3 };
  return { kind: "tile", tile: unit.tile };
}

/** 표에서 A의 값(선형 보간) */
function sampleTable(table: readonly number[], a: number): number {
  const n = table.length - 1;
  const x = clamp01(a) * n;
  const i = Math.min(n - 1, Math.floor(x));
  return lerp(table[i], table[i + 1], x - i);
}

/** A에서 탑 꼭대기(가장 높은 TV의 윗면) */
export function towerTopAt(plan: MorphPlan, a: number): number {
  return sampleTable(plan.topTable, a);
}

/** 탑 꼭대기가 처음 height에 닿는 A. 끝까지 닿지 않으면 1 */
export function firstReach(plan: MorphPlan, height: number): number {
  const { topTable: table, samples } = plan;
  for (let s = 1; s <= samples; s++) {
    if (table[s] >= height) {
      const a0 = (s - 1) / samples;
      const k = (height - table[s - 1]) / Math.max(1e-9, table[s] - table[s - 1]);
      return a0 + clamp01(k) / samples;
    }
  }
  return 1;
}

/** A에서 캐릭터 높이(0~1.2m)에 걸친 TV가 축에서 가장 멀리 나온 거리. 자라는 탑이 캐릭터를 밀어내는 면입니다. */
export function towerReachAt(plan: MorphPlan, a: number): number {
  return sampleTable(plan.reachTable, a);
}

/**
 * 자라는 탑이 캐릭터를 바깥으로 밀어냄(시나리오 3절): 발이 바닥 가까이(그 높이에 탑이 있음)이고 축에서 reach + 몸 반지름보다 가까우면
 * 같은 방위로 그 거리까지 옮깁니다. 경사로 안쪽 끝(limit)보다 더 밀지는 않습니다. 옮기지 않으면 null입니다.
 */
export function pushFromTower(
  x: number,
  z: number,
  feet: number,
  reach: number,
  bodyRadius: number,
  limit: number,
): { x: number; z: number } | null {
  if (feet > 1.2) return null;
  const r = Math.hypot(x, z);
  // 디딤돌 상자의 모서리는 앞면 가운데보다 조금 더 나오므로 여유(0.12m)를 둡니다.
  const want = Math.min(limit - bodyRadius, reach + bodyRadius + 0.12);
  if (r >= want) return null;
  const angle = r > 1e-6 ? Math.atan2(x, z) : 0;
  return { x: Math.sin(angle) * want, z: Math.cos(angle) * want };
}

/** 2×2·3×3 묶음 칸의 그림 자리(UV): 왼쪽 아래 (u0, v0)과 크기 */
export function cellUv(span: 2 | 3, cx: number, cy: number): { u0: number; v0: number; size: number } {
  return { u0: cx / span, v0: cy / span, size: 1 / span };
}

