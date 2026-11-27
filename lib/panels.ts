// Phase 13d의 순수 계산: 미래 탑의 2026 화면(평면·곡면, 은색·흑연색)을 TV마다 고르기, 모델 Body를 칸의 그림 자리에 맞추는 배율,
// 꼭대기 안테나의 방위와 차단기(CutPoint)의 월드 자리, 레버·신호등·비컨의 값. three.js·DOM에 기대지 않아 node --test로 검증합니다.
// 값은 config/tower.ts의 panels·antenna입니다.

import { hash01 } from "./quat.ts";

export interface PanelConfig {
  flat: { width: number; height: number; screenZ: number };
  curved: { width: number; height: number; screenZ: number };
  bezel: number;
  curvedShare: number;
  silverShare: number;
  seed: number;
}

export interface PanelTv {
  id: string;
  /** 큰 TV(2×2·3×3)는 2·3 */
  size: number;
  /** 계단의 디딤돌·앞으로 내민 큰 TV처럼 앞으로 밀려 나온 거리(m). 0이면 제자리 */
  pushed: number;
}

/** 칸 하나의 몸: flat(평면 패널), curved(곡면 패널), block(밟고 서는 상자 위의 평면 패널: 디딤돌·내민 큰 TV) */
export type PanelBody = "flat" | "curved" | "block";

function idHash(id: string, seed: number): number {
  let h = seed | 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return h;
}

/** TV 하나의 몸과 색. 곡면은 벽의 보통 TV(1칸, 제자리)에만 둡니다. 같은 id는 언제나 같은 값입니다. */
export function panelPick(tv: PanelTv, config: PanelConfig): { body: PanelBody; silver: boolean } {
  const h = idHash(tv.id, config.seed);
  const body: PanelBody = tv.pushed > 0 ? "block" : tv.size === 1 && hash01(h) < config.curvedShare ? "curved" : "flat";
  return { body, silver: hash01(h + 7919) < config.silverShare };
}

/**
 * 모델의 Body(원점 바닥 가운데, 정면 +Z)를 칸의 그림 자리(width × height, 가운데 center)에 맞추는 변환: 먼저 −translate로 모델의 화면 가운데를
 * 원점에 두고 scale을 곱한 뒤 center로 옮깁니다. 베젤 안쪽(보이는 화면 = 바깥 − 베젤 × 2)이 그림 자리와 같아집니다. 깊이는 1배(곡률 그대로).
 */
export function panelFit(
  model: { width: number; height: number; screenZ: number },
  bezel: number,
  picture: { width: number; height: number; center: readonly [number, number, number] },
): { translate: [number, number, number]; scale: [number, number, number]; center: [number, number, number] } {
  return {
    translate: [0, -model.height / 2, -model.screenZ],
    scale: [picture.width / (model.width - bezel * 2), picture.height / (model.height - bezel * 2), 1],
    center: [picture.center[0], picture.center[1], picture.center[2]],
  };
}

/**
 * 포인터 판정 상자(Phase 16a): 2026 패널의 몸(Body)은 그림 자리가 뚫린 테두리라 화면 한가운데를 누른 광선이 몸을 맞히지 못하고
 * 뒤의 속 기둥에 막혔습니다. 그래서 판정은 몸의 경계 상자와 그림 자리(TV 로컬, 앞면 z)를 함께 덮는 상자로 합니다.
 * 앞면은 몸과 그림 가운데 더 앞, 두께는 적어도 minDepth입니다.
 */
export function panelHitBox(
  bounds: { min: readonly [number, number, number]; max: readonly [number, number, number] },
  picture: { width: number; height: number; center: readonly [number, number, number] },
  minDepth: number,
): { min: [number, number, number]; max: [number, number, number] } {
  const [cx, cy, cz] = picture.center;
  const front = Math.max(bounds.max[2], cz);
  return {
    min: [Math.min(bounds.min[0], cx - picture.width / 2), Math.min(bounds.min[1], cy - picture.height / 2), Math.min(bounds.min[2], front - minDepth)],
    max: [Math.max(bounds.max[0], cx + picture.width / 2), Math.max(bounds.max[1], cy + picture.height / 2), front],
  };
}

// ---------- 안테나 ----------

export interface AntennaConfig {
  scale: number;
  cutPoint: readonly [number, number, number];
  beaconY: number;
  leverDrop: number;
  beacon: { intensity: number; low: number; hz: number };
}

/** 안테나의 방위(y 둘레 회전, 라디안): 차단기(모델의 +Z)가 마지막 계단의 마지막 디딤돌이 있는 방위를 봅니다. 계단이 없으면 0 */
export function antennaYaw(flights: readonly { steps: readonly { yaw: number }[] }[]): number {
  const last = flights.at(-1)?.steps.at(-1);
  return last ? last.yaw : 0;
}

/** 모델 좌표(배율 전)의 점을 꼭대기(topY)에 yaw로 돌려 세운 안테나의 월드 자리로 */
export function antennaPoint(local: readonly [number, number, number], yaw: number, topY: number, scale: number): [number, number, number] {
  const [x, y, z] = local;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [(x * c + z * s) * scale, topY + y * scale, (-x * s + z * c) * scale];
}

/** 레버의 각(라디안): 누르는 동안 게이지(0~1)만큼 내려가고, 끊은 뒤(cut)는 다 내려간 채 */
export function leverAngle(gauge: number, cut: boolean, drop: number): number {
  return cut ? drop : drop * Math.min(1, Math.max(0, gauge));
}

/** 신호등의 밝기(0~1): 누르는 동안 줄고 끊으면 꺼짐 */
export function signalLevel(gauge: number, cut: boolean): number {
  return cut ? 0 : 1 - 0.7 * Math.min(1, Math.max(0, gauge));
}

/** 비컨의 발광 배율: 항공 장애등처럼 hz로 천천히 밝아졌다 어두워짐(사인, 화면 깜빡임 규칙 3Hz 안). 동작 줄이기면 켜진 채 */
export function beaconLevel(time: number, reduced: boolean, beacon: AntennaConfig["beacon"]): number {
  if (reduced) return beacon.intensity;
  const wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * beacon.hz * time);
  return beacon.intensity * (beacon.low + (1 - beacon.low) * wave);
}
