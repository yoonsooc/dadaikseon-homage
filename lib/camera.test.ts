import assert from "node:assert/strict";
import { test } from "node:test";
import { CHASSIS_SIZE, CRT_DIMENSIONS, FIELD_CLUSTERS, INITIAL_MONITORS, SCREEN_CENTER, clusterViewPoint } from "../config/monitors.ts";
import { HALL } from "../config/hall.ts";
import { TOWER } from "../config/tower.ts";
import { CHARACTER, FOLLOW_CAMERA, FOLLOW_SMOOTH, TOUCH_HUD, WORLD } from "../config/world.ts";
import {
  aimRise,
  dragView,
  followFov,
  followOffset,
  followTravelYaw,
  slideInside,
  stepClear,
  turnView,
  wrapAngle,
  type ClearState,
  type FollowView,
} from "./camera.ts";
import { towerTiers } from "./tower.ts";

const DEGREES = Math.PI / 180;
/** 캐릭터 모형의 머리 끝(1.025m)에 걸을 때의 출렁임을 더한 높이 */
const HEAD_TOP = 1.05;
/** 넓은 화면과, 추적 카메라가 가장 멀리 물러나는 세로 화면(FOLLOW_CAMERA.maxPullback) */
const PULLBACKS = [1, FOLLOW_CAMERA.maxPullback];

// 필드 TV 묶음의 가운데 TV와, 받침 둘레의 걷는 길에서 그 묶음을 바라보는 자리. 전에는 미래 세계의 시작 지점(WORLD.spawn) 정면에
// 한 대(FLD_01)가 서 있었지만 TV를 묶음으로 다시 세우며 그 자리가 없어져, 같은 구도 검사를 "묶음을 바라보는 자리에 선 캐릭터"로 옮겼습니다.
const FRONT_CLUSTER = FIELD_CLUSTERS[0];
const FRONT_TV = INITIAL_MONITORS.find((monitor) => monitor.id === FRONT_CLUSTER.members.find((member) => member.slot === 0)!.id)!;
const SCREEN_BOTTOM = FRONT_TV.position[1] + (SCREEN_CENTER[1] - CRT_DIMENSIONS.screenHeight / 2) * FRONT_TV.scale;
/** 바라보는 자리의 캐릭터에서 그 화면(앞면)까지의 거리 */
const SCREEN_AHEAD = (() => {
  const view = clusterViewPoint(FRONT_CLUSTER);
  return Math.hypot(FRONT_TV.position[0] - view.x, FRONT_TV.position[2] - view.z) - SCREEN_CENTER[2] * FRONT_TV.scale;
})();

// 타워: 단별 치수, TV가 쌓인 꼭대기, 첨탑 끝, 맨 아래 단의 바깥 반지름
const TIERS = towerTiers(TOWER, { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] });
const TOWER_TOP = TIERS.at(-1)!.yMax;
const SPIRE_TOP = TOWER_TOP + TOWER.antenna.height;
const TOWER_FOOT = TIERS[0].outerRadius;

/**
 * 바닥에 선 캐릭터를 뒤에서 보는 추적 카메라를 옆에서 본 단면. CameraRig와 같은 순서로 계산합니다:
 * followOffset으로 카메라 자리를 잡고, 겨누는 높이(aimHeight)를 aimRise로 올린 뒤 그 점을 바라봅니다.
 * screenY(ahead, height)는 캐릭터 앞 ahead m, 높이 height인 점이 화면 세로의 어디에 오는지입니다(아래 끝 -1, 위 끝 +1).
 */
function sideView(pitch: number, pullback: number, fov: number = FOLLOW_CAMERA.fov) {
  const halfFov = (fov / 2) * DEGREES;
  const { back, up } = followOffset(pitch, FOLLOW_CAMERA.distance * pullback, FOLLOW_CAMERA.lookHeight);
  const y = FOLLOW_CAMERA.lookHeight + up;
  /** 수평 기준 시선 각(위가 +) */
  const gaze = Math.atan2(aimRise(pitch, FOLLOW_CAMERA.aimHeight - y, back), back);
  const screenY = (ahead: number, height: number) =>
    Math.tan(Math.atan2(height - y, ahead + back) - gaze) / Math.tan(halfFov);
  /** 카메라에서 (ahead, height)로 가는 시선이 캐릭터 자리(ahead = 0)를 지나는 높이 */
  const sightAtCharacter = (ahead: number, height: number) => y + (height - y) * (back / (back + ahead));
  return { back, y, gaze, screenY, sightAtCharacter };
}

test("시작 시선은 수평에 가깝다: 수평에서 3° 안쪽으로만 아래를 본다", () => {
  const { gaze, y } = sideView(FOLLOW_CAMERA.pitch, 1);
  assert.ok(gaze <= 0 && gaze > -3 * DEGREES, `시선 ${(gaze / DEGREES).toFixed(2)}°`);
  assert.ok(y > 2 && y < 3, `카메라 높이 ${y.toFixed(2)}m`);
});

test("필드 TV 묶음을 바라보는 자리에서 가운데 TV의 화면은 캐릭터 머리 위로 다 보인다", () => {
  for (const pullback of PULLBACKS) {
    const view = sideView(FOLLOW_CAMERA.pitch, pullback);
    const sight = view.sightAtCharacter(SCREEN_AHEAD, SCREEN_BOTTOM);
    assert.ok(sight > HEAD_TOP + 0.03, `물러남 ${pullback}: 화면 아래 끝으로 가는 시선이 머리 자리에서 ${sight.toFixed(3)}m`);
    assert.ok(view.screenY(SCREEN_AHEAD, SCREEN_BOTTOM) > view.screenY(0, HEAD_TOP));
  }
});

test("시작 화면에 캐릭터의 발과 타워의 밑동이 함께 들어오고, 꼭대기는 올려다봐야 보인다", () => {
  const towerAhead = WORLD.spawn.z - TOWER.tiers[0].radius; // 캐릭터에서 맨 아래 단의 앞면까지
  for (const pullback of PULLBACKS) {
    const view = sideView(FOLLOW_CAMERA.pitch, pullback);
    const feet = view.screenY(0, 0);
    assert.ok(feet > -0.95, `물러남 ${pullback}: 발 ${feet.toFixed(3)}`);
    assert.ok(view.screenY(towerAhead, 0) > feet, "타워 밑동이 캐릭터의 발보다 위에 보인다");
    const firstTier = view.screenY(towerAhead, TIERS[0].yMax);
    assert.ok(firstTier < 0.9, `물러남 ${pullback}: 맨 아래 단의 윗면 ${firstTier.toFixed(3)}`);
    // 첨탑 끝은 화면 위로 나가 있습니다(타워가 시야각보다 높습니다).
    assert.ok(view.screenY(WORLD.spawn.z, SPIRE_TOP) > 1);
  }
});

test("궤도의 아래쪽 끝에서 카메라는 바닥 바로 위까지 내려오고, 그 아래로는 가지 않는다", () => {
  const { minPitch, orbitMinPitch, minHeight } = FOLLOW_CAMERA;
  assert.ok(minPitch < orbitMinPitch, "올려다보기 구간이 있어야 한다");
  for (const pullback of PULLBACKS) {
    for (const pitch of [orbitMinPitch, (orbitMinPitch + minPitch) / 2, minPitch]) {
      const { y } = sideView(pitch, pullback);
      assert.ok(y >= minHeight - 1e-9, `물러남 ${pullback}, pitch ${pitch}: 카메라 높이 ${y.toFixed(3)}m`);
    }
  }
  // 넓은 화면에서는 궤도의 끝이 바닥 바로 위에 닿습니다(범위를 남기지 않고 다 씁니다).
  const { y, gaze } = sideView(orbitMinPitch, 1);
  assert.ok(y < minHeight + 0.1, `카메라 높이 ${y.toFixed(3)}m`);
  assert.ok(gaze > 15 * DEGREES && gaze < 20 * DEGREES, `궤도 끝의 시선 ${(gaze / DEGREES).toFixed(1)}°`);
});

test("올려다보기 구간에서는 카메라는 그 자리에 있고 시선만 내려간 pitch만큼 올라간다", () => {
  const { minPitch, orbitMinPitch } = FOLLOW_CAMERA;
  for (const pullback of PULLBACKS) {
    const edge = sideView(orbitMinPitch, pullback);
    let previous = edge.gaze;
    for (let step = 1; step <= 20; step++) {
      const pitch = orbitMinPitch + ((minPitch - orbitMinPitch) * step) / 20;
      const view = sideView(pitch, pullback);
      assert.equal(view.y, edge.y);
      assert.equal(view.back, edge.back);
      assert.ok(view.gaze > previous, `물러남 ${pullback}, pitch ${pitch.toFixed(3)}`);
      assert.ok(Math.abs(view.gaze - edge.gaze - (orbitMinPitch - pitch)) < 1e-9);
      previous = view.gaze;
    }
  }
  // 가장 올려다본 시선: 넓은 화면에서 55° 이상이고, 수직에는 닿지 않습니다.
  const top = sideView(minPitch, 1).gaze / DEGREES;
  assert.ok(top > 55 && top < 75, `가장 올려다본 시선 ${top.toFixed(1)}°`);
});

test("R을 누르고 있는 동안 시점은 튀지 않는다: 프레임마다 시선과 카메라 자리가 조금씩만 바뀐다", () => {
  for (const pullback of PULLBACKS) {
    let view: FollowView = { yaw: Math.PI, pitch: FOLLOW_CAMERA.maxPitch };
    let before = sideView(view.pitch, pullback);
    let frames = 0;
    while (view.pitch > FOLLOW_CAMERA.minPitch) {
      view = turnView(view, { turn: 0, tilt: 1 }, 1 / 60);
      const after = sideView(view.pitch, pullback);
      const turned = (after.gaze - before.gaze) / DEGREES;
      const moved = Math.hypot(after.back - before.back, after.y - before.y);
      // 궤도 구간과 올려다보기 구간의 경계를 지날 때도 같은 한도 안입니다.
      assert.ok(turned > -1e-9 && turned < 1.2, `물러남 ${pullback}, pitch ${view.pitch.toFixed(3)}: 시선이 ${turned.toFixed(2)}° 바뀜`);
      assert.ok(moved < 0.2, `물러남 ${pullback}, pitch ${view.pitch.toFixed(3)}: 카메라가 ${moved.toFixed(3)}m 움직임`);
      before = after;
      frames++;
    }
    // 끝에서 끝까지 약 2.2초
    assert.ok(frames > 100 && frames < 200, `${frames}프레임`);
  }
});

test("가장 올려다보면 시작 지점에서도 타워 발치에서도 첨탑 끝이 화면 안에 들어온다", () => {
  const spots: Array<[string, number]> = [
    ["시작 지점", WORLD.spawn.z],
    ["맨 아래 단 앞 2m", TOWER_FOOT + 2],
    ["맨 아래 단에 붙어 선 자리", TOWER_FOOT + CHARACTER.radius],
  ];
  for (const pullback of PULLBACKS) {
    const view = sideView(FOLLOW_CAMERA.minPitch, pullback);
    for (const [name, ahead] of spots) {
      const spire = view.screenY(ahead, SPIRE_TOP);
      assert.ok(Math.abs(spire) < 0.95, `물러남 ${pullback}, ${name}: 첨탑 끝 ${spire.toFixed(3)}`);
      // 그 시선이 타워의 단에 가리지 않습니다: 각 단의 윗면 높이에서 시선은 그 단의 바깥을 지납니다.
      for (const tier of TIERS) {
        const reach = ((ahead + view.back) * (SPIRE_TOP - tier.yMax)) / (SPIRE_TOP - view.y);
        assert.ok(reach > tier.outerRadius, `물러남 ${pullback}, ${name}: 단 ${tier.index}에 가림`);
      }
    }
  }
  // 시작 시선 그대로면 발치에서는 TV가 쌓인 꼭대기도 화면 밖입니다.
  assert.ok(sideView(FOLLOW_CAMERA.pitch, 1).screenY(TOWER_FOOT + 2, TOWER_TOP) > 1);
  // 궤도만으로는(올려다보기 구간이 없던 때의 한계) 발치에서 첨탑 끝이 보이지 않습니다.
  assert.ok(sideView(FOLLOW_CAMERA.orbitMinPitch, 1).screenY(TOWER_FOOT + 2, SPIRE_TOP) > 1);
});

test("aimRise는 궤도 구간에서는 겨누는 높이를 그대로 두고, 올려다보기 구간에서는 내려간 pitch만큼 시선을 올린다", () => {
  const { orbitMinPitch } = FOLLOW_CAMERA;
  assert.equal(aimRise(FOLLOW_CAMERA.pitch, 1.2, 5), 1.2);
  assert.equal(aimRise(orbitMinPitch, 1.2, 5), 1.2);
  const raised = aimRise(orbitMinPitch - 0.3, 1.2, 5);
  assert.ok(Math.abs(Math.atan2(raised, 5) - (Math.atan2(1.2, 5) + 0.3)) < 1e-12);
  // 경계의 양쪽이 이어집니다.
  assert.ok(Math.abs(aimRise(orbitMinPitch - 1e-6, 1.2, 5) - 1.2) < 1e-4);
  // 아무리 내려도 시선은 수직에 닿지 않습니다.
  const steep = aimRise(-10, 1.2, 5);
  assert.ok(Number.isFinite(steep) && Math.atan2(steep, 5) < 85 * DEGREES);
});

test("Q/E는 시점을 좌우로 돌리고 R/F는 위아래 한계에서 멈춘다", () => {
  const start: FollowView = { yaw: Math.PI, pitch: FOLLOW_CAMERA.pitch };
  const left = turnView(start, { turn: -1, tilt: 0 }, 0.5);
  const right = turnView(start, { turn: 1, tilt: 0 }, 0.5);
  assert.ok(Math.abs(left.yaw - (Math.PI + FOLLOW_CAMERA.turnRate * 0.5)) < 1e-9);
  assert.ok(Math.abs(right.yaw - (Math.PI - FOLLOW_CAMERA.turnRate * 0.5)) < 1e-9);
  assert.equal(left.pitch, start.pitch);

  const up = turnView(start, { turn: 0, tilt: 1 }, 0.1);
  assert.ok(up.pitch < start.pitch, "위를 보면 카메라가 내려간다");
  assert.equal(up.yaw, start.yaw);

  let view = start;
  for (let frame = 0; frame < 600; frame++) view = turnView(view, { turn: 0, tilt: 1 }, 1 / 60);
  assert.equal(view.pitch, FOLLOW_CAMERA.minPitch);
  for (let frame = 0; frame < 600; frame++) view = turnView(view, { turn: 0, tilt: -1 }, 1 / 60);
  assert.equal(view.pitch, FOLLOW_CAMERA.maxPitch);
  // 받은 값은 고치지 않습니다.
  assert.deepEqual(start, { yaw: Math.PI, pitch: FOLLOW_CAMERA.pitch });
});

test("드래그는 끄는 쪽을 보고, 같은 한계에서 멈춘다", () => {
  const start = { yaw: 0, pitch: FOLLOW_CAMERA.pitch };
  const dragged = dragView(start, 100, 40);
  assert.ok(Math.abs(dragged.yaw + 100 * FOLLOW_CAMERA.dragSensitivity) < 1e-9, "오른쪽으로 끌면 오른쪽(yaw 감소)");
  assert.ok(Math.abs(dragged.pitch - (start.pitch + 40 * FOLLOW_CAMERA.dragSensitivity)) < 1e-9, "아래로 끌면 아래");
  assert.equal(dragView(start, 0, -5000).pitch, FOLLOW_CAMERA.minPitch);
  assert.equal(dragView(start, 0, 5000).pitch, FOLLOW_CAMERA.maxPitch);
});

/** 가장 좁은 세로 화면(390×844)의 시야각. 그 화면에서 추적 카메라는 가장 멀리(FOLLOW_CAMERA.maxPullback배) 물러납니다. */
const PHONE_FOV = followFov(390 / 844, FOLLOW_CAMERA.fov, TOUCH_HUD.fov);

test("세로 화면만 시야각을 조금 넓히고, 가로 화면은 그대로다", () => {
  assert.equal(followFov(16 / 9, FOLLOW_CAMERA.fov, TOUCH_HUD.fov), FOLLOW_CAMERA.fov);
  assert.equal(followFov(1, FOLLOW_CAMERA.fov, TOUCH_HUD.fov), FOLLOW_CAMERA.fov);
  const mid = followFov(0.75, FOLLOW_CAMERA.fov, TOUCH_HUD.fov);
  assert.ok(mid > FOLLOW_CAMERA.fov && mid < TOUCH_HUD.fov.max);
  assert.equal(PHONE_FOV, TOUCH_HUD.fov.max);
  // 조금만: 13° 넘게 넓히지 않고(홀을 키우며 휴대폰 카메라를 당긴 만큼 넓힘, 사용자 결정), 화면 비가 좁아질수록 줄지 않는다
  assert.ok(TOUCH_HUD.fov.max - FOLLOW_CAMERA.fov > 0 && TOUCH_HUD.fov.max - FOLLOW_CAMERA.fov <= 13);
  let last = 0;
  for (let aspect = 1.2; aspect >= 0.3; aspect -= 0.05) {
    const fov = followFov(aspect, FOLLOW_CAMERA.fov, TOUCH_HUD.fov);
    assert.ok(fov >= last - 1e-9);
    last = fov;
  }
  // 휴대폰 세로 화면의 가로 시야: 42°에서 약 20°였던 것이 23° 넘게
  const horizontal = (fov: number) => (2 * Math.atan(Math.tan((fov / 2) * DEGREES) * (390 / 844))) / DEGREES;
  assert.ok(horizontal(FOLLOW_CAMERA.fov) < 21 && horizontal(PHONE_FOV) > 23, `${horizontal(PHONE_FOV).toFixed(1)}°`);
});

test("넓힌 세로 화면에서도 시작 구도가 지켜진다: 발과 타워 밑동이 보이고, 첨탑 끝은 올려다봐야 보인다", () => {
  const towerAhead = WORLD.spawn.z - TOWER.tiers[0].radius;
  const view = sideView(FOLLOW_CAMERA.pitch, 1.5, PHONE_FOV);
  const feet = view.screenY(0, 0);
  assert.ok(feet > -0.95, `발 ${feet.toFixed(3)}`);
  assert.ok(view.screenY(towerAhead, 0) > feet);
  assert.ok(view.screenY(towerAhead, TIERS[0].yMax) < 0.9);
  assert.ok(view.screenY(WORLD.spawn.z, SPIRE_TOP) > 1, "첨탑 끝은 화면 위로 나가 있다");
  const sight = view.sightAtCharacter(SCREEN_AHEAD, SCREEN_BOTTOM);
  assert.ok(sight > HEAD_TOP + 0.03, `정면 TV 화면 아래 끝으로 가는 시선 ${sight.toFixed(3)}m`);
});


// 경사로 카메라 흔들림: 막힘 비율은 빠르게 당기되 한 프레임에 붙지 않고, 번갈아 막혀도 들락날락하지 않습니다.
const FRAME = 1 / 60;
const TUNE = FOLLOW_SMOOTH.clear;

test("막히면 한 프레임에 붙지 않고 서너 프레임 안에 거의 다 당깁니다", () => {
  let state: ClearState = { value: 1, held: 1, hold: 0 };
  state = stepClear(state, 0.4, FRAME, TUNE);
  assert.ok(state.value < 1 && state.value > 0.4 + 0.6 * 0.5, `첫 프레임 ${state.value}`);
  for (let i = 0; i < 3; i++) state = stepClear(state, 0.4, FRAME, TUNE);
  assert.ok(state.value - 0.4 < 0.6 * 0.15, `네 프레임 뒤 ${state.value}`);
});

test("번갈아 막혀도 붙잡아 두어 물러났다 당겨지기를 되풀이하지 않습니다", () => {
  let state: ClearState = { value: 1, held: 1, hold: 0 };
  let low = Infinity;
  let high = 0;
  for (let i = 0; i < 180; i++) {
    // 0.1초마다 0.4와 0.6을 오감(16칸 판정이 한 칸씩 들락날락하는 경우)
    const open = Math.floor(i / 6) % 2 === 0 ? 0.4 : 0.6;
    state = stepClear(state, open, FRAME, TUNE);
    if (i >= 12) {
      low = Math.min(low, state.value);
      high = Math.max(high, state.value);
    }
  }
  assert.ok(high - low < 0.01, `흔들림 ${low}~${high}`);
});

test("풀리면 붙잡는 시간 뒤에 천천히 물러나 결국 다 돌아갑니다", () => {
  let state: ClearState = { value: 1, held: 1, hold: 0 };
  for (let i = 0; i < 30; i++) state = stepClear(state, 0.4, FRAME, TUNE);
  const pulled = state.value;
  for (let t = 0; t < TUNE.hold - 0.05; t += FRAME) state = stepClear(state, 1, FRAME, TUNE);
  assert.ok(Math.abs(state.value - pulled) < 1e-3, "붙잡는 동안은 그대로");
  let biggest = 0;
  for (let t = 0; t < 2; t += FRAME) {
    const before = state.value;
    state = stepClear(state, 1, FRAME, TUNE);
    biggest = Math.max(biggest, state.value - before);
  }
  assert.ok(state.value > 0.97, `2초 뒤 ${state.value}`);
  // 6.6m 거리에서 한 프레임에 0.3m 넘게 물러나지 않음
  assert.ok(biggest * FOLLOW_CAMERA.distance < 0.3, `가장 큰 한 걸음 ${biggest}`);
});

test("벽 밖으로 나갈 자리는 같은 거리를 지킨 채 벽을 따라 안쪽으로 비껴 섭니다", () => {
  const radius = 15.75;
  const inside = { x: 5, y: 2, z: 5 };
  assert.deepEqual(slideInside({ x: 0, y: 1, z: 0 }, inside, radius, 0.52), inside);
  // 벽에 붙어(15.76m) 접선 방향을 보는 캐릭터: 바로 뒤 자리는 반지름 약 17m로 벽 밖
  const pivot = { x: 15.76, y: 1.45, z: 0 };
  const desired = { x: 15.76, y: 2.4, z: 6.5 };
  const slid = slideInside(pivot, desired, radius, 0.52);
  assert.ok(Math.hypot(slid.x, slid.z) <= radius + 1e-6, `반지름 ${Math.hypot(slid.x, slid.z)}`);
  assert.ok(Math.abs(Math.hypot(slid.x - pivot.x, slid.z - pivot.z) - 6.5) < 1e-6, "수평 거리 그대로");
  assert.equal(slid.y, desired.y);
  const swing = Math.abs(wrapAngle(Math.atan2(slid.x - pivot.x, slid.z - pivot.z) - Math.atan2(0, 6.5)));
  assert.ok(swing > 0.1 && swing < 0.3, `비낀 각 ${swing}`);
  // 벽을 등지고 탑을 보는 캐릭터: 바로 뒤는 벽 너머 6.5m. 비끼는 각은 상한에서 멈추고 나머지는 당기기에 맡김
  const back = slideInside(pivot, { x: 22.26, y: 2.4, z: 0 }, radius, 0.52);
  const turned = Math.abs(wrapAngle(Math.atan2(back.x - pivot.x, back.z - pivot.z) - Math.PI / 2));
  assert.ok(Math.abs(turned - 0.52) < 1e-6, `상한 ${turned}`);
});

test("벽을 등지고 탑을 볼 때 시점이 바깥 방향을 가로질러도 카메라가 왼쪽 끝 ↔ 오른쪽 끝으로 건너뛰지 않습니다", () => {
  // 원작 홀에서 탑과 벽 사이의 캐릭터가 탑을 보면 카메라 자리가 바로 뒤(벽 너머)라, 비낄 쪽이 옆 성분의 부호로만 정해지면
  // 아주 작은 흔들림에 한 프레임 사이 약 2 × maxSwing을 건너뛰었습니다(탑이 화면 오른쪽 ↔ 왼쪽으로 튐).
  const radius = HALL.wallRadius - FOLLOW_SMOOTH.wall.inset;
  const pivot = { x: 13, y: 1.45, z: 0 };
  const back = 6.5;
  const at = (yaw: number, blend: number) =>
    slideInside(pivot, { x: pivot.x + Math.sin(yaw) * back, y: 2.4, z: pivot.z + Math.cos(yaw) * back }, radius, FOLLOW_SMOOTH.wall.maxSwing, blend);
  const outward = Math.PI / 2; // +x(바깥) 방향
  const step = 0.001;
  const largestStep = (blend: number) => {
    let prev = at(outward - 0.4, blend);
    let largest = 0;
    for (let yaw = outward - 0.4 + step; yaw <= outward + 0.4; yaw += step) {
      const next = at(yaw, blend);
      largest = Math.max(largest, Math.hypot(next.x - prev.x, next.z - prev.z));
      prev = next;
    }
    return largest;
  };
  assert.ok(largestStep(0) > 3, "섞지 않으면 건너뜀(옛 동작)");
  const smooth = largestStep(FOLLOW_SMOOTH.wall.blend);
  // 시점 0.001rad마다 카메라가 움직이는 거리. 6.5m 둘레를 그대로 돌 때(약 0.0065m)의 몇 배 안
  assert.ok(smooth < 0.05, `가장 큰 한 걸음 ${smooth}`);
  // 바깥 방향 바로 뒤면 비끼지 않고 같은 방향으로 벽 안쪽까지 당김
  const straight = at(outward, FOLLOW_SMOOTH.wall.blend);
  assert.ok(Math.abs(straight.z) < 1e-9 && Math.abs(Math.hypot(straight.x, straight.z) - radius) < 1e-6);
  // 옆 성분이 섞는 폭보다 크면 예전처럼 비껴 선 자리 그대로
  const wide = outward + 0.6;
  assert.deepEqual(at(wide, FOLLOW_SMOOTH.wall.blend), at(wide, 0));
});

const TRAVEL = FOLLOW_SMOOTH.travel;
const FORWARD = { forward: 1, right: 0 };

test("앞으로 걸으면 시점이 가는 방향으로 돌되 초당 상한을 넘지 않습니다", () => {
  const speed = 3.2;
  const travel = 0.8;
  const vx = Math.sin(travel) * speed;
  const vz = Math.cos(travel) * speed;
  const once = followTravelYaw(0, vx, vz, FORWARD, 10, FRAME, TRAVEL);
  assert.ok(once > 0 && once <= TRAVEL.maxRate * FRAME + 1e-12, `한 프레임 ${once}`);
  let yaw = 0;
  for (let t = 0; t < 3; t += FRAME) yaw = followTravelYaw(yaw, vx, vz, FORWARD, 10, FRAME, TRAVEL);
  assert.ok(Math.abs(yaw - travel) < 0.02, `3초 뒤 ${yaw}`);
  // ±π를 넘는 쪽으로도 짧은 길로 돎
  const across = followTravelYaw(3.1, Math.sin(-3.1) * speed, Math.cos(-3.1) * speed, FORWARD, 10, FRAME, TRAVEL);
  assert.ok(across > 3.1, `짧은 길 ${across}`);
});

test("드래그 중·직후, 옆걸음·뒷걸음, 느린 걸음과 순간 이동에서는 시점을 돌리지 않습니다", () => {
  const vx = Math.sin(0.5) * 3.2;
  const vz = Math.cos(0.5) * 3.2;
  assert.equal(followTravelYaw(0, vx, vz, FORWARD, 0, FRAME, TRAVEL), 0, "드래그 중");
  assert.equal(followTravelYaw(0, vx, vz, FORWARD, TRAVEL.resume - 0.1, FRAME, TRAVEL), 0, "드래그 직후");
  assert.equal(followTravelYaw(0, vx, vz, { forward: 1, right: 1 }, 10, FRAME, TRAVEL), 0, "대각선 걸음");
  assert.equal(followTravelYaw(0, vx, vz, { forward: -1, right: 0 }, 10, FRAME, TRAVEL), 0, "뒷걸음");
  assert.equal(followTravelYaw(0, -vx, -vz, FORWARD, 10, FRAME, TRAVEL), 0, "뒤로 밀림");
  assert.equal(followTravelYaw(0, vx * 0.1, vz * 0.1, FORWARD, 10, FRAME, TRAVEL), 0, "거의 멈춤");
  assert.equal(followTravelYaw(0, vx * 10, vz * 10, FORWARD, 10, FRAME, TRAVEL), 0, "순간 이동");
});

test("홀 시작 자리에서 추적 카메라가 넓은 화면·세로 휴대폰 모두 벽 안에 선다(시기마다 거리가 바뀌지 않음)", () => {
  // 시작 자리는 탑을 바라보므로 카메라는 축에서 바깥(+z) 쪽으로 물러납니다. 벽 안쪽 면에서 inset만큼 안에 들어와야
  // 비껴 서거나 당기지 않아, 벽이 없는 미래 세계와 같은 거리로 보입니다.
  const limit = HALL.wallRadius - FOLLOW_SMOOTH.wall.inset;
  for (const pullback of PULLBACKS) {
    const { back } = followOffset(FOLLOW_CAMERA.pitch, FOLLOW_CAMERA.distance * pullback, FOLLOW_CAMERA.lookHeight);
    const r = Math.hypot(HALL.spawn.x, HALL.spawn.z) + back;
    assert.ok(r < limit, `배율 ${pullback}: 카메라 ${r.toFixed(2)}m, 한도 ${limit}m`);
  }
});
