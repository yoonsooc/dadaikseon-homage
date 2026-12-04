import assert from "node:assert/strict";
import { test } from "node:test";
import { FOLLOW_CAMERA, MOUSE_LOOK, TOUCH_HUD, TOUCH_LOOK, TOUCH_PAD } from "../config/world.ts";
import { followFov } from "./camera.ts";
import {
  IDLE_DRAG,
  PAD_HOLD_IDLE,
  PAD_IDLE,
  dragJumped,
  endDrag,
  horizontalFov,
  lookPerPixel,
  missedRelease,
  moveDrag,
  padDirection,
  padTurnRate,
  startDrag,
  stepPadHold,
  touchGain,
  touchYawPerPixel,
  type DragTrack,
} from "./touchLook.ts";

const PHONE = { width: 390, height: 844 };
const PHONE_FOV = followFov(PHONE.width / PHONE.height, FOLLOW_CAMERA.fov, TOUCH_HUD.fov);

/** 같은 빠르기로 step px씩 n번 민 뒤의 회전량(라디안), 이벤트 간격 dtMs */
function swipeYaw(step: number, n: number, dtMs: number, from: DragTrack = IDLE_DRAG, x0 = 100): number {
  let track = startDrag(from, 1, x0, 400, 0);
  let yaw = 0;
  for (let i = 1; i <= n; i++) {
    const r = moveDrag(track, 1, x0 + step * i, 400, i * dtMs, TOUCH_LOOK);
    assert.ok(r);
    track = r.track;
    yaw += r.dx * touchYawPerPixel(PHONE.width, PHONE.height, PHONE_FOV, track.speed, TOUCH_LOOK);
  }
  return yaw;
}

test("새 손짓의 첫 움직임은 누른 자리에서 잽니다(지난 손짓의 마지막 자리를 쓰지 않음)", () => {
  let track = startDrag(IDLE_DRAG, 1, 60, 400, 0);
  track = moveDrag(track, 1, 220, 400, 100, TOUCH_LOOK)!.track;
  track = endDrag(track, 1);
  assert.equal(track.id, null);
  const next = startDrag(track, 2, 330, 300, 500);
  const first = moveDrag(next, 2, 322, 300, 516, TOUCH_LOOK);
  assert.ok(first);
  assert.equal(first.dx, -8);
  assert.equal(first.track.speed > 0, true);
});

test("다른 손가락(조이스틱·버튼)의 움직임은 시점에 섞이지 않습니다", () => {
  const track = startDrag(IDLE_DRAG, 1, 200, 400, 0);
  assert.equal(moveDrag(track, 7, 40, 660, 16, TOUCH_LOOK), null);
  // 둘째 손가락이 눌러도 잡은 손가락은 그대로
  assert.deepEqual(startDrag(track, 7, 40, 660, 20), track);
  // 둘째 손가락을 떼도 잡은 손가락은 그대로
  assert.deepEqual(endDrag(track, 7), track);
  assert.equal(moveDrag(IDLE_DRAG, 1, 10, 10, 10, TOUCH_LOOK), null);
});

test("가로 시야각: 세로 휴대폰은 약 27°, 정사각형은 세로 시야각과 같음", () => {
  const phone = (horizontalFov(PHONE_FOV, PHONE.width / PHONE.height) * 180) / Math.PI;
  assert.ok(phone > 26 && phone < 28.5, `phone ${phone}`);
  assert.ok(Math.abs(horizontalFov(42, 1) - (42 * Math.PI) / 180) < 1e-12);
});

test("배율은 빠르기에 따라 slowGain에서 fastGain까지 늘기만 합니다", () => {
  assert.equal(touchGain(0, TOUCH_LOOK), TOUCH_LOOK.slowGain);
  assert.equal(touchGain(TOUCH_LOOK.slowSpeed, TOUCH_LOOK), TOUCH_LOOK.slowGain);
  assert.equal(touchGain(TOUCH_LOOK.fastSpeed * 3, TOUCH_LOOK), TOUCH_LOOK.fastGain);
  let last = 0;
  for (let s = 0; s <= 2000; s += 50) {
    const g = touchGain(s, TOUCH_LOOK);
    assert.ok(g >= last - 1e-12);
    last = g;
  }
});

test("세로 휴대폰에서 천천히 밀면 화면 가운데 물체가 손가락의 1.5배 안으로 움직입니다(전에는 약 4.6배)", () => {
  const hfov = horizontalFov(PHONE_FOV, PHONE.width / PHONE.height);
  const slow = touchYawPerPixel(PHONE.width, PHONE.height, PHONE_FOV, 150, TOUCH_LOOK);
  const ratio = (slow * PHONE.width) / hfov;
  assert.ok(ratio <= 1.5, `ratio ${ratio}`);
  assert.ok(slow < FOLLOW_CAMERA.dragSensitivity / 3, `slow ${slow}`);
  // 예전 고정값으로는 4배가 넘었음(탑을 지나치던 원인)
  assert.ok((FOLLOW_CAMERA.dragSensitivity * PHONE.width) / hfov > 4);
});

test("천천히 8px씩 20번(160px) 밀면 탑(화면 가운데)이 화면 폭을 다 지나가지 않습니다", () => {
  const hfov = horizontalFov(PHONE_FOV, PHONE.width / PHONE.height);
  // 8px / 50ms = 160px/s
  const yaw = swipeYaw(8, 20, 50);
  assert.ok(Math.abs(yaw) < hfov * 0.6, `yaw ${yaw} hfov ${hfov}`);
  // 이벤트 하나의 회전은 고르게 작음(첫 움직임에 튐 없음)
  let track = startDrag(IDLE_DRAG, 1, 100, 400, 0);
  for (let i = 1; i <= 20; i++) {
    const r = moveDrag(track, 1, 100 + 8 * i, 400, i * 50, TOUCH_LOOK)!;
    track = r.track;
    const d = r.dx * touchYawPerPixel(PHONE.width, PHONE.height, PHONE_FOV, track.speed, TOUCH_LOOK);
    assert.ok(Math.abs(d) < 0.015, `step ${i} ${d}`);
  }
});

test("같은 빠르기면 이벤트를 잘게 나누든 합치든 회전량이 같고, 지난 손짓이 남긴 상태와 무관합니다", () => {
  const a = swipeYaw(8, 20, 50);
  const b = swipeYaw(16, 10, 100);
  assert.ok(Math.abs(a - b) / Math.abs(a) < 0.03, `${a} ${b}`);
  const dirty: DragTrack = { id: null, x: 999, y: 0, t: 0, speed: 5000 };
  assert.ok(Math.abs(swipeYaw(8, 20, 50, dirty, 330) - a) < 1e-12);
});

test("빠르게 튕기면 천천히보다 크게 돌아 한 번에 크게 돌 수 있습니다", () => {
  const slow = swipeYaw(8, 20, 50);
  // 32px / 16ms = 2000px/s로 320px
  const fast = swipeYaw(32, 10, 16);
  assert.ok(fast / 320 > (slow / 160) * 2, `slow ${slow} fast ${fast}`);
  assert.ok(fast < 1.6, `fast ${fast}`);
});

test("폭·높이가 0이면 돌지 않습니다", () => {
  assert.equal(touchYawPerPixel(0, 844, 50, 100, TOUCH_LOOK), 0);
});

test("데스크톱 마우스: 천천히 끌면 화면 가운데 물체가 커서의 1.5배 안으로 움직임(예전 고정값은 약 3.8배)", () => {
  const D = { width: 1000, height: 490 };
  const fov = followFov(D.width / D.height, FOLLOW_CAMERA.fov, TOUCH_HUD.fov);
  const per = lookPerPixel(D.width, D.height, fov, 100, MOUSE_LOOK);
  const screenMatch = horizontalFov(fov, D.width / D.height) / D.width;
  assert.ok(per.yaw / screenMatch <= 1.5, `배율 ${per.yaw / screenMatch}`);
  assert.ok(FOLLOW_CAMERA.dragSensitivity / screenMatch > 3, "예전 고정값이 훨씬 빨랐음");
  // 위아래도 세로 시야각에 맞춤
  const vMatch = (fov * Math.PI) / 180 / D.height;
  assert.ok(per.pitch / vMatch <= 1.5);
});

test("마우스로 빠르게 끌면 천천히보다 크게 돌지만 예전 고정값의 범위 안", () => {
  const slow = lookPerPixel(1000, 490, 42, 100, MOUSE_LOOK).yaw;
  const fast = lookPerPixel(1000, 490, 42, 5000, MOUSE_LOOK).yaw;
  assert.ok(fast > slow * 2);
  assert.ok(fast <= FOLLOW_CAMERA.dragSensitivity);
});

test("한 이벤트에 화면 짧은 변의 큰 몫을 건너뛴 움직임은 건너뜀(돌리지 않음), 보통의 빠른 끌기는 아님", () => {
  // 120Hz에서 초속 6000px로 끌어도 한 이벤트 50px
  assert.equal(dragJumped(50, 0, 1000, 490, MOUSE_LOOK), false);
  assert.equal(dragJumped(400, 0, 1000, 490, MOUSE_LOOK), true);
  assert.equal(dragJumped(0, 300, 390, 844, TOUCH_LOOK), true);
  assert.equal(dragJumped(40, 0, 390, 844, TOUCH_LOOK), false);
  assert.equal(dragJumped(400, 0, 0, 0, TOUCH_LOOK), false);
});

test("단추 없이 움직이는 마우스는 끌기를 끝내야 하고, 터치·펜은 해당하지 않음", () => {
  assert.equal(missedRelease("mouse", 0), true);
  assert.equal(missedRelease("mouse", 1), false);
  assert.equal(missedRelease("touch", 0), false);
  assert.equal(missedRelease("pen", 0), false);
});

// ---------- 방향 패드 ----------

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test("방향 패드: 가운데 쉬는 자리는 방향 없음, 그 밖은 더 벗어난 축의 팔 하나(화면 위 = 시점 위)", () => {
  const r = 60;
  assert.deepEqual(padDirection(0, 0, r, TOUCH_PAD), PAD_IDLE);
  assert.deepEqual(padDirection(TOUCH_PAD.deadZone * r * 0.9, 0, r, TOUCH_PAD), PAD_IDLE);
  assert.deepEqual(padDirection(0, -40, r, TOUCH_PAD), { turn: 0, tilt: 1 });
  assert.deepEqual(padDirection(0, 40, r, TOUCH_PAD), { turn: 0, tilt: -1 });
  assert.deepEqual(padDirection(-40, 0, r, TOUCH_PAD), { turn: -1, tilt: 0 });
  assert.deepEqual(padDirection(40, 0, r, TOUCH_PAD), { turn: 1, tilt: 0 });
  // 대각선 근처는 더 많이 벗어난 축 하나만
  assert.deepEqual(padDirection(30, -35, r, TOUCH_PAD), { turn: 0, tilt: 1 });
  assert.deepEqual(padDirection(-35, 30, r, TOUCH_PAD), { turn: -1, tilt: 0 });
  // 패드 밖으로 굴려 나가도 방향은 그대로
  assert.deepEqual(padDirection(200, 10, r, TOUCH_PAD), { turn: 1, tilt: 0 });
  assert.deepEqual(padDirection(10, 10, 0, TOUCH_PAD), PAD_IDLE);
});

test("방향 패드: 팔마다 누르는 자리는 44px 정사각형 이상(132px 패드에서 사분면 쐐기)", () => {
  const r = 66;
  // 위 팔의 쐐기 안에 44px 정사각형(x −22~22, y −66~−22)이 다 들어감
  for (let x = -22; x <= 22; x += 2) {
    for (let y = -66; y <= -22; y += 2) {
      if (Math.abs(x) === Math.abs(y)) continue; // 쐐기 경계(대각선 위)는 어느 쪽이어도 됨
      assert.deepEqual(padDirection(x, y, r, TOUCH_PAD), { turn: 0, tilt: 1 }, `${x},${y}`);
      assert.deepEqual(padDirection(-y, x, r, TOUCH_PAD), { turn: 1, tilt: 0 }, `${-y},${x}`);
    }
  }
});

test("방향 패드: 같은 방향으로 누른 시간을 세고, 떼거나 방향을 바꾸면 0부터", () => {
  let hold = PAD_HOLD_IDLE;
  hold = stepPadHold(hold, 1, 0.1);
  assert.deepEqual(hold, { turn: 1, seconds: 0 });
  hold = stepPadHold(hold, 1, 0.1);
  hold = stepPadHold(hold, 1, 0.1);
  near(hold.seconds, 0.2);
  hold = stepPadHold(hold, -1, 0.1);
  assert.deepEqual(hold, { turn: -1, seconds: 0 });
  assert.deepEqual(stepPadHold(hold, 0, 0.1), PAD_HOLD_IDLE);
});

test("방향 패드: 좌우 빠르기는 천천히 미는 끌기와 같게 시작해 오래 누르면 boost배, 키보드 Q·E를 넘지 않음", () => {
  const { width, height } = PHONE;
  const slowSwipe = touchYawPerPixel(width, height, PHONE_FOV, 0, TOUCH_LOOK) * TOUCH_PAD.swipeSpeed;
  const start = padTurnRate(width, height, PHONE_FOV, 0, TOUCH_PAD, TOUCH_LOOK);
  near(start, slowSwipe);
  // 세로 휴대폰: 약 0.48rad/s에서 시작(화면 폭을 1초 안쪽에)
  assert.ok(start > 0.4 && start < 0.56, `${start}`);
  near(padTurnRate(width, height, PHONE_FOV, TOUCH_PAD.rampDelay, TOUCH_PAD, TOUCH_LOOK), start);
  const full = padTurnRate(width, height, PHONE_FOV, TOUCH_PAD.rampDelay + TOUCH_PAD.rampTime, TOUCH_PAD, TOUCH_LOOK);
  near(full, start * TOUCH_PAD.boost);
  near(padTurnRate(width, height, PHONE_FOV, 60, TOUCH_PAD, TOUCH_LOOK), full);
  // 빨라지는 동안 줄지 않음
  let last = 0;
  for (let t = 0; t <= 2; t += 0.05) {
    const rate = padTurnRate(width, height, PHONE_FOV, t, TOUCH_PAD, TOUCH_LOOK);
    assert.ok(rate >= last - 1e-12);
    last = rate;
  }
  // 넓은 가로 화면에서도 상한
  const wide = followFov(2560 / 600, FOLLOW_CAMERA.fov, TOUCH_HUD.fov);
  assert.ok(padTurnRate(2560, 600, wide, 60, TOUCH_PAD, TOUCH_LOOK) <= FOLLOW_CAMERA.turnRate + 1e-12);
  assert.equal(padTurnRate(0, 844, PHONE_FOV, 0, TOUCH_PAD, TOUCH_LOOK), 0);
});
