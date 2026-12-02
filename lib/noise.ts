// 7b 노이즈(① 증식, ② 필터 버블, ③ 과잉)와 7c 질문의 상태. 모두 진행률 하나의 함수라 되감기·큰 점프·?era=에서도 같은 모습이고,
// 물리(Rapier)는 앞으로 작게 넘을 때만 그 위에 얹힙니다(components/canvas/NoisePhysics). three.js·DOM에 기대지 않아 node --test로 검증합니다.
// 값은 config/noise.ts, 시기 구간은 config/era.ts.

import { NOISE, type NoiseLevel } from "../config/noise.ts";
import { eraSpans } from "./era.ts";
import { clamp01, smooth, type Vec3 } from "./quat.ts";

const SPANS = eraSpans();
const span7b = SPANS.find((span) => span.id === "7b")!;
const span7c = SPANS.find((span) => span.id === "7c")!;

/** 7b(노이즈)가 시작하는 진행률 */
export const NOISE_START = span7b.start;
/** 7c(질문)가 시작하는 진행률. 여기서 노이즈가 한순간에 멈춥니다. */
export const QUIET_START = span7c.start;

/** 진행률 → 7b 구간 안의 진행 l(0~1). 7b 앞은 0, 뒤는 1 */
export function noiseLocal(progress: number): number {
  return clamp01((progress - NOISE_START) / (QUIET_START - NOISE_START));
}

export interface NoiseState {
  /** 노이즈가 보이는지(7b, 그리고 멈춘 채로 7c). 7b 앞은 false */
  active: boolean;
  /** 7c: 모든 움직임이 멈추고 화면이 꺼짐 */
  quiet: boolean;
  /** 7b 안의 진행(7c에서는 1) */
  local: number;
  /** ① 봇 수 */
  bots: number;
  /** ① 태어난 스팸 블록 수 */
  blocks: number;
  /** ② 같은 그림이 번진 거리(m) */
  spread: number;
  /** ② 먼 화면 가운데 깜빡이는 몫(0~1) */
  flicker: number;
  /** ② 반투명 구의 불투명도(0~1, 설정의 sphereOpacity를 곱하기 전) */
  sphere: number;
  /** ③ 탑 복제 수와 하늘 스크린 복제 수 */
  replicas: number;
  skyReplicas: number;
  /** ③ HUD Load에 넣는 노이즈 비율(1이 한도) */
  load: number;
}

const ramp = (l: number, start: number, length: number) => smooth((l - start) / length);

/** ① 봇 수: firstAt에 initial, doubleEvery마다 두 배, 상한 cap */
export function botCount(l: number, cap: number, config = NOISE.bots): number {
  if (l < config.firstAt) return 0;
  // 연속으로 늘어남(계단처럼 한 번에 두 배가 되면 수백 마리가 한꺼번에 태어남)
  const doublings = Math.min((l - config.firstAt) / config.doubleEvery, 30);
  return Math.min(cap, Math.floor(config.initial * 2 ** doublings + 1e-9));
}

/** ① 스팸 블록 i(0부터)가 태어나는 l */
export function blockBirth(index: number, cap: number, config = NOISE.spam): number {
  return config.start + config.span * (index / cap) ** (1 / config.curve);
}

/** ① l까지 태어난 블록 수(blockBirth의 역) */
export function blockCount(l: number, cap: number, config = NOISE.spam): number {
  if (l < config.start) return 0;
  const t = clamp01((l - config.start) / config.span);
  return Math.min(cap, Math.floor(cap * t ** config.curve + 1e-9) + 1);
}

/** ③ l까지 생긴 복제 수 */
export function replicaCount(l: number, cap: number, config = NOISE.excess): number {
  if (l < config.start) return 0;
  const t = clamp01((l - config.start) / (config.full - config.start));
  return Math.min(cap, Math.round(cap * t ** config.curve));
}

/** ③ HUD Load의 노이즈 비율: start 0 → overAt 1 → 1에서 peak */
export function noiseLoad(l: number, config = NOISE.excess): number {
  if (l <= config.start) return 0;
  if (l <= config.overAt) return (l - config.start) / (config.overAt - config.start);
  return 1 + ((config.peak - 1) * (l - config.overAt)) / (1 - config.overAt);
}

/** 진행률 → 노이즈 상태. 7c는 7b 끝의 모습 그대로(멈춘 채)이고 Load 비율만 0입니다(질문에서 붉은 배경이 바로 걷힘). */
export function noiseAt(progress: number, level: NoiseLevel): NoiseState {
  const active = progress >= NOISE_START;
  const quiet = progress >= QUIET_START;
  const l = noiseLocal(progress);
  const { bots, spam, bubble, excess } = NOISE;
  if (!active) {
    return { active, quiet, local: 0, bots: 0, blocks: 0, spread: 0, flicker: 0, sphere: 0, replicas: 0, skyReplicas: 0, load: 0 };
  }
  return {
    active,
    quiet,
    local: l,
    bots: botCount(l, bots.cap[level]),
    blocks: blockCount(l, spam.cap[level]),
    spread: ramp(l, bubble.start, bubble.spreadSpan) * bubble.maxSpread,
    flicker: ramp(l, bubble.flickerStart, bubble.flickerSpan),
    sphere: quiet ? 0 : ramp(l, bubble.sphereStart, bubble.sphereSpan),
    replicas: replicaCount(l, excess.replicas[level]),
    skyReplicas: replicaCount(l, excess.skyReplicas[level]),
    load: quiet ? 0 : noiseLoad(l),
  };
}

// ---------- 고정 난수 ----------

/** 정수 → 0~1의 고정 난수(같은 입력이면 늘 같음) */
export function hash01(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// ---------- ② 필터 버블 ----------

/**
 * 화면 자리(points)를 source에서 가까운 차례로 늘어놓은 번호. 같은 그림은 이 차례의 앞쪽(거리 ≤ spread)에 번지고,
 * 깜빡임은 뒤쪽(먼 쪽)부터 채웁니다.
 */
export function bubbleOrder(source: Vec3, points: readonly Vec3[]): { order: number[]; distance: number[] } {
  const distance = points.map((p) => Math.hypot(p[0] - source[0], p[1] - source[1], p[2] - source[2]));
  const order = points.map((_, i) => i).sort((a, b) => distance[a] - distance[b] || a - b);
  return { order, distance };
}

/** 정렬된 거리(오름차순)에서 spread 안에 드는 수 */
export function spreadCount(sortedDistance: readonly number[], spread: number): number {
  let lo = 0;
  let hi = sortedDistance.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedDistance[mid] <= spread) lo = mid + 1;
    else hi = mid;
  }
  return spread > 0 ? lo : 0;
}

/**
 * 깜빡이는 화면 하나의 지금 색 번호(0 ~ colors-1). 화면마다 박자가 어긋나(위상이 다름) 탑 전체가 한꺼번에 번쩍이지 않고,
 * 한 화면은 1초에 hz번보다 자주 바뀌지 않습니다(hz는 3 이하, 번쩍임 위험을 피함). 동작 줄이기에서는 time 0으로 고정해 부릅니다.
 */
export function flickerColor(index: number, time: number, colors: number, hz = NOISE.bubble.flickerHz): number {
  const step = Math.floor(time * hz + hash01(index * 7 + 3) * 4);
  return Math.floor(hash01(index * 131 + step * 977) * colors) % colors;
}

// ---------- ③ 과잉: 복제 ----------

export interface ScreenSlot {
  /** TV(또는 화면) 가운데 */
  position: Vec3;
  /** 화면이 보는 방향(단위) */
  normal: Vec3;
  /** 방위(rad, atan2(x, z)): 화면이 이 방향을 봄 */
  yaw: number;
  scale: number;
}

export interface Replica {
  position: Vec3;
  yaw: number;
  /** 화면이 위·아래로 숙인 각(rad) */
  pitch: number;
  scale: number;
  /** 부모: 탑 TV 번호(≥ 0) 또는 앞선 복제(−1 − 복제 번호) */
  parent: number;
  /** 몇 대째 복제인지(탑 TV에서 바로 나오면 1) */
  generation: number;
  /** 바깥 방향(수평, 단위) */
  out: Vec3;
}

/**
 * 탑 TV가 스스로 복제되어 바깥으로 자라는 자리(count개, 앞쪽부터 생김). 복제마다 부모(탑 TV 또는 앞선 복제) 앞으로 TV 한 대 깊이만큼 나오고
 * 옆으로 조금 비껴 섭니다. chain의 확률로 앞선 복제에서 자라 가시처럼 뻗습니다. 결정적이라 되감기·새로 고침에도 같습니다.
 */
export function replicaLayout(slots: readonly ScreenSlot[], count: number, depth: number, chain = NOISE.excess.chain): Replica[] {
  const out: Replica[] = [];
  for (let r = 0; r < count; r++) {
    const fromReplica = r > 8 && hash01(r * 17 + 1) < chain;
    const parentIndex = fromReplica ? Math.floor(hash01(r * 29 + 5) * r) : Math.floor(hash01(r * 31 + 7) * slots.length);
    const base = fromReplica ? out[parentIndex] : undefined;
    const slot = base ? undefined : slots[parentIndex];
    const scale = (base?.scale ?? slot!.scale) * (0.82 + hash01(r * 43 + 11) * 0.22);
    const yaw0 = base?.yaw ?? slot!.yaw;
    const dir: Vec3 = base?.out ?? [Math.sin(yaw0), 0, Math.cos(yaw0)];
    const from = base?.position ?? slot!.position;
    // 앞으로 깊이만큼, 옆(접선)으로 ±0.6대, 위아래로 ±0.5대
    const side = (hash01(r * 53 + 13) - 0.5) * 1.2 * scale;
    const lift = (hash01(r * 59 + 17) - 0.5) * 1.0 * scale;
    const tangent: Vec3 = [dir[2], 0, -dir[0]];
    const step = depth * scale * (0.9 + hash01(r * 61 + 19) * 0.3);
    const position: Vec3 = [
      from[0] + dir[0] * step + tangent[0] * side,
      Math.max(0.4 * scale, from[1] + lift),
      from[2] + dir[2] * step + tangent[2] * side,
    ];
    const yaw = yaw0 + (hash01(r * 67 + 23) - 0.5) * 0.7;
    out.push({
      position,
      yaw,
      pitch: (hash01(r * 71 + 29) - 0.5) * 0.6,
      scale,
      parent: base ? -1 - parentIndex : parentIndex,
      generation: (base?.generation ?? 0) + 1,
      out: [Math.sin(yaw), 0, Math.cos(yaw)],
    });
  }
  return out;
}

// ---------- ③ 넘친 TV의 낙하 ----------

export interface FallPlan {
  /** 떨어지는 복제 번호 */
  replica: number;
  /** 떨어지기 시작하는 l */
  at: number;
  /** 처음 빠르기(m/s) */
  velocity: Vec3;
  /** 물리 없이 내려앉은 자세: 바닥 위 가운데, 방위, 눕힌 각(rad) */
  rest: { position: Vec3; yaw: number; roll: number };
  /** 땅에 닿기까지의 시간(초, 탄도) */
  duration: number;
}

const GRAVITY = 9.81;

/**
 * 넘친 TV: 끝 무렵(fallWindow 끝 − 0.02) 전에 생긴 복제 가운데 가장 바깥(세대가 큰) 것부터 falls대를 고르고, 떨어지는 l을 fallWindow에 고르게 나눕니다. 아직 생기지 않은 복제는
 * 떨어질 수 없으므로 at은 그 복제가 생기는 l보다 늦게 잡습니다. 내려앉는 자세는 탄도(바깥으로 kick)의 착지점이라 물리가 없을 때 씁니다.
 */
export function fallPlans(replicas: readonly Replica[], falls: number, birth: (replica: number) => number, config = NOISE.excess): FallPlan[] {
  const [w0, w1] = config.fallWindow;
  const ranked = replicas
    .map((replica, index) => ({ index, score: replica.generation * 10 + replica.position[1] * 0.1 + hash01(index * 5 + 2) }))
    .filter((entry) => birth(entry.index) < w1 - 0.02)
    .sort((a, b) => b.score - a.score)
    .slice(0, falls)
    .map((entry) => entry.index)
    .sort((a, b) => a - b);
  return ranked.map((replica, k) => {
    const r = replicas[replica];
    const at = Math.max(birth(replica) + 0.01, w0 + ((w1 - w0) * (k + 0.5)) / Math.max(1, ranked.length));
    const kick = config.fallKick * (0.6 + hash01(replica * 13 + 3) * 0.8);
    const velocity: Vec3 = [r.out[0] * kick, 0.8, r.out[2] * kick];
    const h = r.position[1];
    const duration = (velocity[1] + Math.sqrt(velocity[1] ** 2 + 2 * GRAVITY * h)) / GRAVITY;
    const restHeight = 0.3 * r.scale;
    return {
      replica,
      at,
      velocity,
      rest: {
        position: [r.position[0] + velocity[0] * duration, restHeight, r.position[2] + velocity[2] * duration],
        yaw: r.yaw + (hash01(replica * 19 + 5) - 0.5) * 2,
        roll: hash01(replica * 23 + 7) < 0.5 ? Math.PI / 2 : 0,
      },
      duration,
    };
  });
}

/** 떨어지는 TV의 탄도 자세(시작 t초 뒤). 땅에 닿은 뒤는 rest 자세. 반환: 위치와 진행(0 떨어지는 중 ~ 1 내려앉음) */
export function fallPose(plan: FallPlan, start: Vec3, t: number): { position: Vec3; settled: boolean } {
  if (t >= plan.duration) return { position: plan.rest.position, settled: true };
  const time = Math.max(0, t);
  return {
    position: [
      start[0] + plan.velocity[0] * time,
      Math.max(plan.rest.position[1], start[1] + plan.velocity[1] * time - 0.5 * GRAVITY * time * time),
      start[2] + plan.velocity[2] * time,
    ],
    settled: false,
  };
}

/** 이번 프레임에 앞으로 작게 넘었는지(물리를 걸 수 있는지). 큰 점프(limit보다 큼)와 뒤로 가기는 false */
export function smallForwardCrossing(before: number, now: number, at: number, limit = 0.02): boolean {
  return before < at && now >= at && now - before <= limit;
}

// ---------- ① 스팸 블록 쌓기 ----------

export interface BlockDrop {
  /** 내려앉는 자리(바닥 위 xz)와 방위 */
  x: number;
  z: number;
  yaw: number;
}

/**
 * 블록 i가 떨어지는 자리: 캐릭터(anchor)를 둘레로 반지름 안의 고정 난수 자리. 방위는 그때 카메라가 보는 방위(facing, atan2 규칙)를 기준으로
 * ±0.45rad만 흔들어, 앞면 글자가 카메라 쪽을 보고 윗면 글자가 뒤집혀 보이지 않게 합니다(윗면 글자의 위쪽이 블록의 −Z).
 */
export function blockDrop(index: number, anchorX: number, anchorZ: number, facing = 0, radius = NOISE.spam.radius): BlockDrop {
  const angle = hash01(index * 97 + 1) * Math.PI * 2;
  const r = radius * Math.sqrt(hash01(index * 89 + 3)) * 0.92 + 0.35;
  return { x: anchorX + Math.sin(angle) * r, z: anchorZ + Math.cos(angle) * r, yaw: facing + Math.PI + (hash01(index * 83 + 5) - 0.5) * 0.9 };
}

/**
 * 블록을 차례로 쌓은 높이(물리 없는 자세). 같은 격자 칸에 떨어진 블록은 앞 블록 위에 얹힙니다. 반환은 블록마다 바닥에서 블록 가운데까지의 높이.
 * 되감기로 블록 수가 줄면 앞쪽만 다시 넣어 부르면 같은 높이가 나옵니다(차례에만 기댐).
 */
export function stackHeights(drops: readonly BlockDrop[], height = NOISE.spam.size[1], cell = NOISE.spam.cell): number[] {
  const columns = new Map<string, number>();
  return drops.map((drop) => {
    const key = `${Math.round(drop.x / cell)},${Math.round(drop.z / cell)}`;
    const below = columns.get(key) ?? 0;
    columns.set(key, below + height);
    return below + height / 2;
  });
}
