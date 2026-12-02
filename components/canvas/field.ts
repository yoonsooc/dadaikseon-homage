import { NPC } from "@/config/npc";
import { TOWER } from "@/config/tower";
import { CHARACTER, INTERACTION } from "@/config/world";
import type { Collider } from "@/lib/character";
import type { Interactable } from "@/lib/interaction";
import { NPC_ID } from "@/lib/npc";
import { towerColliders, towerSidePoint, towerStandPoint } from "@/lib/tower";
import { ALL_TVS, CHASSIS, FIELD_TVS, TOWER_BIG_COLLIDERS, TOWER_FLIGHTS, TOWER_PLINTH, TOWER_TIERS, type TvUnit } from "@/lib/tvs";

// TV 배치에서 파생되는 값: 충돌체, C 키 대상 지점, 줌인할 때 서는 자리.
// TV는 Y축으로만 돌려 세우므로(충돌 판정의 전제) 화면이 보는 방향은 요 하나로 정해집니다.

/** 화면이 바라보는 방향(바닥 평면의 단위 벡터) */
function heading(tv: TvUnit): { x: number; z: number } {
  return { x: Math.sin(tv.rotation[1]), z: Math.cos(tv.rotation[1]) };
}

/**
 * 필드 TV는 요 회전한 상자, 타워는 단마다 원기둥이고 계단의 디딤돌(밀려 나온 TV)만 상자를 덧댑니다.
 * 캐릭터 충돌과 카메라 가림 판정이 함께 씁니다.
 */
export const WORLD_COLLIDERS: Collider[] = [
  ...FIELD_TVS.map(
    (tv): Collider => ({
      kind: "box",
      x: tv.position[0],
      z: tv.position[2],
      halfX: (CHASSIS.width * tv.scale) / 2,
      halfZ: (CHASSIS.depth * tv.scale) / 2,
      yaw: tv.rotation[1],
      yMin: tv.position[1] - (CHASSIS.height * tv.scale) / 2,
      yMax: tv.position[1] + (CHASSIS.height * tv.scale) / 2,
    }),
  ),
  ...towerColliders(TOWER_TIERS, TOWER.antenna, TOWER_FLIGHTS, TOWER_PLINTH),
  // 앞으로 내민 큰 TV. 디딤돌처럼 턱을 가로막고, 위에서 내려오면 그 위에 설 수 있습니다.
  ...TOWER_BIG_COLLIDERS,
];

/**
 * C 키로 고를 수 있는 지점: 모든 TV의 앞면 중심. 타워의 큰 TV는 덮은 열마다 한 점씩 두어(같은 id),
 * 그 앞의 어느 칸에 서도 옆의 보통 TV가 아니라 그 큰 TV가 골라집니다.
 */
export const WORLD_INTERACTABLES: Interactable[] = ALL_TVS.flatMap((tv) => {
  const front = heading(tv);
  const normal = { normalX: front.x, normalZ: front.z };
  if (tv.tower?.targets) return tv.tower.targets.map(([x, y, z]) => ({ id: tv.id, x, y, z, ...normal }));
  const reach = (CHASSIS.depth * tv.scale) / 2;
  return [{ id: tv.id, x: tv.position[0] + front.x * reach, y: tv.position[1], z: tv.position[2] + front.z * reach, ...normal }];
});

/**
 * 줌인하는 동안 캐릭터를 세워 두는 자리. 필드 TV는 화면 정면의 바닥, 타워 TV는 바닥이나 바로 아래 단의 턱 위에서
 * 화면을 바라봅니다. 계단의 디딤돌이 있는 열은 화면 앞의 턱이 막혀 있어, 같은 턱의 계단 어귀에 섭니다.
 * 앞으로 내민 큰 TV가 턱을 막은 자리(그 TV와 그 위아래·바로 옆의 TV)도 같은 턱에서 그 옆에 섭니다.
 */
export function standPoint(tv: TvUnit): { x: number; y: number; z: number; yaw: number } {
  if (tv.tower) return towerStandPoint(tv.tower, TOWER_TIERS, CHARACTER, TOWER.standOff, TOWER_FLIGHTS, TOWER_BIG_COLLIDERS, TOWER_PLINTH);
  const front = heading(tv);
  const reach = (CHASSIS.depth * tv.scale) / 2 + INTERACTION.standOff;
  return {
    x: tv.position[0] + front.x * reach,
    y: 0,
    z: tv.position[2] + front.z * reach,
    yaw: Math.atan2(-front.x, -front.z),
  };
}

/**
 * TV 옆자리: 사용자가 줌인하며 서는 자리에서 옆으로 offset만큼 비킨 곳. NPC가 워프해 오는 자리입니다.
 * 타워에서는 축을 중심으로 돌려 좁은 턱 위에서도 턱을 벗어나지 않게 하고, 계단의 디딤돌에 걸리면 반대쪽에 섭니다.
 */
export function sidePoint(tv: TvUnit, offset: number): { x: number; y: number; z: number; yaw: number } {
  if (tv.tower) {
    return towerSidePoint(tv.tower, TOWER_TIERS, CHARACTER, TOWER.standOff, offset, TOWER_FLIGHTS, TOWER_BIG_COLLIDERS, TOWER_PLINTH);
  }
  const stand = standPoint(tv);
  // 서 있는 사람 기준 오른쪽은 (-cos yaw, sin yaw)입니다.
  return {
    x: stand.x - Math.cos(stand.yaw) * offset,
    y: stand.y,
    z: stand.z + Math.sin(stand.yaw) * offset,
    yaw: stand.yaw,
  };
}

/**
 * NPC의 지금 자리(C 키 대상). 워프할 때 Npc가 고쳐 쓰고, Player의 대상 판정이 읽습니다.
 * 높이는 눈높이로 두어, 같은 바닥에 서 있을 때만 고르게 합니다(타워 턱 위의 NPC를 바닥에서 고르지 않음).
 * 범위 안이면 더 가까운 TV보다 먼저 골라집니다(priority).
 */
export const npcSpot: Interactable & { y: number } = {
  id: NPC_ID,
  x: NPC.home.x,
  y: NPC.home.y + INTERACTION.eyeHeight,
  z: NPC.home.z,
  normalX: 0,
  normalZ: 1,
  anySide: true,
  // 말 걸기 범위 안이면 곁의 TV보다 먼저(lib/interaction의 pickInteractable). 안내 줄·이름표·터치 버튼이 같은 nearbyId를 따름
  priority: true,
};

/**
 * 줌인으로 캐릭터가 멀리 옮겨 간 일(TV 클릭 워프 등). Player가 seq를 올리고 그 TV를 적으며, Npc가 seq가 바뀐 것을 보고 GUIDE를
 * 그 TV 옆자리로 옮깁니다(NPC.follow).
 */
export const playerWarp = { seq: 0, tvId: null as string | null };

/** C 키로 고를 수 있는 것 전부: 모든 TV와 NPC. npcSpot은 같은 객체라 자리가 바뀌면 그대로 반영됩니다. */
export const WORLD_TARGETS: Interactable[] = [...WORLD_INTERACTABLES, npcSpot];
