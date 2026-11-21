import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { POST_DRAWER_DOCK_MIN_WIDTH, POST_DRAWER_WIDTH } from "@/config/layout";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "@/config/monitors";
import { FOLLOW_CAMERA } from "@/config/world";
import { FIELD_TVS, type TvUnit } from "@/lib/tvs";

/** 카메라 자세: 위치와 방향 */
export interface CameraPose {
  position: Vector3;
  quaternion: Quaternion;
}

/** 섀시 바깥 치수의 절반(모니터 로컬 좌표, scale = 1 기준) */
const CHASSIS_HALF_EXTENTS = new Vector3(...CHASSIS_SIZE).multiplyScalar(0.5);

/** 카메라 자세 계산에 필요한 TV의 배치 정보. 필드 TV와 타워 TV가 같은 모양입니다. */
export type TvPlacement = Pick<TvUnit, "id" | "position" | "rotation" | "scale" | "focusDistance">;

function monitorQuaternion(monitor: TvPlacement): Quaternion {
  return new Quaternion().setFromEuler(new Euler(...monitor.rotation));
}

/** 추적 카메라 거리가 전제하는 가로세로비. 이보다 넓은 화면에서는 설정 거리 그대로 씁니다. */
const FOLLOW_REFERENCE_ASPECT = 1.2;
/** 세로 화면에서 물러나는 한도. 더 물러나면 캐릭터가 너무 작아집니다. */
const FOLLOW_MAX_PULLBACK = 1.5;

/**
 * 좁은 화면에서 추적 카메라가 설정 거리보다 몇 배 물러나야 하는지.
 * 세로 시야각은 고정이라 화면이 좁아지면 가로로 보이는 범위가 줄어듭니다. 그만큼 거리를 늘려 보정합니다.
 */
export function followPullback(size: { width: number; height: number }): number {
  return MathUtils.clamp(FOLLOW_REFERENCE_ASPECT / (size.width / size.height), 1, FOLLOW_MAX_PULLBACK);
}

/** 초점 자세를 정할 때 필요한 화면 조건(CSS 픽셀) */
export interface FocusView {
  width: number;
  height: number;
  /** 장면 오른쪽에 나란히 놓인 글 패널의 폭. 패널이 없거나 장면을 덮는 좁은 화면에서는 0입니다. */
  panelWidth: number;
}

export function focusView(size: { width: number; height: number }, postOpen: boolean): FocusView {
  const docked = postOpen && size.width >= POST_DRAWER_DOCK_MIN_WIDTH;
  return { width: size.width, height: size.height, panelWidth: docked ? POST_DRAWER_WIDTH : 0 };
}

const TAN_HALF_FOV = Math.tan(MathUtils.degToRad(FOLLOW_CAMERA.fov) / 2);
/** 모니터 앞면 둘레에 남기는 여백 비율 */
const FOCUS_MARGIN = 1.12;

/** 폭 width, 높이 height인 면이 패널을 뺀 영역에 다 들어오는 가장 가까운 거리 */
function fitDistance(width: number, height: number, view: FocusView): number {
  const freeAspect = (view.width - view.panelWidth) / view.height;
  return Math.max(width / (2 * TAN_HALF_FOV * freeAspect), height / (2 * TAN_HALF_FOV));
}

/**
 * 화면 정면에서 distance만큼 떨어져 화면을 똑바로 바라보는 자세.
 * 카메라는 자신의 -Z를 바라보므로, 화면 법선(+Z) 위에 놓고 TV와 같은 회전을 주면 화면이 뷰포트에 반듯하게 정렬됩니다.
 */
function poseAt(tv: TvPlacement, view: FocusView, distance: number): CameraPose {
  const quaternion = monitorQuaternion(tv);

  // 패널 폭의 절반만큼 카메라를 오른쪽으로 옮기면 화면이 남은 영역의 가운데에 옵니다.
  // 방향은 그대로라서 화면은 계속 반듯한 직사각형으로 보입니다.
  const worldPerPixel = (2 * distance * TAN_HALF_FOV) / view.height;
  const shift = (view.panelWidth / 2) * worldPerPixel;

  const position = new Vector3(...SCREEN_CENTER)
    .multiplyScalar(tv.scale)
    .add(new Vector3(shift, 0, distance))
    .applyQuaternion(quaternion)
    .add(new Vector3(...tv.position));
  return { position, quaternion };
}

/**
 * 줌인 자세. TV 앞면(베젤 포함)이 패널을 뺀 영역에 다 들어오도록, 필요하면 설정 거리보다 더 물러납니다.
 */
export function focusPose(tv: TvPlacement, view: FocusView): CameraPose {
  const fit = fitDistance(CHASSIS_SIZE[0] * tv.scale * FOCUS_MARGIN, CHASSIS_SIZE[1] * tv.scale * FOCUS_MARGIN, view);
  return poseAt(tv, view, Math.max(tv.focusDistance, fit));
}

/**
 * Fullscreen API를 쓸 수 없는 환경(iPhone 등)의 Full 모드 자세. 베젤을 빼고 화면 개구부만 뷰포트에 가득 차도록
 * 다가갑니다. 화면이 잘리면 플레이어의 조작부가 가려지므로 넘치게 채우지는 않습니다.
 */
export function fullPose(tv: TvPlacement, view: FocusView): CameraPose {
  const { screenWidth, screenHeight } = CRT_DIMENSIONS;
  return poseAt(tv, view, fitDistance(screenWidth * tv.scale, screenHeight * tv.scale, view));
}

const SIGHT_GRID = [-1, -0.5, 0, 0.5, 1];
const SIGHT_STEPS = 10;

/**
 * 초점 자세에서 대상 TV의 앞면을 가리는 필드 TV를 찾습니다(가린 TV는 초점이 유지되는 동안 비켜 둡니다).
 * TV가 가까이 놓이면 법선 방향 시야에 다른 TV가 끼어들 수 있습니다.
 * 카메라에서 앞면(베젤 포함)의 5×5 지점으로 가는 시선을 따라 점을 찍고, 그 점이 섀시 상자 안에
 * 들어가는 TV를 가림 TV로 봅니다. 카메라 자리에 걸친 TV도 여기서 걸러집니다.
 * 타워 TV는 서로의 정면을 가리지 않게 배치되어 있고 인스턴싱이라 따로 숨길 수도 없어 후보에서 뺍니다.
 */
export function findBlockers(target: TvPlacement, pose: CameraPose): string[] {
  const targetQuaternion = monitorQuaternion(target);
  const targetPosition = new Vector3(...target.position);
  const others = FIELD_TVS.filter((monitor) => monitor.id !== target.id).map((monitor) => ({
    id: monitor.id,
    position: new Vector3(...monitor.position),
    inverse: monitorQuaternion(monitor).invert(),
    scale: monitor.scale,
  }));

  const blockers = new Set<string>();
  const frontPoint = new Vector3();
  const sample = new Vector3();
  const local = new Vector3();

  for (const u of SIGHT_GRID) {
    for (const v of SIGHT_GRID) {
      frontPoint
        .set(u * CHASSIS_HALF_EXTENTS.x, v * CHASSIS_HALF_EXTENTS.y, CHASSIS_HALF_EXTENTS.z)
        .multiplyScalar(target.scale)
        .applyQuaternion(targetQuaternion)
        .add(targetPosition);
      for (let step = 0; step < SIGHT_STEPS; step++) {
        sample.lerpVectors(pose.position, frontPoint, step / SIGHT_STEPS);
        for (const other of others) {
          if (blockers.has(other.id)) continue;
          local.copy(sample).sub(other.position).applyQuaternion(other.inverse).divideScalar(other.scale);
          if (
            Math.abs(local.x) <= CHASSIS_HALF_EXTENTS.x &&
            Math.abs(local.y) <= CHASSIS_HALF_EXTENTS.y &&
            Math.abs(local.z) <= CHASSIS_HALF_EXTENTS.z
          ) {
            blockers.add(other.id);
          }
        }
      }
    }
  }
  return [...blockers];
}
