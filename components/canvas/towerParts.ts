import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { SCREEN_CENTER } from "@/config/monitors";
import { TOWER_TVS } from "@/lib/tvs";
import { FRONT_Z, createScreenGeometry, createTowerChassisGeometry } from "./crtGeometry";
import type { ScreenPoint } from "./screenLight";

// 미래 탑(TvTower)의 TV 모양과 자리. 탑을 그리는 쪽과 7b 노이즈의 겹 그림(TowerNoise: 필터 버블, 7c의 꺼진 화면)·복제(Noise)가 함께 씁니다.

export const CHASSIS_GEOMETRY = createTowerChassisGeometry();
/** 디딤돌로 밀려 나온 TV의 섀시: 윗면이 수평이라 그 위에 선 캐릭터의 발이 뜨지 않습니다. */
export const STEP_CHASSIS_GEOMETRY = createTowerChassisGeometry({ flatTop: true });
export const SCREEN_GEOMETRY = createScreenGeometry();

/** 타워 TV의 월드 행렬(TOWER_TVS와 같은 순서). 디딤돌로 쓰는 TV는 밀려 나온 자리입니다. */
export const TV_MATRICES = TOWER_TVS.map((tv) =>
  new Matrix4().compose(
    new Vector3(...tv.position),
    new Quaternion().setFromEuler(new Euler(...tv.rotation)),
    new Vector3(tv.scale, tv.scale, tv.scale),
  ),
);
/** 화면 가운데(베젤 앞면 높이)와 화면이 보는 방향. 유리 반사의 시선 각과 안개 거리를 잴 때 씁니다(TOWER_TVS와 같은 순서). */
export const SCREEN_POINTS: ScreenPoint[] = TV_MATRICES.map((matrix) => ({
  center: new Vector3(SCREEN_CENTER[0], SCREEN_CENTER[1], FRONT_Z).applyMatrix4(matrix),
  normal: new Vector3(0, 0, 1).transformDirection(matrix),
}));
