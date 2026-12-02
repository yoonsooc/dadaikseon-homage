import { test } from "node:test";
import assert from "node:assert/strict";
import { NOISE } from "../config/noise.ts";
import {
  NOISE_START,
  QUIET_START,
  blockBirth,
  blockCount,
  blockDrop,
  botCount,
  bubbleOrder,
  fallPlans,
  fallPose,
  flickerColor,
  noiseAt,
  noiseLoad,
  noiseLocal,
  replicaCount,
  replicaLayout,
  smallForwardCrossing,
  spreadCount,
  stackHeights,
  type ScreenSlot,
} from "./noise.ts";

test("노이즈 구간은 7b(0.70 ~ 0.92)이고 7c에서 멈춤", () => {
  assert.equal(NOISE_START, 0.7);
  assert.equal(QUIET_START, 0.92);
  assert.equal(noiseLocal(0.6), 0);
  assert.equal(noiseLocal(1), 1);
  const before = noiseAt(0.69, "desktop");
  assert.equal(before.active, false);
  assert.equal(before.bots + before.blocks + before.replicas, 0);
  const quiet = noiseAt(0.95, "desktop");
  assert.equal(quiet.active, true);
  assert.equal(quiet.quiet, true);
  assert.equal(quiet.load, 0, "질문에서는 Load의 노이즈가 0(붉은 배경이 걷힘)");
  assert.equal(quiet.sphere, 0);
});

test("봇 수는 일정 간격마다 두 배이고 기기 상한을 넘지 않음", () => {
  const { firstAt, doubleEvery, initial } = NOISE.bots;
  assert.equal(botCount(firstAt - 0.001, 640), 0);
  assert.equal(botCount(firstAt, 640), initial);
  assert.equal(botCount(firstAt + doubleEvery, 640), initial * 2);
  assert.equal(botCount(firstAt + doubleEvery * 3, 640), initial * 8);
  // 계단이 아니라 연속으로 늘어남: 한 l 칸(0.002)에 늘어나는 수가 그때 수의 3% 남짓을 넘지 않음(한꺼번에 수백 마리가 태어나지 않음)
  for (let l = firstAt; l < 1; l += 0.002) {
    const now = botCount(l, 640);
    assert.ok(botCount(l + 0.002, 640) - now <= Math.max(1, Math.ceil(now * 0.03)), `l ${l.toFixed(3)}`);
  }
  assert.equal(botCount(1, 640), 640);
  assert.equal(botCount(1, 160), 160);
  for (let l = 0; l < 1; l += 0.01) assert.ok(botCount(l + 0.01, 640) >= botCount(l, 640), "앞으로 가면 줄지 않음");
  assert.ok(NOISE.bots.cap.phone <= NOISE.bots.cap.desktop / 2);
  assert.ok(NOISE.bots.pool.desktop <= 24 && NOISE.bots.pool.phone <= NOISE.bots.pool.desktop);
});

test("봇은 걷기보다 느려 캐릭터가 언제든 빠져나감", () => {
  assert.ok(NOISE.bots.maxSpeed < 3.2);
});

test("스팸 블록: 태어나는 l과 수가 서로 역이고, 갈수록 촘촘함", () => {
  const cap = 360;
  for (let i = 0; i < cap; i += 7) {
    const at = blockBirth(i, cap);
    assert.ok(blockCount(at + 1e-9, cap) >= i + 1, `블록 ${i}는 태어난 뒤 세어짐`);
    assert.ok(blockCount(at - 1e-6, cap) <= i, `블록 ${i}는 태어나기 전 세지 않음`);
  }
  assert.equal(blockCount(NOISE.spam.start - 0.01, cap), 0);
  assert.equal(blockCount(1, cap), cap);
  const early = blockCount(0.3, cap) - blockCount(0.2, cap);
  const late = blockCount(0.9, cap) - blockCount(0.8, cap);
  assert.ok(late > early, "끝으로 갈수록 많이 내림");
});

test("블록은 캐릭터 둘레에 떨어지고 같은 칸이면 위로 쌓임", () => {
  const drops = Array.from({ length: 200 }, (_, i) => blockDrop(i, 5, -3));
  for (const drop of drops) assert.ok(Math.hypot(drop.x - 5, drop.z + 3) <= NOISE.spam.radius + 0.4);
  const same = [
    { x: 0, z: 0, yaw: 0 },
    { x: 0.05, z: 0.02, yaw: 1 },
    { x: 3, z: 3, yaw: 0 },
  ];
  const h = NOISE.spam.size[1];
  assert.deepEqual(stackHeights(same), [h / 2, h * 1.5, h / 2]);
  assert.deepEqual(stackHeights(same.slice(0, 2)), stackHeights(same).slice(0, 2), "앞쪽만 넣으면 같은 높이(되감기)");
});

test("필터 버블: 가까운 차례와 번진 수", () => {
  const points: [number, number, number][] = [
    [0, 0, 0],
    [5, 0, 0],
    [1, 0, 0],
    [0, 3, 0],
  ];
  const { order, distance } = bubbleOrder([0, 0, 0], points);
  assert.deepEqual(order, [0, 2, 3, 1]);
  const sorted = order.map((i) => distance[i]);
  assert.equal(spreadCount(sorted, 0), 0);
  assert.equal(spreadCount(sorted, 1), 2);
  assert.equal(spreadCount(sorted, 3.5), 3);
  assert.equal(spreadCount(sorted, 99), 4);
  const s = noiseAt(NOISE_START + (QUIET_START - NOISE_START) * 0.9, "desktop");
  assert.ok(s.spread > 0 && s.spread <= NOISE.bubble.maxSpread);
  assert.equal(noiseAt(NOISE_START + 0.01, "desktop").spread, 0, "① 동안은 아직 번지지 않음");
});

test("깜빡임은 화면마다 1초에 3번보다 자주 바뀌지 않고 박자가 어긋남", () => {
  assert.ok(NOISE.bubble.flickerHz <= 3);
  const colors = NOISE.bubble.colors.length;
  for (let index = 0; index < 40; index++) {
    let changes = 0;
    let last = flickerColor(index, 0, colors);
    // 10초를 1ms마다
    for (let t = 1; t <= 10000; t++) {
      const c = flickerColor(index, t / 1000, colors);
      if (c !== last) changes++;
      last = c;
    }
    assert.ok(changes <= 3 * 10, `화면 ${index}: 10초에 ${changes}번`);
  }
  // 같은 순간에 모든 화면이 함께 바뀌지 않음
  let together = 0;
  for (let index = 0; index < 100; index++) if (flickerColor(index, 0.5, colors) !== flickerColor(index, 0.5 + 1 / 2.2, colors)) together++;
  assert.ok(together < 100);
});

const SLOTS: ScreenSlot[] = Array.from({ length: 60 }, (_, i) => {
  const yaw = (i / 60) * Math.PI * 2;
  return { position: [Math.sin(yaw) * 8.6, 1 + (i % 3) * 0.9, Math.cos(yaw) * 8.6], normal: [Math.sin(yaw), 0, Math.cos(yaw)], yaw, scale: 1 };
});

test("복제: 결정적이고 바깥으로 자라며 수가 늘기만 함", () => {
  const a = replicaLayout(SLOTS, 120, 0.9);
  const b = replicaLayout(SLOTS, 120, 0.9);
  assert.deepEqual(a, b);
  assert.deepEqual(replicaLayout(SLOTS, 40, 0.9), a.slice(0, 40), "앞쪽 복제는 수와 상관없이 같은 자리");
  for (const replica of a) {
    assert.ok(Math.hypot(replica.position[0], replica.position[2]) > 8.6, "탑 밖으로 나옴");
    assert.ok(replica.position[1] > 0);
  }
  assert.ok(a.some((replica) => replica.generation > 2), "가시처럼 줄기가 뻗음");
  assert.equal(replicaCount(NOISE.excess.start - 0.01, 600), 0);
  assert.equal(replicaCount(1, 600), 600);
  for (let l = 0.5; l < 1; l += 0.02) assert.ok(replicaCount(l + 0.02, 600) >= replicaCount(l, 600));
});

test("Load의 노이즈: ③ 앞 0, overAt에서 한도 1, 끝에 peak", () => {
  assert.equal(noiseLoad(NOISE.excess.start), 0);
  assert.ok(Math.abs(noiseLoad(NOISE.excess.overAt) - 1) < 1e-9);
  assert.ok(Math.abs(noiseLoad(1) - NOISE.excess.peak) < 1e-9);
  assert.ok(noiseLoad(NOISE.excess.overAt - 0.01) < 1);
});

test("넘친 TV: 생긴 뒤에 떨어지고, 탄도 끝이 쉬는 자세", () => {
  const replicas = replicaLayout(SLOTS, 200, 0.9);
  const birth = (r: number) => {
    for (let l = NOISE.excess.start; l <= 1; l += 0.001) if (replicaCount(l, 200) > r) return l;
    return 1;
  };
  const plans = fallPlans(replicas, 20, birth);
  assert.equal(plans.length, 20);
  for (const plan of plans) {
    assert.ok(plan.at > birth(plan.replica), "생기기 전에 떨어지지 않음");
    assert.ok(plan.at <= 1);
    const start = replicas[plan.replica].position;
    const end = fallPose(plan, start, plan.duration + 0.1);
    assert.ok(end.settled);
    assert.deepEqual(end.position, plan.rest.position);
    const mid = fallPose(plan, start, plan.duration / 2);
    assert.ok(!mid.settled && mid.position[1] >= plan.rest.position[1]);
  }
  assert.ok(new Set(plans.map((p) => p.replica)).size === plans.length, "한 대는 한 번만 떨어짐");
});

test("물리는 앞으로 작게 넘을 때만", () => {
  assert.equal(smallForwardCrossing(0.5, 0.505, 0.502), true);
  assert.equal(smallForwardCrossing(0.505, 0.5, 0.502), false, "뒤로 가기");
  assert.equal(smallForwardCrossing(0.2, 0.6, 0.502), false, "큰 점프");
  assert.equal(smallForwardCrossing(0.503, 0.506, 0.502), false, "이미 지남");
});
