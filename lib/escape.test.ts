import { test } from "node:test";
import assert from "node:assert/strict";
import { BREAK, ESCAPE, OCCUPY, PEOPLE } from "../config/escape.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { CHARACTER, FOLLOW_CAMERA, TOUCH_HUD, WORLD } from "../config/world.ts";
import { followOffset } from "./camera.ts";
import { stepCharacter, type CharacterState } from "./character.ts";
import {
  HOLD_IDLE,
  OCCUPY_IDLE,
  antennaClear,
  breakKick,
  dawnSun,
  antennaFall,
  antennaGround,
  antennaPoseAt,
  atAntenna,
  botVanishAt,
  collidersNear,
  crackRadius,
  escapeCutAt,
  escapeDawn,
  fieldScreensDark,
  skyScreensShown,
  escapeGroundSpot,
  escapeShade,
  escapeShot,
  glassGlows,
  guideLine,
  greetSpot,
  guideSpot,
  outsideTower,
  personPose,
  pullPose,
  pullStand,
  peoplePlans,
  groundAt,
  plateColliders,
  restingBox,
  rubbleCollider,
  rubbleGlass,
  rubbleInput,
  rubblePlans,
  rubblePose,
  shatterAt,
  stepHold,
  holdSecondsFor,
  stepOccupation,
  tierSink,
  towerDownAt,
  vanishScale,
  perchDrops,
  perchFall,
  perchStart,
  plateHeightAt,
  verticalHalf,
  type HoldState,
  type PerchItem,
} from "./escape.ts";
import { quatAxisAngle, rotate } from "./quat.ts";
import { antennaPoint, antennaYaw } from "./panels.ts";
import { buildTower } from "./tower.ts";
import { blockDrop, hash01, stackHeights } from "./noise.ts";
import { NOISE } from "../config/noise.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const built = buildTower(TOWER, CHASSIS, SCREEN);
const { tiers, tvs } = built;
const TVS = rubbleInput(
  tvs.map((tv) => ({ id: tv.id, position: tv.position, yaw: tv.rotation[1], scale: tv.scale, size: tv.size, pushed: tv.pushed })),
  CHASSIS,
  { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, center: [SCREEN_CENTER[0], SCREEN_CENTER[1], SCREEN_CENTER[2] + TOWER.panels.glassZ] },
  TOWER.panels,
);
const PLANS = rubblePlans(TVS, tiers, CHASSIS);
const TOP = tiers.at(-1)!;

test("길게 누르기: 대상의 holdSeconds 동안 차고 한 번만 터지며, 떼야 다시 참(깨기 0.9초, 끊기 1.5초, Phase 17a)", () => {
  assert.equal(holdSecondsFor("screen"), 0.9);
  assert.equal(holdSecondsFor("antenna"), 1.5);
  assert.equal(holdSecondsFor(null), holdSecondsFor("screen"), "대상이 없으면 깨기 값(게이지는 차지 않음)");
  assert.ok(holdSecondsFor("antenna") > holdSecondsFor("screen"), "탈출을 여는 끊기가 더 길다");
  const dt = 1 / 60;
  for (const target of ["screen", "antenna"] as const) {
    const seconds = holdSecondsFor(target);
    let state: HoldState = HOLD_IDLE;
    let fired = 0;
    let frames = 0;
    for (let k = 0; k < Math.ceil(seconds / dt) - 2; k++) {
      const step = stepHold(state, true, true, dt, seconds);
      state = step.state;
      if (step.fired) fired++;
    }
    assert.equal(fired, 0, `${target}: ${seconds}초가 되기 전에는 터지지 않음`);
    assert.ok(state.value > 0.9);
    for (let k = 0; k < 120; k++) {
      const step = stepHold(state, true, true, dt, seconds);
      state = step.state;
      if (step.fired && fired++ === 0) frames = k;
    }
    assert.equal(fired, 1, `${target}: 누른 채로는 한 번만`);
    assert.ok(frames <= 3, `${target}: 게이지가 다 찬 바로 그 무렵 터짐`);
    state = stepHold(state, false, true, dt, seconds).state;
    assert.deepEqual(state, HOLD_IDLE, "떼면 처음으로");
  }
  // 깨기 값으로 끊기를 누르면 아직 안 터짐(대상마다 다른 값을 써야 함)
  let early: HoldState = HOLD_IDLE;
  let firedEarly = false;
  for (let t = 0; t < holdSecondsFor("screen") + 0.05; t += dt) {
    const step = stepHold(early, true, true, dt, holdSecondsFor("antenna"));
    early = step.state;
    firedEarly ||= step.fired;
  }
  assert.equal(firedEarly, false, "끊기는 0.9초에 터지지 않음");
  // 대상이 사라지면 게이지가 비고 터지지 않음
  let state = stepHold(HOLD_IDLE, true, true, 0.3).state;
  const lost = stepHold(state, true, false, 0.3);
  assert.equal(lost.fired, false);
  assert.equal(lost.state.value, 0);
  state = lost.state;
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

test("안테나: 맨 위 턱 위, 차단기(CutPoint) 앞에서만(뒤쪽·바닥·아래 단은 아님). 턱에는 안테나 옆에 설 자리가 있음", () => {
  const yaw = antennaYaw(built.flights);
  const [cx, , cz] = antennaPoint(TOWER.antenna.cutPoint, yaw, TOP.yMax, TOWER.antenna.scale);
  const cut = { x: cx, z: cz };
  // 안테나 원기둥에 붙어 선 자리(축에서 반지름 + 캐릭터 반지름)를 방위별로
  const stand = (around: number) => {
    const r = TOWER.antenna.radius + CHARACTER.radius;
    return [Math.sin(yaw + around) * r, Math.cos(yaw + around) * r] as const;
  };
  const [fx, fz] = stand(0);
  assert.ok(atAntenna(fx, TOP.yMax, fz, tiers, cut), "차단기 정면");
  assert.ok(atAntenna(...withY(stand(Math.PI / 4), TOP.yMax), tiers, cut), "45°");
  assert.ok(!atAntenna(...withY(stand(Math.PI), TOP.yMax), tiers, cut), "안테나 뒤쪽은 아님");
  assert.ok(!atAntenna(...withY(stand(Math.PI / 2), TOP.yMax), tiers, cut), "옆(90°)도 아님");
  assert.ok(!atAntenna(0, 0, 9, tiers, cut));
  const below = tiers.at(-2)!;
  assert.ok(!atAntenna(fx, below.yMax, fz, tiers, cut), "아래 단 높이에서는 아님");
  assert.ok(TOP.outerRadius - TOWER.antenna.radius >= CHARACTER.radius * 2, "안테나 옆에 설 폭");
  // 차단기의 기준점은 충돌 원기둥 안(손이 닿는 높이)이고 턱 위 0.3~1.0m
  assert.ok(Math.hypot(cx, cz) < TOWER.antenna.radius);
  const cutY = antennaPoint(TOWER.antenna.cutPoint, yaw, TOP.yMax, TOWER.antenna.scale)[1] - TOP.yMax;
  assert.ok(cutY > 0.3 && cutY < 1.0, `차단기 높이 ${cutY}`);
});
const withY = ([x, z]: readonly [number, number], y: number) => [x, y, z] as const;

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
  assert.ok(highest < tiers[0].yMin + tiers.length * ESCAPE.plateStack + 4, `더미의 가장 높은 곳 ${highest.toFixed(2)}m`);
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
  // 땅은 탑 밑 받침의 단 윗면이거나 바닥입니다. 그 땅에 바로 놓인 TV를 고르고, 오르기는 그 땅을 0으로 옮겨 봅니다.
  const groundOf = (p: (typeof PLANS)[number]) => groundAt(Math.hypot(p.rest.position[0], p.rest.position[2]), tiers);
  const plan = PLANS.find((p) => {
    const c = rubbleCollider(p);
    const g = groundOf(p);
    return c.yMin - g < 0.01 && c.yMin - g > -0.01 && c.yMax - g > CHARACTER.stepHeight && c.yMax - g < SINGLE * 1.9 && c.kind === "box";
  })!;
  assert.ok(plan, "땅에 놓인 TV가 있음");
  // 다가가는 방향(−X)에 면이 수직이 되게 요만 0으로(모서리에 비껴 미끄러지지 않게)
  const lying = rubbleCollider(plan);
  const box = { ...lying, yaw: 0, yMin: lying.yMin - groundOf(plan), yMax: lying.yMax - groundOf(plan) };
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
  const plans = peoplePlans(PEOPLE.count.desktop, PLANS, tiers);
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

test("끊은 직후: 카메라가 차단기를 잠깐 비춘 뒤 높은 자리로 물러남(Phase 13d-3)", () => {
  const follow = { position: [0, 36, 4] as [number, number, number], target: [0, 35, 0] as [number, number, number], fov: 42 };
  const hold = ESCAPE.cutHold;
  assert.ok(hold.seconds >= 0.6 && hold.seconds <= 1, "멈춤은 0.6~1초");
  assert.ok(hold.ease < hold.seconds && hold.seconds < ESCAPE.blackout[0], "다가간 뒤 멈추고, 암전 전에 물러남");
  const breaker = antennaPoint(TOWER.antenna.cutPoint, antennaYaw(built.flights), TOP.yMax, TOWER.antenna.scale);
  // 멈춤 동안(다가간 뒤 ~ seconds): 차단기를 겨누고, 그 둘레 distance·lift에 섬
  for (const e of [hold.ease, (hold.ease + hold.seconds) / 2, hold.seconds]) {
    const { shot } = escapeShot(e, follow, 0.7, [0.8, TOP.yMax, 0.5], TOP.yMax, breaker);
    assert.deepEqual(shot.target, [...breaker], `E ${e}: 차단기를 겨눔`);
    const away = Math.hypot(shot.position[0] - breaker[0], shot.position[2] - breaker[2]);
    assert.ok(Math.abs(away - hold.distance) < 1e-6 && Math.abs(shot.position[1] - breaker[1] - hold.lift) < 1e-6, `E ${e}: 차단기 가까이`);
  }
  // 이어짐: 프레임 사이(1/60초)에 크게 튀지 않음(컷은 암전 한가운데 한 번뿐)
  let last = escapeShot(0, follow, 0.7, [0.8, TOP.yMax, 0.5], TOP.yMax, breaker).shot;
  for (let e = 1 / 60; e < escapeCutAt() - 0.01; e += 1 / 60) {
    const now = escapeShot(e, follow, 0.7, [0.8, TOP.yMax, 0.5], TOP.yMax, breaker).shot;
    const step = Math.hypot(now.position[0] - last.position[0], now.position[1] - last.position[1], now.position[2] - last.position[2]);
    assert.ok(step < 1.2, `E ${e.toFixed(2)}: 한 프레임 ${step.toFixed(2)}m`);
    last = now;
  }
  // 멈춘 뒤 물러나기: 가장 빠를 때 초속 12m 아래(옛 1.3초에 약 27m, 초속 30m 넘음)이고 실제로 30m 가까이 물러남
  const at = (e: number) => escapeShot(e, follow, 0.7, [0.8, TOP.yMax, 0.5], TOP.yMax, breaker).shot.position;
  let peak = 0;
  for (let e = hold.seconds; e < ESCAPE.blackout[0] + 0.2; e += 1 / 120) {
    const a = at(e);
    const b = at(e + 1 / 120);
    peak = Math.max(peak, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 120);
  }
  assert.ok(peak <= 12, `물러나는 가장 빠른 빠르기 초속 ${peak.toFixed(1)}m`);
  const from = at(hold.seconds);
  const to = at(ESCAPE.blackout[0]);
  assert.ok(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) > 25, "차단기 곁에서 높은 자리까지 물러남");
  // 컷 직전에는 높은 자리
  const high = escapeShot(ESCAPE.blackout[0], follow, 0.7, [0, 0, 0], TOP.yMax, breaker).shot;
  assert.ok(Math.abs(Math.hypot(high.position[0], high.position[2]) - ESCAPE.high.distance) < 1e-6);
});

test("갇혀 있던 사람들: 카메라가 더미에 다가간 동안 더미 밖으로 걸어 나옴(Phase 13d-3)", () => {
  const edge = Math.max(...PLANS.map((plan) => Math.hypot(plan.rest.position[0], plan.rest.position[2])));
  const plans = peoplePlans(PEOPLE.count.desktop, PLANS, tiers);
  const outside = (e: number) => plans.filter((plan) => { const pose = personPose(plan, e); return pose.visible && Math.hypot(pose.x, pose.z) > edge; }).length / plans.length;
  assert.ok(PEOPLE.ring[0] > edge, `고리(${PEOPLE.ring[0]}m)는 더미(${edge.toFixed(1)}m) 바깥`);
  assert.ok(outside(ESCAPE.cameraBack[0]) >= 0.3, `카메라가 돌아가기 시작할 때 더미 밖: ${outside(ESCAPE.cameraBack[0])}`);
  assert.ok(outside(ESCAPE.seconds) >= 0.9, `연출 끝에는 거의 모두 더미 밖: ${outside(ESCAPE.seconds)}`);
  assert.equal(outside(ESCAPE.collapse[1]), 0, "무너지는 동안에는 아직 나오지 않음");
});

test("결말의 새벽: E만의 함수로, 무너진 뒤 밝아져 끝에는 다 열림(Phase 13d-3)", () => {
  assert.equal(escapeDawn(0), 0);
  assert.equal(escapeDawn(escapeCutAt()), 0, "암전·무너짐 앞에서는 어두움");
  assert.ok(ESCAPE.dawn.at[0] > ESCAPE.collapse[0] && ESCAPE.dawn.at[1] <= ESCAPE.seconds, "무너지기 시작한 뒤에 밝아지기 시작해 연출 안에 끝남");
  assert.ok(ESCAPE.dawn.at[0] < ESCAPE.people[1], "사람들이 걸어 나오는 동안 밝아짐");
  assert.equal(escapeDawn(ESCAPE.seconds), 1, "끝(건너뛰기·동작 줄이기도 E = seconds)에는 다 밝음");
  assert.equal(escapeDawn(600), 1);
  let last = 0;
  for (let e = 0; e <= ESCAPE.seconds; e += 0.05) {
    const d = escapeDawn(e);
    assert.ok(d >= last - 1e-12, "되돌아 어두워지지 않음");
    last = d;
  }
  assert.ok(ESCAPE.dawn.hemiIntensity > 0.45 && ESCAPE.dawn.environment > 0.25, "밤 하늘보다 밝은 새벽");
  // 남은 빛이 있는 깨진 화면: 결정적이고 약 glowShare만큼
  const n = 2000;
  let lit = 0;
  for (let i = 0; i < n; i++) if (glassGlows(i)) lit++;
  assert.ok(Math.abs(lit / n - ESCAPE.dawn.glass.glowShare) < 0.04, `남은 빛 몫 ${lit / n}`);
  assert.equal(glassGlows(17), glassGlows(17));
  assert.ok(ESCAPE.dawn.glass.base > ESCAPE.dawn.glass.dark && ESCAPE.dawn.glass.glow > ESCAPE.dawn.glass.base);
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

// 7b의 하늘 판·문을 없애며 그 걷힘(gateFade)의 검사도 뺐습니다. 하늘 스크린의 숨김은 그대로 지킵니다.
test("결말의 새벽에 하늘 스크린이 숨음: 새벽만의 함수, 되감으면 다시 보임(Phase 14a)", () => {
  // 하늘 스크린: 새벽 전·되감은 뒤(0)에는 보이고, 새벽 하늘이 밝아지기 전(skyHide, 0.1 아래)에 숨음
  assert.equal(skyScreensShown(0), true);
  assert.equal(skyScreensShown(ESCAPE.dawn.skyHide), false);
  assert.equal(skyScreensShown(1), false);
  assert.ok(ESCAPE.dawn.skyHide > 0 && ESCAPE.dawn.skyHide <= 0.1, "어두울 때 숨김");
  assert.equal(skyScreensShown(escapeDawn(0)), true, "연출 전·되감은 뒤");
  assert.equal(skyScreensShown(escapeDawn(ESCAPE.seconds)), false, "연출 끝");
});

test("탑이 더미로 바뀌는 순간(Phase 15a): 조각은 탑에 그려진 몸·자리 그대로이고 큰 TV도 한 번만 키움", () => {
  const down = towerDownAt();
  assert.ok(ESCAPE.shatter[1] < down, "바뀌기 전에 모든 화면이 금 간 그림");
  PLANS.forEach((plan, i) => {
    const tv = tvs[i];
    assert.ok(plan.at > down, "바뀌는 순간에는 아직 아무것도 떨어지지 않음");
    const pose = rubblePose(plan, down);
    assert.equal(pose.yaw, tv.rotation[1]);
    assert.equal(pose.pitch, 0);
    assert.equal(pose.roll, 0);
    // 그리는 행렬의 원점 = 자세의 자리 − R·offset 이 탑 TV의 원점과 같음
    const r = rotate([0, Math.sin(pose.yaw / 2), 0, Math.cos(pose.yaw / 2)], plan.offset);
    const origin = [pose.position[0] - r[0], pose.position[1] - r[1], pose.position[2] - r[2]];
    assert.ok(Math.hypot(origin[0] - tv.position[0], origin[1] - tv.position[1], origin[2] - tv.position[2]) < 1e-9, `TV ${i}의 원점`);
    // 상자의 폭은 칸 수 × 섀시 폭 안팎(예전에는 배율에 칸 수를 한 번 더 곱해 2×2가 4배, 3×3이 9배였음)
    const width = plan.box[0] * 2;
    assert.ok(width < tv.size * CHASSIS.width * 1.1 && width > tv.size * CHASSIS.width * 0.8, `TV ${i}(×${tv.size}) 폭 ${width.toFixed(2)}`);
    // 몸의 깊이: 디딤돌의 밟는 상자만 섀시 깊이, 나머지는 얇은 패널(배율 전 10cm 아래)
    const depth = (plan.box[2] * 2) / tv.scale;
    if (tv.pushed > 0) assert.ok(Math.abs(depth - CHASSIS.depth) < 1e-9);
    else assert.ok(depth < 0.1, `TV ${i} 깊이 ${depth.toFixed(3)}`);
  });
});

test("더미의 화면: 바뀌는 순간은 탑의 금 간 화면 그대로(0)이고, 단조롭게 깨진 유리 색으로 섞임(Phase 15a)", () => {
  const down = towerDownAt();
  assert.equal(rubbleGlass(down), 0);
  assert.equal(rubbleGlass(down - 1), 0);
  assert.equal(rubbleGlass(down + ESCAPE.dawn.glass.fadeIn), 1);
  let last = 0;
  for (let e = down; e <= down + ESCAPE.dawn.glass.fadeIn + 0.5; e += 0.05) {
    const v = rubbleGlass(e);
    assert.ok(v >= last - 1e-12, "되돌아가지 않음(깜빡임 없음)");
    last = v;
  }
});

// 탑이 다 무너진 뒤 단·턱에 얹혀 있던 블록·넘친 TV가 공중에 떠 있던 버그
test("무너짐이 끝나면 블록·넘친 TV·더미 조각 어느 것도 바로 아래 받침보다 높이 떠 있지 않다", () => {
  const TOL = 0.06;
  const cellOf = (x: number, z: number) => `${Math.round(x / ESCAPE.cell)},${Math.round(z / ESCAPE.cell)}`;
  // 받침: 주저앉은 판(밖은 받침·땅)과, 같은 칸에서 자기보다 낮은 다른 물체의 윗면
  const supportUnder = (list: readonly PerchItem[], i: number) => {
    const me = list[i];
    let top = plateHeightAt(Math.hypot(me.x, me.z), tiers);
    list.forEach((other, j) => {
      if (j !== i && cellOf(other.x, other.z) === cellOf(me.x, me.z) && other.y + other.half <= me.y - me.half + TOL) top = Math.max(top, other.y + other.half);
    });
    return top;
  };
  const block = 0.13;
  const tv = 0.3;
  const items: PerchItem[] = [];
  // 단마다 턱 위에 쉰 블록(몸으로 떨어져 단 위에 쉰 것, 브라우저에서 잰 자리 r 5~8m·높이 3.5~12m와 같은 꼴)과 그 위에 하나 더, 턱의 넘친 TV
  tiers.forEach((tier, k) => {
    const a = k * 0.7;
    const r = tier.outerRadius - 0.3;
    items.push({ x: Math.sin(a) * r, y: tier.yMax + block, z: Math.cos(a) * r, half: block });
    items.push({ x: Math.sin(a) * r, y: tier.yMax + block * 3, z: Math.cos(a) * r, half: block });
    items.push({ x: Math.sin(a + 2) * r, y: tier.yMax + tv, z: Math.cos(a + 2) * r, half: tv });
  });
  // 땅(받침 밖)에 쌓인 블록 셋과 받침 위의 넘친 TV: 그대로여야 함
  const ground = items.length;
  for (let n = 0; n < 3; n++) items.push({ x: 14, y: block * (2 * n + 1), z: 0, half: block });
  items.push({ x: 0, y: plateHeightAt(10, tiers) + tv, z: -10, half: tv });
  const settled = perchDrops(items, tiers);
  const after = items.map((item, i) => ({ ...item, y: settled[i] }));
  after.forEach((item, i) => {
    const gap = item.y - item.half - supportUnder(after, i);
    assert.ok(gap <= TOL, `물체 ${i}(r ${Math.hypot(item.x, item.z).toFixed(2)}, y ${item.y.toFixed(2)})가 받침보다 ${gap.toFixed(2)}m 떠 있음`);
    assert.ok(item.y <= items[i].y + 1e-9, "내려앉기는 아래로만");
  });
  for (let i = ground; i < items.length; i++) assert.equal(settled[i], items[i].y, "땅·받침 위의 것은 그대로");
  // 높이는 E만의 함수: 무너지기 전에는 제자리, 무너짐이 끝나면 내려앉은 자리. 같은 입력이면 같은 답(되감기·다시 보기)
  const [, collapseEnd] = ESCAPE.collapse;
  after.forEach((item, i) => {
    assert.equal(perchFall(items[i].y, item.y, 0), items[i].y);
    assert.equal(perchFall(items[i].y, item.y, collapseEnd), item.y);
  });
  assert.deepEqual(perchDrops(items, tiers), settled);
  // 세로 반 높이: 눕지 않은 블록은 그대로, 옆으로 누운(z축 90°) TV는 너비의 반
  assert.ok(Math.abs(verticalHalf(quatAxisAngle([0, 1, 0], 0.7), [0.39, 0.13, 0.15]) - 0.13) < 1e-9);
  assert.ok(Math.abs(verticalHalf(quatAxisAngle([0, 0, 1], Math.PI / 2), [0.5, 0.3, 0.2]) - 0.5) < 1e-9);
  // 더미 조각(계산식 쉬는 자세): 밑면이 판·땅이거나, 같은 칸에서 먼저 내려앉은 조각의 윗면 위
  const pieces: PerchItem[] = PLANS.map((plan) => ({ x: plan.rest.position[0], y: plan.rest.position[1], z: plan.rest.position[2], half: plan.half[1] }));
  pieces.forEach((piece, i) => {
    const gap = piece.y - piece.half - supportUnder(pieces, i);
    assert.ok(gap <= TOL, `더미 조각 ${i}가 ${gap.toFixed(2)}m 떠 있음`);
  });
});

// 탈출이 시작될 때 아직 떨어지던 블록(계산식 비·몸)이 노이즈 시계가 멈춰 공중에 남던 버그. 모든 상태의 블록을 넣고 무너짐 끝·7c까지 봄
test("탈출 첫 자세가 어떤 상태든(떨어지던 비, 턱에 쉰 것, 몸으로 쉰 것, 큰 점프로 쌓인 것) 무너진 뒤 받침보다 떠 있지 않다", () => {
  const TOL = 0.06;
  const half = NOISE.spam.size[1] / 2;
  const cellOf = (x: number, z: number) => `${Math.round(x / ESCAPE.cell)},${Math.round(z / ESCAPE.cell)}`;
  // 가장 높은 받침: 주저앉은 판(밖은 받침·땅)과, 자기 밑면 아래에 있는 같은 칸·가까운(0.45m) 다른 물체의 윗면
  const supportUnder = (list: readonly PerchItem[], i: number) => {
    const me = list[i];
    let top = plateHeightAt(Math.hypot(me.x, me.z), tiers);
    list.forEach((other, j) => {
      const close = cellOf(other.x, other.z) === cellOf(me.x, me.z) || Math.hypot(other.x - me.x, other.z - me.z) < 0.45;
      if (j !== i && close && other.y + other.half <= me.y - me.half + TOL) top = Math.max(top, other.y + other.half);
    });
    return top;
  };
  const items: PerchItem[] = [];
  const kinds: string[] = [];
  const add = (kind: string, x: number, y: number, z: number, h = half) => {
    items.push({ x, y, z, half: h });
    kinds.push(kind);
  };
  // ① 큰 점프로 쌓인 블록(계산식, 땅에서 칸마다 쌓음): 탑 옆 땅과 첫 단 턱에 선 캐릭터 둘레
  for (const [ax, az] of [[0, -10.5], [0, -8.3], [9, 2]]) {
    const drops = Array.from({ length: 40 }, (_, i) => blockDrop(i, ax, az));
    const heights = stackHeights(drops);
    drops.forEach((drop, i) => add("쌓인 블록", drop.x, heights[i], drop.z));
  }
  // ② 떨어지던 계산식 비: 쉴 높이 + 0 ~ dropHeight 어디서든 멈춤(탑 위·탑 밖)
  for (let i = 0; i < 60; i++) {
    const a = hash01(i * 13 + 1) * Math.PI * 2;
    const r = 2 + hash01(i * 17 + 2) * 12;
    add("떨어지던 비", Math.sin(a) * r, half + hash01(i * 19 + 3) * NOISE.spam.dropHeight, Math.cos(a) * r);
  }
  // ③ 단마다 턱에 쉰 블록(몸 mode 2 · 첫 프레임 뒤에 쉬던 mode 1), 기운 블록, 그 위의 블록
  tiers.forEach((tier, k) => {
    const a = k * 0.9 + 0.3;
    const r = tier.outerRadius - 0.25;
    const tilt = 0.17;
    add("턱에 쉰 블록", Math.sin(a) * r, tier.yMax + half, Math.cos(a) * r);
    add("턱 위의 블록", Math.sin(a) * r, tier.yMax + half * 3, Math.cos(a) * r);
    add("기운 블록", Math.sin(a + 1) * r, tier.yMax + tilt, Math.cos(a + 1) * r, tilt);
    // ④ 몸으로 아직 떨어지던 블록(mode 1): 턱 위 공중
    add("몸으로 떨어지던 블록", Math.sin(a + 2) * r, tier.yMax + 1.5 + k * 0.3, Math.cos(a + 2) * r);
  });
  const settled = perchDrops(items, tiers);
  const [, collapseEnd] = ESCAPE.collapse;
  const ends = [collapseEnd, ESCAPE.seconds, ESCAPE.seconds + 60];
  for (const e of ends) {
    const at = items.map((item, i) => ({ ...item, y: perchFall(item.y, settled[i], e, ESCAPE, perchStart(item, tiers)) }));
    at.forEach((item, i) => {
      const gap = item.y - item.half - supportUnder(at, i);
      assert.ok(gap <= TOL, `E ${e}: ${kinds[i]} ${i}(r ${Math.hypot(item.x, item.z).toFixed(2)}, y ${item.y.toFixed(2)})가 받침보다 ${gap.toFixed(2)}m 떠 있음`);
      assert.ok(item.y <= items[i].y + 1e-9, "내려앉기는 아래로만");
    });
  }
  // E만의 함수: 높이는 E에 대해 늘지 않고, 같은 입력이면 같은 답(되감기·다시 보기)
  items.forEach((item, i) => {
    const start = perchStart(item, tiers);
    let last = Infinity;
    for (let e = 0; e <= ESCAPE.seconds; e += 0.1) {
      const y = perchFall(item.y, settled[i], e, ESCAPE, start);
      assert.ok(y <= last + 1e-9);
      last = y;
    }
    // 탑이 받치던 것은 무너지기 전에는 제자리
    if (start > 0) assert.equal(perchFall(item.y, settled[i], start - 0.01, ESCAPE, start), item.y);
  });
  assert.deepEqual(perchDrops(items, tiers), settled);
  // 탑 밖에서 떨어지던 비는 무너짐을 기다리지 않음
  const far = items.findIndex((item, i) => kinds[i] === "떨어지던 비" && perchStart(item, tiers) === 0 && settled[i] < item.y - 1);
  assert.ok(far >= 0, "탑 밖의 떨어지던 비가 있음");
  assert.equal(perchFall(items[far].y, settled[far], towerDownAt(), ESCAPE, 0), settled[far], "무너질 때쯤이면 이미 받침 위");
});

test("2026의 GUIDE: 탑 밑동 앞에 선 캐릭터 왼쪽 곁(말 걸기 거리 안), 탑 밖, 세로 휴대폰 화면 안", () => {
  // 미래 탑 밑동을 막 벗어난 자리(탑 안이면 밀어 냄)와 그 바로 앞에 선 캐릭터. 카메라는 캐릭터 뒤(축 반대쪽)에서 탑을 봅니다.
  const clear = 9.4;
  const aspect = 390 / 844;
  const halfH = Math.atan(Math.tan(((TOUCH_HUD.fov.max * Math.PI) / 180) / 2) * aspect);
  const { back } = followOffset(FOLLOW_CAMERA.pitch, FOLLOW_CAMERA.distance * FOLLOW_CAMERA.maxPullback, FOLLOW_CAMERA.lookHeight);
  for (const angle of [0, 1, 2.5, -2]) {
    const player = { x: Math.sin(angle) * clear, z: Math.cos(angle) * clear };
    const spot = outsideTower(greetSpot(player), clear);
    assert.ok(Math.hypot(spot.x, spot.z) >= clear - 1e-9, "탑 밖");
    const near = Math.hypot(spot.x - player.x, spot.z - player.z);
    assert.ok(near > 0.8 && near < 2.6, `캐릭터에서 ${near.toFixed(2)}m`);
    // 탑을 볼 때 왼쪽: 앞(축 쪽)과 GUIDE 쪽의 외적(y)이 음수
    const fx = -player.x / clear;
    const fz = -player.z / clear;
    const left = fx * (spot.z - player.z) - fz * (spot.x - player.x);
    assert.ok(left < 0, `왼쪽 ${left}`);
    const camera = { x: player.x - fx * back, z: player.z - fz * back };
    const toPlayer = Math.atan2(player.x - camera.x, player.z - camera.z);
    const toGuide = Math.atan2(spot.x - camera.x, spot.z - camera.z);
    const off = Math.abs(Math.atan2(Math.sin(toGuide - toPlayer), Math.cos(toGuide - toPlayer)));
    assert.ok(off < halfH - 0.03, `화면 가운데에서 ${((off * 180) / Math.PI).toFixed(1)}°, 반폭 ${((halfH * 180) / Math.PI).toFixed(1)}°`);
  }
  // 캐릭터를 마주 봄
  const player = { x: 0, z: 20 };
  const spot = greetSpot(player);
  assert.ok(Math.abs(Math.atan2(Math.sin(spot.yaw - Math.atan2(player.x - spot.x, player.z - spot.z)), 1)) < 1e-9);
  // 탑 밖이면 그대로
  assert.deepEqual(outsideTower(spot, 9.4), spot);
});

test("필드 TV의 어두운 유리는 7c·탈출 중에만 놓이고 탈출이 끝나면 걷힌다", () => {
  assert.equal(fieldScreensDark(false, "idle"), false);
  assert.equal(fieldScreensDark(true, "idle"), true);
  assert.equal(fieldScreensDark(true, "running"), true);
  assert.equal(fieldScreensDark(true, "done"), false);
});

test("무너질 때 안테나: 천천히 기울기 시작해 중력보다 빨리 떨어지지 않고, 판 더미를 뚫지 않고 눕는다", () => {
  const tiers = built.tiers;
  const length = TOWER.antenna.beaconY * TOWER.antenna.scale;
  const fall = antennaFall(tiers, length);
  const ground = antennaGround(tiers);
  const last = tiers.length - 1;
  const rest = tiers[0].yMin + (last + 1) * ESCAPE.plateStack;
  const g = 9.81;
  const [c0] = ESCAPE.collapse;
  const sinkStart = ESCAPE.sink[0];
  // 무너지기 전은 똑바로 선 맨 위
  assert.deepEqual(antennaPoseAt(fall, c0 - 1), { base: tiers[last].yMax, tilt: 0 });
  // 맨 위 단이 빠지기 시작할 때는 아직 거의 서 있음(혼자 먼저 넘어가지 않음)
  assert.ok(antennaPoseAt(fall, sinkStart).tilt < 0.1);
  let prev = antennaPoseAt(fall, c0);
  for (let e = c0; e <= ESCAPE.seconds + 0.5; e += 1 / 60) {
    const pose = antennaPoseAt(fall, e);
    assert.ok(pose.base >= rest - 1e-4, `${e.toFixed(2)}: 판 아래`);
    // 중력보다 빨리 떨어지지 않음(맨 위 단이 빠지기 시작한 때부터 자유 낙하가 상한)
    const t = Math.max(0, e - sinkStart);
    assert.ok(pose.base >= tiers[last].yMax - 0.5 * g * t * t - 0.05, `${e.toFixed(2)}: 자유 낙하보다 빠름`);
    // 밑동이 아직 서 있는 아래 단 위(내려앉는 단의 윗면 위)
    tiers.forEach((tier, i) => {
      const top = tier.yMax + (rest - (last - i) * ESCAPE.plateStack - tier.yMax) * tierSink(i, tiers.length, e);
      if (i < last) assert.ok(pose.base >= top - 0.05, `${e.toFixed(2)}: ${i}단 안으로 들어감`);
    });
    assert.ok(antennaClear(pose.base, pose.tilt, length, ground) || pose.tilt < 0.01, `${e.toFixed(2)}: 더미를 뚫음`);
    // 끊기지 않음
    assert.ok(Math.abs(pose.base - prev.base) < 0.6 && Math.abs(pose.tilt - prev.tilt) < 0.15, `${e.toFixed(2)}: 튐`);
    prev = pose;
  }
  // 끝에는 판 위에 옆으로 누움(60° 넘게), 탈출이 끝나기 전에 멈춤
  const end = antennaPoseAt(fall, ESCAPE.seconds);
  assert.ok(Math.abs(end.base - rest) < 1e-4 && end.tilt > Math.PI / 3, `${end.tilt}`);
  assert.deepEqual(antennaPoseAt(fall, ESCAPE.seconds - 2), end, "끝나기 2초 전에는 이미 멈춤");
});

test("breakKick: 깬 순간 흔들림·당김·번쩍임이 켜지고 시간이 지나면 모두 0, 동작 줄이기는 번쩍임만", () => {
  const k = BREAK.kick;
  const start = breakKick(0.01, false);
  assert.ok(start.flash > 0.8 * k.flash.peak && start.fov < 0.8 * k.fovKick);
  // 세 축 크기 1·0.7·0.5배라 합친 길이는 amplitude × √1.74 이하
  assert.ok(Math.hypot(...start.offset) <= k.amplitude * Math.sqrt(1.74) + 1e-9 && Math.abs(start.roll) <= k.roll + 1e-9);
  // 흔들림의 크기(포락선)는 줄어듦: 여러 시각의 최대 크기를 앞뒤 구간으로 비교
  const peak = (a: number, b: number) => {
    let m = 0;
    for (let t = a; t < b; t += 0.002) m = Math.max(m, Math.hypot(...breakKick(t, false).offset));
    return m;
  };
  assert.ok(peak(0, 0.08) > 2 * peak(0.22, 0.3));
  const end = Math.max(k.seconds, k.fovSeconds, k.flash.seconds);
  for (const age of [end, end + 1, -0.1, Number.NaN]) {
    const none = breakKick(age, false);
    assert.deepEqual([none.offset, none.roll, none.fov, none.flash, none.grow], [[0, 0, 0], 0, 0, 0, 1]);
  }
  const calm = breakKick(0.05, true);
  assert.deepEqual([calm.offset, calm.roll, calm.fov, calm.grow], [[0, 0, 0], 0, 0, 1]);
  assert.ok(calm.flash > 0);
  // 둘레 번짐은 1에서 1 + grow까지 늘기만 함
  let last = 1;
  for (let t = 0; t < k.flash.seconds; t += 0.01) {
    const g = breakKick(t, false).grow;
    assert.ok(g >= last - 1e-9 && g <= 1 + k.flash.grow + 1e-9);
    last = g;
  }
});

test("dawnSun: 새벽 전에는 없고, 캐릭터 방위의 반대편 지평선 아래에서 떠올라 끝에는 elevation[1]°", () => {
  const sun = ESCAPE.dawn.sun;
  assert.equal(dawnSun(0, 0.4).visible, false);
  const azimuth = 0.4; // 캐릭터가 선 방위(atan2(x, z))
  const early = dawnSun(sun.rise[0] * 0.5, azimuth);
  assert.ok(early.visible && early.position[1] < 0, "떠오르기 전에는 지평선 아래");
  const full = dawnSun(1, azimuth);
  const flat = Math.hypot(full.position[0], full.position[2]);
  assert.ok(Math.abs((Math.atan2(full.position[1], flat) * 180) / Math.PI - sun.elevation[1]) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...full.position) - sun.distance) < 1e-6);
  // 반대편: 캐릭터 방향 단위 벡터와의 내적이 −1
  const dot = (full.position[0] * Math.sin(azimuth) + full.position[2] * Math.cos(azimuth)) / flat;
  assert.ok(dot < -0.999);
  // 새벽이 밝아질수록 높아지기만 함
  let y = -Infinity;
  for (let d = 0.01; d <= 1; d += 0.01) {
    const p = dawnSun(d, azimuth).position[1];
    assert.ok(p >= y - 1e-9);
    y = p;
  }
});

test("레버 당기기: 누르는 동안 버팀 구간을 게이지대로, 끊은 뒤 잡아 내림을 E로 재생하고 풀며, 모습은 차단기 앞에서 차단기를 봄", () => {
  const pull = ESCAPE.antenna.pull;
  assert.deepEqual(pullPose(0, null), { time: 0, weight: 0 });
  assert.equal(pullPose(0.5, null).time, pull.grip * 0.5);
  assert.ok(pullPose(pull.grab / 2, null).weight > 0 && pullPose(pull.grab / 2, null).weight < 1);
  assert.equal(pullPose(1, null).weight, 1);
  // 끊은 뒤: 0에서 grip, 잡아 내림이 끝나면 end, rest 동안 1, release 뒤 0
  assert.equal(pullPose(1, 0).time, pull.grip);
  assert.equal(pullPose(0, 10).time, pull.end);
  assert.equal(pullPose(0, pull.end - pull.grip + pull.rest).weight, 1);
  assert.equal(pullPose(0, pull.end - pull.grip + pull.rest + pull.release).weight, 0);
  // 모습: 몫 0이면 몸 그대로, 1이면 레버 끝에서 차단기의 바깥 방향으로 stand만큼 떨어져 축 쪽을 봄(레버가 옆으로 비켜 있어도 방향은 차단기 것)
  const cut = { x: 3, z: 4 };
  const grip = { x: 3 + 0.8 * 0.2, z: 4 - 0.6 * 0.2 };
  const body = { x: 3.5, z: 4.9, yaw: 1 };
  assert.deepEqual(pullStand(body, grip, cut, 0), body);
  const stood = pullStand(body, grip, cut, 1);
  assert.ok(Math.abs(stood.x - (grip.x + 0.6 * pull.stand)) < 1e-9 && Math.abs(stood.z - (grip.z + 0.8 * pull.stand)) < 1e-9);
  const facing = [Math.sin(stood.yaw), Math.cos(stood.yaw)];
  assert.ok(Math.abs(facing[0] - -0.6) < 1e-9 && Math.abs(facing[1] - -0.8) < 1e-9);
});

test("다 와서 선 사람들은 일부가 기지개를 켜고, 일부가 그 뒤 하늘을 올려다보며, 클립이 바뀔 때 섞임", () => {
  const plans = peoplePlans(PEOPLE.count.desktop, PLANS, tiers);
  const stretchers = plans.filter((plan) => plan.stretchAt !== null);
  const lookers = plans.filter((plan) => plan.lookAt !== null);
  assert.ok(stretchers.length > plans.length * 0.3 && stretchers.length < plans.length * 0.8, `기지개 ${stretchers.length}`);
  assert.ok(lookers.length > plans.length * 0.35 && lookers.length < plans.length * 0.85, `올려다보기 ${lookers.length}`);
  const { stretch } = PEOPLE.after;
  for (const plan of stretchers) {
    const at = plan.arrive + plan.stretchAt!;
    const mid = personPose(plan, at + 1);
    assert.equal(mid.clip, "Stretch");
    assert.ok(Math.abs(mid.time - 1) < 1e-9);
    const begin = personPose(plan, at + 0.01);
    assert.equal(begin.prev, "Idle");
    assert.ok(begin.mix < 0.1);
    if (plan.lookAt !== null) assert.ok(plan.lookAt >= plan.stretchAt! + stretch.duration);
  }
  for (const plan of lookers) {
    const pose = personPose(plan, plan.arrive + plan.lookAt! + 5);
    assert.equal(pose.clip, "LookUp");
    assert.ok(pose.time >= 0 && pose.time < PEOPLE.after.lookUp.duration);
    assert.equal(pose.mix, 1);
  }
  // 아무것도 안 하는 사람은 Idle에 머묾
  const still = plans.find((plan) => plan.stretchAt === null && plan.lookAt === null);
  if (still) assert.equal(personPose(still, still.arrive + 30).clip, "Idle");
});
