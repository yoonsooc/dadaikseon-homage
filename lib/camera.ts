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
  slide?: (pivot: Point3, desired: Point3) => Point3,
): FollowRig {
  const pivot = { x: center.x, y: center.y + tuning.lookHeight, z: center.z };
  const offset = followOffset(view.pitch, distance, pivot.y, tuning);
  const straight = {
    x: pivot.x - Math.sin(view.yaw) * offset.back,
    y: pivot.y + offset.up,
    z: pivot.z - Math.cos(view.yaw) * offset.back,
  };
  // 원작 홀에서는 벽 바깥으로 나갈 자리를 벽을 따라 안쪽으로 비껴 세웁니다(slideInside). 그 밖에서는 그대로입니다.
  const desired = slide ? slide(pivot, straight) : straight;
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
 * 추적 카메라의 세로 시야각(도). 세로 시야각을 고정하면 세로 화면(390×844, 비 0.46)의 가로 시야가 약 20°뿐이라 홀이 답답해 보여서,
 * 화면 비가 from에서 to로 좁아지는 동안 base에서 max까지 고르게 넓힙니다. 가로 화면은 base 그대로입니다.
 */
export function followFov(aspect: number, base: number, portrait: PortraitFov): number {
  if (!(aspect < portrait.from)) return base;
  const k = Math.min(1, (portrait.from - aspect) / (portrait.from - portrait.to));
  return base + (portrait.max - base) * k;
}

/** 막힘 비율을 따라가는 상태. value가 카메라에 쓰는 비율, held는 붙잡아 둔 목표, hold는 남은 붙잡기 시간(s)입니다. */
export interface ClearState {
  value: number;
  held: number;
  hold: number;
}

export interface ClearTuning {
  /** 더 막혔을 때 당기는 빠르기(1/s, 지수 감쇠) */
  inRate: number;
  /** 풀렸을 때 물러나는 빠르기(1/s) */
  outRate: number;
  /** 마지막으로 더 막힌 뒤 물러나지 않고 기다리는 시간(s) */
  hold: number;
}

/**
 * 한 프레임 뒤의 막힘 비율. open은 이 프레임에 잰 트인 비율(FOLLOW_MIN_CLEAR~1)입니다.
 * 더 막히면 목표를 바로 낮추고 빠르게(inRate) 당기며, 풀려도 hold초 동안 더 막히지 않아야 목표를 올려 천천히(outRate) 물러납니다.
 * 전에는 막히면 그 프레임에 바로 붙고 풀리면 천천히 돌아가, 16칸으로 잰 막힘이 칸마다 들락날락하면 시점이 흔들리며 몇 단계로 당겨졌습니다.
 */
export function stepClear(state: ClearState, open: number, dt: number, tuning: ClearTuning): ClearState {
  let held = state.held;
  let hold = state.hold - dt;
  if (open <= held) {
    held = open;
    hold = tuning.hold;
  } else if (hold <= 0) {
    held = open;
  }
  const rate = held < state.value ? tuning.inRate : tuning.outRate;
  const value = held + (state.value - held) * Math.exp(-rate * Math.max(0, dt));
  return { value, held, hold: Math.max(0, hold) };
}

/**
 * 원통 벽(가운데가 원점, 반지름 radius) 안에서 카메라 자리 고르기. desired가 벽 밖이면 기준점(pivot)과의 수평 거리를 지킨 채
 * 벽을 따라 안쪽으로 비껴 선 자리(반지름 radius의 원 위, 원래 자리에 가까운 쪽)를 돌려줍니다. 높이는 그대로입니다.
 * 비껴 서는 각(기준점 둘레)은 maxSwing까지이고, 더 비껴야 하면 그 각만큼만 돌리고 나머지는 막힘 비율(당기기)에 맡깁니다.
 *
 * 원래 자리가 기준점에서 바깥(벽) 쪽 바로 뒤에 가까우면(벽을 등지고 탑을 볼 때) 비낄 쪽이 정해지지 않습니다. 옆 성분의 부호로만
 * 고르면 시점·자리가 조금만 흔들려도 왼쪽 끝 ↔ 오른쪽 끝으로 한 프레임에 건너뛰었습니다(탑이 화면 오른쪽 ↔ 왼쪽으로 튐).
 * 그래서 옆 성분이 blend(바깥 방향과 이루는 각의 sin) 안이면, 원래 방향 그대로 벽 안쪽까지 당긴 자리와 비껴 선 자리를
 * 옆 성분에 따라 부드럽게 섞습니다. 옆 성분이 0이면 당긴 자리 하나라서 어느 쪽에서 다가와도 이어집니다.
 */
export function slideInside(pivot: Point3, desired: Point3, radius: number, maxSwing: number, blend = 0): Point3 {
  if (Math.hypot(desired.x, desired.z) <= radius) return desired;
  const d = Math.hypot(pivot.x, pivot.z);
  const bx = desired.x - pivot.x;
  const bz = desired.z - pivot.z;
  const back = Math.hypot(bx, bz);
  if (d < 1e-6 || back < 1e-6) return desired;
  // 두 원(|q| = radius, |q − pivot| = back)의 만나는 점: pivot 방향 성분 along, 옆 성분 ±side
  const along = (radius * radius - back * back + d * d) / (2 * d);
  const side2 = radius * radius - along * along;
  if (side2 < 0) return desired;
  const ux = pivot.x / d;
  const uz = pivot.z / d;
  // 원래 자리가 pivot 방향의 어느 옆에 있는지(오른손 옆 (−uz, ux) 기준)로 가까운 쪽을 고릅니다.
  const sign = bx * -uz + bz * ux >= 0 ? 1 : -1;
  const side = Math.sqrt(side2) * sign;
  const qx = along * ux - side * uz;
  const qz = along * uz + side * ux;
  // 원래 방향에서 비낀 각. 상한을 넘으면 그 각만큼만 돌립니다.
  const from = Math.atan2(bx, bz);
  let swing = wrapAngle(Math.atan2(qx - pivot.x, qz - pivot.z) - from);
  if (Math.abs(swing) > maxSwing) swing = Math.sign(swing) * maxSwing;
  const yaw = from + swing;
  const slid = { x: pivot.x + Math.sin(yaw) * back, y: desired.y, z: pivot.z + Math.cos(yaw) * back };
  if (blend <= 0 || d >= radius) return slid;
  // 옆 성분(바깥 방향과 이루는 각의 sin)이 blend 이상이면 비껴 선 자리 그대로
  const lateral = Math.abs(bx * -uz + bz * ux) / back;
  if (lateral >= blend) return slid;
  // 원래 방향 그대로 벽(반지름 radius) 안쪽까지 당긴 자리: |pivot + t·b̂| = radius의 양의 해
  const dx = bx / back;
  const dz = bz / back;
  const along2 = pivot.x * dx + pivot.z * dz;
  const reach = Math.min(back, -along2 + Math.sqrt(along2 * along2 + radius * radius - d * d));
  const pulled = { x: pivot.x + dx * reach, z: pivot.z + dz * reach };
  const u = lateral / blend;
  const w = u * u * (3 - 2 * u);
  return { x: pulled.x + (slid.x - pulled.x) * w, y: desired.y, z: pulled.z + (slid.z - pulled.z) * w };
}

/** 각을 (−π, π]로 */
export function wrapAngle(angle: number): number {
  const wrapped = (angle + Math.PI) % (Math.PI * 2);
  return (wrapped <= 0 ? wrapped + Math.PI * 2 : wrapped) - Math.PI;
}

export interface TravelTuning {
  rate: number;
  maxRate: number;
  minSpeed: number;
  maxSpeed: number;
  maxAngle: number;
  resume: number;
}

/**
 * 앞으로 걷는 동안 시점(yaw)을 캐릭터가 실제로 가는 방향(vx, vz, m/s)으로 천천히 돌린 값.
 * 경사로가 휘어도 시점이 고정되면 캐릭터가 벽에 미끄러지며 카메라가 벽·윗바퀴 쪽으로 돌아가므로, 가는 방향을 따라 카메라를 뒤에 둡니다.
 * 남은 각에 rate를 곱해 줄이되 maxRate(rad/s)를 넘지 않습니다. 앞으로만 걸을 때(forward > 0, 옆 성분이 작음),
 * 가는 방향이 시점에서 maxAngle 안일 때, 빠르기가 minSpeed~maxSpeed일 때만 돌리고, 시점을 손으로 돌린 지 resume초가 안 되었으면
 * (드래그 중이면 sinceTurn = 0) 그대로 둡니다.
 */
export function followTravelYaw(
  yaw: number,
  vx: number,
  vz: number,
  move: { forward: number; right: number },
  sinceTurn: number,
  dt: number,
  tuning: TravelTuning,
): number {
  if (dt <= 0 || sinceTurn < tuning.resume) return yaw;
  if (move.forward <= 0.5 || Math.abs(move.right) > 0.25 * move.forward) return yaw;
  const speed = Math.hypot(vx, vz);
  if (speed < tuning.minSpeed || speed > tuning.maxSpeed) return yaw;
  const diff = wrapAngle(Math.atan2(vx, vz) - yaw);
  if (Math.abs(diff) > tuning.maxAngle) return yaw;
  const step = diff * (1 - Math.exp(-tuning.rate * dt));
  const cap = tuning.maxRate * dt;
  return yaw + Math.max(-cap, Math.min(cap, step));
}
