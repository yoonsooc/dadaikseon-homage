// 홀 벽·천장을 미리 쪼갠 조각과 무너지는 차례. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/transition.ts의 COLLAPSE.
//
// - 조각(chunkLayout): 벽은 세로 줄 × 가로 단의 굽은 판(단 경계를 줄마다 흔들어 벽돌처럼 엇갈림), 천장은 천창(정사각 구멍) 둘레의 고리 네 겹을
//   부채꼴로 나눈 판, 천창 유리는 네 조각입니다. 조각마다 상자 하나(지역 x 둘레 방향, y 위, z 바깥)이고 yaw로 방위를 맞춥니다.
// - 차례(releaseTimes): 탑이 천장에 닿는 A(breakAt)에 천창이 깨지고, 천장이 천창 쪽부터 벽 쪽으로, 그다음 벽이 위에서부터 떨어집니다.
//   벽은 카메라가 빠져나갈 방위(cameraAzimuth)부터 먼저 무너져 그 틈으로 카메라가 나갑니다(lib/cinematic).
// - 떨어진 뒤는 Rapier(components/canvas/Collapse)가 맡고, 물리를 쓸 수 없을 때와 되감기는 여기의 탄도(ballisticPose)와 쌓인 자리(restPose)를 씁니다.

import { HALL } from "../config/hall.ts";
import { COLLAPSE, SHIFT } from "../config/transition.ts";
import { clamp01, hash01, lerp, quatAxisAngle, quatMultiply, quatYaw, slerp, type Quat, type Vec3 } from "./quat.ts";

export type ChunkKind = "wall" | "ceiling" | "glass";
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
}

const TAU = Math.PI * 2;

/** 천창(정사각 구멍)의 가장자리까지 거리: 방위 φ(atan2(x, z))로 */
function squareEdge(half: number, phi: number): number {
  return half / Math.max(Math.abs(Math.sin(phi)), Math.abs(Math.cos(phi)));
}

/** 벽·천장·천창 조각. 같은 입력이면 늘 같습니다. */
export function chunkLayout(level: CollapseLevel = "desktop"): Chunk[] {
  const spec = COLLAPSE[level];
  const chunks: Chunk[] = [];
  const thick = HALL.wallThickness;
  const rOut = HALL.wallRadius + thick;
  const wallMid = HALL.wallRadius + thick / 2;
  const width = 2 * rOut * Math.sin(Math.PI / spec.columns) + 0.01;
  const rowHeight = HALL.ceiling / spec.rows;
  for (let c = 0; c < spec.columns; c++) {
    const yaw = ((c + 0.5) / spec.columns) * TAU;
    // 단 경계: 줄마다 흔들고 홀수 줄은 반 단 엇갈림. 바닥(0)과 천장(22)은 그대로
    const bounds = [0];
    for (let k = 1; k < spec.rows; k++) {
      const offset = (c % 2) * rowHeight * 0.5 - rowHeight * 0.25;
      const jitter = (hash01(c * 31 + k) - 0.5) * COLLAPSE.rowJitter;
      bounds.push(Math.min(HALL.ceiling - 0.8, Math.max(bounds[k - 1] + 0.8, k * rowHeight + offset + jitter)));
    }
    bounds.push(HALL.ceiling);
    for (let k = 0; k < spec.rows; k++) {
      const y0 = bounds[k];
      const y1 = bounds[k + 1];
      chunks.push({
        kind: "wall",
        center: [Math.sin(yaw) * wallMid, (y0 + y1) / 2, Math.cos(yaw) * wallMid],
        size: [width, y1 - y0, thick],
        yaw,
        seed: hash01(chunks.length * 17 + 5),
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
      const inner = ring === 0 ? squareEdge(half, yaw) : COLLAPSE.ringRadii[ring - 1];
      const mid = (inner + outer) / 2;
      chunks.push({
        kind: "ceiling",
        center: [Math.sin(yaw) * mid, HALL.ceiling + t / 2, Math.cos(yaw) * mid],
        size: [2 * outer * Math.sin(Math.PI / count) + 0.02, t, outer - inner + 0.02],
        yaw,
        seed: hash01(chunks.length * 17 + 5),
      });
    }
  });
  // 천창 유리: 네 조각(사분면)
  const q = half / 2;
  for (let i = 0; i < 4; i++) {
    const x = (i % 2 === 0 ? -1 : 1) * q;
    const z = (i < 2 ? -1 : 1) * q;
    chunks.push({
      kind: "glass",
      center: [x, HALL.ceiling + 0.6, z],
      size: [half, 0.08, half],
      yaw: 0,
      seed: hash01(chunks.length * 17 + 5),
    });
  }
  return chunks;
}

/** 두 방위의 차이(0~π) */
export function azimuthGap(a: number, b: number): number {
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? TAU - d : d;
}

/**
 * 조각마다 떨어지는 A. breakAt은 탑 꼭대기가 천장에 닿는 A(lib/morph의 firstReach), cameraAzimuth는 연출 카메라가 빠져나갈 방위입니다.
 * 천창 유리 → 천장(안쪽부터) → 벽(카메라 쪽, 위쪽부터) 순입니다.
 */
export function releaseTimes(chunks: readonly Chunk[], breakAt: number, cameraAzimuth: number): number[] {
  const c = COLLAPSE;
  const inner = HALL.skylight / 2;
  const outer = c.ringRadii[c.ringRadii.length - 1];
  return chunks.map((chunk) => {
    const noise = chunk.seed * c.jitter;
    if (chunk.kind === "glass") return breakAt + noise * 0.5;
    const start = breakAt + c.crackLead;
    if (chunk.kind === "ceiling") {
      const r = Math.hypot(chunk.center[0], chunk.center[2]);
      return start + c.ceilingSpread * clamp01((r - inner) / (outer - inner)) + noise;
    }
    const around = azimuthGap(chunk.yaw, cameraAzimuth) / Math.PI;
    const high = 1 - chunk.center[1] / HALL.ceiling;
    return start + c.wallDelay + c.wallAzimuthSpread * around + c.wallHeightSpread * high + noise;
  });
}

/** 조각이 떨어질 때의 처음 빠르기(m/s)와 도는 빠르기(rad/s, 세계 좌표) */
export function releaseMotion(chunk: Chunk): { velocity: Vec3; spin: Vec3 } {
  const c = COLLAPSE;
  const n1 = hash01(Math.floor(chunk.seed * 1e6) + 1);
  const n2 = hash01(Math.floor(chunk.seed * 1e6) + 2);
  const n3 = hash01(Math.floor(chunk.seed * 1e6) + 3);
  const out: Vec3 = [Math.sin(chunk.yaw), 0, Math.cos(chunk.yaw)];
  const along: Vec3 = [Math.cos(chunk.yaw), 0, -Math.sin(chunk.yaw)];
  if (chunk.kind === "glass") {
    // 천창은 탑에 밀려 위로 튀고 사방으로 흩어집니다.
    const dir = Math.atan2(chunk.center[0], chunk.center[2]);
    return { velocity: [Math.sin(dir) * 2.5, 3 + n1 * 2, Math.cos(dir) * 2.5], spin: [(n1 - 0.5) * 4, (n2 - 0.5) * 4, (n3 - 0.5) * 4] };
  }
  const speed = lerp(c.outward[0], c.outward[1], n1) * (chunk.kind === "ceiling" ? 0.7 : 1);
  const up = chunk.kind === "ceiling" ? -0.5 : c.up * n2;
  const side = (n3 - 0.5) * 2 * c.tangential;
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
 * (튀지 않음). seconds는 떨어진 뒤 지난 시간입니다. Rapier를 쓸 수 없을 때의 대신과 되감기의 쌓인 자리에 씁니다.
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
export function ballisticPose(chunk: Chunk, seconds: number): ChunkPose {
  const { velocity, spin } = releaseMotion(chunk);
  return ballisticBody(chunk.center, chunk.size, restingQuat(chunk), velocity, spin, seconds);
}

/** 다 떨어져 쌓인 자리(되감기가 여기서 출발합니다) */
export function restPose(chunk: Chunk): ChunkPose {
  return ballisticPose(chunk, 30);
}

/** 금이 가는 동안(떨어지기 crackLead 전부터) 조각이 벌어지는 정도 0~1 */
export function crackAmount(release: number, a: number): number {
  return clamp01((a - (release - COLLAPSE.crackLead)) / COLLAPSE.crackLead);
}

/** 가라앉음(0~1): 카메라가 돌아가는 동안 떨어진 조각이 땅속으로 들어가 사라짐 */
export function sinkAmount(a: number): number {
  const [from, to] = COLLAPSE.sink;
  return clamp01((a - from) / (to - from));
}

/**
 * 되감기(A가 줄어듦) 동안의 몸 하나: 쌓인 자리(rest, 앞으로 갈 때 가라앉아 땅속에 들어간 곳)에서 떠올라 원래 자리(home)로 날아 돌아옵니다.
 * 떨어진 때(release)보다 0.12만큼 뒤의 A에서 출발해 떨어진 A에 제자리에 닿습니다. 물리 없이 A만의 함수라 되감기가 언제 멈춰도 같은 자리입니다.
 */
export function rewindBody(home: ChunkPose, rest: ChunkPose, size: Vec3, release: number, a: number): ChunkPose & { visible: boolean } {
  const span = 0.12;
  const k = clamp01((release + span - a) / span);
  if (k >= 1) return { ...home, visible: true };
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

/** 가라앉는 동안의 몸: 떨어져 쌓인 자리에서 아래로 내려가며 작아짐. 1이면 안 보임 */
export function sinkOffset(size: Vec3, a: number): { drop: number; scale: number } {
  const k = sinkAmount(a);
  return { drop: -(Math.max(...size) + 0.5) * k, scale: 1 - k };
}

/** A를 연출 시간(초)으로 */
export const aToSeconds = (a: number) => a * SHIFT.forwardSeconds;

/** 홀 안이 어두워지는 배율(연출 앞부분): 1 → dim.low → 1 */
export function hallDim(a: number): number {
  const { low, from, to } = COLLAPSE.dim;
  if (a <= from || a >= to) return 1;
  const x = (a - from) / (to - from);
  return 1 - (1 - low) * Math.sin(Math.PI * x);
}
