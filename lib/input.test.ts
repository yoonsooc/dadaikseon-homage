import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { TOUCH } from "../config/world.ts";
import {
  consume,
  keyDown,
  keyRole,
  keyUp,
  queue,
  readLook,
  readMove,
  resetInput,
  readPadTurn,
  setTouchPad,
  setStick,
  stickVector,
} from "./input.ts";

// 입력 상태는 모듈 단위 값이라 테스트마다 비우고 시작합니다.
beforeEach(() => resetInput());

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test("A/D와 좌우 방향키는 좌우 이동일 뿐 시점을 돌리지 않는다", () => {
  for (const [code, right] of [
    ["KeyA", -1],
    ["ArrowLeft", -1],
    ["KeyD", 1],
    ["ArrowRight", 1],
  ] as const) {
    resetInput();
    keyDown(code);
    assert.deepEqual(readMove(), { right, forward: 0, run: false });
    assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
  }
});

test("Q/E는 시점 좌우, R/F는 시점 상하이고 이동에는 영향이 없다", () => {
  for (const [code, look] of [
    ["KeyQ", { turn: -1, tilt: 0 }],
    ["KeyE", { turn: 1, tilt: 0 }],
    ["KeyR", { turn: 0, tilt: 1 }],
    ["KeyF", { turn: 0, tilt: -1 }],
  ] as const) {
    resetInput();
    keyDown(code);
    assert.deepEqual(readLook(), look);
    assert.deepEqual(readMove(), { right: 0, forward: 0, run: false });
    keyUp(code);
    assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
  }
});

test("마주 보는 키를 함께 누르면 상쇄되고, 축이 다른 키는 함께 듣는다", () => {
  keyDown("KeyQ");
  keyDown("KeyE");
  keyDown("KeyR");
  assert.deepEqual(readLook(), { turn: 0, tilt: 1 });
  keyDown("KeyW");
  keyDown("KeyD");
  keyDown("ShiftLeft");
  assert.deepEqual(readMove(), { right: 1, forward: 1, run: true });
});

test("C가 상호작용이고 E는 상호작용이 아니다", () => {
  assert.equal(keyRole("KeyC"), "interact");
  assert.equal(keyRole("KeyE"), "look");
  keyDown("KeyE");
  assert.equal(consume("interact"), false);
  keyDown("KeyC");
  assert.equal(consume("interact"), true);
  assert.equal(consume("interact"), false);
});

test("Space를 한 프레임 안에 두 번 눌러도 두 번 다 남는다", () => {
  keyDown("Space");
  keyUp("Space");
  keyDown("Space");
  assert.equal(consume("jump"), true);
  assert.equal(consume("jump"), true);
  assert.equal(consume("jump"), false);
});

test("누르고 있어 반복되는 keydown은 새로 누른 것으로 세지 않는다", () => {
  keyDown("Space");
  keyDown("Space", true);
  keyDown("Space", true);
  keyDown("KeyC", true);
  assert.equal(consume("jump"), true);
  assert.equal(consume("jump"), false);
  assert.equal(consume("interact"), false);
});

test("대기 횟수에는 상한이 있다: 점프는 더블점프까지, 상호작용은 한 번", () => {
  for (let press = 0; press < 5; press++) {
    queue("jump");
    queue("interact");
  }
  assert.deepEqual([consume("jump"), consume("jump"), consume("jump")], [true, true, false]);
  assert.deepEqual([consume("interact"), consume("interact")], [true, false]);
});

test("조작 키가 아닌 키는 아무 일도 하지 않는다", () => {
  for (const code of ["KeyZ", "Enter", "Escape", "toString"]) {
    assert.equal(keyRole(code), null);
    keyDown(code);
  }
  assert.deepEqual(readMove(), { right: 0, forward: 0, run: false });
  assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
});

test("조이스틱: 조금 밀면 무시, 중간은 민 만큼 걷기, 끝까지 밀면 달리기", () => {
  const { stickRadius, deadZone, runThreshold } = TOUCH;

  const barely = stickVector(stickRadius * deadZone * 0.5, 0);
  assert.deepEqual([barely.right, barely.forward, barely.run], [0, 0, false]);

  // 화면 좌표는 아래가 +입니다. 위로 밀면 앞으로 갑니다.
  const half = stickVector(0, -stickRadius * 0.5);
  near(half.right, 0);
  near(half.forward, 0.5);
  assert.equal(half.run, false);

  const full = stickVector(stickRadius * 3, 0);
  near(full.right, 1);
  near(full.forward, 0);
  assert.equal(full.run, true);

  const edge = stickVector(-stickRadius * runThreshold * 0.99, 0);
  assert.equal(edge.run, false);
  near(edge.right, -runThreshold * 0.99);
});

test("조이스틱 손잡이는 반지름 밖으로 나가지 않는다", () => {
  const far = stickVector(300, -400);
  near(Math.hypot(far.knobX, far.knobY), TOUCH.stickRadius);
  near(far.knobX / far.knobY, 300 / -400);
  const inside = stickVector(10, 5);
  assert.deepEqual([inside.knobX, inside.knobY], [10, 5]);
  assert.deepEqual(stickVector(0, 0), { right: 0, forward: 0, run: false, knobX: 0, knobY: 0 });
});

test("조이스틱과 키보드는 같은 이동 입력으로 합쳐지고 한 축이 1을 넘지 않는다", () => {
  setStick(0.4, 0.6, false);
  assert.deepEqual(readMove(), { right: 0.4, forward: 0.6, run: false });
  keyDown("KeyD");
  keyDown("KeyS");
  const mixed = readMove();
  assert.equal(mixed.right, 1);
  near(mixed.forward, -0.4);
  setStick(0, 1, true);
  assert.equal(readMove().run, true, "끝까지 민 조이스틱은 Shift 없이도 달린다");
});

test("터치 버튼과 키보드는 같은 대기열을 쓴다", () => {
  queue("jump"); // 터치 버튼
  keyDown("Space"); // 키보드
  assert.deepEqual([consume("jump"), consume("jump"), consume("jump")], [true, true, false]);
  queue("interact");
  assert.equal(consume("interact"), true);
});

test("resetInput은 눌린 키, 조이스틱, 대기 동작을 모두 비운다", () => {
  keyDown("KeyW");
  keyDown("KeyQ");
  keyDown("Space");
  keyDown("KeyC");
  setStick(1, 0, true);
  resetInput();
  assert.deepEqual(readMove(), { right: 0, forward: 0, run: false });
  assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
  assert.equal(consume("jump"), false);
  assert.equal(consume("interact"), false);
});

test("터치 방향 패드의 위·아래는 R·F와 같은 기울기를 내고, 손을 떼거나 입력을 비우면 0", () => {
  setTouchPad(0, 1);
  assert.deepEqual(readLook(), { turn: 0, tilt: 1 });
  setTouchPad(0, -1);
  assert.deepEqual(readLook(), { turn: 0, tilt: -1 });
  // 키보드와 함께 눌러도 한 방향이면 1을 넘지 않고, 반대로 누르면 서로 지움
  keyDown("KeyF");
  assert.deepEqual(readLook(), { turn: 0, tilt: -1 });
  setTouchPad(0, 1);
  assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
  keyUp("KeyF");
  setTouchPad(0, 0);
  assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
  setTouchPad(0, 1);
  resetInput();
  assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
});

test("터치 방향 패드의 좌우는 키의 turn에 섞이지 않고 readPadTurn으로만 읽으며(빠르기가 따로), 비우면 0", () => {
  setTouchPad(1, 0);
  assert.equal(readPadTurn(), 1);
  assert.deepEqual(readLook(), { turn: 0, tilt: 0 });
  setTouchPad(-3, 0);
  assert.equal(readPadTurn(), -1);
  keyDown("KeyE");
  assert.deepEqual(readLook(), { turn: 1, tilt: 0 });
  assert.equal(readPadTurn(), -1);
  setTouchPad(0, 0);
  assert.equal(readPadTurn(), 0);
  setTouchPad(1, 0);
  resetInput();
  assert.equal(readPadTurn(), 0);
});
