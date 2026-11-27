// 원작 탑(1,003대) → 미래 탑(901대)의 변형. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/transition.ts의 MORPH.
//
// - 짝짓기: 두 탑의 TV를 높이 순으로 늘어놓고(아래가 먼저), 원작에서 고르게 102대를 뺀 901대를 미래의 901칸에 차례로 줍니다.
//   높이 순서를 30개 띠로 나누고 띠 안에서는 방위 순으로 짝을 지어, 아래 TV는 아래로, 같은 쪽의 TV는 같은 쪽으로 가며 탑이 부풀어 오르듯 자랍니다.
// - 시간: 연출의 A(0~1)마다 TV 한 대의 자세(가운데, 회전, 크기)와 화면(가운데, 크기)이 정해집니다(morphPose). 성장 전선이 아래에서 위로
//   올라가며 TV가 차례로 출발하고, 아직 출발하지 않은 위쪽 TV는 원작 고리 모양 그대로 아래가 자란 만큼 통째로 올라탑니다(riseOffset).
//   그래서 어느 순간에도 아래는 정렬된 미래 격자, 가운데 띠는 날아가는 중, 위는 원작 탑입니다.
// - 화면(screenStage): 원작 채널 → 지지직(아래에서 위로) → 미래 그림(아래에서 위로, 흰 깜빡임) → 도착하며 흰 깜빡임 → 단이 잠긴 뒤 2×2 → 3×3
//   (묶음이 고리 둘레로 차례로, 바뀔 때마다 검은 한 프레임과 흰 깜빡임) → 먼 자리에서 탑 전체가 그림 세 장 → 위에서 아래로 하얘짐(번쩍임).
//   2×2·3×3의 그림 자리는 베젤을 뺀 화면 개구부만 잘라 쓰므로(cellUv) 사선이 베젤을 건너 이어집니다.
// - 빠지는 102대는 지지직 뒤 화면이 꺼지고 위에서부터 튕겨 나가 떨어집니다(물리는 components/canvas/Collapse의 Rapier, 없으면 lib/collapse의 탄도).

import { CRT_SPECS, type CrtSize } from "../config/originalTower.ts";
import { MORPH, SHIFT } from "../config/transition.ts";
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
  /** 고리 둘레의 묶음 순번(0부터). 묶음이 이 순서로 초당 MORPH.merge.perSecond개씩 바뀝니다. */
  order: number;
}

/** 한 단의 칸 치수(그림 자리 계산용): 칸의 가로·세로 간격, 화면 개구부의 크기와 칸 가운데에서의 치우침 */
export interface TierFrame {
  pitchX: number;
  pitchY: number;
  screenW: number;
  screenH: number;
  screenX: number;
  screenY: number;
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
  /** 화면이 지지직이 되는 A, 미래 그림이 켜지는 A */
  staticAt: number;
  tileAt: number;
  /** 미래 칸의 단 번호(떨어지는 TV는 -1)와 그 단이 다 잠기는 A(단의 마지막 TV가 도착). 묶음은 이 뒤에 바뀝니다. */
  tier: number;
  lock: number;
  /** 화면의 높이 비율(0 맨 아래 ~ 1 맨 위, 미래 칸 기준). 끝의 하얘짐이 위에서 아래로 갑니다. */
  height: number;
  /** 한 대씩 보일 때의 미래 그림(0 ~ motifs − 1) */
  tile: number;
  merge2: MergeCell | null;
  merge3: MergeCell | null;
  /** 2×2 동안 묶음에 들지 않는 셋째 줄이 어두워지는 순번(그 열의 2×2 묶음 순번). 없으면 -1 */
  dimOrder: number;
  /** 떨어지는 TV: 떨어져 나가는 A와 처음 빠르기(m/s)·도는 빠르기(rad/s) */
  drop: { at: number; velocity: Vec3; spin: Vec3 } | null;
}

export interface MorphPlan {
  units: MorphUnit[];
  /** 성장 전선의 올라탐: 높이 순위(0~1을 rise.length − 1칸)마다 미래 높이 − 원작 높이(단조 증가) */
  rise: number[];
  /** 단마다의 칸 치수(cellUv) */
  frames: TierFrame[];
  /** 미래 탑 TV가 쌓인 꼭대기 높이(m). 탑 전체 그림의 세로 기준 */
  top: number;
  /** 탑 꼭대기가 처음으로 이 높이를 넘는 A를 구하는 데 쓰는 표(A 0~1을 samples칸) */
  topTable: number[];
  /** 캐릭터 높이(0 ~ 1.2m) 안에 걸친 TV가 축에서 가장 멀리 나온 거리(A 0~1을 samples칸) */
  reachTable: number[];
  /** 떨어지지 않는 TV 가운데 가장 낮은 밑면(m, A 0~1을 samples칸). 받침(Phase 16a)이 그 밑에서 따라 올라옵니다(plinthLiftAt) */
  baseTable: number[];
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

const MOTIFS = MORPH.motifs.length;

/**
 * 묶음의 그림: (고리 둘레의 묶음 순번 + 단) % 4. 좌우 이웃은 늘 다르고, 고리가 한 바퀴 돌아 처음과 만나는 마지막 묶음도 다르게 합니다
 * (묶음 수 n이 4로 나눠 1이 남으면 마지막 묶음이 첫 묶음과 같아지므로 둘을 더함).
 */
export function mergeTile(order: number, groups: number, tier: number): number {
  const shift = groups > 1 && order === groups - 1 && (groups - 1) % MOTIFS === 0 ? 2 : 0;
  return (order + tier + shift) % MOTIFS;
}

/** 성장 전선이 지난 높이 순위(0~1): 지금 출발하는 TV의 순위 */
export function frontRank(a: number): number {
  return clamp01((a - MORPH.start) / MORPH.stagger);
}

/** 올라탐 표에서 순위 rank의 높이 차(m) */
export function riseOffset(rise: readonly number[], rank: number): number {
  return sampleTable(rise, rank);
}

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

  // 단마다 열 수·앞면 반지름 → 칸 치수
  const tierCount = future.reduce((n, slot) => Math.max(n, slot.tier + 1), 0);
  const columnsOf = Array.from({ length: tierCount }, () => 0);
  // 앞면 반지름: 보통 TV 가운데 가장 안쪽(디딤돌로 밀어낸 TV는 더 나와 있음)
  const frontOf = Array.from({ length: tierCount }, () => Infinity);
  const scaleOf = Array.from({ length: tierCount }, () => 1);
  for (const slot of future) {
    columnsOf[slot.tier] = Math.max(columnsOf[slot.tier], slot.column + 1);
    if (slot.size === 1) {
      frontOf[slot.tier] = Math.min(frontOf[slot.tier], Math.hypot(slot.position[0], slot.position[2]) + (look.chassis.depth * slot.scale) / 2);
      scaleOf[slot.tier] = slot.scale;
    }
  }
  const frames: TierFrame[] = columnsOf.map((columns, tier) => {
    const k = scaleOf[tier];
    return {
      pitchX: (Math.PI * 2 * (Number.isFinite(frontOf[tier]) ? frontOf[tier] : 1)) / Math.max(1, columns),
      pitchY: look.chassis.height * k,
      screenW: look.screen.width * k,
      screenH: look.screen.height * k,
      screenX: look.screen.centerX * k,
      screenY: look.screen.centerY * k,
    };
  });
  const groups2 = columnsOf.map((c) => Math.ceil(c / 2));
  const groups3 = columnsOf.map((c) => Math.ceil(c / 3));
  const top = future.reduce((m, slot) => Math.max(m, slot.position[1] + (look.chassis.height * slot.scale) / 2), 0);

  const units: MorphUnit[] = original.map((unit, i) => {
    const rank = rankOf.get(i) ?? 0;
    const start = MORPH.start + rank * MORPH.stagger + unit.noise * MORPH.jitter;
    const end = start + MORPH.duration;
    const target = targetOf.get(i) ?? -1;
    const slot = target >= 0 ? future[target] : null;
    let merge2: MergeCell | null = null;
    let merge3: MergeCell | null = null;
    let dimOrder = -1;
    if (slot && slot.size === 1) {
      const order2 = Math.floor(slot.column / 2);
      if (slot.row <= 1) {
        merge2 = { group: slot.tier * 1000 + order2, cx: slot.column % 2, cy: slot.row, tile: mergeTile(order2, groups2[slot.tier], slot.tier), order: order2 };
      } else {
        dimOrder = order2;
      }
      const order3 = Math.floor(slot.column / 3);
      merge3 = {
        group: 100000 + slot.tier * 1000 + order3,
        cx: slot.column % 3,
        cy: slot.row,
        tile: mergeTile(order3, groups3[slot.tier], slot.tier),
        order: order3,
      };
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
        // 위에서부터 튕겨 나감
        at: MORPH.dropFrom + (1 - rank) * MORPH.dropSpread,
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
      staticAt: MORPH.staticFrom + rank * MORPH.staticSpread,
      tileAt: MORPH.tileFrom + rank * MORPH.tileSpread,
      tier: slot ? slot.tier : -1,
      lock: 0,
      height: slot ? clamp01(slot.position[1] / Math.max(1e-6, top)) : rank,
      tile: Math.floor(hash01(i * 5 + 11) * MOTIFS) % MOTIFS,
      merge2,
      merge3,
      dimOrder,
      drop,
    };
  });
  // 단이 다 잠기는 A: 그 단으로 가는 TV 가운데 가장 늦게 도착하는 때
  const lockOf = Array.from({ length: tierCount }, () => 0);
  for (const unit of units) if (unit.tier >= 0) lockOf[unit.tier] = Math.max(lockOf[unit.tier], unit.end);
  for (const unit of units) if (unit.tier >= 0) unit.lock = lockOf[unit.tier];

  // 올라탐 표: 순위 구간마다 (미래 높이 − 원작 높이)의 평균, 빈 구간은 이웃으로 메우고 단조 증가로(위가 늘 더 올라감)
  const bins = 100;
  const sum = Array.from({ length: bins + 1 }, () => 0);
  const count = Array.from({ length: bins + 1 }, () => 0);
  for (const unit of units) {
    if (!unit.to) continue;
    const b = Math.round(unit.rank * bins);
    sum[b] += unit.to.center[1] - unit.from.center[1];
    count[b] += 1;
  }
  const rise: number[] = [];
  let last = Number.NaN;
  for (let b = 0; b <= bins; b++) {
    const value = count[b] > 0 ? sum[b] / count[b] : last;
    rise.push(value);
    if (!Number.isNaN(value)) last = value;
  }
  const firstValue = rise.find((v) => !Number.isNaN(v)) ?? 0;
  for (let b = 0; b <= bins; b++) {
    if (Number.isNaN(rise[b])) rise[b] = firstValue;
    if (b > 0) rise[b] = Math.max(rise[b], rise[b - 1]);
  }
  // 맨 아래(전선이 출발하기 전)는 0: A 0의 자세가 원작 탑과 같아 원작 → 변하는 탑으로 넘길 때 튀지 않습니다.
  const base = rise[0];
  for (let b = 0; b <= bins; b++) rise[b] -= base;

  const plan: MorphPlan = { units, rise, frames, top, topTable: [], reachTable: [], baseTable: [], samples };
  for (let s = 0; s <= samples; s++) {
    const a = s / samples;
    let top = 0;
    let reach = 0;
    let base = Infinity;
    for (const unit of units) {
      if (unit.drop) continue;
      const pose = morphPose(unit, a, rise);
      const half = pose.dims[1] / 2;
      top = Math.max(top, pose.center[1] + half);
      base = Math.min(base, pose.center[1] - half);
      if (pose.center[1] - half < 1.2) reach = Math.max(reach, Math.hypot(pose.center[0], pose.center[2]) + pose.dims[2] / 2);
    }
    plan.topTable.push(top);
    plan.baseTable.push(Number.isFinite(base) ? base : 0);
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
 * 출발 자리는 원작 자리 + 올라탐(riseOffset(min(순위, 전선)))이라 출발 전의 위쪽 TV는 고리 모양 그대로 올라가고, 출발하면 그 자리에서
 * 미래 칸까지 5차 곡선으로 옮깁니다(가운데쯤 lift만큼 위로 부풂, 도착에 바깥으로 overshoot만큼 넘쳤다 돌아옴). 회전은 구면 보간, 크기는 선형입니다.
 */
export function morphPose(unit: MorphUnit, a: number, rise: readonly number[]): MorphPose {
  const { from } = unit;
  const to = unit.to ?? from;
  const u = unit.to ? unitProgress(unit, a) : 0;
  const e = smoother(u);
  const ride = unit.to ? riseOffset(rise, Math.min(unit.rank, frontRank(a))) : 0;
  const start: Vec3 = [from.center[0], from.center[1] + ride, from.center[2]];
  const center = lerp3(start, to.center, e);
  center[1] += MORPH.lift * Math.sin(Math.PI * e) * (1 - unit.rank * 0.6);
  if (u > MORPH.overshootFrom && unit.to) {
    const k = (u - MORPH.overshootFrom) / (1 - MORPH.overshootFrom);
    const r = Math.hypot(to.center[0], to.center[2]);
    const bump = MORPH.overshoot * Math.sin(Math.PI * k);
    if (r > 1e-6) {
      center[0] += (to.center[0] / r) * bump;
      center[2] += (to.center[2] / r) * bump;
    }
  }
  const quat = slerp(from.quat, to.quat, e);
  const dims = lerp3(from.dims, to.dims, e);
  const offset = lerp3(from.screenOffset, to.screenOffset, e);
  const screenCenter = add3(center, rotate(quat, offset));
  const screenSize: [number, number] = [lerp(from.screenSize[0], to.screenSize[0], e), lerp(from.screenSize[1], to.screenSize[1], e)];
  return { center, quat, dims, screenCenter, screenSize, body: u < MORPH.swapBody ? "crt" : "future", progress: u };
}

/** 화면에 띄울 것. hidden은 그리지 않음(원작 탑의 채널 화면이 보이거나, 떨어져 나간 TV) */
export type ScreenStage =
  | { kind: "hidden" }
  | { kind: "static" }
  | { kind: "black" }
  | { kind: "white" }
  | { kind: "tile"; tile: number; shade: number }
  | { kind: "merge"; span: 2 | 3; cell: MergeCell }
  | { kind: "whole"; image: number };

const sec = (s: number) => s / SHIFT.forwardSeconds;

/** 묶음이 바뀌는 A: 단이 잠긴 뒤 delay초 + 고리 둘레 순번 / 초당 개수 */
export function mergeAt(unit: MorphUnit, delay: number, order: number): number {
  return unit.lock + sec(delay + order / MORPH.merge.perSecond);
}

/** 바뀌는 순간의 검은 한 프레임과 흰 깜빡임: 바뀐 A(at)에서 a까지 */
function transitionFlash(at: number, a: number): "black" | "white" | null {
  const black = sec(MORPH.merge.black);
  if (a < at + black) return "black";
  if (a < at + black + sec(MORPH.merge.white)) return "white";
  return null;
}

/** 끝의 하얘짐이 이 TV에 닿는 A(위에서 아래로) */
export function whitenAt(unit: MorphUnit): number {
  return MORPH.whole[1] + (1 - unit.height) * sec(MORPH.whiten);
}

/**
 * A에서 TV 한 대의 화면. 남는 TV: 원작 채널(hidden) → 지지직 → 미래 그림(켜질 때 흰 깜빡임) → 도착 깜빡임 → 2×2 → 3×3 → 탑 전체 → 흰색.
 * 떨어지는 TV: 원작 채널 → 지지직 → 꺼짐(검정) → 떨어져 나간 뒤 hidden.
 */
export function screenStage(unit: MorphUnit, a: number): ScreenStage {
  if (a < unit.staticAt) return { kind: "hidden" };
  if (unit.drop) {
    if (a >= unit.drop.at) return { kind: "hidden" };
    return a < MORPH.dropOff ? { kind: "static" } : { kind: "black" };
  }
  if (a < unit.tileAt) return { kind: "static" };
  if (a < unit.tileAt + MORPH.blink) return { kind: "white" };
  if (a >= whitenAt(unit)) return { kind: "white" };
  if (a >= MORPH.whole[0]) {
    const whole = wholeImage(a);
    return whole.cut ? { kind: "black" } : { kind: "whole", image: whole.image };
  }
  const u = unitProgress(unit, a);
  if (u < MORPH.swapBody) return { kind: "tile", tile: unit.tile, shade: 1 };
  if (u < MORPH.swapBody + MORPH.blink / (unit.end - unit.start)) return { kind: "white" };
  if (unit.merge3) {
    const at3 = mergeAt(unit, MORPH.merge.three, unit.merge3.order);
    if (a >= at3) return transitionStage(transitionFlash(at3, a)) ?? { kind: "merge", span: 3, cell: unit.merge3 };
  }
  if (unit.merge2) {
    const at2 = mergeAt(unit, MORPH.merge.two, unit.merge2.order);
    if (a >= at2) return transitionStage(transitionFlash(at2, a)) ?? { kind: "merge", span: 2, cell: unit.merge2 };
  }
  if (unit.dimOrder >= 0 && a >= mergeAt(unit, MORPH.merge.two, unit.dimOrder)) return { kind: "tile", tile: unit.tile, shade: MORPH.merge.dim };
  return { kind: "tile", tile: unit.tile, shade: 1 };
}

function transitionStage(flash: "black" | "white" | null): ScreenStage | null {
  return flash ? { kind: flash } : null;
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

/**
 * A에서 받침(Phase 16a)이 바닥 위로 올라온 높이(0 ~ height). 변하는 탑의 가장 낮은 밑면을 넘지 않아, 원작 탑의 맨 아랫줄(바닥에 섬)을
 * 뚫지 않고 그 밑에서 따라 올라와 끝(A 1)에 미래 탑의 맨 아래 단 밑면(= 받침 높이)과 만납니다. A만의 함수라 되감기도 그대로입니다.
 */
export function plinthLiftAt(plan: MorphPlan, a: number, height: number): number {
  // A 0의 밑면(원작 탑의 맨 아랫줄, 바닥 조금 위)에서 0, A 1의 밑면에서 height가 되게 폅니다. A 1의 밑면은 미래 탑 맨 아래 단의
  // 자세 상자(MorphPose.dims, 실제 몸보다 조금 큼)라 받침 윗면보다 약 0.11m 낮습니다. 그래서 받침은 TV 밑면보다 그 차이 넘게 올라오지 않습니다.
  const start = plan.baseTable[0] ?? 0;
  const end = plan.baseTable.at(-1) ?? height;
  if (end <= start) return a >= 1 ? height : 0;
  return height * clamp01((sampleTable(plan.baseTable, a) - start) / (end - start));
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

/**
 * 2×2·3×3 묶음 칸의 그림 자리(UV, 0~1): 묶음 전체(span × span칸, 베젤 포함)를 한 그림으로 두고 이 칸의 화면 개구부가 덮는 부분만 잘라 씁니다.
 * 그래서 베젤 자리는 그림이 가려진 것처럼 보이고, 사선이 베젤을 건너 어긋나지 않고 이어집니다. frame이 없으면 베젤 없는 칸(cx/span)입니다.
 */
export function cellUv(span: 2 | 3, cx: number, cy: number, frame?: TierFrame): { u0: number; u1: number; v0: number; v1: number } {
  if (!frame) return { u0: cx / span, u1: (cx + 1) / span, v0: cy / span, v1: (cy + 1) / span };
  const { pitchX, pitchY, screenW, screenH, screenX, screenY } = frame;
  const left = cx * pitchX + pitchX / 2 + screenX - screenW / 2;
  const bottom = cy * pitchY + pitchY / 2 + screenY - screenH / 2;
  return {
    u0: left / (span * pitchX),
    u1: (left + screenW) / (span * pitchX),
    v0: bottom / (span * pitchY),
    v1: (bottom + screenH) / (span * pitchY),
  };
}

/**
 * 먼 자리에서 탑 전체가 그림 한 장이 되는 동안(MORPH.whole) A에서 띄우는 그림의 번호(0 ~ wholeImages − 1)와, 바뀌는 순간의 검은 끊김인지.
 * 그림마다 같은 길이를 받고, 첫 장을 포함해 그림이 바뀔 때마다 처음 wholeCut초는 탑 전체가 검습니다(채널을 돌리듯).
 */
export function wholeImage(a: number): { image: number; cut: boolean } {
  const [from, to] = MORPH.whole;
  const count = MORPH.wholeImages;
  const span = (to - from) / count;
  const image = Math.min(count - 1, Math.max(0, Math.floor((a - from) / span)));
  return { image, cut: a - (from + image * span) < sec(MORPH.wholeCut) };
}

/**
 * 탑 전체 그림의 자리: 먼 자리 카메라 쪽(방위 center, atan2(x, z))에서 본 평면 투영. 가로는 카메라에서 본 오른쪽으로 −halfWidth ~ halfWidth가
 * u 0 ~ 1, 세로는 높이 0 ~ top이 v 0 ~ 1입니다. 방위로 감던 이전 방식(장마다 120°)과 달리 카메라에서 보이는 반쪽에 그림 한 장이 펴지고
 * 원이 둥글게 보입니다(뒤쪽 반은 거울상이지만 보이지 않음).
 */
export function wholeUv(x: number, y: number, z: number, center: number, halfWidth: number, top: number): { u: number; v: number } {
  const lateral = x * Math.cos(center) - z * Math.sin(center);
  return { u: 0.5 + lateral / (2 * halfWidth), v: y / top };
}
