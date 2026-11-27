// 추적 카메라의 시점 계산. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다.
// 각도는 라디안입니다. yaw는 Y축 회전(0이면 +Z를 바라봄)이고, 오른쪽으로 돌수록 줄어듭니다.

import { FOLLOW_CAMERA } from "../config/world.ts";

/** 추적 카메라가 바라보는 방향 */
export interface FollowView {
  yaw: number;
  /** 카메라가 기준점에서 볼 때 수평에서 올라간 각. 클수록 내려다보고, 음수면 기준점보다 낮은 곳에서 올려다봅니다. */
  pitch: number;
}

export interface FollowTuning {
  /** 가장 올려다본 시점. orbitMinPitch보다 작은 쪽이 "올려다보기 구간"입니다. */
  minPitch: number;
  maxPitch: number;
  /** 카메라가 기준점 둘레를 도는 궤도의 아래쪽 끝. 이보다 작은 pitch에서는 카메라를 그 자리에 두고 시선만 올립니다. */
  orbitMinPitch: number;
  /** 카메라가 세계 바닥(y = 0)에서 이보다 낮게 내려가지 않습니다. */
  minHeight: number;
  /** 키로 시점을 좌우로 돌리는 빠르기(rad/s) */
  turnRate: number;
  /** 키로 시점을 위아래로 움직이는 빠르기(rad/s) */
  tiltRate: number;
  /** 드래그 1px당 회전량(라디안) */
  dragSensitivity: number;
}

/** 키로 시점을 돌릴 때의 입력. turn은 오른쪽이 +1, tilt는 위가 +1입니다. */
export interface LookInput {
  turn: number;
  tilt: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 키를 dt초 누른 뒤의 시점. 위를 볼수록 pitch가 줄고, 위아래 한계에서 멈춥니다. */
export function turnView(
  view: FollowView,
  look: LookInput,
  dt: number,
  tuning: FollowTuning = FOLLOW_CAMERA,
): FollowView {
  return {
    yaw: view.yaw - look.turn * tuning.turnRate * dt,
    pitch: clamp(view.pitch - look.tilt * tuning.tiltRate * dt, tuning.minPitch, tuning.maxPitch),
  };
}

/** (dx, dy)px만큼 끈 뒤의 시점. 끄는 쪽을 봅니다: 오른쪽으로 끌면 오른쪽, 아래로 끌면 아래. */
export function dragView(view: FollowView, dx: number, dy: number, tuning: FollowTuning = FOLLOW_CAMERA): FollowView {
  return {
    yaw: view.yaw - dx * tuning.dragSensitivity,
    pitch: clamp(view.pitch + dy * tuning.dragSensitivity, tuning.minPitch, tuning.maxPitch),
  };
}

/**
 * 기준점에서 본 카메라 자리: 뒤로 back, 위로 up(음수면 아래). pivotY는 기준점의 높이(세계 좌표)입니다.
 * 올려다볼수록 카메라가 내려가는데, 세계 바닥에서 minHeight보다 낮아지면 거기서 멈춥니다.
 * 궤도는 orbitMinPitch에서 끝납니다. 그보다 더 올려다보는 구간에서는 카메라가 그 자리에 머뭅니다(시선은 aimRise가 올립니다).
 */
export function followOffset(
  pitch: number,
  distance: number,
  pivotY: number,
  tuning: Pick<FollowTuning, "minHeight" | "orbitMinPitch"> = FOLLOW_CAMERA,
): { back: number; up: number } {
  const orbit = Math.max(pitch, tuning.orbitMinPitch);
  return {
    back: Math.cos(orbit) * distance,
    up: Math.max(Math.sin(orbit) * distance, tuning.minHeight - pivotY),
  };
}

/** 세계 좌표의 점 */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** 시야가 막혀도 카메라가 기준점에 이보다 가까이 붙지는 않습니다(설정 거리 대비 비율). */
export const FOLLOW_MIN_CLEAR = 0.3;

export interface RigTuning extends Pick<FollowTuning, "minHeight" | "orbitMinPitch"> {
  /** 캐릭터 발에서 기준점(카메라가 도는 중심)까지의 높이 */
  lookHeight: number;
  /** 시야가 트였을 때 겨누는 높이(캐릭터 발 기준) */
  aimHeight: number;
}

export interface FollowRig {
  /** 카메라가 도는 기준점(캐릭터 머리 위) */
  pivot: Point3;
  /** 시야가 트였다면 카메라가 설 자리 */
  desired: Point3;
  /** 실제 카메라 자리(pivot과 desired 사이) */
  position: Point3;
  /** 카메라가 겨누는 점 */
  target: Point3;
}

/**
 * 추적 카메라의 자세. center는 카메라가 따라가는 캐릭터의 발 위치입니다.
 * 기준점(pivot)에서 시점 반대쪽으로 물러난 자리가 desired이고, 시야가 막혀 clear(FOLLOW_MIN_CLEAR~1)만큼만 물러날 수 있으면
 * 카메라는 그 사이에 섭니다. 겨누는 점은 기준점보다 위(aimHeight)이고, 당겨질수록 기준점 높이로 내려옵니다.
 * 올려다보기 구간(pitch < orbitMinPitch)에서는 aimRise로 시선을 더 올립니다. CameraRig와 인트로(lib/intro.ts)가 함께 씁니다.
 */
export function followRig(
  center: Point3,
  view: FollowView,
  distance: number,
  clear = 1,
  tuning: RigTuning = FOLLOW_CAMERA,
): FollowRig {
  const pivot = { x: center.x, y: center.y + tuning.lookHeight, z: center.z };
  const offset = followOffset(view.pitch, distance, pivot.y, tuning);
  const desired = {
    x: pivot.x - Math.sin(view.yaw) * offset.back,
    y: pivot.y + offset.up,
    z: pivot.z - Math.cos(view.yaw) * offset.back,
  };
  const position = {
    x: pivot.x + (desired.x - pivot.x) * clear,
    y: pivot.y + (desired.y - pivot.y) * clear,
    z: pivot.z + (desired.z - pivot.z) * clear,
  };
  const openness = clamp((clear - FOLLOW_MIN_CLEAR) / (1 - FOLLOW_MIN_CLEAR), 0, 1);
  const aimHeight = tuning.lookHeight + (tuning.aimHeight - tuning.lookHeight) * openness;
  const reach = Math.hypot(center.x - position.x, center.z - position.z);
  const target = {
    x: center.x,
    y: position.y + aimRise(view.pitch, center.y + aimHeight - position.y, reach, tuning),
    z: center.z,
  };
  return { pivot, desired, position, target };
}

/** 시선이 수직에 닿으면 좌우 방향이 정해지지 않으므로(lookAt의 특이점) 그 전에 멈춥니다. 약 80° */
const MAX_GAZE = 1.4;

/**
 * 올려다보기 구간(pitch < orbitMinPitch)에서 카메라가 겨눌 높이(카메라 기준).
 * rise와 reach는 궤도 구간에서 겨누던 점의 높이 차와 수평 거리입니다. pitch가 orbitMinPitch 아래로 내려간 만큼
 * 시선의 고도각을 더하고, 같은 수평 거리에서 그 각이 되는 높이를 돌려줍니다. 궤도 구간에서는 rise 그대로입니다.
 *
 * 카메라가 바닥에 닿은 뒤에도 더 올려다볼 수 있게 하는 계산입니다. 경계(orbitMinPitch)에서 더하는 각이 0이라
 * 두 구간의 시선이 끊기지 않고 이어집니다.
 */
export function aimRise(
  pitch: number,
  rise: number,
  reach: number,
  tuning: Pick<FollowTuning, "orbitMinPitch"> = FOLLOW_CAMERA,
): number {
  const extra = tuning.orbitMinPitch - pitch;
  if (extra <= 0) return rise;
  return Math.tan(Math.min(Math.atan2(rise, reach) + extra, MAX_GAZE)) * reach;
}

export interface PortraitFov {
  /** 이 화면 비(폭/높이) 이상이면 기본 시야각 */
  from: number;
  /** 이 화면 비 이하이면 max */
  to: number;
  /** 가장 좁은 세로 화면의 세로 시야각(도) */
  max: number;
}

/**
 * 추적 카메라의 세로 시야각(도). 세로 시야각을 고정하면 세로 화면(390×844, 비 0.46)의 가로 시야가 약 20°뿐이라 홀이 답답해 보여서(Phase 16b),
 * 화면 비가 from에서 to로 좁아지는 동안 base에서 max까지 고르게 넓힙니다. 가로 화면은 base 그대로입니다.
 */
export function followFov(aspect: number, base: number, portrait: PortraitFov): number {
  if (!(aspect < portrait.from)) return base;
  const k = Math.min(1, (portrait.from - aspect) / (portrait.from - portrait.to));
  return base + (portrait.max - base) * k;
}
