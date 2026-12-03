import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL, HALL_SHAFT, RAMP } from "../config/hall.ts";
import { CHARACTER, FOLLOW_CAMERA, FOLLOW_SMOOTH, WORLD } from "../config/world.ts";
import { FOLLOW_MIN_CLEAR, followRig, followTravelYaw, slideInside, stepClear, type ClearState } from "./camera.ts";
import { advanceCharacter, clearFraction, type CharacterState } from "./character.ts";
import {
  RAMP_OUTER,
  RAMP_SWEEP,
  baseSweep,
  hallClearFraction,
  hallWalkArea,
  onRamp as standsOnRamp,
  outsideHall,
  rampBlocks,
  rampEndCollider,
  rampFloor,
  rampHeightAt,
  rampSweeps,
  dustAt,
  dustMotes,
  rescuePoint,
  shaftPoint,
} from "./hall.ts";
import { buildOriginalTower, originalTowerColliders } from "./originalTower.ts";

const MID = RAMP.innerRadius + RAMP.width / 2;
/** 경사로 가운데 줄에서 돈 각 sweep의 자리 */
const onRamp = (sweep: number, r = MID) => {
  const angle = RAMP.startAngle + RAMP.direction * sweep;
  return { x: Math.sin(angle) * r, z: Math.cos(angle) * r };
};
const HALL_AREA = hallWalkArea(CHARACTER, true, WORLD.radius);
const COLLIDERS = originalTowerColliders(buildOriginalTower());

test("경사로: 2.5바퀴에 15m, 기울기 약 6%, 바닥(0m)에서 시작", () => {
  assert.equal(rampHeightAt(0), 0);
  assert.ok(Math.abs(rampHeightAt(RAMP_SWEEP) - 15) < 1e-9);
  const slope = RAMP.rise / (RAMP_SWEEP * MID);
  assert.ok(slope > 0.055 && slope < 0.065, `기울기 ${slope}`);
  // 폭 4.5m라 바깥 끝이 홀 벽(18m)에 붙음(사용자 결정). 홀을 16m에서 18m로 키우며 안쪽 끝도 11.5m에서 13.5m로 옮김
  assert.equal(RAMP_OUTER, HALL.wallRadius);
  assert.equal(RAMP.innerRadius, 13.5);
  // 시작 방위의 sweep은 0, 한 바퀴 돌면 6m 위에 다음 바퀴
  const start = onRamp(0.001);
  assert.ok(baseSweep(start.x, start.z) < 0.01);
  const heights = rampSweeps(start.x, start.z).map(rampHeightAt);
  assert.equal(heights.length, 3);
  assert.ok(Math.abs(heights[1] - heights[0] - 6) < 1e-6);
});

test("겹친 바퀴: 캐릭터 높이 바로 아래 바퀴가 바닥으로 골라짐", () => {
  const p = onRamp(Math.PI / 2); // 첫 바퀴 1.5m, 둘째 7.5m, 셋째 13.5m
  const [h0, h1, h2] = rampSweeps(p.x, p.z).map(rampHeightAt);
  assert.ok(Math.abs(h0 - 1.5) < 1e-9 && Math.abs(h1 - 7.5) < 1e-9 && Math.abs(h2 - 13.5) < 1e-9);
  assert.equal(rampFloor(p.x, p.z, 0, CHARACTER.stepHeight), -Infinity); // 1층 바닥에 선 캐릭터: 경사로는 머리 위
  assert.ok(Math.abs(rampFloor(p.x, p.z, h0, CHARACTER.stepHeight) - h0) < 1e-9);
  assert.ok(Math.abs(rampFloor(p.x, p.z, h1 + 0.02, CHARACTER.stepHeight) - h1) < 1e-9);
  assert.ok(Math.abs(rampFloor(p.x, p.z, 12, CHARACTER.stepHeight) - h1) < 1e-9); // 공중 12m: 바로 아래인 둘째 바퀴
  assert.ok(Math.abs(rampFloor(p.x, p.z, 20, CHARACTER.stepHeight) - h2) < 1e-9);
  // 경사로 밖(탑과 경사로 사이)은 바닥이 없음
  const inside = onRamp(Math.PI / 2, RAMP.innerRadius - 1);
  assert.equal(rampFloor(inside.x, inside.z, 5, CHARACTER.stepHeight), -Infinity);
});

test("옆면: 낮은 경사로의 옆과 난간벽은 막고, 머리 위 바퀴 아래는 지나감. 처음부터 안에 있으면 빠져나감", () => {
  const { stepHeight, height, radius } = CHARACTER;
  const low = onRamp(0.3); // 높이 약 0.29m: 1층 바닥에서 옆으로 들어가면 막힘
  assert.ok(rampBlocks(low.x, low.z, 0, stepHeight, height, radius));
  const high = onRamp(Math.PI); // 높이 3m: 아래로 지나감
  assert.ok(!rampBlocks(high.x, high.z, 0, stepHeight, height, radius));
  // 경사로 위에서 난간벽 쪽으로 붙으면 막힘
  const rail = onRamp(2, RAMP.innerRadius + 0.05);
  assert.ok(rampBlocks(rail.x, rail.z, rampHeightAt(2), stepHeight, height, radius));
  // 경사로 면 위(가운데)는 막지 않음
  const middle = onRamp(2);
  assert.ok(!rampBlocks(middle.x, middle.z, rampHeightAt(2), stepHeight, height, radius));
});

/** 경사로 가운데를 따라 sweep 방향으로 걷게 하는 입력(접선 방향) */
function along(state: CharacterState, sign = 1) {
  const angle = Math.atan2(state.x, state.z);
  // 방위가 늘어나는 방향의 접선: (cos, -sin). 반지름이 가운데에서 벗어나면 조금 되돌림
  const r = Math.hypot(state.x, state.z);
  const pull = (MID - r) * 0.8;
  return {
    moveX: sign * RAMP.direction * Math.cos(angle) + Math.sin(angle) * pull,
    moveZ: -sign * RAMP.direction * Math.sin(angle) + Math.cos(angle) * pull,
    run: true,
  };
}

test("경사로를 끝까지 걸어 올라 15m에 닿고, 끝의 막이 벽에 막혀 떨어지지 않음. 되돌아 내려오면 바닥", () => {
  const start = onRamp(0.05);
  let state: CharacterState = { x: start.x, y: 0, z: start.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  const endWall = rampEndCollider();
  let airborne = 0;
  let peak = 0;
  for (let i = 0; i < 60 * 60; i++) {
    state = advanceCharacter(state, along(state), () => false, [...COLLIDERS, endWall], CHARACTER, HALL_AREA, 1 / 60);
    if (!state.grounded) airborne++;
    peak = Math.max(peak, state.y);
  }
  assert.ok(Math.abs(state.y - 15) < 0.15, `끝 높이 ${state.y}`);
  assert.ok(peak < 15.2);
  // 달려 내려가는 동안처럼 오르는 동안에도 땅에서 떨어지지 않음(공중 점프로 세지 않음)
  assert.ok(airborne < 5, `공중 스텝 ${airborne}`);
  for (let i = 0; i < 60 * 50; i++) {
    state = advanceCharacter(state, along(state, -1), () => false, [...COLLIDERS, endWall], CHARACTER, HALL_AREA, 1 / 60);
    if (!state.grounded) airborne++;
  }
  assert.ok(state.y < 0.5, `내려온 높이 ${state.y}`);
  assert.ok(airborne < 10, `내려오는 동안 공중 스텝 ${airborne}`);
});

test("홀 벽이 걷는 경계, 탑 안으로 들어가지 못함", () => {
  let state: CharacterState = { x: 0, y: 0, z: 9, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  for (let i = 0; i < 400; i++) {
    state = advanceCharacter(state, { moveX: 0, moveZ: -1, run: true }, () => false, COLLIDERS, CHARACTER, HALL_AREA, 1 / 60);
  }
  assert.ok(Math.hypot(state.x, state.z) > 4.3, `탑 안 ${Math.hypot(state.x, state.z)}`);
  // 경사로가 머리 위로 높은 방위(−z 쪽 경사로 아래가 아닌 +z, 4.5m)로 벽까지 달림
  state = { ...state, x: 0, z: 9, vx: 0, vz: 0 };
  for (let i = 0; i < 600; i++) {
    state = advanceCharacter(state, { moveX: 0, moveZ: 1, run: true }, () => false, COLLIDERS, CHARACTER, HALL_AREA, 1 / 60);
  }
  assert.ok(Math.hypot(state.x, state.z) <= HALL.wallRadius - CHARACTER.radius + 1e-9);
  assert.ok(Math.hypot(state.x, state.z) > HALL.wallRadius - 0.5, `벽까지 ${Math.hypot(state.x, state.z)}`);
});

test("카메라 가림: 홀 벽·천장·경사로 판이 막고, 탑과 경사로 사이의 빈 곳은 막지 않음", () => {
  const pivot = { x: 0, y: 1.45, z: 9 };
  assert.equal(hallClearFraction(pivot, { x: 0, y: 2.4, z: 13 }, true, true), 1);
  assert.ok(hallClearFraction(pivot, { x: 0, y: 2.4, z: 18 }, true, true) < 1, "벽 밖");
  assert.ok(hallClearFraction(pivot, { x: 0, y: 23, z: 9 }, true, true) < 1, "천장 위");
  assert.equal(hallClearFraction(pivot, { x: 0, y: 23, z: 9 }, false, true), 1, "미래 세계에는 천장이 없음");
  // +z 방위의 경사로 첫 바퀴는 4.5m: 그 판을 지나는 선은 막힘
  assert.ok(hallClearFraction(pivot, { x: 0, y: 6, z: 14 }, true, true) < 1, "경사로 판");
  // 시작 자리의 추적 카메라(뒤 6.53m, 높이 약 2.44m)는 막히지 않음
  assert.equal(hallClearFraction(pivot, { x: 0, y: 2.44, z: HALL.spawn.z + 6.53 }, true, true), 1);
});

test("홀 밖에서 돌아올 때: 같은 방위의 탑과 경사로 사이 바닥(10.6m)으로, 그 자리는 경사로에 막히지 않음", () => {
  for (let a = 0; a < 24; a++) {
    const angle = (a / 24) * Math.PI * 2;
    const p = { x: Math.sin(angle) * 30, z: Math.cos(angle) * 30 };
    assert.ok(outsideHall(p.x, p.z, CHARACTER.radius));
    const to = rescuePoint(p.x, p.z);
    assert.ok(!outsideHall(to.x, to.z, CHARACTER.radius), `${a}: 아직 밖`);
    assert.ok(Math.abs(Math.hypot(to.x, to.z) - 10.6) < 1e-9, `${a}: 반지름`);
    assert.ok(!rampBlocks(to.x, to.z, 0, CHARACTER.stepHeight, CHARACTER.height, CHARACTER.radius), `${a}: 경사로에 박힘`);
    assert.ok(Math.abs(Math.atan2(to.x, to.z) - Math.atan2(p.x, p.z)) < 1e-9 || Math.abs(Math.abs(Math.atan2(to.x, to.z) - Math.atan2(p.x, p.z)) - Math.PI * 2) < 1e-9);
  }
  assert.ok(!outsideHall(HALL.spawn.x, HALL.spawn.z, CHARACTER.radius));
});

test("바깥쪽(홀 벽)으로 비스듬히 달려도 벽을 따라 미끄러지며 계속 오름(멈추지 않음)", () => {
  const sweep = 2;
  const p = onRamp(sweep);
  let state: CharacterState = { x: p.x, y: rampHeightAt(sweep), z: p.z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  for (let i = 0; i < 60 * 4; i++) {
    const angle = Math.atan2(state.x, state.z);
    // 오르는 접선에서 바깥쪽으로 35° 비낀 방향(바깥 끝의 홀 벽에 계속 부딪힘)
    const tx = Math.cos(angle);
    const tz = -Math.sin(angle);
    const out = 0.7;
    state = advanceCharacter(
      state,
      { moveX: tx + Math.sin(angle) * out, moveZ: tz + Math.cos(angle) * out, run: true },
      () => false,
      COLLIDERS,
      CHARACTER,
      HALL_AREA,
      1 / 60,
    );
  }
  const r = Math.hypot(state.x, state.z);
  assert.ok(r <= HALL.wallRadius - CHARACTER.radius + 1e-6, `벽 안 ${r}`);
  // 4초 동안 접선 성분(약 6 × cos 35° m/s)으로 오르면 약 1.4m. 멈추면 0
  assert.ok(state.y - rampHeightAt(sweep) > 1, `오른 높이 ${state.y - rampHeightAt(sweep)}`);
  assert.ok(state.grounded);
});

test("경사로가 벽에 붙음: 벽과 경사로 사이 틈·바깥 난간벽이 없고, 바깥 끝까지 걸을 수 있음", () => {
  const { stepHeight, height, radius } = CHARACTER;
  // 바깥 끝 바로 안쪽(벽에서 몸 반지름만큼)도 경사로 면이라 그 위에 서고, 막이 벽처럼 막히지 않음
  const edge = onRamp(2, HALL.wallRadius - radius);
  assert.ok(Math.abs(rampFloor(edge.x, edge.z, rampHeightAt(2), stepHeight, radius) - rampHeightAt(2)) < 1e-9);
  assert.ok(!rampBlocks(edge.x, edge.z, rampHeightAt(2), stepHeight, height, radius), "바깥 끝에 난간벽이 없음");
  // 안쪽 난간벽은 그대로
  const inner = onRamp(2, RAMP.innerRadius + 0.05);
  assert.ok(rampBlocks(inner.x, inner.z, rampHeightAt(2), stepHeight, height, radius));
  // 벽 바로 안쪽의 1층 바닥(옛 1m 틈 자리)은 이제 경사로 아래: 낮은 바퀴면 막히고, 높은 바퀴면 그 아래를 지나감
  const lowGap = onRamp(0.3, HALL.wallRadius - 0.5);
  assert.ok(rampBlocks(lowGap.x, lowGap.z, 0, stepHeight, height, radius));
  const highGap = onRamp(Math.PI * 1.5, HALL.wallRadius - 0.5);
  assert.ok(!rampBlocks(highGap.x, highGap.z, 0, stepHeight, height, radius));
  // 미래 세계(벽 없음): 바깥 끝에서 더 나가면 바닥이 없어 떨어짐(피해 없음). 가두지 않음
  const future = hallWalkArea(CHARACTER, false, WORLD.radius);
  assert.equal(future.radius, WORLD.radius);
  const outside = onRamp(2, HALL.wallRadius + radius + 0.05);
  assert.equal(future.floor!(outside.x, outside.z, rampHeightAt(2)), -Infinity);
});


test("경사로 판 위에 선 몸만 경사로 위로 칩니다", () => {
  assert.ok(standsOnRamp(...xz(onRamp(0.05)), rampHeightAt(0.05)));
  const p = onRamp(Math.PI / 2);
  assert.ok(standsOnRamp(p.x, p.z, rampHeightAt(Math.PI / 2 + Math.PI * 2)), "둘째 바퀴");
  assert.ok(!standsOnRamp(p.x, p.z, 0), "첫 바퀴 아래 1층 바닥");
  assert.ok(!standsOnRamp(5, 5, 0), "띠 밖");
});

// 사용자 보고: 회랑을 따라 W만 누르고 오르면 시점이 흔들리며 몇 단계로 당겨짐. CameraRig와 같은 순서로 20초를 흉내 냅니다.
test("경사로를 W만 눌러 오르는 20초 동안 카메라가 튀지 않고 벽·경사로 안에 들지 않으며, 캐릭터는 위로 오릅니다", () => {
  const dt = 1 / 60;
  const start = onRamp(0.05, RAMP.innerRadius + RAMP.width / 2);
  let state: CharacterState = { ...start, y: rampHeightAt(0.05), vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  const view = { yaw: Math.atan2(start.x, start.z) + Math.PI / 2, pitch: FOLLOW_CAMERA.pitch };
  let clear: ClearState = { value: 1, held: 1, hold: 0 };
  const slide = (pivot: { x: number; y: number; z: number }, desired: { x: number; y: number; z: number }) =>
    slideInside(pivot, desired, HALL.wallRadius - FOLLOW_SMOOTH.wall.inset, FOLLOW_SMOOTH.wall.maxSwing, FOLLOW_SMOOTH.wall.blend);
  let last: number | null = null;
  let jumps = 0;
  let nearest = Infinity;
  for (let t = 0; t < 20; t += dt) {
    const before = { x: state.x, z: state.z };
    const intent = { moveX: Math.sin(view.yaw), moveZ: Math.cos(view.yaw), run: false };
    state = advanceCharacter(state, intent, () => false, COLLIDERS, CHARACTER, HALL_AREA, dt);
    if (standsOnRamp(state.x, state.z, state.y)) {
      view.yaw = followTravelYaw(view.yaw, (state.x - before.x) / dt, (state.z - before.z) / dt, { forward: 1, right: 0 }, 10, dt, FOLLOW_SMOOTH.travel);
    }
    const reach = followRig(state, view, FOLLOW_CAMERA.distance, 1, FOLLOW_CAMERA, slide);
    const blocked = Math.min(clearFraction(reach.pivot, reach.desired, COLLIDERS), hallClearFraction(reach.pivot, reach.desired, true, true));
    clear = stepClear(clear, Math.max(FOLLOW_MIN_CLEAR, blocked), dt, FOLLOW_SMOOTH.clear);
    const rig = followRig(state, view, FOLLOW_CAMERA.distance, clear.value, FOLLOW_CAMERA, slide);
    const d = Math.hypot(rig.position.x - rig.pivot.x, rig.position.y - rig.pivot.y, rig.position.z - rig.pivot.z);
    if (last !== null && Math.abs(d - last) > 0.3) jumps++;
    last = d;
    nearest = Math.min(nearest, d);
    assert.ok(Math.hypot(rig.position.x, rig.position.z) < HALL.wallRadius, `t ${t.toFixed(2)} 벽 밖`);
    assert.ok(!rampSolidsHit(rig.position), `t ${t.toFixed(2)} 경사로 판 속`);
  }
  assert.equal(jumps, 0);
  assert.ok(nearest > FOLLOW_CAMERA.distance * 0.8, `가장 가까운 거리 ${nearest}`);
  assert.ok(state.y > 3, `20초 뒤 높이 ${state.y}`);
});

function xz(p: { x: number; z: number }): [number, number] {
  return [p.x, p.z];
}

/** 점이 경사로 판(난간벽 포함) 속에 있는지 */
function rampSolidsHit(p: { x: number; y: number; z: number }): boolean {
  return hallClearFraction(p, p, false, true, 0, 1) < 1;
}

test("천창의 빛기둥은 위가 천창 네 모서리에 맞고, 바닥에 닿는 자리는 홀 벽 안이며 탑 밑동에서 비껴 납니다", () => {
  const half = HALL.skylight / 2;
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const top = shaftPoint(0, u, v);
    assert.deepEqual(top.map((n) => Math.round(n * 1e9) / 1e9), [u * half, HALL.ceiling, v * half]);
    const floor = shaftPoint(1, u, v);
    assert.equal(floor[1], 0);
    assert.ok(Math.hypot(floor[0], floor[2]) < HALL.wallRadius - 2, `바닥 모서리 ${floor.map(Math.round)}가 벽에 너무 가까움`);
  }
  const center = shaftPoint(1, 0, 0);
  const shift = HALL.ceiling * Math.tan((HALL_SHAFT.tilt * Math.PI) / 180);
  assert.ok(Math.abs(Math.hypot(center[0], center[2]) - shift) < 1e-9);
  // 바닥의 빛 자리 가운데가 탑 기단(반지름 약 4.3m) 밖
  assert.ok(Math.hypot(center[0], center[2]) > 4.3);
});

test("빛기둥의 먼지는 언제나 빛기둥 안(band 높이, 가로 ±0.95)에 있고, 빛은 0~1이며 band 끝에서 스러집니다", () => {
  const motes = dustMotes();
  assert.equal(motes.length, HALL_SHAFT.dust.count);
  const [b0, b1] = HALL_SHAFT.dust.band;
  for (const mote of motes) {
    for (const t of [0, 1.7, 33, 250, 4000]) {
      const { s, u, v, glow } = dustAt(mote, t);
      assert.ok(s >= b0 - 1e-9 && s <= b1 + 1e-9, `s ${s}`);
      assert.ok(Math.abs(u) <= 0.95 && Math.abs(v) <= 0.95);
      assert.ok(glow >= 0 && glow <= 1);
    }
  }
  // 가라앉음: band 아래 끝 바로 위에 있던 알은 조금 뒤 위 끝 근처로 돌아가 있고, 돌아가는 자리에서는 빛이 0
  const low = { ...motes[0], s: b1 - 0.001 };
  const later = dustAt(low, (0.01 * HALL.ceiling) / HALL_SHAFT.dust.fall);
  assert.ok(later.s < b0 + 0.02, `${later.s}`);
  assert.equal(dustAt({ ...motes[0], s: b0 }, 0).glow, 0);
});
