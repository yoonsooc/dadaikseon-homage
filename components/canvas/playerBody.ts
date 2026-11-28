import { HALL } from "@/config/hall";
import { FOLLOW_CAMERA } from "@/config/world";
import type { CharacterState } from "@/lib/character";

// 매 프레임 바뀌는 값이라 React 상태나 스토어에 두지 않고 모듈 단위 객체로 둡니다.
// Player가 쓰고, 카메라와 HUD 좌표 표시가 읽습니다.

/** 캐릭터의 현재 위치·속도 */
/** 시작 자리는 원작 홀 1층 바닥(config/hall.ts의 HALL.spawn)입니다. */
export const playerBody: CharacterState = {
  x: HALL.spawn.x,
  y: 0,
  z: HALL.spawn.z,
  vx: 0,
  vy: 0,
  vz: 0,
  yaw: HALL.spawn.yaw,
  grounded: true,
  jumpsUsed: 0,
};

/** 추적 카메라가 바라보는 방향. yaw는 캐릭터와 같은 기준(0이면 +Z를 봄)입니다. */
export const followView = { yaw: HALL.spawn.yaw as number, pitch: FOLLOW_CAMERA.pitch as number };

/**
 * 방문자가 시점을 손으로 돌리는지. dragging은 시점을 잡은 포인터가 눌려 있는 동안, lastTurn은 마지막으로 드래그·Q/E/R/F로 돌린 시각
 * (performance.now() 초)입니다. CameraRig의 경사로 시점 따라 돌기(lib/camera의 followTravelYaw)가 이것을 보고 멈춥니다.
 */
export const viewInput = { dragging: false, lastTurn: -Infinity };

/**
 * 카메라가 줌인·복귀 비행이나 인트로 중인지(active). CameraRig가 쓰고, 도착을 기다려야 하는 쪽(검증 등)이 읽습니다.
 * intro는 인트로의 진행률(0~1, 이징 전)이고 인트로가 없으면 -1입니다.
 */
export const cameraFlight = { active: false, intro: -1 };

/**
 * 3D 장면의 렌더 루프가 돌고 있는지. RenderGate가 쓰고, 부하 수집기가 읽습니다.
 * 장면을 그리지 않는 동안(시작 전, Full 모드)의 프레임은 장면의 부하와 무관하므로
 * 프레임 신호에 넣지 않습니다.
 */
export const sceneLoop = { running: false };
