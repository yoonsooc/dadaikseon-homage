import { CHARACTER, WORLD } from "@/config/world";
import type { Collider, WalkArea } from "@/lib/character";
import type { WorldMode } from "@/lib/eraTower";
import { hallWalkArea, rampEndCollider } from "@/lib/hall";
import type { Interactable } from "@/lib/interaction";
import { buildOriginalTower, originalTowerColliders } from "@/lib/originalTower";
import { scaffoldSolids } from "@/lib/restoration";
import { collidersNear } from "@/lib/escape";
import { useGridStore } from "@/lib/store";
import { collapsedColliders } from "@/lib/tower";
import { FIELD_TVS, TOWER_PLINTH } from "@/lib/tvs";
import { escapeSignals, fallenColliders } from "./escapeSignals";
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
  nearby.key = "";
}

/**
 * 탈출로 탑이 무너진 뒤의 바탕 충돌체: 필드 TV(WORLD_COLLIDERS의 앞쪽)와 받침의 단. 탑의 원기둥·디딤돌 대신 무너진 더미가 들어가고,
 * 받침은 남습니다(Phase 17a: 전에는 받침도 함께 빠져 무너진 뒤 받침 속을 걸었음).
 */
const DOWN_COLLIDERS = collapsedColliders(WORLD_COLLIDERS.slice(0, FIELD_TVS.length), TOWER_PLINTH);
/** 쓰러진 TV를 고르는 반지름(m): 걷기와 추적 카메라(약 6.6m 뒤)의 가림이 쓰는 거리 */
const NEAR_RADIUS = 10;
/** 탑이 무너진 뒤의 C 대상: 필드 TV와 NPC(탑 TV는 더미 속) */
const TARGETS_DOWN = WORLD_TARGETS.filter((target) => !target.id.startsWith("tw-"));
const nearby = { key: "", x: 0, z: 0 };

/**
 * 미래 세계의 충돌체에 쓰러진 것(13b의 넘친 TV, 탈출의 무너진 TV·판)을 붙입니다. 목록이 바뀌었거나(version) 캐릭터가 지난번 자리에서 2m 넘게
 * 움직였을 때만 캐릭터 둘레 NEAR_RADIUS 안의 것을 다시 고릅니다(Player가 매 프레임 이동 전에 부름).
 */
export function refreshFallen(x: number, z: number): void {
  if (activeWorld.mode !== "future") return;
  const key = `${fallenColliders.version}:${escapeSignals.towerDown ? 1 : 0}`;
  if (key === nearby.key && Math.hypot(x - nearby.x, z - nearby.z) < 2) return;
  nearby.key = key;
  nearby.x = x;
  nearby.z = z;
  const base = escapeSignals.towerDown ? DOWN_COLLIDERS : WORLD_COLLIDERS;
  const extra = [...fallenColliders.overflow, ...fallenColliders.rubble];
  activeWorld.colliders = extra.length === 0 ? base : [...base, ...collidersNear(extra, x, z, NEAR_RADIUS)];
  activeWorld.targets = escapeSignals.towerDown ? TARGETS_DOWN : WORLD_TARGETS;
}
