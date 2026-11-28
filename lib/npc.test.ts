import assert from "node:assert/strict";
import { test } from "node:test";
import { LOAD } from "../config/load.ts";
import { NPC } from "../config/npc.ts";
import { INITIAL_LOAD_MEMORY, evaluateLoad, type LoadForce } from "./load.ts";
import { INITIAL_NPC_STATE, NPC_TIMING, npcLoad, oldestStreams, sentinelLoad, stepNpc, type NpcEffect, type NpcState } from "./npc.ts";

const TICK = 100;

/**
 * 스토어와 부하 수집기를 흉내 낸 작은 세계. 부하는 실제 평가 함수(evaluateLoad)로 계산하므로
 * "끈 뒤에도 초과가 3초 이어진다"는 히스테리시스가 그대로 들어갑니다. 시간은 advance가 100ms씩 밀어 줍니다.
 */
function createWorld(streams: Record<string, number> = {}) {
  let memory = INITIAL_LOAD_MEMORY;
  const world = {
    now: 0,
    npc: INITIAL_NPC_STATE as NpcState,
    streamSince: { ...streams } as Record<string, number>,
    focusedId: null as string | null,
    full: false,
    force: null as LoadForce | null,
    heapRatio: null as number | null,
    over: false,
    score: 0,
    lockedUntil: 0,
    log: [] as Array<{ at: number; effect: NpcEffect }>,

    measure() {
      const result = evaluateLoad(memory, {
        now: world.now,
        streams: Object.keys(world.streamSince).length,
        streamLimit: LOAD.streams.desktop,
        heapRatio: world.heapRatio,
        force: world.force,
      });
      memory = result.memory;
      world.over = result.reading.over;
      world.score = result.reading.score;
    },

    advance(ms: number) {
      for (const end = world.now + ms; world.now < end; world.now += TICK) {
        world.measure();
        const step = stepNpc(world.npc, {
          now: world.now,
          over: world.over,
          score: world.score,
          mode: world.focusedId === null ? "walk" : world.full ? "full" : "zoom",
          focusedId: world.focusedId,
          streamSince: world.streamSince,
        });
        world.npc = step.state;
        for (const effect of step.effects) {
          world.log.push({ at: world.now, effect });
          if (effect.kind === "powerOff") {
            delete world.streamSince[effect.tvId];
          } else {
            world.focusedId = null;
            world.full = false;
            world.lockedUntil = world.now + effect.lockMs;
          }
        }
      }
    },

    /** 지금까지 한 일을 "kind:tvId"로 */
    done: () => world.log.map(({ effect }) => `${effect.kind}:${effect.tvId}`),
  };
  return world;
}

// 여섯 대(데스크톱 한도). a가 가장 오래됐습니다.
const SIX = { a: 100, b: 200, c: 300, d: 400, e: 500, f: 600 };

test("평소에는 제자리에 숨어 있고 아무것도 하지 않는다", () => {
  const world = createWorld({ a: 100, b: 200, c: 300, d: 400, e: 500 }); // 한도 바로 아래
  world.advance(5000);
  assert.equal(world.over, false);
  assert.equal(world.npc, INITIAL_NPC_STATE); // 바뀐 것이 없으면 같은 객체를 돌려줍니다
  assert.deepEqual(world.done(), []);
});

test("초과가 되면 바로 경고 상태가 되고, 잠깐 뒤에야 움직인다", () => {
  const world = createWorld(SIX);
  world.advance(TICK);
  assert.deepEqual(world.npc, { phase: "alert", at: null, readyAt: NPC.noticeMs });
  world.advance(NPC.noticeMs - TICK);
  assert.equal(world.npc.at, null); // 아직 제자리
  world.advance(TICK);
  assert.deepEqual(world.npc, { phase: "switchOff", at: "a", readyAt: NPC.noticeMs + NPC.actMs });
  assert.deepEqual(world.done(), []); // 워프만 했고 아직 끄지 않았습니다
});

test("오래 재생한 화면부터 끄고, 점수가 해제 기준 아래로 내려가면 멈춘다", () => {
  // 등록 순서와 시작 시각의 순서를 일부러 다르게 둡니다.
  const world = createWorld({ "tw-3": 3000, "tw-1": 1000, "mon-video": 6000, "tw-2": 2000, "tw-5": 5000, "tw-4": 4000 });
  world.advance(4000);
  assert.deepEqual(world.done(), ["powerOff:tw-1", "powerOff:tw-2"]);
  // 6대 → 4대(0.67)에서 멈춥니다. 초과는 3초 동안 더 이어지지만 그동안 더 끄지 않고 마지막 TV 옆에서 기다립니다.
  assert.equal(world.over, true);
  assert.ok(world.score < LOAD.exitScore);
  assert.deepEqual({ phase: world.npc.phase, at: world.npc.at }, { phase: "alert", at: "tw-2" });

  world.advance(LOAD.exitHoldMs);
  assert.equal(world.over, false);
  assert.deepEqual({ phase: world.npc.phase, at: world.npc.at }, { phase: "idle", at: null }); // 해제되면 제자리로
  assert.equal(world.done().length, 2);
  assert.equal(Object.keys(world.streamSince).length, 4);
});

test("한 대를 끄는 데 1초 안팎이 걸린다", () => {
  const world = createWorld(SIX);
  world.advance(4000);
  const [first, second] = world.log.map((entry) => entry.at);
  assert.equal(first, NPC.noticeMs + NPC.actMs);
  assert.equal(second - first, NPC.restMs + NPC.actMs);
  assert.ok(NPC.restMs + NPC.actMs >= 700 && NPC.restMs + NPC.actMs <= 1500);
  assert.ok(NPC.actMs >= 400); // 워프와 끄기 사이의 간격이 눈에 보여야 합니다
});

test("사용자가 줌인 중이면 사용자를 먼저 멈추고 5초 잠근 뒤에 화면을 끈다", () => {
  const world = createWorld(SIX);
  world.focusedId = "f";
  world.advance(NPC.noticeMs + TICK);
  assert.deepEqual({ phase: world.npc.phase, at: world.npc.at }, { phase: "intercept", at: "f" }); // 사용자의 TV 옆으로
  world.advance(5000);
  assert.deepEqual(world.done(), ["stopUser:f", "powerOff:a", "powerOff:b"]);
  assert.equal(world.focusedId, null);
  assert.equal(NPC_TIMING.lockMs, 5000);
  assert.equal(world.lockedUntil, world.log[0].at + 5000);
});

test("Full 모드의 사용자도 먼저 멈춘다", () => {
  const world = createWorld(SIX);
  world.focusedId = "c";
  world.full = true;
  world.advance(3000);
  assert.equal(world.done()[0], "stopUser:c");
  assert.equal(world.full, false);
});

test("스트림 없이 초과하면(강제) 제자리에서 경고만 한다", () => {
  const world = createWorld();
  world.force = "over";
  world.focusedId = "mon-east"; // 줌인 중이어도 끌 화면이 없으면 멈추지 않습니다
  world.advance(6000);
  assert.equal(world.over, true);
  assert.deepEqual({ phase: world.npc.phase, at: world.npc.at }, { phase: "alert", at: null });
  assert.deepEqual(world.done(), []);
  assert.equal(world.focusedId, "mon-east");
});

test("강제 초과라도 점수가 낮으면 켜져 있는 화면을 끄지 않는다", () => {
  const world = createWorld({ a: 100, b: 200 }); // 2/6 = 0.33
  world.force = "over";
  world.advance(6000);
  assert.deepEqual(world.done(), []);
  assert.equal(world.npc.phase, "alert");
});

test("다른 신호 때문에 점수가 높게 남으면 스트림이 없어질 때까지 끄고, 제자리에서 경고를 이어 간다", () => {
  const world = createWorld(SIX);
  world.heapRatio = LOAD.heap.limit * 0.99; // 한도 바로 아래: 혼자서는 초과가 아니지만 점수를 0.99에 붙잡아 둡니다
  world.advance(10_000);
  assert.deepEqual(
    world.done(),
    ["a", "b", "c", "d", "e", "f"].map((id) => `powerOff:${id}`),
  );
  assert.equal(world.over, true); // 스트림을 다 꺼도 풀리지 않는 초과
  assert.deepEqual({ phase: world.npc.phase, at: world.npc.at }, { phase: "alert", at: null });
});

test("끄러 간 화면을 사용자가 먼저 끄면 다음 화면으로 넘어간다", () => {
  const world = createWorld(SIX);
  world.advance(NPC.noticeMs + TICK);
  assert.equal(world.npc.at, "a");
  delete world.streamSince.a; // 5대(0.83): 아직 해제 기준 위
  world.advance(4000);
  assert.deepEqual(world.done(), ["powerOff:b"]);
});

test("멈추러 간 사이 사용자가 스스로 나가면 잠그지 않는다", () => {
  const world = createWorld(SIX);
  world.focusedId = "f";
  world.advance(NPC.noticeMs + TICK);
  assert.equal(world.npc.phase, "intercept");
  world.focusedId = null;
  world.advance(5000);
  assert.deepEqual(world.done(), ["powerOff:a", "powerOff:b"]);
  assert.equal(world.lockedUntil, 0);
});

test("끄는 도중에 사용자가 줌인하면 다음 차례에 사용자를 먼저 멈춘다", () => {
  const world = createWorld(SIX);
  world.advance(NPC.noticeMs + TICK); // a를 끄러 가 있음
  world.focusedId = "d";
  world.advance(5000);
  assert.deepEqual(world.done(), ["powerOff:a", "stopUser:d", "powerOff:b"]);
});

test("초과가 풀리면 어디에 있든 제자리로 돌아간다", () => {
  const calm = { now: 50, over: false, score: 0.5, mode: "walk", focusedId: null, streamSince: { a: 1 } } as const;
  for (const phase of ["alert", "intercept", "switchOff"] as const) {
    const step = stepNpc({ phase, at: "a", readyAt: 99_999 }, calm);
    assert.deepEqual(step, { state: { phase: "idle", at: null, readyAt: 50 }, effects: [] });
  }
});

test("받은 상태와 세계를 고치지 않는다", () => {
  const state = Object.freeze({ phase: "switchOff", at: "a", readyAt: 0 } as const);
  const streamSince = Object.freeze({ ...SIX });
  const step = stepNpc(state, { now: 10, over: true, score: 1, mode: "walk", focusedId: null, streamSince });
  assert.deepEqual(step.effects, [{ kind: "powerOff", tvId: "a" }]);
  assert.deepEqual(state, { phase: "switchOff", at: "a", readyAt: 0 });
  assert.equal(Object.keys(streamSince).length, 6);
});

test("시작 시각이 같으면 먼저 등록된 화면이 앞이다", () => {
  assert.deepEqual(oldestStreams({ x: 5, b: 5, a: 1 }), ["a", "x", "b"]);
  assert.deepEqual(oldestStreams({}), []);
});

test("NPC는 노이즈만의 초과를 보지 않음: 스트림을 끄거나 사용자를 멈추지 않고, 실제 부하에서는 전처럼", () => {
  // 노이즈만으로 넘침(7b ③): NPC에게는 초과가 아니고 점수도 실제 부하
  const noiseOnly = npcLoad({ over: true, score: 1.33, reasons: ["noise"], realScore: 0.2 });
  assert.deepEqual(noiseOnly, { over: false, score: 0.2 });
  const world = { now: 0, over: noiseOnly.over, score: noiseOnly.score, mode: "zoom" as const, focusedId: "tw-0-0-01", streamSince: { "tw-0-0-01": 1 } };
  let state = INITIAL_NPC_STATE;
  for (let now = 0; now < 10000; now += 100) {
    const step = stepNpc(state, { ...world, now });
    assert.equal(step.effects.length, 0);
    state = step.state;
  }
  assert.equal(state.phase, "idle");
  // 실제 부하(스트림)와 노이즈가 함께 넘치면 초과로 보고, 점수는 노이즈를 뺀 값
  assert.deepEqual(npcLoad({ over: true, score: 1.33, reasons: ["streams", "noise"], realScore: 1 }), { over: true, score: 1 });
  // realScore가 없던 예전 상태는 score 그대로
  assert.deepEqual(npcLoad({ over: true, score: 1.1, reasons: ["frame"] }), { over: true, score: 1.1 });
});

test("GUIDE의 파수꾼은 보이거나 재생되는 화면이 한도를 넘었을 때만 나선다(Phase 17h)", () => {
  // 스트림 사유가 있어야 나섬(히스테리시스 동안 남은 사유 포함). 점수는 노이즈를 뺀 실제 부하
  assert.deepEqual(sentinelLoad({ over: true, score: 1.17, reasons: ["streams"], realScore: 1.17 }), { over: true, score: 1.17 });
  assert.deepEqual(sentinelLoad({ over: true, score: 1.33, reasons: ["streams", "noise"], realScore: 1 }), { over: true, score: 1 });
  // 프레임·pressure·힙·강제만의 초과와 노이즈만의 초과에서는 끌 화면이 없으므로 나서지 않음
  for (const reasons of [["frame"], ["pressure"], ["heap"], ["forced"], ["noise"], ["frame", "noise"]]) {
    assert.equal(sentinelLoad({ over: true, score: 1.2, reasons, realScore: 1.2 }).over, false, reasons.join(","));
  }
  // 7c: 부하가 calm이라 over false → GUIDE는 경고하지 않고 화면도 끄지 않음(스토어에는 켜진 화면 7개가 남아 있어도)
  const quiet = sentinelLoad({ over: false, score: 0, reasons: [], realScore: 0 });
  let state = INITIAL_NPC_STATE;
  for (let now = 0; now < 10000; now += 100) {
    const step = stepNpc(state, { now, over: quiet.over, score: quiet.score, mode: "walk", focusedId: null, streamSince: {} });
    assert.equal(step.effects.length, 0);
    state = step.state;
  }
  assert.equal(state.phase, "idle");
});
