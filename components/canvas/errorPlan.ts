import { NOISE } from "@/config/noise";
import { SKY } from "@/config/sky";
import { TOWER } from "@/config/tower";
import { skyScreenLayout } from "@/lib/sky";
import { botSource, botSourceNear, errorSchedule, errorVariant, fromSky, skyPath, towerLedges, towerPath, type EmergePath, type ErrorSchedule, type ScreenAnchor } from "@/lib/screenBots";
import { plinthHeightAt, towerPlinth } from "@/lib/tower";
import { TOWER_TIERS, TOWER_TVS } from "@/lib/tvs";
import { SCREEN_POINTS } from "./towerParts";

// 7b 오류 화면과 화면에서 나오는 봇의 고정 계획. 계산은 lib/screenBots(순수 함수, 테스트), 여기서는 탑·하늘의 실제 화면을 넣어 한 번만 만듭니다.
// TowerNoise(탑의 오류 겹), Sky(하늘의 오류 겹), Noise(봇의 나오는 곳과 길)가 같은 값을 읽어 화면 그림과 봇이 어긋나지 않습니다.

const SALT = { tower: 101, sky: 202, towerVariant: 11, skyVariant: 23 };

/** 봇이 나올 수 있는 탑 화면: 모든 단의 보통 TV(계단으로 밀려 나오지 않은 것, 큰 TV가 아닌 것) */
const TOWER_SPAWN = TOWER_TVS.map((tv) => {
  const unit = tv.tower;
  return !!unit && unit.pushed === 0 && unit.size === 1;
});
export const TOWER_ERRORS: ErrorSchedule = errorSchedule(TOWER_SPAWN, NOISE.errors.tower, SALT.tower);
export const TOWER_VARIANT = TOWER_TVS.map((_, i) => errorVariant(i, SALT.towerVariant));

export const SKY_LAYOUT = skyScreenLayout(SKY.screens);
/** 봇이 나올 수 있는 하늘 화면: 탑 가까이에서 탑 쪽을 보는 것 */
const SKY_SPAWN = SKY_LAYOUT.map((screen) => {
  const [x, , z] = screen.position;
  const r = Math.hypot(x, z);
  const h = Math.hypot(screen.normal[0], screen.normal[2]) || 1;
  const facing = -(x * screen.normal[0] + z * screen.normal[2]) / (r * h);
  return r <= NOISE.emerge.sky.maxRadius && facing >= NOISE.emerge.sky.facing;
});
export const SKY_ERRORS: ErrorSchedule = errorSchedule(SKY_SPAWN, NOISE.errors.sky, SALT.sky);
export const SKY_VARIANT = SKY_LAYOUT.map((_, i) => errorVariant(i, SALT.skyVariant));

/** 그림 번호마다 화면 번호(바뀌는 차례)와 그 l. 겹 묶음은 그림마다 InstancedMesh 하나이고 앞에서부터 count만큼 그립니다 */
export function variantGroups(schedule: ErrorSchedule, variants: readonly number[]): Array<{ screens: number[]; at: Float64Array }> {
  return Array.from({ length: NOISE.errors.variants }, (_, v) => {
    const screens = schedule.order.filter((i) => variants[i] === v);
    return { screens, at: Float64Array.from(screens, (i) => schedule.at[i]) };
  });
}

const TOWER_ANCHORS: ScreenAnchor[] = SCREEN_POINTS.map(({ center, normal }) => ({ x: center.x, y: center.y, z: center.z, nx: normal.x, ny: normal.y, nz: normal.z }));
const BASE_RADIUS = TOWER_TIERS[0].outerRadius;
const PLINTH = towerPlinth(TOWER, TOWER_TIERS);
/** 봇이 떨어지며 부딪히는 탑 단의 턱과 받침(lib/screenBots의 towerPath) */
const LEDGES = towerLedges(TOWER_TIERS, PLINTH);

/** 걷는 봇이 딛는 바닥 높이: 탑 밑 받침의 단 위면 그 높이, 밖이면 0 */
export const crowdGround = (x: number, z: number) => plinthHeightAt(PLINTH, Math.hypot(x, z));

const PATHS: Array<EmergePath | null | undefined> = [];

/**
 * 봇 id가 태어날 때 길을 정합니다. 탑 화면은 그때 캐릭터(at, 눈높이쯤)에게 가까운 오류 화면이라 태어날 때마다 다시 구합니다.
 * 나올 화면이 없으면 null
 */
export function planPath(id: number, at: { x: number; y: number; z: number }): EmergePath | null {
  let path: EmergePath | null = null;
  if (fromSky(id)) {
    const s = botSource(id, SKY_ERRORS);
    const screen = SKY_LAYOUT[s];
    if (screen) {
      const [x, y, z] = screen.position;
      const [nx, ny, nz] = screen.normal;
      path = skyPath({ x: x + nx * 0.1, y: y + ny * 0.1, z: z + nz * 0.1, nx, ny, nz }, screen.width, screen.height, id);
    }
  } else {
    const t = botSourceNear(id, TOWER_ERRORS, TOWER_ANCHORS, at);
    if (t >= 0) path = towerPath(TOWER_ANCHORS[t], id, LEDGES);
  }
  PATHS[id] = path;
  return path;
}

/** 봇 id의 길(planPath가 정한 것). 아직 정하지 않았으면 탑 밑동 쪽에서 정합니다 */
export function pathOf(id: number): EmergePath | null {
  const known = PATHS[id];
  return known !== undefined ? known : planPath(id, { x: 0, y: 0, z: BASE_RADIUS });
}
