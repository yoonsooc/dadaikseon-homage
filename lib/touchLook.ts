/**
 * 끌기(터치·마우스·펜)로 시점을 돌리는 계산(탑을 지나쳐 튀던 문제).
 *
 * 예전에는 1px당 고정 회전량(FOLLOW_CAMERA.dragSensitivity 0.005rad)을 썼습니다. 같은 값을 세로 휴대폰(390px 폭,
 * 세로 시야각 50°, 가로 시야각 약 24°)에 쓰면 손가락 1px에 화면 가운데의 물체가 약 4.6px 움직여, 탑을 향해 밀면 85px 남짓에
 * 탑이 화면을 다 가로질러 지나갔습니다. 터치는 화면의 가로 시야각을 폭으로 나눈 값(손가락과 장면이 같이 움직이는 회전량)에
 * 배율을 곱해 씁니다. 천천히 밀면 배율이 작아 장면이 손가락을 거의 따라오고(탑에서 멈추기 쉬움), 빠르게 튕기면 배율이 커져
 * 크게 돌 수 있습니다. 데스크톱(1000px 폭, 가로 시야각 약 76°)에서도 고정값은 장면이 커서보다 약 3.8배 빨리 움직여 같은
 * 문제가 있었으므로, 마우스·펜도 같은 식(MOUSE_LOOK 배율)으로 돌리고 위아래는 세로 시야각 ÷ 높이로 돌립니다.
 *
 * 한 이벤트에 화면의 큰 몫을 건너뛴 움직임(창 밖·다른 요소 위를 지나 돌아옴)은 회전에 넣지 않고 기준점만 옮기며(dragJumped),
 * 단추를 뗀 이벤트를 놓친 채 움직이는 마우스는 끌기를 끝냅니다(missedRelease).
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
  /** 한 이벤트의 이동이 화면 짧은 변의 이 몫을 넘으면 건너뜀으로 보고 돌리지 않음 */
  maxJump: number;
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
 * 빠르기는 이동 거리를 시간으로 나눈 값을 speedTime으로 고르게 섞습니다.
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
  const instant = Math.hypot(dx, dy) / Math.max(dt, 0.001);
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
 * 끌기 1px당 회전량(rad/px): 좌우는 배율 × 가로 시야각 ÷ 화면 폭, 위아래는 배율 × 세로 시야각 ÷ 화면 높이.
 * 배율이 1이면 화면 가운데 물체가 손가락·커서와 같은 거리만큼 움직입니다.
 */
export function lookPerPixel(
  width: number,
  height: number,
  verticalFovDeg: number,
  speed: number,
  tuning: TouchLookTuning,
): { yaw: number; pitch: number } {
  if (width <= 0 || height <= 0) return { yaw: 0, pitch: 0 };
  const gain = touchGain(speed, tuning);
  return {
    yaw: (gain * horizontalFov(verticalFovDeg, width / height)) / width,
    pitch: (gain * verticalFovDeg * Math.PI) / 180 / height,
  };
}

/** 터치 가로 밀기 1px당 회전량(rad/px, lookPerPixel의 좌우) */
export function touchYawPerPixel(
  width: number,
  height: number,
  verticalFovDeg: number,
  speed: number,
  tuning: TouchLookTuning,
): number {
  return lookPerPixel(width, height, verticalFovDeg, speed, tuning).yaw;
}

/** 한 이벤트의 이동(dx, dy)이 화면 짧은 변의 maxJump 몫을 넘으면 true: 회전에 넣지 않고 기준점만 옮깁니다. */
export function dragJumped(dx: number, dy: number, width: number, height: number, tuning: Pick<TouchLookTuning, "maxJump">): boolean {
  const side = Math.min(width, height);
  if (side <= 0) return false;
  return Math.hypot(dx, dy) > tuning.maxJump * side;
}

/** 마우스인데 눌린 단추가 없으면(창 밖에서 떼어 pointerup을 놓침) 끌기를 끝내야 합니다. 터치·펜은 해당하지 않습니다. */
export function missedRelease(pointerType: string, buttons: number): boolean {
  return pointerType === "mouse" && (buttons & 1) === 0;
}

/**
 * 터치 방향 패드(시점 돌리기, components/ui/TouchControls의 LookPad).
 * 패드 하나가 손가락 하나를 잡고, 패드 가운데에서 손가락까지의 방향으로 팔 하나(위·아래·왼쪽·오른쪽)를 고릅니다.
 * 팔마다 자기 사분면(대각선 두 줄로 나눈 쐐기) 전체가 누르는 자리라 보이는 팔보다 넓게 받고, 누른 채 손가락을 굴리면 팔이 바뀝니다.
 */
export interface PadTuning {
  /** 가운데의 쉬는 자리: 패드 반지름의 이 몫 안쪽은 어느 팔도 아님 */
  deadZone: number;
  /** 좌우 빠르기의 기준이 되는 손가락 빠르기(px/s). 천천히 미는 끌기(TOUCH_LOOK.slowSpeed 이하)와 같은 회전량이 되게 정합니다. */
  swipeSpeed: number;
  /** 같은 방향으로 이만큼(s) 누르고 있으면 빨라지기 시작 */
  rampDelay: number;
  /** 빨라지는 데 걸리는 시간(s) */
  rampTime: number;
  /** 다 빨라졌을 때 처음 빠르기의 배수 */
  boost: number;
  /** 좌우 빠르기의 상한(rad/s). 키보드 Q·E(FOLLOW_CAMERA.turnRate)보다 빠르지 않게 */
  maxTurnRate: number;
}

/** 패드의 방향. turn은 오른쪽 +1, tilt는 위 +1(lib/camera의 LookInput과 같음). */
export interface PadDirection {
  turn: number;
  tilt: number;
}

export const PAD_IDLE: PadDirection = { turn: 0, tilt: 0 };

/**
 * 패드 가운데에서 손가락까지(dx 오른쪽 +, dy 아래 +, px)와 패드 반지름(px)으로 고른 팔.
 * 쉬는 자리 안이면 PAD_IDLE, 그 밖은 더 많이 벗어난 축의 팔 하나입니다(대각선은 없음: 탑을 겨눌 때 한 축만 움직이게).
 * 패드 밖으로 굴려 나가도(손가락을 잡고 있으므로) 방향은 그대로 고릅니다.
 */
export function padDirection(dx: number, dy: number, radius: number, tuning: Pick<PadTuning, "deadZone">): PadDirection {
  if (radius <= 0 || Math.hypot(dx, dy) < tuning.deadZone * radius) return PAD_IDLE;
  if (Math.abs(dx) >= Math.abs(dy)) return { turn: Math.sign(dx), tilt: 0 };
  return { turn: 0, tilt: -Math.sign(dy) };
}

/** 좌우 팔을 같은 방향으로 누르고 있는 시간. 떼거나 방향이 바뀌면 0부터 다시 셉니다. */
export interface PadHold {
  turn: number;
  seconds: number;
}

export const PAD_HOLD_IDLE: PadHold = { turn: 0, seconds: 0 };

export function stepPadHold(hold: PadHold, turn: number, dt: number): PadHold {
  if (turn === 0) return PAD_HOLD_IDLE;
  if (turn !== hold.turn) return { turn, seconds: 0 };
  return { turn, seconds: hold.seconds + Math.max(0, dt) };
}

/**
 * 좌우 팔을 seconds초 누르고 있을 때의 좌우 빠르기(rad/s).
 * 처음에는 천천히 미는 끌기와 같은 빠르기(swipeSpeed px/s로 민 손가락의 회전량, lookPerPixel)라 짧게 누르면 조금만 돌아 겨누기 쉽고,
 * rampDelay 뒤 rampTime 동안 boost배까지 부드럽게 빨라져 뒤돌아보기도 됩니다. 어느 화면에서도 maxTurnRate를 넘지 않습니다.
 */
export function padTurnRate(
  width: number,
  height: number,
  verticalFovDeg: number,
  seconds: number,
  pad: PadTuning,
  look: TouchLookTuning,
): number {
  const base = lookPerPixel(width, height, verticalFovDeg, Math.min(pad.swipeSpeed, look.slowSpeed), look).yaw * pad.swipeSpeed;
  const u = Math.min(1, Math.max(0, (seconds - pad.rampDelay) / Math.max(1e-6, pad.rampTime)));
  const s = u * u * (3 - 2 * u);
  return Math.min(pad.maxTurnRate, base * (1 + (pad.boost - 1) * s));
}
