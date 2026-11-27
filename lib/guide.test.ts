import assert from "node:assert/strict";
import { test } from "node:test";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { GUIDE_LEAD, GUIDE_LINES } from "../config/guide.ts";
import { TOWER } from "../config/tower.ts";
import { CHARACTER } from "../config/world.ts";
import { advanceTalk, guideTopic, leadRoute, leadStep, routeAt, routeLengths, routeProject, speechMs, type GuideContext } from "./guide.ts";
import { buildTower, flightEntrance, plinthHeightAt, towerPlinth } from "./tower.ts";

const BASE: GuideContext = { future: true, noise: false, quiet: false, escape: "idle", sentinel: false, occupied: false, broke: false, atAntenna: false };

test("상황마다 대사 묶음: 7a 처음 → 7b 깨기 전 → 깬 뒤 → 안테나 앞, 7c, 탈출 중·뒤", () => {
  assert.equal(guideTopic({ ...BASE, future: false }), null);
  assert.equal(guideTopic(BASE), "first");
  assert.equal(guideTopic({ ...BASE, noise: true }), "beforeBreak");
  assert.equal(guideTopic({ ...BASE, noise: true, broke: true }), "afterBreak");
  assert.equal(guideTopic({ ...BASE, noise: true, broke: true, atAntenna: true }), "antenna");
  assert.equal(guideTopic({ ...BASE, quiet: true }), "quiet");
  assert.equal(guideTopic({ ...BASE, noise: true, escape: "running" }), "escape");
  assert.equal(guideTopic({ ...BASE, quiet: true, escape: "done" }), "done");
});

test("부하 초과(파수꾼)·점령이 시기 묶음보다 먼저이고, 탈출이 가장 먼저", () => {
  assert.equal(guideTopic({ ...BASE, sentinel: true }), "sentinel");
  assert.equal(guideTopic({ ...BASE, noise: true, broke: true, occupied: true }), "occupied");
  assert.equal(guideTopic({ ...BASE, noise: true, sentinel: true, occupied: true }), "sentinel");
  assert.equal(guideTopic({ ...BASE, escape: "running", sentinel: true, occupied: true }), "escape");
});

test("C마다 한 줄씩 넘어가고 마지막 줄은 되풀이, 묶음마다 따로 기억", () => {
  let progress = {};
  const said: string[] = [];
  for (let i = 0; i < 5; i++) {
    const step = advanceTalk(progress, "first");
    progress = step.progress;
    said.push(step.line!.text);
  }
  assert.deepEqual(said, [...GUIDE_LINES.first.map((l) => l.text), GUIDE_LINES.first.at(-1)!.text, GUIDE_LINES.first.at(-1)!.text]);
  const other = advanceTalk(progress, "beforeBreak");
  assert.equal(other.index, 0);
  assert.equal(advanceTalk(other.progress, "first").index, GUIDE_LINES.first.length - 1);
  assert.equal(advanceTalk({}, null).line, null);
});

test("대사: 모두 존댓말 초안의 짧은 줄이고 손짓이 있으며, 앞장서기는 깬 뒤의 '따라오세요' 하나", () => {
  const all = Object.values(GUIDE_LINES).flat();
  for (const line of all) {
    assert.ok(line.text.length > 0 && line.text.length <= 30, line.text);
    assert.ok(["Wave", "Point", "Talk", "Beckon"].includes(line.gesture));
  }
  const leads = all.filter((l) => "lead" in l && l.lead);
  assert.equal(leads.length, 1);
  assert.match(leads[0].text, /따라오세요/);
  assert.ok(GUIDE_LINES.afterBreak.some((l) => "lead" in l && l.lead));
});

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const { tiers, flights } = buildTower(TOWER, CHASSIS, SCREEN);
const PLINTH = towerPlinth(TOWER, tiers);
const ENTRANCE = flightEntrance(flights[0], tiers, CHARACTER);
const TOP = tiers.at(-1)!;
const CUT = { x: Math.sin(flights.at(-1)!.steps.at(-1)!.yaw) * (TOWER.antenna.radius + 0.6), z: Math.cos(flights.at(-1)!.steps.at(-1)!.yaw) * (TOWER.antenna.radius + 0.6) };
const ROUTE = leadRoute({ x: 0, z: 20 }, flights, tiers, CUT, ENTRANCE, (r) => plinthHeightAt(PLINTH, r));
const LENGTHS = routeLengths(ROUTE);

test("앞장서는 길: 땅에서 시작해 계단 어귀 → 디딤돌 → 꼭대기 턱의 차단기 옆에서 끝나고, 오르기만 함", () => {
  assert.equal(ROUTE[0].y, 0);
  assert.equal(ROUTE.at(-1)!.y, TOP.yMax);
  const end = ROUTE.at(-1)!;
  const toCut = Math.hypot(end.x - CUT.x, end.z - CUT.z);
  assert.ok(toCut > 0.5 && toCut < GUIDE_LEAD.besideCut + 0.1, `차단기 옆 ${toCut}`);
  for (let i = 1; i < ROUTE.length; i++) assert.ok(ROUTE[i].y >= ROUTE[i - 1].y - 1e-9, `마디 ${i}는 내려가지 않음`);
  const steps = flights.reduce((n, f) => n + f.steps.length, 0);
  assert.ok(ROUTE.length >= steps + 2);
});

test("앞장서는 길: 턱 위의 원호는 위 단의 겉면 바깥, 이 단의 겉면 안(떠 있거나 벽 속을 걷지 않음)", () => {
  for (const p of ROUTE) {
    const r = Math.hypot(p.x, p.z);
    const tier = tiers.findIndex((t) => Math.abs(t.yMax - p.y) < 1e-6);
    if (tier < 0 || tier === tiers.length - 1) continue;
    if (flights.some((f) => f.steps.some((s) => Math.abs(s.yMax - p.y) < 1e-6 && Math.abs(Math.hypot(Math.sin(s.yaw) * s.radius - p.x, Math.cos(s.yaw) * s.radius - p.z)) < 1e-6))) continue;
    assert.ok(r > tiers[tier + 1].outerRadius, `단 ${tier}: r ${r.toFixed(2)} > ${tiers[tier + 1].outerRadius}`);
    assert.ok(r < tiers[tier].outerRadius + 1e-6, `단 ${tier}: r ${r.toFixed(2)} < ${tiers[tier].outerRadius}`);
  }
});

test("길 위 자리 찾기: 길 위의 점은 제 길이로 돌아옴", () => {
  const total = LENGTHS.at(-1)!;
  for (let s = 0; s <= total; s += total / 37) {
    const p = routeAt(ROUTE, LENGTHS, s);
    assert.ok(Math.abs(routeProject(ROUTE, LENGTHS, p) - s) < 0.05, `s ${s}`);
  }
});

test("앞장서기: 캐릭터보다 ahead 앞까지만 가고, 캐릭터가 서면 기다리며, 멀어지면 기다리고, 길 끝에서 멈춤", () => {
  const total = LENGTHS.at(-1)!;
  let lead = { s: 0, walking: false };
  // 캐릭터가 서 있음: ahead까지 가서 기다림
  for (let i = 0; i < 300; i++) lead = leadStep(lead, { playerS: 0, distance: 1, total, dt: 1 / 60 });
  assert.ok(Math.abs(lead.s - GUIDE_LEAD.ahead) < 1e-6);
  const waiting = leadStep(lead, { playerS: 0, distance: 1, total, dt: 1 / 60 });
  assert.equal(waiting.waiting, true);
  // 캐릭터가 조금(resume 아래) 움직여도 바로 걷지 않음
  assert.equal(leadStep(lead, { playerS: GUIDE_LEAD.resume / 2, distance: 1, total, dt: 1 / 60 }).walking, false);
  // 따라오면 다시 걷고 빠르기 상한을 넘지 않음
  const moved = leadStep(lead, { playerS: 2, distance: 1, total, dt: 1 / 60 });
  assert.equal(moved.walking, true);
  assert.ok(moved.s - lead.s <= GUIDE_LEAD.speed / 60 + 1e-9);
  // 뒤처짐(gap 밖): 기다림
  assert.equal(leadStep(lead, { playerS: 10, distance: GUIDE_LEAD.gap + 1, total, dt: 1 / 60 }).walking, false);
  // 끝까지
  let end = { s: total - 0.01, walking: true };
  const done = leadStep(end, { playerS: total, distance: 1, total, dt: 1 });
  assert.equal(done.arrived, true);
  assert.ok(Math.abs(done.s - total) < 0.05);
  end = done;
  assert.equal(leadStep(end, { playerS: total, distance: 1, total, dt: 1 }).walking, false);
});

test("말풍선은 긴 줄일수록 오래(최소 floor) 떠 있다", () => {
  assert.equal(speechMs(null, 2600), 2600);
  assert.equal(speechMs("네", 2600), 2600);
  const long = GUIDE_LINES.first[1].text;
  assert.ok(speechMs(long, 2600) > 2600 && speechMs(long, 2600) < 8000);
});
