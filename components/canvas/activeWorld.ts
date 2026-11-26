import { CHARACTER, WORLD } from "@/config/world";
import type { Collider, WalkArea } from "@/lib/character";
import type { WorldMode } from "@/lib/eraTower";
import { hallWalkArea, rampEndCollider } from "@/lib/hall";
import type { Interactable } from "@/lib/interaction";
import { buildOriginalTower, originalTowerColliders } from "@/lib/originalTower";
import { WORLD_COLLIDERS, WORLD_TARGETS } from "./field";

// 지금 시기의 세계(원작 홀 또는 미래)에 따라 바뀌는 판정 재료. 매 프레임 읽는 값이라 React 상태가 아니라 모듈 객체로 둡니다.
// EraWorld가 시기에 맞춰 바꾸고, Player(이동·충돌·C 대상)와 CameraRig(시야 가림)가 읽습니다.

/** 원작 탑의 배치(1,003대). 그리기(OriginalTower)와 충돌이 같은 값을 씁니다. */
export const ORIGINAL_LAYOUT = buildOriginalTower();

const HALL_WORLD = {
  colliders: [...originalTowerColliders(ORIGINAL_LAYOUT), rampEndCollider()] as readonly Collider[],
  area: hallWalkArea(CHARACTER, true, WORLD.radius) as WalkArea | number,
  // 원작 탑의 TV는 이번 단계에서 줌인하지 않습니다(필드 TV·미래 탑·NPC는 숨겨져 있음).
  targets: [] as readonly Interactable[],
  withWall: true,
  withRamp: true,
};

// 미래 세계: 홀 벽·천장은 무너졌고 나선 경사로만 남습니다(시나리오 0절). 경사로는 그대로 걸을 수 있고(바깥 끝은 열려 있어 떨어질 수 있음),
// 끝의 막이 벽과 카메라 가림도 그대로입니다. 걷는 경계는 반지름 44m입니다.
const FUTURE_WORLD = {
  colliders: [...WORLD_COLLIDERS, rampEndCollider()] as readonly Collider[],
  area: hallWalkArea(CHARACTER, false, WORLD.radius) as WalkArea | number,
  targets: WORLD_TARGETS as readonly Interactable[],
  withWall: false,
  withRamp: true,
};

export const activeWorld: { mode: WorldMode } & typeof HALL_WORLD = { mode: "hall", ...HALL_WORLD };

export function enterWorld(mode: WorldMode): void {
  Object.assign(activeWorld, { mode }, mode === "hall" ? HALL_WORLD : FUTURE_WORLD);
}
