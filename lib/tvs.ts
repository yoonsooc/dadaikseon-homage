// 세계에 있는 모든 TV의 목록. 필드 TV(config/monitors.ts)와 타워 TV(config/tower.ts에서 생성)를 한 모양으로 다룹니다.
// HUD처럼 three.js 없이 그려지는 UI도 불러오므로 three에 기대지 않습니다.
import { CHASSIS_SIZE, CRT_DIMENSIONS, INITIAL_MONITORS, SCREEN_CENTER, type MonitorConfig } from "@/config/monitors";
import { TOWER } from "@/config/tower";
import type { TrendVideo } from "@/config/trends";
import { INTERACTION } from "@/config/world";
import type { ScreenState } from "./screens";
import {
  assignScreens,
  bigColliders,
  bigTvFrame,
  buildTower,
  towerPlinth,
  nearestRow,
  pickEntrance,
  tierCoreRadius,
  type TowerTv,
} from "./tower";

export interface TvUnit {
  /** 필드 TV는 설정의 id(`mon-…`), 타워 TV는 `tw-<단>-<줄>-<열>` */
  id: string;
  kind: "field" | "tower";
  /** 섀시 중심 */
  position: [number, number, number];
  /** 라디안 [X, Y, Z]. 충돌 판정이 세로 기둥을 전제하므로 Y만 씁니다. */
  rotation: [number, number, number];
  scale: number;
  focusDistance: number;
  /** HUD 표시용 */
  codeName: string;
  label: string;
  accentColor: string;
  /** 필드 TV의 원래 설정 */
  monitor?: MonitorConfig;
  /** 타워 TV의 단·줄·열 */
  tower?: TowerTv;
}

export const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };

/** 화면 개구부의 치수와 섀시 중심에서 본 높이. 큰 TV의 치수를 정하는 데 씁니다. */
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };

const tower = buildTower(TOWER, CHASSIS, SCREEN);
export const TOWER_TIERS = tower.tiers;
/** 단마다 TV 뒤를 막는 속 기둥의 반지름(큰 TV가 들어간 단은 그 화면 면 뒤로 물립니다) */
export const TOWER_CORES = tower.tiers.map((tier) => tierCoreRadius(tier, tower.tvs, CHASSIS, CRT_DIMENSIONS.bezelDepth));

/** 앞으로 내민 큰 TV의 상자 충돌체(캐릭터 충돌, 카메라 가림, NPC가 서는 자리 판정에 씁니다) */
export const TOWER_BIG_COLLIDERS = bigColliders(tower.tvs, tower.tiers, CHASSIS);

/** 큰 TV(size×size칸)의 치수. 섀시 모양을 만들 때 씁니다. */
export function towerBigFrame(size: number) {
  return bigTvFrame(size, CHASSIS, SCREEN);
}
/** 타워를 점프로 오르는 나선 계단. 디딤돌로 쓰는 TV는 TOWER_TVS에서 이미 밀려 나온 자리에 있습니다. */
export const TOWER_FLIGHTS = tower.flights;
/** 탑 밑의 둥근 계단식 받침(Phase 16a). 아래에서 위로, 단마다 원기둥 하나 */
export const TOWER_PLINTH = towerPlinth(TOWER, tower.tiers);

const TOWER_ACCENT = "#f4f4f5";

export const FIELD_TVS: TvUnit[] = INITIAL_MONITORS.map((monitor) => ({ ...monitor, kind: "field", monitor }));

export const TOWER_TVS: TvUnit[] = tower.tvs.map((tv) => ({
  id: tv.id,
  kind: "tower",
  position: tv.position,
  rotation: tv.rotation,
  scale: tv.scale,
  focusDistance: tv.focusDistance,
  codeName: `TWR_T${tv.tier + 1} // R${tv.row + 1}-${String(tv.column + 1).padStart(2, "0")}${tv.size > 1 ? ` ×${tv.size}` : ""}`,
  label: "TV TOWER",
  accentColor: TOWER_ACCENT,
  tower: tv,
}));

export const ALL_TVS: TvUnit[] = [...FIELD_TVS, ...TOWER_TVS];

const BY_ID = new Map(ALL_TVS.map((tv) => [tv.id, tv]));

export function findTv(id: string | null | undefined): TvUnit | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/**
 * 빠른 메뉴가 타워로 가는 입구로 쓰는 TV: 맨 아래 단에서 눈높이에 가장 가까운 줄(바닥에 서서 C 키로 고르는 줄)의,
 * 시작 지점 정면(0번 열)에 가장 가까운 켜진 화면. 정면 TV가 꺼졌거나 고장 났으면 옆으로 한 칸씩 넓혀 찾습니다
 * (고르는 규칙은 lib/tower.ts의 pickEntrance).
 */
export function towerEntrance(screens: Record<string, ScreenState>): TvUnit | undefined {
  const eyeRow = nearestRow(TOWER_TIERS[0], CHASSIS, TOWER_TIERS[0].yMin + INTERACTION.eyeHeight); // 받침(Phase 16a) 위에 선 눈높이
  const row = TOWER_TVS.flatMap((tv) =>
    tv.tower?.tier === 0 && tv.tower.row === eyeRow ? [{ id: tv.id, column: tv.tower.column }] : [],
  );
  return findTv(pickEntrance(row, screens, TOWER_TIERS[0].columns)?.id);
}

/**
 * 필드 TV의 기본 화면: 설정(config/monitors.ts의 screen)이 gradient면 그 gradient, 영상이면 YouTube 썸네일입니다.
 * 설정한 gradient가 content/gradients에 없으면 첫 gradient로 대신합니다(gradient가 하나도 없으면 꺼짐).
 */
function fieldDefault(monitor: MonitorConfig, gradientIds: readonly string[]): ScreenState {
  if (monitor.screen === "youtube") return { kind: "youtube", videoId: monitor.defaultVideoId };
  const gradientId = monitor.gradientId && gradientIds.includes(monitor.gradientId) ? monitor.gradientId : gradientIds[0];
  return gradientId ? { kind: "gradient", gradientId } : { kind: "off" };
}

/** 모든 TV의 처음 화면과, 처음에 꺼져 있던 TV를 켰을 때의 화면 */
export function initialScreens(
  gradientIds: readonly string[],
  trends: readonly TrendVideo[],
): { defaults: Record<string, ScreenState>; wake: Record<string, ScreenState> } {
  const { initial, wake } = assignScreens(
    TOWER_TVS.map((tv) => tv.id),
    gradientIds,
    trends.map((trend) => trend.videoId),
    TOWER,
    {
      sizes: Object.fromEntries(tower.tvs.flatMap((tv) => (tv.size > 1 ? [[tv.id, tv.size]] : []))),
      brokenDouble: TOWER.big.brokenDouble,
      trendShare: TOWER.big.trendShare,
    },
  );
  for (const monitor of INITIAL_MONITORS) initial[monitor.id] = fieldDefault(monitor, gradientIds);
  return { defaults: initial, wake };
}

/**
 * HUD에 적는 화면 상태 한 줄. youtubeShown이 false면(캡처 모드, 미래 세계가 아님, 효과 구간) YouTube 화면은 실제로 우리 그림으로
 * 바뀌어 보이므로 영상 제목을 적지 않고 "Gradient"로 적습니다(제3자 영상 제목이 캡처에 남지 않게).
 */
export function describeScreen(screen: ScreenState | undefined, trends: readonly TrendVideo[], youtubeShown = true): string {
  switch (screen?.kind) {
    case "gradient":
      return `Gradient · ${screen.gradientId}`;
    case "youtube":
      if (!youtubeShown) return "Gradient";
      return `YouTube · ${trends.find((trend) => trend.videoId === screen.videoId)?.title ?? screen.videoId}`;
    case "static":
      return "Static · no signal";
    case "broken":
      return "Broken · 고장 난 화면";
    case "off":
      return "Off";
    default:
      return "";
  }
}
