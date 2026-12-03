import { test } from "node:test";
import assert from "node:assert/strict";
import { ESCAPE, PEOPLE } from "../config/escape.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { groundAt, leadPlan, leadPose, peoplePlans, personPose, pileField, rubbleCollider, rubbleInput, rubblePlans } from "./escape.ts";
import { curveAt, fieldHeight, findRoute, heightField, pathAt, pathPenetration, personLook, routeOnField, smoothPath } from "./people.ts";
import { hash01 } from "./quat.ts";
import { buildTower } from "./tower.ts";

// 탈출 결말의 사람들: 더미를 뚫지 않는 길, 클립의 차례, 끝 자세, 차림.

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const { tiers, tvs } = buildTower(TOWER, CHASSIS, SCREEN);
const RUBBLE = rubblePlans(
  rubbleInput(
  tvs.map((tv) => ({ id: tv.id, position: tv.position, yaw: tv.rotation[1], scale: tv.scale, size: tv.size, pushed: tv.pushed })),
  CHASSIS,
  { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, center: [SCREEN_CENTER[0], SCREEN_CENTER[1], SCREEN_CENTER[2] + TOWER.panels.glassZ] },
  TOWER.panels,
),
  tiers,
  CHASSIS,
);
const BOXES = RUBBLE.map(rubbleCollider).filter((c) => c.kind === "box");
const FIELD = pileField(BOXES, tiers);
const DESKTOP = peoplePlans(PEOPLE.count.desktop, RUBBLE, tiers);
const PHONE = peoplePlans(PEOPLE.count.phone, RUBBLE, tiers);
const RUBBLE_END = Math.max(...RUBBLE.map((plan) => plan.at + plan.duration));

test("높이 마당: 부풀린 상자 안은 그 윗면, 밖은 바닥", () => {
  const box = { kind: "box" as const, x: 1, z: 2, halfX: 0.5, halfZ: 0.3, yaw: 0.6, yMin: 0, yMax: 0.8 };
  const field = heightField([box], () => 0, { cell: 0.1, extent: 4, pad: 0.2 });
  assert.equal(fieldHeight(field, 1, 2), Math.fround(0.8));
  assert.equal(fieldHeight(field, 3.5, -3.5), 0);
  // 상자 로컬 x로 반 폭 + pad 안쪽(character.ts와 같은 회전)
  const local = (lx: number, lz: number) => [1 + lx * Math.cos(0.6) + lz * Math.sin(0.6), 2 - lx * Math.sin(0.6) + lz * Math.cos(0.6)] as const;
  assert.equal(fieldHeight(field, ...local(0.65, 0)), Math.fround(0.8));
  assert.equal(fieldHeight(field, ...local(1.1, 0)), 0);
});

test("길 찾기: 벽이 있으면 틈으로 돌아가고, 편 길도 벽을 뚫지 않음", () => {
  // x = 0에 z ∈ [-3, 2]의 높은 벽. 틈은 z > 2
  const wall = { kind: "box" as const, x: 0, z: -0.5, halfX: 0.2, halfZ: 2.5, yaw: 0, yMin: 0, yMax: 3 };
  const field = heightField([wall], () => 0, { cell: 0.2, extent: 5, pad: 0.2 });
  const cells = routeOnField(field, [-2, 0], [2, 0], () => true, { height: 2, climb: 3 });
  const path = smoothPath(field, cells, 2);
  assert.ok(Math.max(...path.map((p) => p.y)) === 0, "높은 벽은 넘지 않고 돌아감");
  assert.ok(Math.max(...path.map((p) => p.z)) > 2, "틈(z > 2)으로");
  assert.equal(pathPenetration(field, path), 0);
});

test("사람들의 길: 더미의 어느 상자도 뚫지 않음(발 ≥ 지나는 자리의 높이), 처음과 끝은 나오는 틈과 고리", () => {
  for (const plans of [DESKTOP, PHONE]) {
    for (const plan of plans) {
      assert.equal(pathPenetration(FIELD, plan.path), 0, `방위 ${plan.azimuth.toFixed(2)}`);
      const end = plan.path[plan.path.length - 1];
      assert.ok(Math.abs(Math.hypot(end.x, end.z) - plan.to) < 1e-9 && end.y === 0, "고리 위의 빈 땅에 섬");
      const start = plan.path[0];
      // emerge + 2m 안에 높이 제한 아래의 틈이 없는 방위만 더미 가장자리 쪽(emergeOuter)까지
      assert.ok(Math.hypot(start.x, start.z) >= PEOPLE.emerge - 0.8 - 1e-9 && Math.hypot(start.x, start.z) <= PEOPLE.emerge + PEOPLE.emergeOuter + 1e-9, "더미 속(emerge 둘레)에서 나옴");
    }
  }
  // 더미 한가운데는 빈틈이 없어(그래서 넘어 나옴) 이 검사가 헛돌지 않음
  assert.ok(fieldHeight(FIELD, 0, PEOPLE.emerge) > 0.3);
});

test("사람들의 길: 큰 판 위로 오르지 않음(가장 높은 발 ≤ route.maxHeight, 0.6m 사이의 오르내림 ≤ route.maxHeight)", () => {
  const cap = PEOPLE.route.maxHeight;
  let nearStarts = 0;
  for (const plans of [DESKTOP, PHONE]) {
    for (const plan of plans) {
      const top = Math.max(...plan.path.map((p) => p.y));
      assert.ok(top <= cap + 1e-6, `방위 ${plan.azimuth.toFixed(2)}의 가장 높은 발 ${top.toFixed(2)}m`);
      let drop = 0;
      for (let s = 0; s + 0.6 <= plan.length; s += 0.05) drop = Math.max(drop, Math.abs(pathAt(plan.path, s).y - pathAt(plan.path, s + 0.6).y));
      assert.ok(drop <= cap + 1e-6, `방위 ${plan.azimuth.toFixed(2)}에서 0.6m 사이 ${drop.toFixed(2)}m 오르내림`);
      if (Math.hypot(plan.path[0].x, plan.path[0].z) <= PEOPLE.emerge + 2 + 1e-9) nearStarts++;
    }
  }
  // 바깥(emergeOuter)으로 밀리는 사람은 일부(남서쪽의 큰 판)뿐이고, 절반 넘게는 emerge 둘레에서 나옴
  assert.ok(nearStarts / (DESKTOP.length + PHONE.length) > 0.5, `emerge + 2m 안에서 나오는 몫 ${(nearStarts / (DESKTOP.length + PHONE.length)).toFixed(2)}`);
  // 제한이 헛돌지 않음: 더미에는 이보다 높은 칸이 있음
  assert.ok(Math.max(...FIELD.h) > cap + 1);
});

test("NPC의 이끄는 길: 사람들과 같은 길 찾기로 더미를 뚫지 않고 높이 제한 아래, 사람들보다 먼저 나와 땅의 자리 앞에 섬(Phase 14a)", () => {
  for (let k = 0; k < 8; k++) {
    const azimuth = (k / 8) * Math.PI * 2 + 0.2;
    const plan = leadPlan(azimuth, RUBBLE, tiers);
    assert.equal(pathPenetration(FIELD, plan.path), 0, `방위 ${azimuth.toFixed(2)}`);
    assert.ok(Math.max(...plan.path.map((p) => p.y)) <= PEOPLE.route.maxHeight + 1e-6, `방위 ${azimuth.toFixed(2)}: 큰 판 위로 오르지 않음`);
    const end = leadPose(plan, ESCAPE.seconds);
    assert.ok(Math.abs(Math.hypot(end.x, end.z) - (ESCAPE.groundDistance - 3)) < 1e-6 && end.y === 0 && !end.walking, "땅의 자리 앞에 섬");
    assert.equal(leadPose(plan, plan.at - 0.01).visible, false);
    assert.ok(plan.at >= ESCAPE.people[0] - 0.6 - 1e-9 && plan.at + plan.length / plan.speed <= ESCAPE.people[1] + 1e-6, "사람들과 같은 구간에 나와 people 끝까지 닿음");
  }
});

test("길 찾기: 높이 제한(maxHeight)보다 높은 칸은 지나지 않고, 돌아갈 곳이 없으면 findRoute가 null", () => {
  const wall = { kind: "box" as const, x: 0, z: 0, halfX: 0.5, halfZ: 6, yMin: 0, yMax: 1.5, yaw: 0 };
  const field = heightField([wall], () => 0, { cell: 0.25, extent: 8, pad: 0 });
  const open = routeOnField(field, [-3, 0], [3, 0], () => true, { height: 0, climb: 0 });
  assert.ok(Math.max(...smoothPath(field, open, 2).map((p) => p.y)) > 1.2, "제한이 없으면 낮은 벽을 넘음");
  const capped = routeOnField(field, [-3, 0], [3, 0], () => true, { height: 0, climb: 0, maxHeight: 1.2 });
  assert.equal(Math.max(...smoothPath(field, capped, 2).map((p) => p.y)), 0, "제한이 있으면 벽 끝으로 돌아감");
  assert.equal(findRoute(field, [-3, 0], [3, 0], (x, z) => Math.abs(z) < 5, { height: 0, climb: 0, maxHeight: 1.2 }), null);
});

test("사람들의 길: 빈 땅이 있으면 상자 위를 넘지 않고 틈으로 감(더미 바깥쪽 반지름 11m 넘어서는 대부분 땅)", () => {
  let ground = 0;
  let total = 0;
  for (const plan of DESKTOP) {
    for (const p of plan.path) {
      if (Math.hypot(p.x, p.z) < 11.5) continue;
      total++;
      // 땅은 탑 밑 받침의 단 윗면이거나 바닥(0)입니다.
      if (p.y === groundAt(Math.hypot(p.x, p.z), tiers)) ground++;
    }
  }
  assert.ok(ground / total >= 0.8, `더미 가장자리 바깥에서 땅을 걷는 몫 ${(ground / total).toFixed(2)}`);
});

test("사람들의 자세: 솟아 나와 비틀거림 → 걷기·뛰기 → 고리에서 Idle, 발은 길의 높이 위", () => {
  const { stumble, rise } = PEOPLE;
  const gaits = new Set<string>();
  for (const plan of DESKTOP) {
    gaits.add(plan.gait);
    assert.ok(plan.arrive <= ESCAPE.people[1] + 1e-9 && plan.arrive <= ESCAPE.seconds, `고리에 닿는 E ${plan.arrive.toFixed(2)}`);
    assert.ok(plan.at >= ESCAPE.people[0]);
    assert.equal(personPose(plan, plan.at + 0.1).clip, "Stumble");
    assert.ok(personPose(plan, plan.at + 0.1).y < pathAt(plan.path, 0).y, "처음에는 틈 아래에서 솟아 나옴");
    if (plan.arrive > plan.at + stumble.duration + 0.1) assert.equal(personPose(plan, plan.at + stumble.duration + 0.05).clip, plan.gait);
    // 동작 줄이기: E가 곧바로 끝(600, components/canvas/Escape)이라 모두 끝 자세(기지개는 끝났고 Idle 또는 올려다보기, 더미 쪽을 봄)
    const end = personPose(plan, 600);
    assert.equal(end.clip, plan.lookAt === null ? "Idle" : "LookUp");
    assert.equal(end.mix, 1);
    const facing = Math.atan2(-end.x, -end.z);
    assert.ok(Math.abs(Math.atan2(Math.sin(end.heading - facing), Math.cos(end.heading - facing))) < 1e-6, "더미 쪽을 돌아봄");
    // 한 프레임에 튀지 않고, 솟은 뒤에는 발이 지나는 자리의 높이 아래로 내려가지 않음
    let last = personPose(plan, plan.at);
    for (let e = plan.at + 1 / 60; e < plan.arrive + 1; e += 1 / 60) {
      const pose = personPose(plan, e);
      assert.ok(Math.hypot(pose.x - last.x, pose.z - last.z) <= (PEOPLE.run.speed[1] + 0.5) / 60 + 1e-6, `E ${e.toFixed(2)}에서 튐`);
      if (e - plan.at >= rise.seconds) assert.ok(pose.y >= fieldHeight(FIELD, pose.x, pose.z) - 1e-6, "상자 속으로 꺼지지 않음");
      last = pose;
    }
  }
  assert.ok(gaits.has("Walk") && gaits.has("Run"), "걷는 사람과 뛰는 사람이 섞임");
});

test("사람들의 자세: 비틀거림은 클립의 뿌리 거리 곡선을 따르고, 걸음의 클립 시각은 간 거리 / 제 빠르기", () => {
  const plan = DESKTOP[3];
  const curve = PEOPLE.stumble.curve;
  assert.equal(curveAt(curve, 1.05), (curve[10][1] + curve[11][1]) / 2);
  const a = personPose(plan, plan.at + 1);
  const p = pathAt(plan.path, curveAt(curve, 1));
  assert.ok(Math.hypot(a.x - p.x, a.z - p.z) < 1e-9);
  const clip = plan.gait === "Run" ? PEOPLE.run : PEOPLE.walk;
  const t0 = plan.at + PEOPLE.stumble.duration + 0.3;
  const t1 = t0 + 0.05;
  if (t1 < plan.arrive) {
    const d = (personPose(plan, t1).time - personPose(plan, t0).time + clip.duration) % clip.duration;
    assert.ok(Math.abs(d - (plan.speed * 0.05) / clip.clipSpeed) < 1e-6, "발이 미끄러지지 않는 클립 빠르기");
  }
});

test("사람들이 끝에 서는 자리는 서로 겹치지 않음", () => {
  for (const plans of [DESKTOP, PHONE]) {
    const ends = plans.map((plan) => personPose(plan, ESCAPE.seconds));
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) assert.ok(Math.hypot(ends[i].x - ends[j].x, ends[i].z - ends[j].z) > 0.9);
  }
});

test("사람들은 무너진 TV가 거의 다 내려앉은 뒤 그 자리를 지남(떨어지는 TV 아래나 아직 없는 더미 위를 걷지 않게)", () => {
  // 칸마다 마지막 TV가 내려앉는 E(사람의 길과 같은 부풀림)
  const landed = heightField(
    BOXES.map((box, i) => ({ ...box, yMax: RUBBLE[i].at + RUBBLE[i].duration })),
    () => 0,
    PEOPLE.route,
  );
  let late = 0;
  let total = 0;
  for (const plan of DESKTOP) {
    for (let e = plan.at; e <= plan.arrive; e += 0.1) {
      const pose = personPose(plan, e);
      const at = fieldHeight(landed, pose.x, pose.z);
      if (at === 0) continue;
      total++;
      if (e >= at - 1e-3) late++;
    }
  }
  assert.ok(late / total >= 0.9, `내려앉은 뒤에 지나는 몫 ${(late / total).toFixed(2)} (마지막 TV ${RUBBLE_END.toFixed(2)})`);
});

test("사람들의 빠르기: 걷기·뛰기 클립의 timeScale이 지나치지 않음", () => {
  for (const plan of [...DESKTOP, ...PHONE]) {
    const clip = plan.gait === "Run" ? PEOPLE.run : PEOPLE.walk;
    const scale = plan.speed / clip.clipSpeed;
    assert.ok(scale >= (plan.gait === "Run" ? 0.7 : 1) && scale <= (plan.gait === "Run" ? 1.35 : 1.55), `${plan.gait} timeScale ${scale.toFixed(2)}`);
  }
});

test("차림: 여섯 변형이 고르게 섞이고 이웃은 다르며, 슬롯마다 색이 정해짐", () => {
  const { variants, palette } = PEOPLE.look;
  const looks = Array.from({ length: PEOPLE.count.desktop }, (_, j) => personLook(j, variants, palette, hash01));
  const counts = variants.map((_, v) => looks.filter((look) => look.variant === v).length);
  assert.ok(Math.min(...counts) >= Math.floor(PEOPLE.count.desktop / variants.length) - 1, `변형별 수 ${counts}`);
  for (let j = 1; j < looks.length; j++) assert.notEqual(looks[j].variant, looks[j - 1].variant, `${j}번과 이웃이 같은 변형`);
  for (const look of looks) {
    for (const slot of ["skin", "hair", "top", "sleeve", "forearm", "bottom", "shin", "shoe", "gear"]) assert.match(look.colors[slot], /^#[0-9a-f]{6}$/, slot);
    assert.notEqual(look.colors.top, look.colors.bottom);
  }
  assert.equal(new Set(looks.map((look) => `${look.colors.top}${look.colors.bottom}${look.colors.skin}`)).size >= 30, true, "색 조합이 흔히 겹치지 않음");
});
