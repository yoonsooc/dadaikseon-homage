// 캐릭터 조작 입력. 키보드와 터치 조작(가상 조이스틱, 버튼)이 같은 상태에 쓰고, 렌더 루프가 매 프레임 읽습니다.
// 매 프레임 읽는 값이라 React 상태가 아닌 모듈 단위 값으로 둡니다.
// 키 판정은 event.code(물리 키 위치)로 합니다. 한글 입력 상태에서도 WASD가 그대로 동작합니다.
// 상태를 다루는 부분(keyDown, queue, readMove 등)은 DOM에 기대지 않아 node --test로 검증합니다.

import { TOUCH } from "../config/world.ts";

const MOVE_KEYS: Record<string, readonly [right: number, forward: number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
const RUN_KEYS = new Set(["ShiftLeft", "ShiftRight"]);
/** 시점을 돌리는 키. turn은 오른쪽이 +1, tilt는 위가 +1입니다. 누르고 있는 동안 돕니다. */
const LOOK_KEYS: Record<string, readonly [turn: number, tilt: number]> = {
  KeyQ: [-1, 0],
  KeyE: [1, 0],
  KeyR: [0, 1],
  KeyF: [0, -1],
};
/** 누르고 있는 동안 게이지가 차는 키(깨기 X, 깨기 0.9초·끊기 1.5초). 길게 누르기의 판정은 lib/escape의 stepHold */
const HOLD_KEYS: Record<string, HoldAction> = { KeyX: "break" };
/** 한 번 누를 때마다 한 번 처리하는 키 */
const ACTION_KEYS: Record<string, QueuedAction> = { Space: "jump", KeyC: "interact" };

const pressed = new Set<string>();
/** 가상 조이스틱의 지금 값. 키보드의 이동 입력에 더해집니다. */
const stick = { right: 0, forward: 0, run: false };
/**
 * 터치 조작의 방향 패드를 누르고 있는 동안의 방향(turn 오른쪽 +1, tilt 위 +1, 뗌 0).
 * 기울기는 키보드의 R·F에 더해지고(readLook), 좌우는 빠르기가 화면에 따라 달라 따로 읽습니다(readPadTurn).
 * 손가락의 세로 밀기는 페이지 스크롤(시기 바꾸기)이라 위아래 시점은 패드가 맡습니다.
 */
const touchPad = { turn: 0, tilt: 0 };
/** 터치 조작의 "깨기" 버튼을 누르고 있는지. 키보드의 X에 더해집니다. */
let touchBreak = false;
/**
 * 한 번 누를 때마다 한 번 처리할 동작의 대기 횟수. 읽는 쪽이 consume()으로 하나씩 가져갑니다.
 * 켜짐/꺼짐이 아니라 횟수로 둡니다. 프레임 하나가 길면 그 사이에 점프가 두 번 눌릴 수 있는데,
 * 켜짐/꺼짐으로 두면 한 번으로 합쳐져 더블점프가 한 번의 점프로 끝납니다.
 */
const queued = { jump: 0, interact: 0 };
/** 쌓아 두는 상한. 점프는 더블점프까지만 뜻이 있고, 상호작용은 한 번이면 됩니다. */
const QUEUE_LIMIT: Record<QueuedAction, number> = { jump: 2, interact: 1 };

export type QueuedAction = keyof typeof queued;
/** 누르고 있는 동안 이어지는 동작 */
export type HoldAction = "break";
/** 키가 조작에서 맡은 역할 */
export type KeyRole = "move" | "run" | "look" | HoldAction | QueuedAction;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 이 키가 맡은 역할. 조작 키가 아니면 null입니다. */
export function keyRole(code: string): KeyRole | null {
  if (Object.hasOwn(MOVE_KEYS, code)) return "move";
  if (RUN_KEYS.has(code)) return "run";
  if (Object.hasOwn(LOOK_KEYS, code)) return "look";
  if (Object.hasOwn(HOLD_KEYS, code)) return HOLD_KEYS[code];
  return Object.hasOwn(ACTION_KEYS, code) ? ACTION_KEYS[code] : null;
}

/**
 * 키가 눌렸을 때. 누르는 동안 이어지는 키(이동, 달리기, 시점)는 눌린 집합에 넣고,
 * 한 번씩 처리하는 키(점프, 상호작용)는 대기 횟수를 하나 올립니다.
 */
export function keyDown(code: string, repeat = false): void {
  const role = keyRole(code);
  if (role === null) return;
  if (role === "jump" || role === "interact") {
    if (!repeat) queue(role); // 누르고 있어 반복되는 keydown은 새로 누른 것이 아닙니다
  } else {
    pressed.add(code);
  }
}

export function keyUp(code: string): void {
  pressed.delete(code);
}

/** 한 번 처리할 동작을 대기열에 넣습니다. 키보드의 Space·C와 터치 버튼이 함께 씁니다. */
export function queue(action: QueuedAction): void {
  queued[action] = Math.min(queued[action] + 1, QUEUE_LIMIT[action]);
}

/** 대기 중인 동작을 하나 가져갑니다. 없으면 false입니다. */
export function consume(action: QueuedAction): boolean {
  if (queued[action] === 0) return false;
  queued[action] -= 1;
  return true;
}

/** 가상 조이스틱의 값을 적습니다. right/forward는 -1~1이고, 손을 떼면 (0, 0, false)를 넣습니다. */
export function setStick(right: number, forward: number, run = false): void {
  stick.right = right;
  stick.forward = forward;
  stick.run = run;
}

/** 터치 조작의 방향 패드. 누르는 동안 고른 팔의 방향(lib/touchLook의 padDirection), 손을 떼면 0, 0을 넣습니다. */
export function setTouchPad(turn: number, tilt: number): void {
  touchPad.turn = Math.sign(turn);
  touchPad.tilt = Math.sign(tilt);
}

/** 방향 패드의 좌우(오른쪽 +1). 빠르기는 화면 폭·시야각에 맞춰 읽는 쪽(Player)이 정합니다(lib/touchLook의 padTurnRate). */
export function readPadTurn(): number {
  return touchPad.turn;
}

/** 지금의 이동 의도. right/forward는 -1~1이고 카메라 기준입니다. 시점은 돌리지 않습니다(시점은 readLook). */
export function readMove(): { right: number; forward: number; run: boolean } {
  let right = 0;
  let forward = 0;
  let run = stick.run;
  for (const code of pressed) {
    const axis = MOVE_KEYS[code];
    if (axis) {
      right += axis[0];
      forward += axis[1];
    } else if (RUN_KEYS.has(code)) {
      run = true;
    }
  }
  // 키보드는 축마다 -1·0·1이고 조이스틱은 민 만큼의 값입니다. 함께 써도 한 축이 1을 넘지 않게 자릅니다.
  return {
    right: clamp(Math.sign(right) + stick.right, -1, 1),
    forward: clamp(Math.sign(forward) + stick.forward, -1, 1),
    run,
  };
}

/** 깨기(X 또는 터치의 깨기 버튼)를 누르고 있는지 */
export function readHold(): boolean {
  if (touchBreak) return true;
  for (const code of pressed) if (Object.hasOwn(HOLD_KEYS, code)) return true;
  return false;
}

/** 터치 조작의 깨기 버튼. 누르는 동안 true, 떼거나 취소되면 false */
export function setTouchBreak(held: boolean): void {
  touchBreak = held;
}

/** 지금 눌린 키(와 방향 패드의 위·아래)로 정한 시점 회전. turn은 오른쪽이 +1, tilt는 위가 +1입니다. */
export function readLook(): { turn: number; tilt: number } {
  let turn = 0;
  let tilt = 0;
  for (const code of pressed) {
    const axis = LOOK_KEYS[code];
    if (axis) {
      turn += axis[0];
      tilt += axis[1];
    }
  }
  return { turn: Math.sign(turn), tilt: Math.sign(tilt + touchPad.tilt) };
}

/** 눌린 키, 조이스틱, 대기 중인 동작을 모두 비웁니다(모드가 바뀌거나 창이 포커스를 잃을 때). */
export function resetInput(): void {
  pressed.clear();
  setStick(0, 0, false);
  setTouchPad(0, 0);
  touchBreak = false;
  queued.jump = 0;
  queued.interact = 0;
}

export interface StickTuning {
  stickRadius: number;
  deadZone: number;
  runThreshold: number;
}

/**
 * 조이스틱을 중심에서 (dx, dy)px 끌었을 때의 이동 입력과 손잡이 자리(knobX, knobY).
 * 화면 좌표는 아래가 +라서 앞뒤를 뒤집습니다. 손잡이는 stickRadius 밖으로 나가지 않고,
 * deadZone보다 적게 밀면 입력으로 보지 않으며, runThreshold 이상 밀면 달립니다.
 */
export function stickVector(
  dx: number,
  dy: number,
  tuning: StickTuning = TOUCH,
): { right: number; forward: number; run: boolean; knobX: number; knobY: number } {
  const length = Math.hypot(dx, dy);
  const reach = Math.min(length, tuning.stickRadius);
  const pull = length > 0 ? reach / length : 0;
  const knobX = dx * pull;
  const knobY = dy * pull;
  const amount = reach / tuning.stickRadius;
  if (amount < tuning.deadZone) return { right: 0, forward: 0, run: false, knobX, knobY };

  const run = amount >= tuning.runThreshold;
  // 달릴 때는 방향만 남기고(길이 1), 걸을 때는 민 만큼 느리게 걷습니다.
  const strength = (run ? 1 : amount) / length;
  return { right: dx * strength, forward: -dy * strength, run, knobX, knobY };
}

/** 글자를 입력하는 요소에 포커스가 있는지. 그동안에는 단축키를 가로채지 않습니다. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function isControl(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && target.closest("button, a[href], summary") !== null;
}

/**
 * 키보드 입력을 연결합니다. `isWalking`이 false인 동안(TV에 줌인한 상태 등)에는 키를 가로채지 않습니다
 * (그동안 페이지 스크롤은 잠겨 있습니다, components/ui/EraScroll). 걷는 동안 막는 기본 동작은 방향키와 스페이스의
 * 페이지 스크롤뿐이고, 입력 칸에 포커스가 있으면 막지 않으며, PageUp·PageDown·Home·End는 그대로 페이지를 스크롤해
 * 시기를 바꿉니다. 줌인 중의 Q·E·R·C가 아무 일도 하지 않는 것과, 같은 F가 걷는 동안에는 시점 아래로·줌인 중에는 Full(HudOverlay가 받음)인 것도 이 때문입니다.
 */
export function attachKeyboard(isWalking: () => boolean): () => void {
  function onKeyDown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (!isWalking() || isTyping(event.target) || document.querySelector("dialog[open]")) return;

    const role = keyRole(event.code);
    if (role === null) return;
    if (role === "jump" && isControl(event.target)) return; // 포커스된 버튼·링크는 스페이스로 누를 수 있어야 합니다
    if (role === "move" || role === "jump") event.preventDefault(); // 방향키와 스페이스로 페이지가 스크롤되지 않게
    if (role === "break" && event.repeat) return; // 누르고 있는 동안의 반복 keydown은 눌린 집합에 이미 있음
    // HUD 버튼에 포커스가 남아 있으면 다음 스페이스가 점프 대신 그 버튼을 누릅니다.
    // 이동하거나 시점을 돌리기 시작했다는 것은 조작이 세계로 넘어왔다는 뜻이므로 포커스를 풉니다.
    if ((role === "move" || role === "look") && isControl(document.activeElement)) document.activeElement.blur();
    keyDown(event.code, event.repeat);
  }

  function onKeyUp(event: KeyboardEvent) {
    keyUp(event.code);
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", resetInput); // 키를 누른 채 창을 벗어나면 keyup이 오지 않습니다
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", resetInput);
    resetInput();
  };
}
