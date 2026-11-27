import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAK, ESCAPE, OCCUPY, PEOPLE } from "../config/escape.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { CHARACTER, WORLD } from "../config/world.ts";
import { stepCharacter, type CharacterState } from "./character.ts";
import {
  HOLD_IDLE,
  OCCUPY_IDLE,
  atAntenna,
  botVanishAt,
  collidersNear,
  crackRadius,
  escapeCutAt,
  escapeGroundSpot,
  escapeShade,
  escapeShot,
  guideLine,
  guideSpot,
  personPose,
  peoplePlans,
  plateColliders,
  restingBox,
  rubbleCollider,
  rubblePlans,
  rubblePose,
  shatterAt,
  stepHold,
  stepOccupation,
  tierSink,
  vanishScale,
  type HoldState,
} from "./escape.ts";
import { quatAxisAngle } from "./quat.ts";
import { buildTower } from "./tower.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const { tiers, tvs } = buildTower(TOWER, CHASSIS, SCREEN);
const TVS = tvs.map((tv) => ({ position: tv.position, yaw: tv.rotation[1], scale: tv.scale, size: tv.size }));
const PLANS = rubblePlans(TVS, tiers, CHASSIS);
const TOP = tiers.at(-1)!;

test("길게 누르기: holdSeconds 동안 차고 한 번만 터지며, 떼야 다시 참", () => {
  let state: HoldState = HOLD_IDLE;
  let fired = 0;
  const dt = 1 / 60;
  for (let k = 0; k < Math.ceil(BREAK.holdSeconds / dt) - 2; k++) {
    const step = stepHold(state, true, true, dt);
    state = step.state;
    if (step.fired) fired++;
  }
  assert.equal(fired, 0, "0.5초가 되기 전에는 터지지 않음");
  assert.ok(state.value > 0.9);
  for (let k = 0; k < 120; k++) {
    const step = stepHold(state, true, true, dt);
    state = step.state;
    if (step.fired) fired++;
  }
  assert.equal(fired, 1, "누른 채로는 한 번만");
  state = stepHold(state, false, true, dt).state;
  assert.deepEqual(state, HOLD_IDLE, "떼면 처음으로");
  // 대상이 사라지면 게이지가 비고 터지지 않음
  state = stepHold(HOLD_IDLE, true, true, 0.3).state;
  const lost = stepHold(state, true, false, 0.3);
  assert.equal(lost.fired, false);
  assert.equal(lost.state.value, 0);
});

test("금은 시간에 따라 번지고 끝이 있으며, 버블의 근원은 더 멀리 번짐", () => {
  assert.equal(crackRadius(0, false), 0);
  assert.ok(crackRadius(0.5, false) > 0 && crackRadius(0.5, false) < crackRadius(1, false));
  assert.equal(crackRadius(100, false), BREAK.radius);
  assert.equal(crackRadius(100, true), BREAK.sourceRadius);
  assert.ok(BREAK.sourceRadius > BREAK.radius);
  assert.equal(crackRadius(-1, false), -1, "깨기 전에는 번지지 않음");
});

test("점령 잠금: 둘러싸인 채 서 있어야 잠기고, 걸으면 잠기지 않으며, 노이즈가 없어져야 풀림", () => {
  const dt = OCCUPY.every;
  let state = OCCUPY_IDLE;
  for (let k = 0; k < 40; k++) state = stepOccupation(state, { active: true, ratio: 0.9, speed: CHARACTER.walkSpeed, dt });
  assert.equal(state.locked, false, "걷고 있으면 봇이 걷기보다 느려 잠기지 않음");
  for (let k = 0; k < 40; k++) state = stepOccupation(state, { active: true, ratio: OCCUPY.lockAt * 0.8, speed: 0, dt });
  assert.equal(state.locked, false, "덜 둘러싸이면 잠기지 않음");
  let steps = 0;
  while (!state.locked && steps < 100) {
    state = stepOccupation(state, { active: true, ratio: 0.9, speed: 0, dt });
    steps++;
  }
  assert.ok(state.locked && steps * dt >= OCCUPY.dwell - 1e-9, "dwell초 서 있으면 잠김");
  state = stepOccupation(state, { active: true, ratio: 0, speed: 3, dt });
  assert.equal(state.locked, true, "잠긴 뒤에는 봇이 흩어지거나 움직여도 그대로(스크롤로만 풀림)");
  state = stepOccupation(state, { active: false, ratio: 0.9, speed: 0, dt });
  assert.equal(state.locked, false, "7b 앞으로 되감으면(노이즈 없음) 풀림");
  assert.ok(NOISE_BOT_SPEED < CHARACTER.walkSpeed, "봇은 걷기보다 느림");
});
const NOISE_BOT_SPEED = 1.7;

test("안테나: 맨 위 턱 위에서만(바닥·아래 단은 아님). 턱에는 캐릭터가 설 자리가 있음", () => {
  assert.ok(atAntenna(TOP.outerRadius - CHARACTER.radius, TOP.yMax, 0, tiers));
  assert.ok(!atAntenna(0, 0, 9, tiers));
  const below = tiers.at(-2)!;
  assert.ok(!atAntenna(below.outerRadius - 0.3, below.yMax, 0, tiers));
  assert.ok(TOP.outerRadius - TOWER.spire.radius >= CHARACTER.radius * 2, "첨탑 옆에 설 폭");
});

test("탈출 시간표: 깨짐 → 암전(컷) → 무너짐 → 사람들 → 봇 → 카메라 복귀 순서", () => {
  const cut = escapeCutAt();
  assert.ok(ESCAPE.shatter[0] < cut && cut < ESCAPE.collapse[0], "컷은 깨짐이 시작된 뒤, 무너지기 전");
  assert.equal(escapeShade(cut), 1, "컷 순간은 완전히 검음");
  assert.equal(escapeShade(0), 0);
  assert.equal(escapeShade(ESCAPE.seconds), 0);
  assert.ok(ESCAPE.people[0] > ESCAPE.collapse[0] && ESCAPE.bots[0] >= ESCAPE.people[0]);
  assert.ok(ESCAPE.cameraBack[1] <= ESCAPE.seconds);
  assert.ok(shatterAt(TOP.yMax, TOP.yMax) < shatterAt(0, TOP.yMax), "위에서부터 깨짐");
  assert.ok(ESCAPE.settle > 0.92 && ESCAPE.settle < 1, "끝나면 7c 질문으로");
});

test("무너지는 더미: 결정적이고, 위의 TV부터 떨어지며, 모두 바닥 위·걷는 영역 안에 겹치지 않게 내려앉음", () => {
  assert.equal(PLANS.length, TVS.length);
  assert.deepEqual(rubblePlans(TVS, tiers, CHASSIS)[123], PLANS[123], "같은 입력이면 같은 계획");
  const byHeight = [...PLANS].sort((a, b) => b.start[1] - a.start[1]);
  const topTen = byHeight.slice(0, 50).reduce((sum, plan) => sum + plan.at, 0) / 50;
  const bottomTen = byHeight.slice(-50).reduce((sum, plan) => sum + plan.at, 0) / 50;
  assert.ok(topTen < bottomTen, "위의 TV가 먼저");
  for (const plan of PLANS) {
    assert.ok(plan.at >= ESCAPE.collapse[0] - 1e-9 && plan.at <= ESCAPE.collapse[1] + 1e-9);
    assert.ok(plan.rest.position[1] >= plan.half[1] - 1e-9, "바닥 아래로 들어가지 않음");
    assert.ok(Math.hypot(plan.rest.position[0], plan.rest.position[2]) < WORLD.radius - 4, "걷는 영역 안");
    assert.ok(plan.duration > 0);
  }
  // 더미는 낮게 퍼짐(밟고 오를 수 있는 높이): 무너진 판의 꼭대기보다 조금 높은 정도
  const highest = Math.max(...PLANS.map((plan) => rubbleCollider(plan).yMax));
  assert.ok(highest < tiers.length * ESCAPE.plateStack + 4, `더미의 가장 높은 곳 ${highest.toFixed(2)}m`);
});

test("TV 하나의 자세: 떨어지기 전 제자리, 떨어지는 중 바닥 위, 끝에 쉬는 자세", () => {
  const plan = PLANS.find((p) => p.start[1] > 20)!;
  assert.deepEqual(rubblePose(plan, plan.at - 1).position, plan.start);
  const mid = rubblePose(plan, plan.at + plan.duration / 2);
  assert.ok(mid.progress > 0 && mid.progress < 1);
  assert.ok(mid.position[1] <= plan.start[1] + 2 && mid.position[1] >= plan.rest.position[1]);
  const end = rubblePose(plan, plan.at + plan.duration + 0.01);
  assert.deepEqual(end.position, plan.rest.position);
  const justBefore = rubblePose(plan, plan.at + plan.duration - 1e-4);
  assert.ok(Math.hypot(justBefore.position[0] - end.position[0], justBefore.position[1] - end.position[1], justBefore.position[2] - end.position[2]) < 0.05, "착지에서 튀지 않음");
});

test("단은 위에서부터 주저앉고 판의 충돌체는 판 두께씩 쌓임", () => {
  const n = tiers.length;
  const e = (ESCAPE.sink[0] + ESCAPE.sink[1]) / 2;
  assert.ok(tierSink(n - 1, n, e) >= tierSink(0, n, e));
  assert.equal(tierSink(0, n, ESCAPE.sink[1] + 1), 1);
  const plates = plateColliders(tiers);
  assert.equal(plates.length, n);
  plates.forEach((plate, i) => assert.ok(Math.abs(plate.yMax - plate.yMin - ESCAPE.plateStack) < 1e-9 && plate.yMin >= i * ESCAPE.plateStack - 1e-9));
});

test("쓰러진 TV 더미를 밟고 오름: 옆으로는 막히고 더블점프로 올라섬", () => {
  // 가장 낮게 누운 TV 하나(윗면이 한 번 점프보다 높고 더블점프보다 낮음)
  const SINGLE = CHARACTER.jumpSpeed ** 2 / (2 * CHARACTER.gravity);
  const plan = PLANS.find((p) => {
    const c = rubbleCollider(p);
    return c.yMin < 0.01 && c.yMax > CHARACTER.stepHeight && c.yMax < SINGLE * 1.9 && c.kind === "box";
  })!;
  assert.ok(plan, "바닥에 놓인 TV가 있음");
  // 다가가는 방향(−X)에 면이 수직이 되게 요만 0으로(모서리에 비껴 미끄러지지 않게)
  const box = { ...rubbleCollider(plan), yaw: 0 };
  const [x, , z] = plan.rest.position;
  const from = { x: x + 3, z };
  let state: CharacterState = { x: from.x, y: 0, z: from.z, vx: 0, vy: 0, vz: 0, yaw: -Math.PI / 2, grounded: true, jumpsUsed: 0 };
  const dt = 1 / 60;
  // 걸어서 다가가면 막힘
  for (let k = 0; k < 120; k++) state = stepCharacter(state, { moveX: -1, moveZ: 0, run: false, jump: false }, [box], CHARACTER, WORLD.radius, dt);
  assert.ok(state.y < 0.01 && state.x > x, "옆면에 막혀 바닥에 섬");
  // 뒤로 물러나 달려와 더블점프
  for (let k = 0; k < 40; k++) state = stepCharacter(state, { moveX: 1, moveZ: 0, run: false, jump: false }, [box], CHARACTER, WORLD.radius, dt);
  for (let k = 0; k < 120; k++) {
    const jump = k === 10 || k === 22;
    state = stepCharacter(state, { moveX: -1, moveZ: 0, run: false, jump }, [box], CHARACTER, WORLD.radius, dt);
    if (state.grounded && state.y > 0.05) break;
  }
  assert.ok(state.grounded && Math.abs(state.y - box.yMax) < 1e-6, `윗면(${box.yMax.toFixed(2)})에 올라섬, 지금 ${state.y.toFixed(2)}`);
});

test("기울어진 상자를 요 상자로 어림: 똑바로 놓이면 그대로, 눕히면 세로가 깊이", () => {
  const half: [number, number, number] = [0.4, 0.3, 0.2];
  const upright = restingBox([1, 0.3, 2], [0, 0, 0, 1], half);
  assert.ok(upright.kind === "box");
  if (upright.kind !== "box") return;
  assert.ok(Math.abs(upright.halfX - 0.4) < 1e-9 && Math.abs(upright.halfZ - 0.2) < 1e-9);
  assert.ok(Math.abs(upright.yMin - 0) < 1e-9 && Math.abs(upright.yMax - 0.6) < 1e-9);
  const faceUp = restingBox([0, 0.2, 0], quatAxisAngle([1, 0, 0], -Math.PI / 2), half);
  if (faceUp.kind !== "box") return;
  assert.ok(Math.abs(faceUp.yMax - faceUp.yMin - 0.4) < 1e-6, "세로는 깊이(0.2 × 2)");
  const tilted = restingBox([0, 0.5, 0], quatAxisAngle([0, 0, 1], 0.4), half);
  if (tilted.kind !== "box") return;
  assert.ok(tilted.yMax - tilted.yMin > 0.6 && tilted.halfX >= 0.4 * Math.cos(0.4), "기울어지면 조금 크게");
});

test("갇혀 있던 사람들: 나온 뒤 바깥으로 걷다가 고리에 서서 더미를 돌아봄", () => {
  const plans = peoplePlans(PEOPLE.count.desktop);
  assert.equal(plans.length, PEOPLE.count.desktop);
  for (const plan of plans) {
    assert.equal(personPose(plan, plan.at - 0.1).visible, false);
    const walking = personPose(plan, plan.at + 1);
    assert.ok(walking.visible && walking.walking);
    const stand = personPose(plan, plan.at + 100);
    assert.ok(!stand.walking && Math.abs(Math.hypot(stand.x, stand.z) - plan.to) < 1e-6);
    assert.ok(plan.to >= PEOPLE.ring[0] && plan.to <= PEOPLE.ring[1]);
    assert.ok(plan.at >= ESCAPE.people[0] && plan.at <= ESCAPE.people[1]);
  }
});

test("봇은 가까운 것부터 bots 구간에 하나씩 사라짐", () => {
  const n = 200;
  assert.equal(botVanishAt(0, n), ESCAPE.bots[0]);
  assert.equal(botVanishAt(n - 1, n), ESCAPE.bots[1]);
  for (let r = 1; r < n; r++) assert.ok(botVanishAt(r, n) > botVanishAt(r - 1, n));
  assert.equal(vanishScale(0, 1), 1);
  assert.equal(vanishScale(2, 1), 0);
});

test("탈출 카메라: 처음은 추적 자세, 컷 뒤 넓은 자리, 끝에 다시 추적 자세", () => {
  const follow = { position: [0, 36, 4] as [number, number, number], target: [0, 35, 0] as [number, number, number], fov: 42 };
  const azimuth = 0.7;
  const start = escapeShot(0, follow, azimuth, [0.8, TOP.yMax, 0.5], TOP.yMax).shot;
  assert.deepEqual(start.position, follow.position);
  const wide = escapeShot(escapeCutAt() + 0.01, follow, azimuth, [0, 0, 0], TOP.yMax).shot;
  assert.ok(Math.abs(Math.hypot(wide.position[0], wide.position[2]) - ESCAPE.wide.distance) < 1e-6);
  const end = escapeShot(ESCAPE.cameraBack[1], follow, azimuth, [0, 0, 0], TOP.yMax).shot;
  assert.deepEqual(end.position, follow.position);
  const spot = escapeGroundSpot(Math.sin(azimuth), Math.cos(azimuth));
  assert.ok(Math.abs(Math.hypot(spot.x, spot.z) - ESCAPE.groundDistance) < 1e-9);
  assert.ok(ESCAPE.groundDistance > PEOPLE.ring[1], "캐릭터는 사람들이 서는 고리 바깥");
});

test("NPC 안내: 캐릭터와 오르는 길 사이에 서고, 캐릭터가 탑 위면 길 어귀에서 기다림", () => {
  const entrance = { x: 0, z: 9.5 };
  const spot = guideSpot({ x: 0, y: 0, z: 20 }, entrance);
  assert.ok(spot.z < 20 && spot.z > 9.5);
  assert.deepEqual(guideSpot({ x: 0, y: 5, z: 9 }, entrance).x, entrance.x);
  assert.equal(guideLine({ escape: "idle", noise: false, broke: false, atAntenna: false }), null);
  assert.match(guideLine({ escape: "idle", noise: true, broke: false, atAntenna: false })!, /깨/);
  assert.match(guideLine({ escape: "idle", noise: true, broke: true, atAntenna: false })!, /안테나/);
  assert.ok(guideLine({ escape: "running", noise: true, broke: true, atAntenna: false }));
});

test("둘레의 충돌체만 고름", () => {
  const list = PLANS.slice(0, 200).map(rubbleCollider);
  const near = collidersNear(list, 0, 0, 3);
  assert.ok(near.length < list.length);
  for (const c of near) assert.ok(Math.hypot(c.x, c.z) <= 3 + (c.kind === "box" ? Math.hypot(c.halfX, c.halfZ) : c.radius) + 1e-9);
});
