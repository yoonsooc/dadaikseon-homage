import assert from "node:assert/strict";
import { test } from "node:test";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { NOISE } from "../config/noise.ts";
import { SKY } from "../config/sky.ts";
import { TOWER } from "../config/tower.ts";
import { WORLD } from "../config/world.ts";
import type { EmergePose } from "./crowd.ts";
import { BOT, createCrowd, setCrowdSize, stepCrowd } from "./crowd.ts";
import { botCount, NOISE_START, QUIET_START, noiseAt } from "./noise.ts";
import {
  botBirth,
  botSource,
  botSourceNear,
  countUpTo,
  emergePose,
  emergeScale,
  emergeSeconds,
  errorLocal,
  errorSchedule,
  errorVariant,
  fromSky,
  queueEmerge,
  skyPath,
  HOP,
  towerLedges,
  towerPath,
  tumbleTurn,
  type ScreenAnchor,
} from "./screenBots.ts";
import { skyScreenLayout } from "./sky.ts";
import { buildTower, plinthHeightAt, towerPlinth } from "./tower.ts";
import { mayShowThumbnail } from "./youtubePolicy.ts";

// 7b 오류 화면과 화면에서 나오는 봇. components/canvas/errorPlan.ts와 같은 재료(탑·하늘 배치)로 만듭니다.

const tower = buildTower(
  TOWER,
  { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] },
  { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] },
);
const FRONT = SCREEN_CENTER[2] + CRT_DIMENSIONS.bezelDepth;
const ANCHORS: ScreenAnchor[] = tower.tvs.map((tv) => {
  const yaw = tv.rotation[1];
  const s = tv.scale;
  const lx = SCREEN_CENTER[0] * s;
  const lz = FRONT * s;
  return {
    x: tv.position[0] + Math.cos(yaw) * lx + Math.sin(yaw) * lz,
    y: tv.position[1] + SCREEN_CENTER[1] * s,
    z: tv.position[2] - Math.sin(yaw) * lx + Math.cos(yaw) * lz,
    nx: Math.sin(yaw),
    ny: 0,
    nz: Math.cos(yaw),
  };
});
const SPAWN = tower.tvs.map((tv) => tv.pushed === 0 && tv.size === 1);
const TOWER_ERRORS = errorSchedule(SPAWN, NOISE.errors.tower, 101);
const SKY_LAYOUT = skyScreenLayout(SKY.screens);
const SKY_SPAWN = SKY_LAYOUT.map((screen) => {
  const [x, , z] = screen.position;
  const r = Math.hypot(x, z);
  const h = Math.hypot(screen.normal[0], screen.normal[2]) || 1;
  return r <= NOISE.emerge.sky.maxRadius && -(x * screen.normal[0] + z * screen.normal[2]) / (r * h) >= NOISE.emerge.sky.facing;
});
const SKY_ERRORS = errorSchedule(SKY_SPAWN, NOISE.errors.sky, 202);
const BASE = tower.tiers[0].outerRadius;
const PLINTH = towerPlinth(TOWER, tower.tiers);
const LEDGES = towerLedges(tower.tiers, PLINTH);
const CAP = NOISE.bots.cap.desktop;
const pose = (): EmergePose => ({ x: 0, y: 0, z: 0, heading: 0, phase: 0, vx: 0, vz: 0, done: false });

test("오류 화면은 7b가 시작한 뒤에만, 하나씩 차례로 늘고 되감으면 같은 수로 돌아감", () => {
  assert.equal(errorLocal(NOISE_START - 1e-6), -1, "7b 앞은 어느 화면도 오류가 아님");
  const sorted = TOWER_ERRORS.order.map((i) => TOWER_ERRORS.at[i]);
  for (let k = 1; k < sorted.length; k++) assert.ok(sorted[k] > sorted[k - 1], "같은 순간에 둘이 바뀌지 않음");
  assert.equal(sorted[0], NOISE.errors.tower.start);
  assert.ok(Math.abs(sorted.at(-1)! - (NOISE.errors.tower.start + NOISE.errors.tower.span)) < 1e-9);
  assert.ok(NOISE.errors.tower.start + NOISE.errors.tower.span < 1, "7c 앞에 모두 바뀜");
  // 앞쪽은 드문드문, 뒤로 갈수록 촘촘
  assert.ok(sorted[1] - sorted[0] > sorted.at(-1)! - sorted.at(-2)!);
  let last = 0;
  for (let p = NOISE_START; p <= QUIET_START; p += 0.002) {
    const n = countUpTo(sorted, errorLocal(p));
    assert.ok(n >= last, "앞으로 가면 줄지 않음");
    last = n;
  }
  const at = NOISE_START + 0.05;
  assert.equal(countUpTo(sorted, errorLocal(at)), countUpTo(sorted, errorLocal(at)), "진행률만의 함수");
  // 썸네일이 보이는 동안(0.70 앞)에는 오류 그림이 없음: 썸네일이 꺼지고 나서 오류 그림
  for (let p = 0.6; p < NOISE_START; p += 0.001) {
    assert.ok(mayShowThumbnail({ progress: p, shift: "idle", escape: "idle" }));
    assert.equal(errorLocal(p), -1);
  }
  assert.equal(mayShowThumbnail({ progress: NOISE_START, shift: "idle", escape: "idle" }), false);
});

test("오류 그림 네 가지가 탑에 고루 쓰이고, 첫 화면은 봇이 나올 수 있는 화면", () => {
  const counts = [0, 0, 0, 0];
  tower.tvs.forEach((_, i) => counts[errorVariant(i, 11)]++);
  for (const c of counts) assert.ok(c > tower.tvs.length * 0.18, counts.join(","));
  assert.ok(SPAWN[TOWER_ERRORS.order[0]]);
  assert.ok(SKY_SPAWN[SKY_ERRORS.order[0]]);
  assert.ok(SKY_ERRORS.spawnOrder.length >= 3, "하늘에도 나오는 화면이 여럿");
  // 봇이 나올 수 있는 낮은 단 화면이 먼저 바뀜(bias)
  const half = TOWER_ERRORS.order.slice(0, 200).filter((i) => SPAWN[i]).length / 200;
  assert.ok(half > SPAWN.filter(Boolean).length / SPAWN.length);
});

test("봇이 태어나는 l은 noiseAt의 봇 수의 역이고 수는 그대로", () => {
  for (const cap of [NOISE.bots.cap.desktop, NOISE.bots.cap.phone]) {
    for (let id = 0; id < cap; id++) {
      const l = botBirth(id);
      assert.ok(botCount(l, cap) > id, `${id}`);
      assert.ok(botCount(l - 1e-6, cap) <= id, `${id}`);
    }
  }
  assert.equal(noiseAt(QUIET_START - 1e-6, "desktop").bots, CAP);
  assert.equal(noiseAt(NOISE_START + (NOISE.bots.firstAt + 1e-6) * (QUIET_START - NOISE_START), "desktop").bots, NOISE.bots.initial);
});

test("봇은 태어날 때 이미 오류로 바뀐, 봇이 나올 수 있는 화면에서 나옴(다섯째마다 하늘)", () => {
  for (let id = 0; id < CAP; id++) {
    const sky = fromSky(id);
    const schedule = sky ? SKY_ERRORS : TOWER_ERRORS;
    const source = botSource(id, schedule);
    assert.ok((sky ? SKY_SPAWN : SPAWN)[source], `${id}`);
    assert.ok(schedule.at[source] <= botBirth(id) + 1e-12, `봇 ${id}의 화면이 아직 오류가 아님`);
    assert.equal(botSource(id, schedule), source, "고정");
  }
  // 여러 화면에서 나옴
  const used = new Set(Array.from({ length: CAP }, (_, id) => (fromSky(id) ? -1 : botSource(id, TOWER_ERRORS))));
  assert.ok(used.size > 60, `${used.size}`);
});

test("탑 화면의 봇은 캐릭터에게 가까운, 이미 오류로 바뀐 화면에서 나옴(탑 위에 올라가 있어도 곁에서)", () => {
  const near = NOISE.emerge.near;
  for (const at of [
    { x: 0, y: 1.2, z: 11 },
    { x: 3, y: tower.tiers[6].yMax + 1.2, z: tower.tiers[6].outerRadius - 0.5 },
    { x: -2, y: tower.tiers[10].yMax + 1.2, z: -tower.tiers[10].outerRadius },
  ]) {
    for (let id = 0; id < CAP; id++) {
      if (fromSky(id)) continue;
      const source = botSourceNear(id, TOWER_ERRORS, ANCHORS, at);
      assert.ok(SPAWN[source] && TOWER_ERRORS.at[source] <= botBirth(id) + 1e-12, `봇 ${id}의 화면이 아직 오류가 아님`);
      assert.equal(botSourceNear(id, TOWER_ERRORS, ANCHORS, at), source, "같은 자리면 같은 화면");
      // 그때 바뀐 화면 가운데 near번째 안으로 가까움
      const d = (i: number) => Math.hypot(ANCHORS[i].x - at.x, ANCHORS[i].y - at.y, ANCHORS[i].z - at.z);
      const closer = TOWER_ERRORS.spawnOrder.filter((i) => TOWER_ERRORS.at[i] <= botBirth(id) + 1e-12 && d(i) < d(source) - 1e-9).length;
      assert.ok(closer < near, `봇 ${id}: 더 가까운 화면 ${closer}대`);
    }
    // 수가 다 찼을 때(오류 화면이 많을 때) 나오는 화면은 캐릭터 높이 가까이(3m 안)
    const late = CAP - 1 - (CAP % NOISE.bots.skyEvery === 0 ? 1 : 0);
    const source = botSourceNear(late, TOWER_ERRORS, ANCHORS, at);
    assert.ok(Math.abs(ANCHORS[source].y - at.y) < 3, `높이 차 ${(ANCHORS[source].y - at.y).toFixed(2)}m`);
  }
});

test("나오는 줄: 한꺼번에 태어나도 1초에 rate마리까지, 줄이 비면 바로", () => {
  for (const rate of [NOISE.emerge.rate.desktop, NOISE.emerge.rate.phone]) {
    let queue = 0;
    const delays: number[] = [];
    for (let id = 0; id < 100; id++) {
      const next = queueEmerge(queue, 10, id, rate);
      queue = next.queue;
      delays.push(next.delay);
      assert.ok(next.delay >= 0);
    }
    // 100마리가 한 프레임에 태어나도 100 / rate초에 걸쳐 나옴
    assert.ok(Math.abs(queue - (10 + 100 / rate)) < 1e-9);
    const sorted = [...delays].sort((a, b) => a - b);
    for (let k = 0; k + rate < sorted.length; k++) assert.ok(sorted[k + rate] - sorted[k] >= 1 - NOISE.emerge.jitter - 1e-9, "1초에 rate마리 남짓");
    // 줄이 지난 뒤면 기다리지 않음(흔들림만)
    const fresh = queueEmerge(queue, queue + 5, 7, rate);
    assert.ok(fresh.delay <= NOISE.emerge.jitter);
  }
  assert.ok(NOISE.emerge.rate.phone < NOISE.emerge.rate.desktop);
});

test("탑 화면의 봇: 어느 단의 화면에서 나와도 아래 단의 턱을 뚫지 않고, 바로 아래 턱에 부딪혀 튀며 받침에 닿음", () => {
  const out = pose();
  const sources = TOWER_ERRORS.spawnOrder;
  const edge = NOISE.emerge.bounce.edge;
  let skipped = 0;
  let bounces = 0;
  for (let j = 0; j < sources.length; j++) {
    const source = sources[j];
    const id = j % CAP;
    const anchor = ANCHORS[source];
    const tier = tower.tvs[source].tier;
    const path = towerPath(anchor, id, LEDGES);
    emergePose(path, 0, out);
    assert.ok((out.x - anchor.x) * anchor.nx + (out.z - anchor.z) * anchor.nz < 0, "처음에는 화면 면 안쪽(밀고 나오는 것으로 보임)");
    emergePose(path, path.push, out);
    assert.ok((out.x - anchor.x) * anchor.nx + (out.z - anchor.z) * anchor.nz > 0.3, "밀고 나옴");
    const hops = path.hops!;
    const hits = hops.length / HOP - 1;
    if (tier > 0) {
      // 첫 부딪힘은 바로 아래 단의 턱
      assert.ok(hits >= 1, `봇 ${id}(${tier}단)이 턱에 부딪히지 않음`);
      assert.equal(hops[HOP + 2], tower.tiers[tier - 1].yMax, `봇 ${id}(${tier}단)의 첫 부딪힘이 바로 아래 턱이 아님`);
      // 튀어 넘어간 빠르기가 남아 턱 하나를 건너뛸 수 있으나 절반 넘게는 턱마다 부딪힘
      skipped += tier - hits;
      bounces += tier;
    } else assert.equal(hits, 0, "맨 아래 단은 바로 받침에");
    let prev = { x: out.x, y: out.y, z: out.z };
    for (let t = path.push; t <= emergeSeconds(path) + 0.05; t += 0.01) {
      emergePose(path, t, out);
      const r = Math.hypot(out.x, out.z);
      for (let k = 0; k < tier; k++) {
        if (r <= tower.tiers[k].outerRadius + edge - 0.01) assert.ok(out.y >= tower.tiers[k].yMax - 1e-6, `봇 ${id}이 ${k}단 턱을 뚫음`);
      }
      assert.ok(out.y >= plinthHeightAt(PLINTH, r + edge) - 1e-6 || r > BASE + 4, "받침을 뚫지 않음");
      assert.ok(Math.hypot(out.x - prev.x, out.y - prev.y, out.z - prev.z) < 0.3, "끊기지 않음");
      prev = { x: out.x, y: out.y, z: out.z };
    }
    emergePose(path, emergeSeconds(path) + 0.01, out);
    const r = Math.hypot(out.x, out.z);
    assert.ok(out.done && r > BASE, "탑 밖");
    assert.equal(out.y, plinthHeightAt(PLINTH, r), "받침(이나 땅) 위에 섬");
    assert.ok(out.vx * out.x + out.vz * out.z > 0, "바깥으로 걸어 나감");
  }
  assert.ok(skipped / bounces < 0.5, `건너뛴 턱 ${skipped}/${bounces}`);
});

test("하늘 화면의 봇: 화면에서 나와 천천히 떠 내려와 걸어 다니는 영역 안에 닿음", () => {
  const out = pose();
  for (let id = NOISE.bots.skyEvery - 1; id < CAP; id += NOISE.bots.skyEvery) {
    const screen = SKY_LAYOUT[botSource(id, SKY_ERRORS)];
    const [x, y, z] = screen.position;
    const [nx, ny, nz] = screen.normal;
    const path = skyPath({ x, y, z, nx, ny, nz }, screen.width, screen.height, id);
    emergePose(path, 0, out);
    assert.ok((out.x - x) * nx + (out.y - y) * ny + (out.z - z) * nz < 0, "화면 면 안쪽에서 시작");
    let lastY = Infinity;
    for (let t = path.push; t <= emergeSeconds(path); t += 0.05) {
      emergePose(path, t, out);
      assert.ok(out.y <= lastY + 1e-9, "떠 내려오는 동안 다시 오르지 않음");
      lastY = out.y;
    }
    assert.ok(path.fall >= 2 && path.fall <= 7, `${path.fall}`);
    assert.equal(emergeScale(path, path.to[1]), NOISE.emerge.skyScale, "화면 높이에서 크게");
    assert.equal(emergeScale(path, 0), 1, "땅에서는 다른 봇과 같은 키");
    assert.equal(emergeScale(towerPath(ANCHORS[0], id, LEDGES), 5), 1, "탑 길은 그대로");
    emergePose(path, emergeSeconds(path) + 0.01, out);
    const r = Math.hypot(out.x, out.z);
    assert.ok(out.done && out.y === 0);
    assert.ok(r > BASE + 1 && r < WORLD.radius, `${r}`);
  }
});

test("무리: 기다리는 봇은 그대로, 길대로 내려와 walking이 되고 되감으면 사라짐", () => {
  const crowd = createCrowd(8);
  const path = towerPath(ANCHORS[TOWER_ERRORS.spawnOrder[0]], 0, LEDGES);
  setCrowdSize(crowd, 1, () => ({ x: path.from[0], y: path.from[1], z: path.from[2], vx: 0, vy: 0, vz: 0, heading: 0, state: BOT.falling, age: -0.5 }), Infinity);
  const target = { x: 30, z: 0, grounded: true, emerge: (_id: number, age: number, o: EmergePose) => void emergePose(path, age, o) };
  stepCrowd(crowd, target, 0.04);
  assert.equal(crowd.state[0], BOT.falling);
  assert.ok(crowd.age[0] < 0 && crowd.x[0] === Math.fround(path.from[0]), "기다리는 동안은 화면 속");
  for (let k = 0; k < 200 && crowd.state[0] === BOT.falling; k++) stepCrowd(crowd, target, 0.04);
  assert.equal(crowd.state[0], BOT.walking);
  assert.equal(crowd.y[0], Math.fround(path.floor), "닿은 바닥(받침) 높이");
  stepCrowd(crowd, { ...target, ground: () => 0.5 }, 0.04);
  assert.equal(crowd.y[0], 0.5, "걷는 봇은 바닥 높이를 따름");
  setCrowdSize(crowd, 0, () => {
    throw new Error("되감기에서 새로 나오지 않음");
  });
  assert.equal(crowd.state[0], BOT.dormant);
});

test("탑에서 떨어지는 봇은 천천히 정수 바퀴 돌아 바로 선 자세로 내려서고, 몸은 꺾이지 않음. 하늘 봇은 빠르게 돎", () => {
  const out = pose();
  const { rate } = NOISE.emerge.tumble;
  let rolled = 0;
  for (let j = 0; j < TOWER_ERRORS.spawnOrder.length; j += 7) {
    const source = TOWER_ERRORS.spawnOrder[j];
    const path = towerPath(ANCHORS[source], j % CAP, LEDGES);
    const turns = path.tumble * path.fall;
    assert.ok(Math.abs(turns - Math.round(turns)) < 1e-9, "정수 바퀴");
    assert.ok(path.tumble <= rate + 1e-9, `천천히(${path.tumble}바퀴/s)`);
    if (path.fall < 1 / rate) assert.equal(turns, 0, "짧은 낙하는 돌지 않음");
    if (turns > 0) rolled++;
    let prev = emergePose(path, path.push, out).heading;
    for (let t = path.push; t <= emergeSeconds(path); t += 0.02) {
      emergePose(path, t, out);
      assert.ok(Math.abs(out.heading - prev) < 0.05, "몸 방향이 한 번에 꺾이지 않음");
      prev = out.heading;
    }
    const end = tumbleTurn(path, emergeSeconds(path) - 1e-9);
    assert.ok(Math.min(end, 1 - end) < 1e-6, "바로 선 자세로 내려섬");
    assert.equal(tumbleTurn(path, path.push * 0.5), 0, "밀고 나오는 동안은 돌지 않음");
    // 팔다리는 낮은 낙하에서도 1초 주기로 움직임
    const a = emergePose(path, path.push + 0.1, out).phase;
    const b = emergePose(path, path.push + 0.35, out).phase;
    assert.ok(Math.abs(b - a - 0.25) < 1e-9, "팔다리 위상이 1초 주기로 흐름");
  }
  assert.ok(rolled > 0, "높이 떨어지면 돎");
  const screen = SKY_LAYOUT[botSource(NOISE.bots.skyEvery - 1, SKY_ERRORS)];
  const [x, y, z] = screen.position;
  const [nx, ny, nz] = screen.normal;
  const sky = skyPath({ x, y, z, nx, ny, nz }, screen.width, screen.height, NOISE.bots.skyEvery - 1);
  assert.equal(sky.tumble, NOISE.emerge.sky.tumble);
  assert.ok(sky.tumble > rate * 2, "하늘 봇은 그대로 빠르게 돎");
});
