import { RESTORE_PHYSICS } from "@/config/restoration";
import type { Quat, Vec3 } from "@/lib/quat";
import { blendPose, poseFromCenter, removedPose, repairPlan, restoreKeys, scaffoldParts, rampTies, type Pose, type RemovedUnit } from "@/lib/restoration";
import { ORIGINAL_LAYOUT } from "./activeWorld";

// 복원(5a~5d)이 함께 쓰는 계획(한 번만 만듦): 비계 부품, 경사로 난간의 가로 파이프, TV마다의 LCD 교체·점검 시각, 5c에 떼어 낼 TV.
// 그리고 물리(RestorePhysics, Rapier)가 매 프레임 써 넣는 떼어 낸 TV의 자세와, 물리가 끝난 뒤 이어 쓸 쉬는 자세·섞기.
// 그리는 쪽(Restoration, OriginalTower)이 읽습니다. 순수 계산은 lib/restoration.ts에 있습니다.

export const SCAFFOLD_PARTS = scaffoldParts();
export const RAMP_TIE_LIST = rampTies();
export const RESTORE_KEYS = restoreKeys(ORIGINAL_LAYOUT);

/** 휴대폰(굵은 포인터)은 떼어 낼 TV를 줄입니다(팰릿마다 한 단). */
const LEVEL = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "phone" : "desktop";
export const REMOVED: RemovedUnit[] = repairPlan(ORIGINAL_LAYOUT, LEVEL);
/** 원작 탑의 TV 번호 → REMOVED 안의 번호 */
export const REMOVED_SLOT = new Map(REMOVED.map((item, k) => [item.unit, k]));

/**
 * 떼어 낸 TV의 물리 상태. 몸마다 [x, y, z, qx, qy, qz, qw](몸 가운데).
 * - live 1: 물리 몸이 있어 그 자세를 씀.
 * - rested 1: 물리로 떨어져 쉬는 자세(rest, 원점 자세)를 적어 두었음. 계산식 자세(removedPose)가 쌓인 자리 대신 이것을 씀
 *   (다시 달기·되감기가 그 자리에서 이어짐). 5c의 내려놓는 순간 앞으로 되감으면 지움.
 * - 몸을 지운 순간의 자세(from)와 시각(since)에서 계산식 자세로 blendSeconds 동안 섞음(시나리오 6절의 보간).
 */
export const restorePhysics = {
  ready: false,
  /** 이번 프레임에 물리가 도는지(5c, 앞으로 가거나 멈춤, 동작 줄이기 아님) */
  running: false,
  body: new Float32Array(REMOVED.length * 7),
  live: new Uint8Array(REMOVED.length),
  rest: REMOVED.map((item) => item.rest as Pose),
  rested: new Uint8Array(REMOVED.length),
  from: REMOVED.map((item) => item.rest as Pose),
  since: new Float64Array(REMOVED.length).fill(-Infinity),
  /** 몸을 만든 수(검증용) */
  spawned: 0,
};

/** 쉬는 자세 기록을 지움(내려놓는 순간 앞으로 되감음) */
export function forgetRest(k: number): void {
  restorePhysics.rested[k] = 0;
  restorePhysics.rest[k] = REMOVED[k].rest;
}

/** 물리 몸을 지운 순간: 그 자세를 섞기의 출발점으로 적음 */
export function startBlend(k: number, pose: Pose, now: number): void {
  restorePhysics.from[k] = pose;
  restorePhysics.since[k] = now;
}

/** 지금 그릴 떼어 낸 TV의 자세(원점 자세). 물리 몸이 있으면 그 자세, 없으면 계산식 자세에 섞기를 더함 */
export function removedDisplay(k: number, repair: number, now: number): { inSlot: boolean; pose: Pose } {
  const item = REMOVED[k];
  const state = restorePhysics;
  if (state.live[k]) {
    const b = state.body;
    const center: Vec3 = [b[k * 7], b[k * 7 + 1], b[k * 7 + 2]];
    const quat: Quat = [b[k * 7 + 3], b[k * 7 + 4], b[k * 7 + 5], b[k * 7 + 6]];
    return { inSlot: false, pose: poseFromCenter(center, quat, item.dims) };
  }
  const pure = removedPose(item, repair, state.rested[k] ? state.rest[k] : item.rest);
  const t = (now - state.since[k]) / 1000 / RESTORE_PHYSICS.blendSeconds;
  if (t >= 0 && t < 1) {
    const s = t * t * (3 - 2 * t);
    return { inSlot: false, pose: blendPose(state.from[k], pure.pose, s) };
  }
  return { inSlot: pure.phase === "slot", pose: pure.pose };
}
