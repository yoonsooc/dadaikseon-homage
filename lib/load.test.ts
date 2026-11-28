import assert from "node:assert/strict";
import { test } from "node:test";
import { LOAD } from "../config/load.ts";
import {
  realLoadScore,
  INITIAL_LOAD_MEMORY,
  createFrameTracker,
  describeReasons,
  evaluateLoad,
  frameLimitMs,
  frameRatio,
  liveStreamCount,
  loadMuted,
  parseLoadForce,
  sceneLoadForce,
  streamLimit,
  type LoadMemory,
  type LoadReading,
  type LoadSample,
} from "./load.ts";

const LIMIT = LOAD.streams.desktop;
const HZ60 = 1000 / 60;
const HZ30 = 1000 / 30;

/** 0.5초 간격으로 seconds초 동안 같은 표본을 넣고 마지막 결과를 돌려줍니다. */
function run(
  memory: LoadMemory,
  from: number,
  seconds: number,
  sampleAt: (now: number) => Omit<LoadSample, "now" | "streamLimit"> & { streamLimit?: number },
): { reading: LoadReading; memory: LoadMemory; now: number } {
  let reading: LoadReading = { score: 0, over: memory.over, reasons: memory.reasons, ratios: {} };
  let now = from;
  for (let step = 0; step <= Math.round(seconds * 2); step++) {
    now = from + step * 500;
    ({ reading, memory } = evaluateLoad(memory, { streamLimit: LIMIT, ...sampleAt(now), now }));
  }
  return { reading, memory, now };
}

test("스트림이 한도에 닿으면 바로 초과이고 사유는 streams다", () => {
  const below = evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: LIMIT - 1, streamLimit: LIMIT });
  assert.equal(below.reading.over, false);
  assert.ok(Math.abs(below.reading.score - (LIMIT - 1) / LIMIT) < 1e-9);
  assert.deepEqual(below.reading.reasons, []);

  const at = evaluateLoad(below.memory, { now: 500, streams: LIMIT, streamLimit: LIMIT });
  assert.equal(at.reading.over, true);
  assert.equal(at.reading.score, 1);
  assert.deepEqual(at.reading.reasons, ["streams"]);
});

test("초과는 점수가 0.75 미만으로 3초 이어져야 풀린다", () => {
  const over = evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: LIMIT, streamLimit: LIMIT });

  // 한 대만 꺼서는(5/6 = 0.83) 한도 아래여도 풀리지 않고, 사유도 그대로 남습니다.
  const band = run(over.memory, 500, 10, () => ({ streams: LIMIT - 1 }));
  assert.equal(band.reading.over, true);
  assert.deepEqual(band.reading.reasons, ["streams"]);

  // 두 대를 끄면(4/6 = 0.67) 3초 뒤에 풀립니다.
  const early = run(band.memory, band.now + 500, 2.5, () => ({ streams: LIMIT - 2 }));
  assert.equal(early.reading.over, true);
  const late = run(early.memory, early.now + 500, 0, () => ({ streams: LIMIT - 2 }));
  assert.equal(late.reading.over, false);
  assert.deepEqual(late.reading.reasons, []);
});

test("해제를 기다리는 중에 점수가 다시 오르면 처음부터 다시 센다", () => {
  const over = evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: LIMIT, streamLimit: LIMIT });
  const calm = run(over.memory, 500, 2, () => ({ streams: 0 }));
  const bump = run(calm.memory, calm.now + 500, 0, () => ({ streams: LIMIT - 1 }));
  const again = run(bump.memory, bump.now + 500, 2.5, () => ({ streams: 0 }));
  assert.equal(again.reading.over, true);
  assert.equal(run(again.memory, again.now + 500, 0, () => ({ streams: 0 })).reading.over, false);
});

test("프레임은 한도를 넘은 상태가 4초 이어져야 초과다", () => {
  const slow = { p95Ms: 50, baselineMs: HZ60 }; // 60Hz 화면에서 세 프레임씩 걸림
  const waiting = run(INITIAL_LOAD_MEMORY, 0, 3.5, () => ({ streams: 0, frame: slow }));
  assert.equal(waiting.reading.over, false);
  assert.ok(waiting.reading.score < 1 && waiting.reading.score > 0.9, `score = ${waiting.reading.score}`);

  const over = run(waiting.memory, waiting.now + 500, 0, () => ({ streams: 0, frame: slow }));
  assert.equal(over.reading.over, true);
  assert.deepEqual(over.reading.reasons, ["frame"]);
  assert.ok(Math.abs(over.reading.score - (50 - HZ60) / (42 - HZ60)) < 1e-9);

  // 잠깐 끊겼다 돌아오는 정도(1초)로는 넘지 않습니다.
  const hitch = run(INITIAL_LOAD_MEMORY, 0, 1, () => ({ streams: 0, frame: slow }));
  const fine = run(hitch.memory, hitch.now + 500, 10, () => ({ streams: 0, frame: { p95Ms: HZ60, baselineMs: HZ60 } }));
  assert.equal(fine.reading.over, false);
  assert.equal(fine.reading.score, 0); // 평소 간격이면 0입니다
});

test("프레임 한도는 기준 간격을 따라 늘어난다", () => {
  assert.equal(frameLimitMs(HZ60), 42);
  assert.equal(frameLimitMs(1000 / 120), 42); // 더 빠른 화면이라고 한도를 줄이지는 않습니다
  assert.ok(Math.abs(frameLimitMs(HZ30) - 84) < 1e-9);

  // 초당 30프레임으로 묶인 창: 평소 간격(33.3ms)이 60Hz 기준으로는 한도 턱밑이지만 여기서는 0에 가깝습니다.
  const throttled = run(INITIAL_LOAD_MEMORY, 0, 20, () => ({ streams: 0, frame: { p95Ms: HZ30 + 1, baselineMs: HZ30 } }));
  assert.equal(throttled.reading.over, false);
  assert.ok(throttled.reading.score < 0.05, `score = ${throttled.reading.score}`);
  // 주사율이 달라도 "두 번씩 걸리는 프레임"은 같은 점수이고, 해제 기준보다 낮아 해제를 막지 않습니다.
  assert.ok(Math.abs(frameRatio({ p95Ms: 2 * HZ60, baselineMs: HZ60 }) - frameRatio({ p95Ms: 2 * HZ30, baselineMs: HZ30 })) < 1e-9);
  assert.ok(frameRatio({ p95Ms: 2 * HZ60, baselineMs: HZ60 }) < LOAD.exitScore);
  assert.ok(frameRatio({ p95Ms: 3 * HZ60, baselineMs: HZ60 }) > LOAD.enterScore);
  // 그 창에서도 두 프레임(66.7ms)까지는 통과, 세 프레임(100ms)이 이어지면 초과입니다.
  assert.equal(run(INITIAL_LOAD_MEMORY, 0, 20, () => ({ streams: 0, frame: { p95Ms: 66.7, baselineMs: HZ30 } })).reading.over, false);
  assert.equal(run(INITIAL_LOAD_MEMORY, 0, 20, () => ({ streams: 0, frame: { p95Ms: 100, baselineMs: HZ30 } })).reading.over, true);
});

test("CPU pressure는 serious 이상이 5초 이어져야 초과다", () => {
  assert.equal(run(INITIAL_LOAD_MEMORY, 0, 30, () => ({ streams: 0, pressure: "fair" })).reading.over, false);
  const waiting = run(INITIAL_LOAD_MEMORY, 0, 4.5, () => ({ streams: 0, pressure: "serious" }));
  assert.equal(waiting.reading.over, false);
  const over = run(waiting.memory, waiting.now + 500, 0, () => ({ streams: 0, pressure: "critical" }));
  assert.equal(over.reading.over, true);
  assert.deepEqual(over.reading.reasons, ["pressure"]);
  // fair로 내려오면(0.5) 3초 뒤에 풀립니다.
  assert.equal(run(over.memory, over.now + 500, 3, () => ({ streams: 0, pressure: "fair" })).reading.over, false);
});

test("힙 비율이 0.8을 넘으면 초과이고, 넘은 신호가 모두 사유에 들어간다", () => {
  const { reading } = evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: LIMIT, streamLimit: LIMIT, heapRatio: 0.84 });
  assert.equal(reading.over, true);
  assert.deepEqual(reading.reasons, ["streams", "heap"]);
  assert.ok(Math.abs(reading.score - 0.84 / 0.8) < 1e-9);
  assert.equal(evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: 0, streamLimit: LIMIT, heapRatio: 0.5 }).reading.over, false);
});

test("지원하지 않는 신호가 빠져도 남은 신호로 판정한다", () => {
  const sample = { now: 0, streams: 2, streamLimit: LIMIT, frame: null, pressure: null, heapRatio: null };
  const { reading } = evaluateLoad(INITIAL_LOAD_MEMORY, sample);
  assert.deepEqual(Object.keys(reading.ratios), ["streams"]);
  assert.ok(Math.abs(reading.score - 2 / LIMIT) < 1e-9);

  // 재던 신호가 중간에 사라지면(포커스를 잃음) 지속 시간도 처음부터 다시 셉니다.
  const slow = { p95Ms: 80, baselineMs: HZ60 };
  const waiting = run(INITIAL_LOAD_MEMORY, 0, 3, () => ({ streams: 0, frame: slow }));
  const lost = run(waiting.memory, waiting.now + 500, 0, () => ({ streams: 0, frame: null }));
  assert.equal(lost.memory.frameSince, null);
  assert.equal(run(lost.memory, lost.now + 500, 3, () => ({ streams: 0, frame: slow })).reading.over, false);
});

test("강제: over는 신호와 무관하게 초과, calm은 초과를 막고, 풀면 히스테리시스를 거친다", () => {
  const forced = evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: 0, streamLimit: LIMIT, force: "over" });
  assert.equal(forced.reading.over, true);
  assert.deepEqual(forced.reading.reasons, ["forced"]);
  assert.equal(forced.reading.score, 0); // 점수는 실제 값 그대로입니다

  const released = run(forced.memory, 500, 2.5, () => ({ streams: 0 }));
  assert.equal(released.reading.over, true);
  assert.equal(run(released.memory, released.now + 500, 0, () => ({ streams: 0 })).reading.over, false);

  const calm = evaluateLoad(forced.memory, { now: 500, streams: LIMIT, streamLimit: LIMIT, force: "calm" });
  assert.equal(calm.reading.over, false);
  assert.equal(calm.reading.score, 1);

  assert.equal(parseLoadForce("over"), "over");
  assert.equal(parseLoadForce("calm"), "calm");
  assert.equal(parseLoadForce("1"), null);
  assert.equal(parseLoadForce(null), null);
});

test("스트림 한도: 터치 기기와 저메모리 기기는 3, 나머지는 6", () => {
  assert.equal(streamLimit({ coarsePointer: false }), 6);
  assert.equal(streamLimit({ coarsePointer: false, deviceMemoryGb: 8 }), 6);
  assert.equal(streamLimit({ coarsePointer: false, deviceMemoryGb: 4 }), 3);
  assert.equal(streamLimit({ coarsePointer: true, deviceMemoryGb: 8 }), 3);
});

/** interval 간격의 프레임을 seconds초 동안 넣고, 0.5초마다 통계를 내어 마지막 값을 돌려줍니다. */
function feed(tracker: ReturnType<typeof createFrameTracker>, from: number, seconds: number, intervalAt: (frame: number) => number) {
  let now = from;
  let nextStats = from + 500;
  let stats = null;
  for (let frame = 0; now - from < seconds * 1000; frame++) {
    now += intervalAt(frame);
    tracker.frame(now, true);
    if (now >= nextStats) {
      stats = tracker.stats(now);
      nextStats += 500;
    }
  }
  return { stats, now };
}

test("프레임 추적: 고른 60Hz와 30Hz는 각자의 간격이 기준이 된다", () => {
  for (const hz of [HZ60, HZ30]) {
    const tracker = createFrameTracker();
    tracker.frame(0, true);
    assert.equal(tracker.stats(100), null); // 표본이 모이기 전
    const { stats } = feed(tracker, 0, 3, () => hz);
    assert.ok(stats && Math.abs(stats.baselineMs - hz) < 1e-6 && Math.abs(stats.p95Ms - hz) < 1e-6, JSON.stringify(stats));
    assert.ok(frameRatio(stats) < 0.01);
  }
});

test("프레임 추적: 가끔 끊기는 프레임은 p95만 올리고 기준은 그대로 둔다", () => {
  const tracker = createFrameTracker();
  feed(tracker, 0, 3, () => HZ60);
  const { stats } = feed(tracker, 3000, 3, (frame) => (frame % 8 === 0 ? 50 : HZ60));
  assert.ok(stats && Math.abs(stats.baselineMs - HZ60) < 1e-6, JSON.stringify(stats));
  assert.equal(stats.p95Ms, 50);
});

test("프레임 추적: 긴 간격과 비활성 구간은 표본에서 뺀다", () => {
  const tracker = createFrameTracker();
  const first = feed(tracker, 0, 3, () => HZ60);
  // 가려진 창의 초당 2회 스로틀링: 간격이 모두 gapMs를 넘어 표본이 쌓이지 않습니다.
  const throttled = feed(tracker, first.now, 5, () => 500);
  assert.equal(throttled.stats, null);
  // 포커스를 잃은 동안의 프레임도 쌓이지 않습니다.
  let now = throttled.now;
  for (let frame = 0; frame < 120; frame++) tracker.frame((now += 80), false);
  assert.equal(tracker.stats(now), null);
  // 돌아오면 다시 재고, 기준은 남아 있습니다.
  const back = feed(tracker, now, 3, () => HZ60);
  assert.ok(back.stats && Math.abs(back.stats.baselineMs - HZ60) < 1e-6);
});

test("프레임 추적: 간격이 들쭉날쭉한 창에서는 느린 쪽 간격이 기준이 된다", () => {
  // 검증 창에서 잰 분포(12초, 228프레임): 60Hz 간격의 1배 10개, 2배 53개, 3배 54개, 4배 111개
  const pattern = [4, 2, 4, 3, 4, 2, 4, 3, 4, 1, 4, 3, 2, 4, 3, 4, 2, 4, 4, 3];
  const tracker = createFrameTracker();
  const { stats } = feed(tracker, 0, 20, (frame) => pattern[frame % pattern.length] * HZ60);
  assert.ok(stats && stats.baselineMs > 3.5 * HZ60, JSON.stringify(stats));
  assert.ok(frameRatio(stats) < 0.1, `ratio = ${frameRatio(stats)}`);
});

test("프레임 추적: 기준은 빨라진 쪽으로 더 빨리, 느려진 쪽으로는 천천히 따라간다", () => {
  const tracker = createFrameTracker();
  feed(tracker, 0, 3, () => HZ30);
  const faster = feed(tracker, 3000, 120, () => HZ60);
  assert.ok(faster.stats && Math.abs(faster.stats.baselineMs - HZ60) < 0.1, JSON.stringify(faster.stats));

  // 프레임이 30Hz 간격으로 느려진 뒤 4초(초과 판정에 걸리는 시간): 기준은 거의 그대로입니다.
  const soon = feed(tracker, faster.now, 4, () => HZ30);
  assert.ok(soon.stats && soon.stats.baselineMs < HZ60 + 1.5, JSON.stringify(soon.stats));
  // 4분 뒤: 기준이 따라와 점수가 해제 기준 아래로 내려갑니다.
  const later = feed(tracker, soon.now, 240, () => HZ30);
  assert.ok(later.stats && frameRatio(later.stats) < LOAD.exitScore, JSON.stringify(later.stats));
});

/**
 * 프레임 추적과 판정을 수집기처럼 이어 붙여 돌립니다: 프레임을 넣고 0.5초마다 통계 → 평가.
 * 초과였던 시간(초)과 처음 초과가 된 시각(초, 없으면 -1)을 돌려줍니다.
 */
function pipeline(warmSeconds: number, seconds: number, intervalAt: (frame: number) => number) {
  const tracker = createFrameTracker();
  let memory = INITIAL_LOAD_MEMORY;
  let now = 0;
  let nextTick = 500;
  let firstOver = -1;
  let overTicks = 0;
  for (let frame = 0; now < (warmSeconds + seconds) * 1000; frame++) {
    now += now < warmSeconds * 1000 ? HZ60 : intervalAt(frame);
    tracker.frame(now, true);
    if (now >= nextTick) {
      nextTick += 500;
      const result = evaluateLoad(memory, { now, streams: 0, streamLimit: LIMIT, frame: tracker.stats(now) });
      memory = result.memory;
      if (result.reading.over && now >= warmSeconds * 1000) {
        overTicks++;
        if (firstOver < 0) firstOver = (now - warmSeconds * 1000) / 1000;
      }
    }
  }
  return { firstOver, overSeconds: overTicks / 2, over: memory.over };
}

test("프레임 신호 전체: 고르게 느려져도 초과가 되고, 가끔 끊기는 과부하는 풀리지 않는다", () => {
  // 60Hz로 30초 돌다가 모든 프레임이 세 번씩 걸림(초당 20프레임): 기준이 따라오기 전에 4초를 채워 초과가 됩니다.
  const uniform = pipeline(30, 60, () => 3 * HZ60);
  assert.ok(uniform.firstOver > 4 && uniform.firstOver < 8, JSON.stringify(uniform));
  assert.ok(uniform.overSeconds >= 15, JSON.stringify(uniform));
  // 프레임의 10%만 세 번씩 걸림: 기준(75번째 백분위)은 그대로라 3분이 지나도 초과입니다.
  const jank = pipeline(30, 180, (frame) => (frame % 10 === 0 ? 3 * HZ60 : HZ60));
  assert.ok(jank.firstOver > 4 && jank.firstOver < 8, JSON.stringify(jank));
  assert.ok(jank.over && jank.overSeconds > 170, JSON.stringify(jank));
});

test("프레임 신호 전체: 주사율이 절반이 되어도 초과가 아니고, 창이 묶이기 시작하면 1분 안에 풀린다", () => {
  // 60Hz → 30Hz(절전 모드, 30Hz 화면으로 옮김)
  const halved = pipeline(30, 120, () => 2 * HZ60);
  assert.equal(halved.firstOver, -1, JSON.stringify(halved));
  // 60Hz → 검증 창에서 잰 분포(1~4배가 섞임). 과부하와 구분할 수 없어 초과가 되지만, 기준이 따라오면 풀립니다.
  const pattern = [4, 2, 4, 3, 4, 2, 4, 3, 4, 1, 4, 3, 2, 4, 3, 4, 2, 4, 4, 3];
  const throttled = pipeline(30, 180, (frame) => pattern[frame % pattern.length] * HZ60);
  assert.ok(throttled.firstOver > 0, JSON.stringify(throttled));
  assert.ok(!throttled.over && throttled.overSeconds < 60, JSON.stringify(throttled));
});

test("초과 사유를 HUD 문구로 적는다", () => {
  const signals = { streams: 6, frameP95Ms: 51.6, frameLimitMs: 42, pressure: "serious" as const, heapRatio: 0.834, noise: 1.32 };
  assert.equal(
    describeReasons({ reasons: ["streams", "frame", "pressure", "heap"], streamLimit: 6, signals }),
    "Streams 6/6 · Frame 52ms · CPU serious · Heap 83%",
  );
  assert.equal(describeReasons({ reasons: ["forced"], streamLimit: 6, signals }), "Forced");
  assert.equal(describeReasons({ reasons: [], streamLimit: 6, signals }), "");
});

const SIGNALS0 = { streams: 0, frameP95Ms: null, frameLimitMs: null, pressure: null, heapRatio: null, noise: 0 };

test("7b ③의 노이즈 신호: 1 이상이면 초과(사유 noise), 한도 아래로 내려오면 기다리지 않고 바로 풀림", () => {
  const base = { streams: 0, streamLimit: 6 };
  let memory = INITIAL_LOAD_MEMORY;
  let result = evaluateLoad(memory, { ...base, now: 0, noise: 0.6 });
  assert.equal(result.reading.over, false);
  assert.equal(result.reading.ratios.noise, 0.6);
  memory = result.memory;
  result = evaluateLoad(memory, { ...base, now: 500, noise: 1.2 });
  assert.equal(result.reading.over, true);
  assert.deepEqual(result.reading.reasons, ["noise"]);
  memory = result.memory;
  result = evaluateLoad(memory, { ...base, now: 1000, noise: 0 });
  assert.equal(result.reading.over, false, "질문(7c)이나 되감기에서 붉은 배경이 바로 걷힘");
  assert.equal(result.reading.ratios.noise, undefined, "0이면 신호를 넣지 않음");
  assert.equal(describeReasons({ reasons: ["noise"], streamLimit: 6, signals: { ...SIGNALS0, noise: 1.32 } }), "Noise 132%");
});

test("노이즈와 실제 부하가 함께 넘쳤으면 실제 부하의 해제 규칙(3초 기다림)을 따름", () => {
  const base = { streamLimit: 6 };
  let result = evaluateLoad(INITIAL_LOAD_MEMORY, { ...base, now: 0, streams: 6, noise: 1.2 });
  assert.deepEqual(result.reading.reasons, ["streams", "noise"]);
  result = evaluateLoad(result.memory, { ...base, now: 500, streams: 0, noise: 0 });
  assert.equal(result.reading.over, true);
  result = evaluateLoad(result.memory, { ...base, now: 4000, streams: 0, noise: 0 });
  assert.equal(result.reading.over, false);
});


test("실제 부하 점수는 노이즈를 뺀 최댓값", () => {
  assert.equal(realLoadScore({ streams: 0.5, noise: 1.4 }), 0.5);
  assert.equal(realLoadScore({ noise: 1.4 }), 0);
  assert.equal(realLoadScore({ frame: 1.2, streams: 0.3 }), 1.2);
});

// Phase 17h: 화면이 켜져 있지 않은데(7c의 꺼진 화면, 탈출, 우리 그림, 캡처 모드) Overload가 뜨던 버그
test("부하는 보이거나 재생되는 화면만 세고, 7c 질문·탈출 동안은 초과를 알리지 않는다", () => {
  const seven: Record<string, number> = {};
  for (let i = 0; i < LIMIT + 1; i++) seven[`tw-0-0-0${i}`] = i;
  const hall = { progress: 0.5, escape: "idle" as const, youtubeShown: true };
  const quiet = { progress: 0.95, escape: "idle" as const, youtubeShown: true };
  // 썸네일이 그대로 보이는 홀·7a에서는 켠 화면이 모두 셈에 들어감
  assert.equal(liveStreamCount(seven, hall), LIMIT + 1);
  // 7c: 스토어에는 켜져 있어도 화면이 덮였으므로 0(youtubeShown이 잘못 true로 와도 0)
  assert.equal(liveStreamCount(seven, quiet), 0);
  assert.equal(loadMuted(quiet), true);
  // 탈출 중·뒤, 효과 구간(우리 그림), 캡처 모드(youtubeShown false)도 0
  assert.equal(liveStreamCount(seven, { ...hall, escape: "running" }), 0);
  assert.equal(liveStreamCount(seven, { ...hall, escape: "done" }), 0);
  assert.equal(liveStreamCount(seven, { ...hall, progress: 0.8, youtubeShown: false }), 0);
  assert.equal(liveStreamCount(seven, { ...hall, youtubeShown: false }), 0);
  // 7c에서 켠 화면 7개 + 느린 프레임 + 노이즈가 있어도, 강제 값이 calm이라 초과가 아님(주소 인자 ?load=over보다 앞)
  assert.equal(sceneLoadForce("over", quiet), "calm");
  assert.equal(sceneLoadForce(null, { progress: 0.8, escape: "running" }), "calm");
  assert.equal(sceneLoadForce("over", hall), "over");
  assert.equal(sceneLoadForce(null, hall), null);
  let memory = INITIAL_LOAD_MEMORY;
  for (let now = 0; now < 8000; now += 500) {
    const result = evaluateLoad(memory, {
      now,
      streams: liveStreamCount(seven, quiet),
      streamLimit: LIMIT,
      frame: { p95Ms: 200, baselineMs: HZ60 },
      pressure: "critical",
      noise: 1.4,
      force: sceneLoadForce(null, quiet),
    });
    memory = result.memory;
    assert.equal(result.reading.over, false);
    assert.deepEqual(result.reading.reasons, []);
  }
  // 같은 화면 수라도 보이는 곳(홀)에서는 스트림 사유로 초과
  const shown = evaluateLoad(INITIAL_LOAD_MEMORY, { now: 0, streams: liveStreamCount(seven, hall), streamLimit: LIMIT, force: sceneLoadForce(null, hall) });
  assert.equal(shown.reading.over, true);
  assert.deepEqual(shown.reading.reasons, ["streams"]);
});
