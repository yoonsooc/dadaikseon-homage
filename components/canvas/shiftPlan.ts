import { HALL } from "@/config/hall";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "@/config/monitors";
import { COLLAPSE, SHIFT } from "@/config/transition";
import { chunkLayout, crackLayout, debrisLayout, releaseTimes, shardLayout, skirtLayout, type CollapseLevel } from "@/lib/collapse";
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
const sec = (s: number) => s / SHIFT.forwardSeconds;
/**
 * 매끈한 벽·천장·조명이 조각으로 바뀌는 A: 금이 천창에서 달리기 시작하는 때(충돌 crack.lead초 전)와 첫 천장 고리가 덜컹이기 시작하는 때 가운데
 * 이른 쪽. 조명은 그 전(1.8초)에 이미 꺼져 있어 넘김에 사라지는 것이 보이지 않습니다. 천창 유리는 충돌(BREAK_AT)까지 매끈한 판으로 남습니다.
 */
export const SHELL_HANDOVER = Math.min(BREAK_AT - sec(COLLAPSE.crack.lead), BREAK_AT + sec(COLLAPSE.rings.delays[0]) - COLLAPSE.crackLead) - 0.002;

/** 떨어지는 TV(MORPH_PLAN.units 안의 번호) */
export const DROP_UNITS = MORPH_PLAN.units.flatMap((unit, i) => (unit.drop ? [i] : []));

/** 휴대폰(굵은 포인터)은 조각을 줄입니다. */
export const COLLAPSE_LEVEL: CollapseLevel =
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "phone" : "desktop";
export const CHUNKS = chunkLayout(COLLAPSE_LEVEL);
/** 조각 경계의 금, 천창 유리 파편, 잔파편, 먼지 치마(모두 A의 함수, 물리 없음) */
export const CRACKS = crackLayout(CHUNKS, COLLAPSE_LEVEL);
export const SHARDS = shardLayout(COLLAPSE_LEVEL);
export const DEBRIS = debrisLayout(CHUNKS, COLLAPSE_LEVEL);
export const SKIRT = skirtLayout();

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
