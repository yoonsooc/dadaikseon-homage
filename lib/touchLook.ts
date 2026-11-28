/**
 * 터치 가로 밀기로 시점을 돌리는 계산(17 뒤, 모바일에서 탑을 지나쳐 튀던 문제).
 *
 * 마우스 드래그는 1px당 고정 회전량(FOLLOW_CAMERA.dragSensitivity 0.005rad)을 그대로 씁니다. 같은 값을 세로 휴대폰(390px 폭,
 * 세로 시야각 50°, 가로 시야각 약 24°)에 쓰면 손가락 1px에 화면 가운데의 물체가 약 4.6px 움직여, 탑을 향해 밀면 85px 남짓에
 * 탑이 화면을 다 가로질러 지나갔습니다. 터치는 화면의 가로 시야각을 폭으로 나눈 값(손가락과 장면이 같이 움직이는 회전량)에
 * 배율을 곱해 씁니다. 천천히 밀면 배율이 작아 장면이 손가락을 거의 따라오고(탑에서 멈추기 쉬움), 빠르게 튕기면 배율이 커져
 * 크게 돌 수 있습니다.
 *
 * React·three에 의존하지 않습니다(node --test).
 */

export interface TouchLookTuning {
  /** 천천히 밀 때의 배율: 화면 가운데 물체가 손가락보다 이만큼 빨리 움직임 */
  slowGain: number;
  /** 빠르게 튕길 때의 배율 */
  fastGain: number;
  /** 이 빠르기(px/s) 이하는 slowGain */
  slowSpeed: number;
  /** 이 빠르기(px/s) 이상은 fastGain */
  fastSpeed: number;
  /** 빠르기를 고르게 하는 시간(s). 한 이벤트의 튐으로 배율이 튀지 않게 합니다. */
  speedTime: number;
}

/** 한 손가락의 끌기 상태. id가 null이면 잡은 손가락이 없음. */
export interface DragTrack {
  id: number | null;
  x: number;
  y: number;
  /** 마지막 이벤트 시각(ms, event.timeStamp) */
  t: number;
  /** 고른 가로 빠르기(px/s) */
  speed: number;
}

export const IDLE_DRAG: DragTrack = { id: null, x: 0, y: 0, t: 0, speed: 0 };

/**
 * 누름: 잡은 손가락이 없을 때만 이 손가락을 잡고, 기준점을 누른 자리로 새로 둡니다(지난 손짓의 마지막 자리를 쓰지 않음).
 * 이미 다른 손가락을 잡고 있으면 그대로 둡니다(둘째 손가락이 시점을 가로채지 않음).
 */
export function startDrag(track: DragTrack, id: number, x: number, y: number, t: number): DragTrack {
  if (track.id !== null && track.id !== id) return track;
  return { id, x, y, t, speed: 0 };
}

/**
 * 움직임: 잡은 손가락의 이벤트이면 지난 자리에서의 이동량과 새 상태를, 다른 손가락(조이스틱·버튼)이면 null을 돌려줍니다.
 * 빠르기는 가로 이동을 시간으로 나눈 값을 speedTime으로 고르게 섞습니다.
 */
export function moveDrag(
  track: DragTrack,
  id: number,
  x: number,
  y: number,
  t: number,
  tuning: Pick<TouchLookTuning, "speedTime">,
): { track: DragTrack; dx: number; dy: number } | null {
  if (track.id === null || track.id !== id) return null;
  const dx = x - track.x;
  const dy = y - track.y;
  const dt = Math.max(0, (t - track.t) / 1000);
  // 같은 시각에 온 이벤트(합쳐진 이벤트)는 1ms로 봅니다.
  const instant = Math.abs(dx) / Math.max(dt, 0.001);
  const mix = Math.min(1, Math.max(dt, 0.001) / tuning.speedTime);
  const speed = track.speed + (instant - track.speed) * mix;
  return { track: { id, x, y, t, speed }, dx, dy };
}

/** 뗌·취소: 잡은 손가락이면 놓고, 다른 손가락이면 그대로 둡니다. */
export function endDrag(track: DragTrack, id: number): DragTrack {
  return track.id === id ? IDLE_DRAG : track;
}

/** 세로 시야각(도)과 화면 비(폭/높이)에서 가로 시야각(라디안) */
export function horizontalFov(verticalFovDeg: number, aspect: number): number {
  const half = (verticalFovDeg * Math.PI) / 360;
  return 2 * Math.atan(Math.tan(half) * aspect);
}

/** 가로 빠르기(px/s)에 따른 배율. slowSpeed 이하 slowGain, fastSpeed 이상 fastGain, 그 사이는 부드럽게 늘어남. */
export function touchGain(speed: number, tuning: TouchLookTuning): number {
  const span = Math.max(1e-6, tuning.fastSpeed - tuning.slowSpeed);
  const u = Math.min(1, Math.max(0, (speed - tuning.slowSpeed) / span));
  const s = u * u * (3 - 2 * u);
  return tuning.slowGain + (tuning.fastGain - tuning.slowGain) * s;
}

/**
 * 터치 가로 밀기 1px당 회전량(rad/px): 배율 × 가로 시야각 ÷ 화면 폭.
 * 배율이 1이면 화면 가운데 물체가 손가락과 같은 거리만큼 움직입니다.
 */
export function touchYawPerPixel(
  width: number,
  height: number,
  verticalFovDeg: number,
  speed: number,
  tuning: TouchLookTuning,
): number {
  if (width <= 0 || height <= 0) return 0;
  return (touchGain(speed, tuning) * horizontalFov(verticalFovDeg, width / height)) / width;
}
