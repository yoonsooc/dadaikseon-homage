import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { POST_DRAWER_DOCK_MIN_WIDTH, POST_DRAWER_WIDTH } from "@/config/layout";
import {
  CHASSIS_SIZE,
  INITIAL_MONITORS,
  OVERVIEW_CAMERA,
  SCREEN_CENTER,
  type MonitorConfig,
} from "@/config/monitors";

/** 카메라 자세: 위치와 방향 */
export interface CameraPose {
  position: Vector3;
  quaternion: Quaternion;
}

/** 섀시 바깥 치수의 절반(모니터 로컬 좌표, scale = 1 기준) */
const CHASSIS_HALF_EXTENTS = new Vector3(...CHASSIS_SIZE).multiplyScalar(0.5);

export const OVERVIEW_TARGET = new Vector3(...OVERVIEW_CAMERA.target);

const WORLD_UP = new Vector3(0, 1, 0);

function monitorQuaternion(monitor: MonitorConfig): Quaternion {
  return new Quaternion().setFromEuler(new Euler(...monitor.rotation));
}

/** 개요 프리셋(config의 OVERVIEW_CAMERA)이 전제하는 가로세로비. 이보다 넓은 화면에서는 프리셋 그대로 씁니다. */
const OVERVIEW_REFERENCE_ASPECT = 1.5;
/** 세로 화면에서 물러나는 한도. 더 물러나면 모니터가 너무 작아져서, 양옆 모니터가 조금 잘리는 쪽을 택합니다. */
const OVERVIEW_MAX_PULLBACK = 2;

/**
 * 좁은 화면에서 개요 카메라가 프리셋보다 몇 배 물러나야 하는지.
 * 세로 시야각은 고정이라 화면이 좁아지면 가로로 보이는 범위가 줄어듭니다. 그만큼 거리를 늘려 보정합니다.
 */
export function overviewPullback(size: { width: number; height: number }): number {
  return MathUtils.clamp(OVERVIEW_REFERENCE_ASPECT / (size.width / size.height), 1, OVERVIEW_MAX_PULLBACK);
}

export function overviewPose(size: { width: number; height: number }): CameraPose {
  const position = new Vector3(...OVERVIEW_CAMERA.position)
    .sub(OVERVIEW_TARGET)
    .multiplyScalar(overviewPullback(size))
    .add(OVERVIEW_TARGET);
  const quaternion = new Quaternion().setFromRotationMatrix(
    new Matrix4().lookAt(position, OVERVIEW_TARGET, WORLD_UP),
  );
  return { position, quaternion };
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

const TAN_HALF_FOV = Math.tan(MathUtils.degToRad(OVERVIEW_CAMERA.fov) / 2);
/** 모니터 앞면 둘레에 남기는 여백 비율 */
const FOCUS_MARGIN = 1.12;

/**
 * 모니터 화면을 정면에서 바라보는 자세.
 * 카메라는 자신의 -Z를 바라보므로, 화면 법선(+Z) 위에 놓고 모니터와 같은 회전을 주면
 * 기울어진 화면이 뷰포트에 똑바로 정렬됩니다(Z축 기울기까지 따라갑니다).
 */
export function focusPose(monitor: MonitorConfig, view: FocusView): CameraPose {
  const quaternion = monitorQuaternion(monitor);

  // 모니터 앞면(베젤 포함)이 패널을 뺀 영역에 다 들어오도록, 필요하면 설정 거리보다 더 물러납니다.
  const freeAspect = (view.width - view.panelWidth) / view.height;
  const fitWidth = (CHASSIS_SIZE[0] * monitor.scale * FOCUS_MARGIN) / (2 * TAN_HALF_FOV * freeAspect);
  const fitHeight = (CHASSIS_SIZE[1] * monitor.scale * FOCUS_MARGIN) / (2 * TAN_HALF_FOV);
  const distance = Math.max(monitor.focusDistance, fitWidth, fitHeight);

  // 패널 폭의 절반만큼 카메라를 오른쪽으로 옮기면 모니터가 남은 영역의 가운데에 옵니다.
  // 방향은 그대로라서 화면은 계속 반듯한 직사각형으로 보입니다.
  const worldPerPixel = (2 * distance * TAN_HALF_FOV) / view.height;
  const shift = (view.panelWidth / 2) * worldPerPixel;

  const position = new Vector3(...SCREEN_CENTER)
    .multiplyScalar(monitor.scale)
    .add(new Vector3(shift, 0, distance))
    .applyQuaternion(quaternion)
    .add(new Vector3(...monitor.position));
  return { position, quaternion };
}

const SIGHT_GRID = [-1, -0.5, 0, 0.5, 1];
const SIGHT_STEPS = 10;

/**
 * 초점 자세에서 대상 모니터의 앞면을 가리는 다른 모니터를 찾습니다.
 * 모니터들이 서로 겹치게 배치되어 있어, 뒤쪽 모니터는 법선 방향 시야에 앞쪽 모니터가 끼어듭니다.
 * 카메라에서 앞면(베젤 포함)의 5×5 지점으로 가는 시선을 따라 점을 찍고, 그 점이 섀시 상자 안에
 * 들어가는 모니터를 가림 모니터로 봅니다. 카메라 자리에 걸친 모니터도 여기서 걸러집니다.
 */
export function findBlockers(target: MonitorConfig, pose: CameraPose): string[] {
  const targetQuaternion = monitorQuaternion(target);
  const targetPosition = new Vector3(...target.position);
  const others = INITIAL_MONITORS.filter((monitor) => monitor.id !== target.id).map((monitor) => ({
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
