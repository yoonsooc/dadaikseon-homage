import { test } from "node:test";
import assert from "node:assert/strict";
import { NOISE } from "../config/noise.ts";
import {
  BOT,
  createCrowd,
  liveCount,
  liveIds,
  occupancy,
  occupationLocked,
  prewarmSpot,
  removeBot,
  restoreBots,
  setCrowdSize,
  stepCrowd,
  turnToward,
  type Spawn,
} from "./crowd.ts";

const atDoor = (id: number): Spawn => ({ x: 10 + (id % 5) * 0.3, y: 0, z: Math.floor(id / 5) * 0.3, vx: 0, vy: 0, vz: 0, heading: 0, state: BOT.walking });

test("나오는 수를 맞추고 되감으면 뒤 번호부터 들어감", () => {
  const crowd = createCrowd(64);
  const born = setCrowdSize(crowd, 10, atDoor);
  assert.equal(born.length, 10);
  assert.equal(liveCount(crowd), 10);
  setCrowdSize(crowd, 4, atDoor);
  assert.equal(liveCount(crowd), 4);
  assert.deepEqual(liveIds(crowd), [0, 1, 2, 3]);
  assert.equal(setCrowdSize(crowd, 999, atDoor).length, 60, "상한까지만");
});

test("한꺼번에 많이 나오면 burst로 알림(문 대신 바로 섬)", () => {
  const crowd = createCrowd(64);
  const bursts: boolean[] = [];
  setCrowdSize(crowd, 3, (id, burst) => (bursts.push(burst), atDoor(id)));
  setCrowdSize(crowd, 3 + NOISE.bots.burst + 1, (id, burst) => (bursts.push(burst), atDoor(id)));
  assert.deepEqual(bursts.slice(0, 3), [false, false, false]);
  assert.ok(bursts.slice(3).every(Boolean));
});

test("봇마다 번호로 하나씩 없애고 되살림(나중의 탈출 결말)", () => {
  const crowd = createCrowd(16);
  setCrowdSize(crowd, 8, atDoor);
  assert.equal(removeBot(crowd, 3), true);
  assert.equal(removeBot(crowd, 3), false);
  assert.equal(removeBot(crowd, 99), false);
  assert.equal(liveCount(crowd), 7);
  setCrowdSize(crowd, 8, atDoor);
  assert.equal(crowd.state[3], BOT.removed, "없앤 봇은 수를 다시 맞춰도 나오지 않음");
  assert.equal(restoreBots(crowd), 1);
  setCrowdSize(crowd, 8, atDoor);
  assert.equal(liveCount(crowd), 8);
  const far = liveIds(crowd, 0, 0);
  assert.ok(Math.hypot(crowd.x[far[0]], crowd.z[far[0]]) >= Math.hypot(crowd.x[far.at(-1)!], crowd.z[far.at(-1)!]), "먼 봇부터");
});

test("무리는 캐릭터에게 몰려오되 캐릭터를 막지 않음(clearance 밖)", () => {
  const crowd = createCrowd(200);
  setCrowdSize(crowd, 200, atDoor);
  const target = { x: 0, z: 0, grounded: true };
  const startMean = mean(crowd, target);
  for (let k = 0; k < 600; k++) stepCrowd(crowd, target, 1 / 60);
  const endMean = mean(crowd, target);
  assert.ok(endMean < startMean - 5, `평균 거리 ${startMean.toFixed(1)} → ${endMean.toFixed(1)}`);
  for (let i = 0; i < 200; i++) {
    assert.ok(Math.hypot(crowd.x[i], crowd.z[i]) >= NOISE.bots.clearance - 1e-4, `봇 ${i}가 캐릭터 몸 안`);
    assert.ok(Math.hypot(crowd.vx[i], crowd.vz[i]) <= NOISE.bots.maxSpeed + 1e-4);
  }
  // 서로 겹치지 않음(대부분): 떨어지려는 거리의 절반보다 가까운 쌍이 드뭄
  let close = 0;
  for (let i = 0; i < 200; i++) for (let j = i + 1; j < 200; j++) if (Math.hypot(crowd.x[i] - crowd.x[j], crowd.z[i] - crowd.z[j]) < NOISE.bots.separation * 0.4) close++;
  assert.ok(close < 20, `겹친 쌍 ${close}`);
});

test("점령 정도와 잠금 판정(나중 Phase용)", () => {
  const crowd = createCrowd(400);
  setCrowdSize(crowd, 400, (id) => {
    const spot = prewarmSpot(id, 400, 0, 0);
    return { ...spot, y: 0, vx: 0, vy: 0, vz: 0, state: BOT.walking };
  });
  const near = occupancy(crowd, 0, 0, 2);
  assert.ok(near.count > 20 && near.ratio > 0.3, `반지름 2m 안 ${near.count}마리, 비율 ${near.ratio.toFixed(2)}`);
  assert.equal(occupancy(crowd, 100, 100, 2).count, 0);
  // 높이를 주면 높이 차가 큰 봇은 세지 않음: 받침대 위(0.75m)는 세고, 탑 꼭대기(33m)에서는 땅의 봇이 점령하지 않음
  assert.equal(occupancy(crowd, 0, 0, 2, undefined, 0.75).count, near.count);
  assert.equal(occupancy(crowd, 0, 0, 2, undefined, 33).count, 0);
  assert.equal(occupationLocked(false, 0.85), true);
  assert.equal(occupationLocked(true, 0.6), true, "히스테리시스");
  assert.equal(occupationLocked(true, 0.4), false);
  assert.equal(occupationLocked(false, 0.6), false);
});

test("바로 서는 자리는 캐릭터 몸 밖의 원판", () => {
  for (let id = 0; id < 300; id++) {
    const spot = prewarmSpot(id, 300, 2, 3);
    const r = Math.hypot(spot.x - 2, spot.z - 3);
    assert.ok(r >= NOISE.bots.prewarm.inner - 1e-9 && r < 8);
  }
});

test("떨어지는 봇은 땅에 닿으면 걷기", () => {
  const crowd = createCrowd(2);
  setCrowdSize(crowd, 1, () => ({ x: 0, y: 5, z: 5, vx: 0, vy: 0, vz: 0, heading: 0, state: BOT.falling }));
  for (let k = 0; k < 120; k++) stepCrowd(crowd, { x: 0, z: 0, grounded: true }, 1 / 60);
  assert.equal(crowd.state[0], BOT.walking);
  assert.equal(crowd.y[0], 0);
});

test("방위는 짧은 쪽으로 돎", () => {
  assert.ok(Math.abs(turnToward(3, -3, 10) - (3 + (2 * Math.PI - 6))) < 1e-9);
  assert.equal(turnToward(0, 1, 0.25), 0.25);
});

function mean(crowd: ReturnType<typeof createCrowd>, target: { x: number; z: number }): number {
  let sum = 0;
  for (let i = 0; i < crowd.capacity; i++) sum += Math.hypot(crowd.x[i] - target.x, crowd.z[i] - target.z);
  return sum / crowd.capacity;
}

test("카메라 쪽 부채꼴의 봇은 옆으로 비켜 캐릭터와 카메라 사이가 빔(Phase 13c)", () => {
  const crowd = createCrowd(400);
  setCrowdSize(crowd, 400, (id) => ({ ...prewarmSpot(id, 400, 0, 0), y: 0, vx: 0, vy: 0, vz: 0, state: BOT.walking }));
  const view = { x: 0, z: 1 };
  const inCone = () => {
    let n = 0;
    for (let i = 0; i < crowd.capacity; i++) {
      const d = Math.hypot(crowd.x[i], crowd.z[i]);
      if (d > 0.5 && d < NOISE.bots.viewCone.reach && crowd.z[i] / d > NOISE.bots.viewCone.cos) n++;
    }
    return n;
  };
  const before = inCone();
  for (let k = 0; k < 240; k++) stepCrowd(crowd, { x: 0, z: 0, grounded: true, view }, 1 / 60);
  const after = inCone();
  assert.ok(before > 10, `처음 부채꼴 안 ${before}`);
  assert.ok(after < before * 0.35, `부채꼴 안의 봇이 줄어듦 ${before} → ${after}`);
});
