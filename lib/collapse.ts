// 홀 벽·천장을 미리 쪼갠 조각과 무너지는 차례, 그리고 깨짐을 파는 곁가지(금, 덜컹, 천창 유리 파편, 잔파편, 먼지, 빛, 빛기둥).
// three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/transition.ts의 COLLAPSE.
//
// - 조각(chunkLayout): 벽은 세로 줄 × 가로 단의 굽은 판(단 경계를 줄마다 흔들어 벽돌처럼 엇갈림), 천장은 천창(정사각 구멍) 둘레의 고리 네 겹을
//   부채꼴로 나눈 판입니다. 조각마다 상자 하나(지역 x 둘레 방향, y 위, z 바깥)이고 yaw로 방위를 맞춥니다. 천창 유리는 조각이 아니라 얇은
//   삼각 파편(shardLayout)으로 따로 터집니다.
// - 차례(releaseTimes): 탑이 천장에 닿는 A(breakAt)에 천창이 터지고, 천장 고리 넷이 차례로(고리마다 카메라 쪽 부채꼴이 먼저),
//   그다음 벽이 위에서부터, 카메라 반대쪽에서 시작해 돌아오며 넘어집니다(카메라 쪽은 카메라가 먼 자리에 닿을 때 마지막).
// - 떨어지기 전: 금(crackLayout)이 천창에서 벽 쪽으로 달리고, 조각이 두 번 계단으로 덜컹입니다(joltGap).
// - 떨어진 뒤는 Rapier(components/canvas/Collapse)가 맡고, 물리를 쓸 수 없을 때와 되감기는 여기의 탄도(ballisticPose)와 쌓인 자리(restPose)를 씁니다.
//   잔파편·유리 파편·먼지는 물리 없이 A의 함수입니다.

import { HALL } from "../config/hall.ts";
import { COLLAPSE, SHIFT } from "../config/transition.ts";
import { clamp01, hash01, lerp, quatAxisAngle, quatMultiply, quatYaw, slerp, type Quat, type Vec3 } from "./quat.ts";

export type ChunkKind = "wall" | "ceiling";
export type CollapseLevel = "desktop" | "phone";

export interface Chunk {
  kind: ChunkKind;
  /** 상자 가운데 */
  center: Vec3;
  /** 상자 크기: 둘레 방향(x), 위(y), 바깥(z) */
  size: Vec3;
  /** 방위(지역 +z가 바깥을 봄) */
  yaw: number;
  /** 고정 난수 0~1 */
  seed: number;
  /** 천장: 고리 번호(0 안쪽), 벽: 세로 줄 번호 */
  ring: number;
  /** 벽: 가로 단 번호(0 바닥), 천장: 고리 안의 순번 */
  row: number;
}

const TAU = Math.PI * 2;
/** 앞으로 가는 연출의 초 → A */
const sec = (s: number) => s / SHIFT.forwardSeconds;

/** 천창(정사각 구멍)의 가장자리까지 거리: 방위 φ(atan2(x, z))로 */
function squareEdge(half: number, phi: number): number {
  return half / Math.max(Math.abs(Math.sin(phi)), Math.abs(Math.cos(phi)));
}

/** 벽의 단 경계(줄 c): 바닥 0과 천장은 그대로, 사이는 줄마다 흔들고 홀수 줄은 반 단 엇갈림 */
function wallBounds(c: number, rows: number): number[] {
  const rowHeight = HALL.ceiling / rows;
  const bounds = [0];
  for (let k = 1; k < rows; k++) {
    const offset = (c % 2) * rowHeight * 0.5 - rowHeight * 0.25;
    const jitter = (hash01(c * 31 + k) - 0.5) * COLLAPSE.rowJitter;
    bounds.push(Math.min(HALL.ceiling - 0.8, Math.max(bounds[k - 1] + 0.8, k * rowHeight + offset + jitter)));
  }
  bounds.push(HALL.ceiling);
  return bounds;
}

/** 벽·천장 조각. 같은 입력이면 늘 같습니다. */
export function chunkLayout(level: CollapseLevel = "desktop"): Chunk[] {
  const spec = COLLAPSE[level];
  const chunks: Chunk[] = [];
  const thick = HALL.wallThickness;
  const rOut = HALL.wallRadius + thick;
  const wallMid = HALL.wallRadius + thick / 2;
  const width = 2 * rOut * Math.sin(Math.PI / spec.columns) + 0.01;
  for (let c = 0; c < spec.columns; c++) {
    const yaw = ((c + 0.5) / spec.columns) * TAU;
    const bounds = wallBounds(c, spec.rows);
    for (let k = 0; k < spec.rows; k++) {
      const y0 = bounds[k];
      const y1 = bounds[k + 1];
      chunks.push({
        kind: "wall",
        center: [Math.sin(yaw) * wallMid, (y0 + y1) / 2, Math.cos(yaw) * wallMid],
        size: [width, y1 - y0, thick],
        yaw,
        seed: hash01(chunks.length * 17 + 5),
        ring: c,
        row: k,
      });
    }
  }
  // 천장: 고리마다 부채꼴. 첫 고리의 안쪽은 천창 구멍의 가장자리입니다.
  const half = HALL.skylight / 2;
  const t = COLLAPSE.ceilingThickness;
  spec.rings.forEach((count, ring) => {
    const outer = COLLAPSE.ringRadii[ring];
    for (let s = 0; s < count; s++) {
      const yaw = ((s + 0.5 + (ring % 2) * 0.5) / count) * TAU;
      // 첫 고리의 안쪽 끝: 부채꼴 양 끝과 가운데에서 천창 가장자리까지의 거리 가운데 가장 가까운 것. 가운데 값만 쓰면 모서리 쪽 조각의
      // 양옆이 천창 가장자리에 닿지 않아 세모난 틈으로 하늘이 보였습니다(Phase 13a 다듬기에서 발견).
      const step = Math.PI / count;
      const inner = ring === 0 ? Math.min(squareEdge(half, yaw - step), squareEdge(half, yaw), squareEdge(half, yaw + step)) : COLLAPSE.ringRadii[ring - 1];
      const mid = (inner + outer) / 2;
      chunks.push({
        kind: "ceiling",
        center: [Math.sin(yaw) * mid, HALL.ceiling + t / 2, Math.cos(yaw) * mid],
        size: [2 * outer * Math.sin(Math.PI / count) + 0.02, t, outer - inner + 0.02],
        yaw,
        seed: hash01(chunks.length * 17 + 5),
        ring,
        row: s,
      });
    }
  });
  return chunks;
}

/** 두 방위의 차이(0~π) */
export function azimuthGap(a: number, b: number): number {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? TAU - d : d;
}

/** 방위 a가 b에서 어느 쪽인지(+1 방위가 늘어나는 쪽, −1 반대) */
function azimuthSide(a: number, b: number): number {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d < Math.PI ? 1 : -1;
}

/**
 * 조각마다 떨어지는 A. breakAt은 탑 꼭대기가 천장에 닿는 A(lib/morph의 firstReach), cameraAzimuth는 연출을 시작할 때 카메라의 방위입니다.
 * 천장: 고리 넷이 충돌 뒤 rings.delays초에 차례로, 고리 안에서는 카메라 방위 ±sector 부채꼴이 먼저(그 위로 카메라가 올라감).
 * 벽: 충돌 + wallDelay에 시작합니다. 먼 자리 방위(카메라 방위 + frontTurn) ± wallFront.sector 부채꼴이 먼저 가운데에서 바깥으로 넘어지고
 * (물러나는 카메라와 탑 밑동 사이를 비움), 나머지는 같은 때 반대쪽에서 시작해 부채꼴 가장자리까지 돌아옵니다. 같은 줄에서는 위가 먼저입니다.
 */
export function releaseTimes(chunks: readonly Chunk[], breakAt: number, cameraAzimuth: number): number[] {
  const c = COLLAPSE;
  const front = cameraAzimuth + c.frontTurn;
  return chunks.map((chunk) => {
    const noise = chunk.seed * c.jitter;
    if (chunk.kind === "ceiling") {
      const inSector = azimuthGap(chunk.yaw, cameraAzimuth) < c.rings.sector;
      return breakAt + sec(c.rings.delays[chunk.ring] ?? 0) + (inSector ? 0 : sec(c.rings.lag)) + noise * 0.5;
    }
    const gap = azimuthGap(chunk.yaw, front);
    const high = 1 - chunk.center[1] / HALL.ceiling;
    const start = breakAt + c.wallDelay + c.wallHeightSpread * high + noise;
    const sector = c.wallFront.sector;
    if (gap < sector) return start + c.wallFront.spread * (gap / sector);
    const around = (gap - sector) / (Math.PI - sector);
    return start + c.wallAzimuthSpread * (1 - around);
  });
}

/**
 * 조각이 떨어질 때의 처음 빠르기(m/s)와 도는 빠르기(rad/s, 세계 좌표). cameraAzimuth를 주면 천장 조각은 카메라의 방위 면에서 멀어지는 쪽으로
 * 옆 빠르기(rings.sideways)를 더 받습니다(카메라가 그 사이로 올라감).
 */
export function releaseMotion(chunk: Chunk, cameraAzimuth = Number.NaN): { velocity: Vec3; spin: Vec3 } {
  const c = COLLAPSE;
  const n1 = hash01(Math.floor(chunk.seed * 1e6) + 1);
  const n2 = hash01(Math.floor(chunk.seed * 1e6) + 2);
  const n3 = hash01(Math.floor(chunk.seed * 1e6) + 3);
  const out: Vec3 = [Math.sin(chunk.yaw), 0, Math.cos(chunk.yaw)];
  const along: Vec3 = [Math.cos(chunk.yaw), 0, -Math.sin(chunk.yaw)];
  const speed = lerp(c.outward[0], c.outward[1], n1) * (chunk.kind === "ceiling" ? 0.6 : 1);
  const up = chunk.kind === "ceiling" ? -0.5 : c.up * n2;
  let side = (n3 - 0.5) * 2 * c.tangential;
  if (chunk.kind === "ceiling" && !Number.isNaN(cameraAzimuth)) side += azimuthSide(chunk.yaw, cameraAzimuth) * c.rings.sideways;
  const velocity: Vec3 = [out[0] * speed + along[0] * side, up, out[2] * speed + along[2] * side];
  // 벽은 바깥으로 넘어지도록 둘레 축(along)으로 돌고, 천장은 아무 쪽으로나 뒤집힙니다.
  const topple = c.spin * (0.4 + 0.6 * n2);
  const spin: Vec3 =
    chunk.kind === "wall"
      ? [along[0] * topple, (n1 - 0.5) * 0.6, along[2] * topple]
      : [(n1 - 0.5) * c.spin * 2, (n2 - 0.5) * c.spin, (n3 - 0.5) * c.spin * 2];
  return { velocity, spin };
}

export interface ChunkPose {
  center: Vec3;
  quat: Quat;
}

const GRAVITY = 9.81;

/** 조각의 처음 회전(방위만) */
export function restingQuat(chunk: Chunk): Quat {
  return quatYaw(chunk.yaw);
}

/**
 * 물리 없이 떨어지는 몸 하나(상자 크기 size): 처음 빠르기로 날다가 중력으로 떨어지고, 바닥(가장 짧은 변의 반 + 조금)에 닿으면 그 자리에 멈춥니다
 * (튀지 않음). seconds는 떨어진 뒤 지난 시간입니다. Rapier를 쓸 수 없을 때의 대신, 되감기의 쌓인 자리, 잔파편·유리 파편에 씁니다.
 */
export function ballisticBody(center: Vec3, size: Vec3, quat0: Quat, velocity: Vec3, spin: Vec3, seconds: number): ChunkPose {
  const floor = Math.min(size[0], size[1], size[2]) / 2 + 0.02;
  const y0 = center[1];
  // 바닥에 닿는 때: y0 + vy t − g t²/2 = floor
  const a = GRAVITY / 2;
  const b = -velocity[1];
  const c = floor - y0;
  const land = (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
  const t = Math.max(0, Math.min(seconds, land));
  const position: Vec3 = [center[0] + velocity[0] * t, Math.max(floor, y0 + velocity[1] * t - a * t * t), center[2] + velocity[2] * t];
  const rate = Math.hypot(...spin);
  const angle = rate * t;
  const axis: Vec3 = rate > 1e-9 ? [spin[0] / rate, spin[1] / rate, spin[2] / rate] : [0, 1, 0];
  return { center: position, quat: quatMultiply(quatAxisAngle(axis, angle), quat0) };
}

/** 조각 하나의 탄도(ballisticBody) */
export function ballisticPose(chunk: Chunk, seconds: number, cameraAzimuth = Number.NaN): ChunkPose {
  const { velocity, spin } = releaseMotion(chunk, cameraAzimuth);
  return ballisticBody(chunk.center, chunk.size, restingQuat(chunk), velocity, spin, seconds);
}

/** 다 떨어져 쌓인 자리(되감기가 여기서 출발합니다) */
export function restPose(chunk: Chunk): ChunkPose {
  return ballisticPose(chunk, 30);
}

/**
 * 떨어지기 전 덜컹임: 떨어지기 crackLead 전부터 두 번 계단으로(jolts) 바깥·아래로 벌어지는 거리(m). 부드럽게 벌어지지 않고 그 순간 한 번에 움직입니다.
 */
export function joltGap(release: number, a: number): number {
  const from = release - COLLAPSE.crackLead;
  if (a < from || a >= release) return 0;
  const k = (a - from) / COLLAPSE.crackLead;
  let gap = 0;
  for (const jolt of COLLAPSE.jolts) if (k >= jolt.at) gap = jolt.gap;
  return gap;
}

/** 덜컹임의 순간들(A): 덜컹마다 이음매에서 작은 먼지가 납니다. */
export function joltTimes(release: number): number[] {
  return COLLAPSE.jolts.map((jolt) => release - COLLAPSE.crackLead * (1 - jolt.at));
}

/** 금이 간 정도 0~1(덜컹임의 벌어짐을 가장 큰 벌어짐으로 나눔). 조각을 어둡게 하는 데 씁니다. */
export function crackAmount(release: number, a: number): number {
  const max = COLLAPSE.jolts[COLLAPSE.jolts.length - 1].gap;
  return joltGap(release, a) / max;
}

/**
 * 되감기(A가 줄어듦) 동안의 몸 하나: 쌓인 자리(rest)에서 떠올라 원래 자리(home)로 날아 돌아옵니다.
 * 떨어진 때(release)보다 0.12만큼 뒤의 A에서 출발해 떨어진 A에 제자리에 닿습니다. 물리 없이 A만의 함수라 되감기가 언제 멈춰도 같은 자리입니다.
 */
export function rewindBody(home: ChunkPose, rest: ChunkPose, size: Vec3, release: number, a: number): ChunkPose & { visible: boolean } {
  const span = 0.12;
  const k = clamp01((release + span - a) / span);
  if (k >= 1 - 1e-9) return { ...home, visible: true };
  const e = k * k * (3 - 2 * k);
  const below = -(Math.max(...size) + 0.5) * (1 - e);
  return {
    center: [lerp(rest.center[0], home.center[0], e), lerp(rest.center[1] + below, home.center[1], e), lerp(rest.center[2], home.center[2], e)],
    quat: slerp(rest.quat, home.quat, e),
    visible: k > 0,
  };
}

/** 조각 하나의 되감기(rewindBody) */
export function rewindPose(chunk: Chunk, release: number, a: number): ChunkPose & { visible: boolean } {
  return rewindBody({ center: chunk.center, quat: restingQuat(chunk) }, restPose(chunk), chunk.size, release, a);
}

/** A를 연출 시간(초)으로 */
export const aToSeconds = (a: number) => a * SHIFT.forwardSeconds;

/**
 * 홀 조명 배율(앞으로 가는 연출): 1 → lightsFlicker초부터 깜빡이며 어두워져 lightsOut초에 low(꺼진 홀) → 충돌(breakAt)에 pop까지 튀었다가
 * popSeconds 동안 settle로. 깜빡임은 A의 함수(고정 난수)라 되감기도 같습니다.
 */
export function hallLight(a: number, breakAt: number): number {
  const { low, pop, settle, popSeconds } = COLLAPSE.light;
  const s = aToSeconds(a);
  if (a >= breakAt) {
    const t = aToSeconds(a - breakAt);
    if (t >= popSeconds) return settle;
    const peak = popSeconds * 0.3;
    return t < peak ? lerp(low, pop, t / peak) : lerp(pop, settle, (t - peak) / (popSeconds - peak));
  }
  if (s < COLLAPSE.lightsFlicker) return 1;
  if (s >= COLLAPSE.lightsOut) return low;
  const k = (s - COLLAPSE.lightsFlicker) / (COLLAPSE.lightsOut - COLLAPSE.lightsFlicker);
  const base = lerp(1, low, k * k);
  const off = hash01(Math.floor(s * 14) + 7) < 0.25 + 0.5 * k;
  return off ? low : base;
}

/** 천창 구멍에서 내려오는 빛기둥의 세기(0~1): 충돌에 0.1초에 켜지고 shaftSeconds 동안 꺼짐 */
export function shaftAmount(a: number, breakAt: number): number {
  const t = aToSeconds(a - breakAt);
  const { shaftSeconds } = COLLAPSE.light;
  if (t <= 0 || t >= shaftSeconds) return 0;
  return t < 0.1 ? t / 0.1 : (1 - (t - 0.1) / (shaftSeconds - 0.1)) ** 1.5;
}

// ---------- 금 ----------

export interface CrackSegment {
  /** 금이 시작하는 끝(천창 쪽)과 달리는 방향(단위), 길이(m), 폭(m) */
  start: Vec3;
  dir: Vec3;
  length: number;
  width: number;
  /** 보이는 면의 법선(벽은 안쪽, 천장은 아래) */
  normal: Vec3;
  /** 천창 가장자리에서 이 금의 시작까지 면을 따라 잰 거리(m). 금은 이 거리를 crack.speed로 달려 닿습니다. */
  distance: number;
  /** 이 금을 끼고 있는 두 조각(CHUNKS의 번호). 둘 중 하나가 떨어지면 금은 사라집니다. */
  chunks: [number, number];
}

/**
 * 조각 경계를 따라 놓은 금. 벽은 줄 사이(세로)와 단 사이·천장과 만나는 곳(가로), 천장은 부채꼴 사이(지름 방향)와 고리 사이(둘레)입니다.
 * 금은 면에서 조금 안쪽(벽 반지름 − 2cm, 천장 − 2cm)에 놓여 조각보다 먼저 그려집니다.
 */
export function crackLayout(chunks: readonly Chunk[], level: CollapseLevel = "desktop"): CrackSegment[] {
  const spec = COLLAPSE[level];
  const out: CrackSegment[] = [];
  const width = (seed: number) => lerp(COLLAPSE.crack.width[0], COLLAPSE.crack.width[1], seed);
  const skylightEdge = HALL.skylight / 2;
  const roofRun = COLLAPSE.ringRadii[COLLAPSE.ringRadii.length - 1] - skylightEdge;
  const wallR = HALL.wallRadius - 0.02;
  const ceilY = HALL.ceiling - 0.02;
  const wallIndex = (c: number, k: number) => ((c + spec.columns) % spec.columns) * spec.rows + k;
  // 벽
  for (let c = 0; c < spec.columns; c++) {
    const bounds = wallBounds(c, spec.rows);
    const seam = ((c + 1) / spec.columns) * TAU;
    const a0 = (c / spec.columns) * TAU;
    for (let k = 0; k < spec.rows; k++) {
      const y0 = bounds[k];
      const y1 = bounds[k + 1];
      const self = wallIndex(c, k);
      // 세로 금: 위에서 아래로 달림
      out.push({
        start: [Math.sin(seam) * wallR, y1, Math.cos(seam) * wallR],
        dir: [0, -1, 0],
        length: y1 - y0,
        width: width(hash01(out.length * 3 + 1)),
        normal: [-Math.sin(seam), 0, -Math.cos(seam)],
        distance: roofRun + (HALL.ceiling - y1),
        chunks: [self, wallIndex(c + 1, k)],
      });
      // 가로 금(이 조각의 윗변): 줄의 한쪽 끝에서 다른 쪽으로(현)
      const p0: Vec3 = [Math.sin(a0) * wallR, y1, Math.cos(a0) * wallR];
      const p1: Vec3 = [Math.sin(seam) * wallR, y1, Math.cos(seam) * wallR];
      const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
      const mid = (a0 + seam) / 2;
      out.push({
        start: p0,
        dir: [(p1[0] - p0[0]) / len, 0, (p1[2] - p0[2]) / len],
        length: len,
        width: width(hash01(out.length * 3 + 1)),
        normal: [-Math.sin(mid), 0, -Math.cos(mid)],
        distance: roofRun + (HALL.ceiling - y1),
        chunks: [self, k + 1 < spec.rows ? wallIndex(c, k + 1) : self],
      });
    }
  }
  // 천장
  const wallCount = spec.columns * spec.rows;
  let base = wallCount;
  spec.rings.forEach((count, ring) => {
    const outer = COLLAPSE.ringRadii[ring];
    for (let s = 0; s < count; s++) {
      const self = base + s;
      const next = base + ((s + 1) % count);
      const edge = ((s + 1 + (ring % 2) * 0.5) / count) * TAU;
      const inner = ring === 0 ? squareEdge(skylightEdge, edge) : COLLAPSE.ringRadii[ring - 1];
      // 지름 방향 금: 안쪽에서 바깥으로
      out.push({
        start: [Math.sin(edge) * inner, ceilY, Math.cos(edge) * inner],
        dir: [Math.sin(edge), 0, Math.cos(edge)],
        length: outer - inner,
        width: width(hash01(out.length * 3 + 1)),
        normal: [0, -1, 0],
        distance: inner - skylightEdge,
        chunks: [self, next],
      });
      // 둘레 금(이 부채꼴의 바깥 변)
      const a0 = ((s + (ring % 2) * 0.5) / count) * TAU;
      const p0: Vec3 = [Math.sin(a0) * outer, ceilY, Math.cos(a0) * outer];
      const p1: Vec3 = [Math.sin(edge) * outer, ceilY, Math.cos(edge) * outer];
      const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
      out.push({
        start: p0,
        dir: [(p1[0] - p0[0]) / len, 0, (p1[2] - p0[2]) / len],
        length: len,
        width: width(hash01(out.length * 3 + 1)),
        normal: [0, -1, 0],
        distance: outer - skylightEdge,
        chunks: [self, self],
      });
    }
    base += count;
  });
  return out;
}

/** 금이 그려지는 길이의 비율(0~1): 충돌 crack.lead초 전에 천창에서 출발해 crack.speed로 달려 이 금의 시작에 닿은 뒤 그 길이만큼 자람 */
export function crackGrowth(segment: CrackSegment, a: number, breakAt: number): number {
  const { lead, speed } = COLLAPSE.crack;
  const t = aToSeconds(a - breakAt) + lead - segment.distance / speed;
  return clamp01(t / (segment.length / speed));
}

// ---------- 천창 유리 파편 ----------

export interface Shard {
  center: Vec3;
  /** 삼각형 판의 크기(폭, 두께, 깊이) */
  size: Vec3;
  quat: Quat;
  velocity: Vec3;
  spin: Vec3;
}

/** 천창(정사각 7m)을 얇은 삼각 파편으로: 충돌에 위와 바깥으로 터짐 */
export function shardLayout(level: CollapseLevel = "desktop"): Shard[] {
  const count = COLLAPSE[level].shards;
  const half = HALL.skylight / 2;
  const { up, out } = COLLAPSE.shardSpeed;
  return Array.from({ length: count }, (_, i) => {
    const n = (k: number) => hash01(i * 19 + k);
    const x = (n(1) * 2 - 1) * half * 0.9;
    const z = (n(2) * 2 - 1) * half * 0.9;
    const dir = Math.atan2(x, z);
    const outward = lerp(out[0], out[1], n(3));
    const s = lerp(0.5, 1.6, n(4));
    return {
      center: [x, HALL.ceiling + 0.6, z],
      size: [s, 0.03, s * lerp(0.6, 1.2, n(5))],
      quat: quatYaw(n(6) * TAU),
      velocity: [Math.sin(dir) * outward, lerp(up[0], up[1], n(7)), Math.cos(dir) * outward],
      spin: [(n(8) - 0.5) * 10, (n(9) - 0.5) * 6, (n(10) - 0.5) * 10],
    };
  });
}

/** 유리 파편이 보이는 시간(s): 그 뒤 사라짐 */
export const SHARD_LIFE = 2.6;

// ---------- 잔파편 ----------

export interface Debris {
  /** 떨어져 나오는 조각(CHUNKS의 번호) */
  chunk: number;
  /** 조각 가운데에서의 출발 자리(세계 좌표 차) */
  offset: Vec3;
  size: Vec3;
  velocity: Vec3;
  spin: Vec3;
}

/** 조각마다 2~3개의 잔파편(상한 desktop 600, phone 200). 물리 없이 탄도로 날아 debris.life초 산 뒤 사라짐 */
export function debrisLayout(chunks: readonly Chunk[], level: CollapseLevel = "desktop"): Debris[] {
  const cap = COLLAPSE[level].debris;
  const { perChunk, size, speed } = COLLAPSE.debris;
  const out: Debris[] = [];
  for (let i = 0; i < chunks.length && out.length < cap; i++) {
    const chunk = chunks[i];
    const pieces = hash01(i * 23 + 1) < 0.5 ? perChunk[0] : perChunk[1];
    for (let p = 0; p < pieces && out.length < cap; p++) {
      const n = (k: number) => hash01(i * 101 + p * 13 + k);
      const s = lerp(size[0], size[1], n(1));
      const outDir: Vec3 = [Math.sin(chunk.yaw), 0, Math.cos(chunk.yaw)];
      const along: Vec3 = [Math.cos(chunk.yaw), 0, -Math.sin(chunk.yaw)];
      const v = lerp(speed[0], speed[1], n(2));
      const side = (n(3) - 0.5) * 1.4;
      const upward = chunk.kind === "ceiling" ? -0.2 + n(4) * 0.4 : 0.2 + n(4) * 0.6;
      const dir: Vec3 = [outDir[0] * 0.7 + along[0] * side, upward, outDir[2] * 0.7 + along[2] * side];
      const len = Math.hypot(...dir);
      const spinRate = lerp(COLLAPSE.debris.spin[0], COLLAPSE.debris.spin[1], n(5));
      out.push({
        chunk: i,
        offset: [along[0] * (n(6) - 0.5) * chunk.size[0], (n(7) - 0.5) * chunk.size[1], along[2] * (n(6) - 0.5) * chunk.size[0]],
        size: [s * lerp(0.6, 1.4, n(8)), s * lerp(0.4, 1, n(9)), s * lerp(0.6, 1.3, n(10))],
        velocity: [(dir[0] / len) * v, (dir[1] / len) * v, (dir[2] / len) * v],
        spin: [(n(11) - 0.5) * 2 * spinRate, (n(12) - 0.5) * 2 * spinRate, (n(13) - 0.5) * 2 * spinRate],
      });
    }
  }
  return out;
}

/** 잔파편 하나의 자세와 크기 배율(0이면 안 보임). release는 그 조각이 떨어지는 A */
export function debrisPose(piece: Debris, chunk: Chunk, release: number, a: number): ChunkPose & { scale: number } {
  const t = aToSeconds(a - release);
  const { life } = COLLAPSE.debris;
  if (t <= 0 || t >= life) return { center: chunk.center, quat: [0, 0, 0, 1], scale: 0 };
  const start: Vec3 = [chunk.center[0] + piece.offset[0], chunk.center[1] + piece.offset[1], chunk.center[2] + piece.offset[2]];
  const pose = ballisticBody(start, piece.size, [0, 0, 0, 1], piece.velocity, piece.spin, t);
  const scale = t > life - 0.3 ? (life - t) / 0.3 : 1;
  return { ...pose, scale };
}

// ---------- 먼지 ----------

/** 먼지 한 덩이: 나이(0~1)에 따른 지름 배율(줄지 않고 조금씩 커짐)과 불투명도 단계(levels의 번호, 나이에 따라 옅은 단계로) */
export function dustLook(age: number): { grow: number; level: number } {
  const levels = COLLAPSE.dust.levels.length;
  const k = clamp01(age);
  // 처음 10%는 가장 진한 단계로 피어나고, 그 뒤 고르게 옅어짐
  const level = k < 0.1 ? 0 : Math.min(levels - 1, Math.floor(((k - 0.1) / 0.9) * levels));
  return { grow: 0.6 + 0.4 * Math.sqrt(k), level };
}

/** 먼지 치마(벽 발치) 한 장의 방위·반지름·지름(고정) */
export function skirtLayout(): Array<{ azimuth: number; radius: number; size: number }> {
  const { count, radius, size } = COLLAPSE.skirt;
  return Array.from({ length: count }, (_, i) => ({
    azimuth: ((i + hash01(i * 7 + 1) * 0.6) / count) * TAU,
    radius: lerp(radius[0], radius[1], hash01(i * 7 + 2)),
    size: lerp(size[0], size[1], hash01(i * 7 + 3)),
  }));
}
