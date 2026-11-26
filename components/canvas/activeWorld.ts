import { CHARACTER, WORLD } from "@/config/world";
import type { Collider, WalkArea } from "@/lib/character";
import type { WorldMode } from "@/lib/eraTower";
import { hallWalkArea, rampEndCollider } from "@/lib/hall";
import type { Interactable } from "@/lib/interaction";
import { buildOriginalTower, originalTowerColliders } from "@/lib/originalTower";
import { scaffoldSolids } from "@/lib/restoration";
import { useGridStore } from "@/lib/store";
import { WORLD_COLLIDERS, WORLD_TARGETS } from "./field";

// 지금 시기의 세계(원작 홀 또는 미래)에 따라 바뀌는 판정 재료. 매 프레임 읽는 값이라 React 상태가 아니라 모듈 객체로 둡니다.
// EraWorld가 시기에 맞춰 바꾸고, Player(이동·충돌·C 대상)와 CameraRig(시야 가림)가 읽습니다.

/** 원작 탑의 배치(1,003대). 그리기(OriginalTower)와 충돌이 같은 값을 씁니다. */
export const ORIGINAL_LAYOUT = buildOriginalTower();

const HALL_WORLD = {
  colliders: [...originalTowerColliders(ORIGINAL_LAYOUT), rampEndCollider()] as readonly Collider[],
  // 복원 중(5a~5d)에는 비계 발판도 설 수 있는 면입니다(lib/restoration의 scaffoldSolids, 진행률을 그때그때 읽음).
  area: hallWalkArea(CHARACTER, true, WORLD.radius, (x, z, r) => scaffoldSolids(x, z, r, useGridStore.getState().era.progress)) as WalkArea | number,
  // 원작 탑의 TV는 이번 단계에서 줌인하지 않습니다(필드 TV·미래 탑·NPC는 숨겨져 있음).
  targets: [] as readonly Interactable[],
  withWall: true,
  withRamp: true,
};

// 미래 세계: 홀 벽·천장과 나선 경사로가 모두 사라진 열린 바닥입니다(경사로를 남기지 않음, Phase 13a 뒤 사용자 결정).
// 걷는 경계는 반지름 44m입니다.
const FUTURE_WORLD = {
  colliders: WORLD_COLLIDERS as readonly Collider[],
  area: WORLD.radius as WalkArea | number,
  targets: WORLD_TARGETS as readonly Interactable[],
  withWall: false,
  withRamp: false,
};

export const activeWorld: { mode: WorldMode } & typeof HALL_WORLD = { mode: "hall", ...HALL_WORLD };

export function enterWorld(mode: WorldMode): void {
  Object.assign(activeWorld, { mode }, mode === "hall" ? HALL_WORLD : FUTURE_WORLD);
}
