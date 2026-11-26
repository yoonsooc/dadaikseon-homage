import { HALL } from "@/config/hall";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "@/config/monitors";
import { COLLAPSE } from "@/config/transition";
import { chunkLayout, releaseTimes, type CollapseLevel } from "@/lib/collapse";
import { buildMorph, firstReach } from "@/lib/morph";
import { TOWER_TVS } from "@/lib/tvs";
import { ORIGINAL_LAYOUT } from "./activeWorld";

// 미래 전환 연출이 함께 쓰는 계획(한 번만 만듦): 원작 → 미래 탑의 짝짓기(lib/morph), 탑이 천장을 뚫는 A, 벽·천장 조각(lib/collapse),
// 그리고 물리(CollapsePhysics, Rapier)가 매 프레임 써 넣는 조각·떨어지는 TV의 자세. 그리는 쪽(MorphTower, Collapse)이 읽습니다.

/** 원작 탑 1,003대 → 미래 탑 901칸 + 떨어지는 102대 */
export const MORPH_PLAN = buildMorph(
  ORIGINAL_LAYOUT.units,
  TOWER_TVS.map((tv) => ({
    position: tv.position,
    rotation: tv.rotation,
    scale: tv.scale,
    size: tv.tower?.size ?? 1,
    tier: tv.tower?.tier ?? 0,
    row: tv.tower?.row ?? 0,
    column: tv.tower?.column ?? 0,
  })),
  {
    chassis: { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] },
    screen: {
      width: CRT_DIMENSIONS.screenWidth,
      height: CRT_DIMENSIONS.screenHeight,
      centerX: SCREEN_CENTER[0],
      centerY: SCREEN_CENTER[1],
      centerZ: SCREEN_CENTER[2],
    },
  },
);

/** 자라는 탑의 꼭대기가 천장에 닿는 A. 이때 천창이 깨지고 조각이 무너지기 시작합니다. */
export const BREAK_AT = firstReach(MORPH_PLAN, HALL.ceiling - 0.5);
/** 매끈한 벽·천장이 조각으로 바뀌는 A(첫 금이 가는 때) */
export const SHELL_HANDOVER = BREAK_AT - COLLAPSE.crackLead;

/** 떨어지는 TV(MORPH_PLAN.units 안의 번호) */
export const DROP_UNITS = MORPH_PLAN.units.flatMap((unit, i) => (unit.drop ? [i] : []));

/** 휴대폰(굵은 포인터)은 조각을 줄입니다. */
export const COLLAPSE_LEVEL: CollapseLevel =
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "phone" : "desktop";
export const CHUNKS = chunkLayout(COLLAPSE_LEVEL);

/**
 * 물리가 써 넣는 자세: 몸마다 [x, y, z, qx, qy, qz, qw]. live가 1이면 물리 몸이 있어 그 자세를 쓰고, 0이면 그리는 쪽이 탄도(lib/collapse)로 셉니다.
 * run은 이 값을 쓴 연출의 번호(eraSignals의 eraShift.run)라 지난 연출의 자세를 잘못 읽지 않습니다.
 */
export const shiftPhysics = {
  ready: false,
  run: -1,
  chunk: new Float32Array(CHUNKS.length * 7),
  chunkLive: new Uint8Array(CHUNKS.length),
  drop: new Float32Array(DROP_UNITS.length * 7),
  dropLive: new Uint8Array(DROP_UNITS.length),
};

let releases: { run: number; azimuth: number; times: number[] } | null = null;

/** 이번 연출의 조각마다 떨어지는 A(lib/collapse의 releaseTimes). 연출마다 카메라 방위가 달라 한 번씩 다시 구합니다. */
export function chunkReleases(run: number, azimuth: number): number[] {
  if (!releases || releases.run !== run || releases.azimuth !== azimuth) {
    releases = { run, azimuth, times: releaseTimes(CHUNKS, BREAK_AT, azimuth) };
  }
  return releases.times;
}
