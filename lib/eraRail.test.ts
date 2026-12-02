import { test } from "node:test";
import assert from "node:assert/strict";
import { ERA_HOLD, ERA_SCROLL_SCREENS } from "../config/era.ts";
import { eraMarkers, eraSpans } from "./era.ts";
import {
  SCROLL_HINT,
  holdScrollSpeed,
  SCROLL_HINT_STORAGE_KEY,
  initialScrollHint,
  railState,
  readScrollLearned,
  stepScrollHint,
  writeScrollLearned,
  type ScrollHintState,
} from "./eraRail.ts";

const MARKERS = eraMarkers();

test("레일의 지금 자리: 진행률을 따라 이어서(눈금 사이에서도) 늘고, 눈금의 시작에서 그 눈금 자리에 섬", () => {
  let last = -1;
  const positions = new Set<string>();
  for (let i = 0; i <= 1000; i += 1) {
    const { position } = railState(i / 1000, MARKERS);
    assert.ok(position >= last - 1e-12, `진행률 ${i / 1000}에서 뒤로 감`);
    assert.ok(position >= 0 && position <= 1);
    last = position;
    positions.add(position.toFixed(4));
  }
  // 눈금에서만 뛰는 계단이 아니라 이어서 움직임: 1,001개 진행률에서 서로 다른 자리가 수백 개
  assert.ok(positions.size > 500, `다른 자리 ${positions.size}개`);
  MARKERS.forEach((marker, index) => {
    assert.ok(Math.abs(railState(marker.progress, MARKERS).position - (index + 0.5) / MARKERS.length) < 1e-9);
  });
  // 두 눈금 사이 한가운데는 두 눈금 자리 사이
  const [a, b] = MARKERS;
  const mid = railState((a.progress + b.progress) / 2, MARKERS).position;
  assert.ok(mid > 0.5 / MARKERS.length && mid < 1.5 / MARKERS.length);
});

test("레일의 지나온 눈금: 지금 눈금까지, 첫 눈금 앞이면 없음, 이상한 값은 0으로", () => {
  const first = MARKERS[0];
  assert.deepEqual(railState(first.progress - 0.001, MARKERS).passed, first.progress > 0 ? [] : [first.id]);
  const third = MARKERS[2];
  const state = railState(third.progress + 0.001, MARKERS);
  assert.equal(state.active, third.id);
  assert.deepEqual(state.passed, MARKERS.slice(0, 3).map((marker) => marker.id));
  assert.deepEqual(railState(1, MARKERS).passed, MARKERS.map((marker) => marker.id));
  const bad = railState(Number.NaN, MARKERS);
  assert.equal(bad.position, railState(0, MARKERS).position);
});

function run(state: ScrollHintState, steps: Array<{ progress: number; dt: number; blocked?: boolean }>): ScrollHintState {
  return steps.reduce((s, step) => stepScrollHint(s, { blocked: false, ...step }), state);
}

test("스크롤 안내: 처음 온 방문자에게 바로 보이고, 조금 스크롤하면 숨고 배운 것으로 적음", () => {
  const start = initialScrollHint(0, false);
  const shown = stepScrollHint(start, { progress: 0, dt: 0.5, blocked: false });
  assert.equal(shown.shown, true);
  // 문턱 아래의 작은 움직임에는 그대로
  const nudge = stepScrollHint(shown, { progress: SCROLL_HINT.moveThreshold / 2, dt: 0.5, blocked: false });
  assert.equal(nudge.shown, true);
  const moved = stepScrollHint(nudge, { progress: SCROLL_HINT.moveThreshold * 1.1, dt: 0.5, blocked: false });
  assert.equal(moved.shown, false);
  assert.equal(moved.learned, true);
  // 되감기(위로)도 스크롤로 침
  const back = stepScrollHint(initialScrollHint(0.5, false), { progress: 0.5 - SCROLL_HINT.moveThreshold, dt: 0.1, blocked: false });
  assert.equal(back.learned, true);
});

test("스크롤 안내: 배운 방문자에게는 처음에 안 보이고, 스크롤 없이 idleSeconds가 지나면 다시 보임", () => {
  const start = initialScrollHint(0.3, true);
  const early = run(start, Array.from({ length: 10 }, () => ({ progress: 0.3, dt: 1 })));
  assert.equal(early.shown, false);
  const late = run(early, Array.from({ length: SCROLL_HINT.idleSeconds - 10 }, () => ({ progress: 0.3, dt: 1 })));
  assert.equal(late.shown, true);
  const hidden = stepScrollHint(late, { progress: 0.3 + SCROLL_HINT.moveThreshold, dt: 0.1, blocked: false });
  assert.equal(hidden.shown, false);
  assert.equal(hidden.quiet, 0);
});

test("스크롤 안내: 막힌 동안은 숨고 시간을 세지 않으며, 잠긴 동안의 자리 옮김은 스크롤로 치지 않음", () => {
  const start = initialScrollHint(0, false);
  const locked = run(start, [
    { progress: 0, dt: 30, blocked: true },
    { progress: 0.62, dt: 1, blocked: true },
  ]);
  assert.equal(locked.shown, false);
  assert.equal(locked.quiet, 0);
  assert.equal(locked.learned, false);
  // 풀린 뒤에는 옮겨진 자리가 새 기준이라 바로 다시 보임(처음 온 방문자)
  const free = stepScrollHint(locked, { progress: 0.62, dt: 0.5, blocked: false });
  assert.equal(free.shown, true);
  assert.equal(free.learned, false);
  // 이상한 값은 무시
  const weird = stepScrollHint(free, { progress: Number.NaN, dt: Number.NaN, blocked: false });
  assert.equal(weird.anchor, 0.62);
  assert.equal(weird.quiet, free.quiet);
});

test("스크롤 안내의 기억: localStorage를 try/catch로 감싸 막혀 있어도 던지지 않음", () => {
  const map = new Map<string, string>();
  const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value) };
  assert.equal(readScrollLearned(() => storage), false);
  assert.equal(writeScrollLearned(() => storage), true);
  assert.equal(map.get(SCROLL_HINT_STORAGE_KEY), "learned");
  assert.equal(readScrollLearned(() => storage), true);
  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(readScrollLearned(() => broken), false);
  assert.equal(writeScrollLearned(() => broken), false);
  assert.equal(writeScrollLearned(() => null), false);
  assert.equal(
    readScrollLearned(() => {
      throw new Error("no storage");
    }),
    false,
  );
});

test("▲▼ 누르고 있기: 천천히 시작해 고르게 빨라지고 상한에 머묾. 처음 1초는 한 구간보다 덜 움직이고, 끝까지는 15초 안", () => {
  assert.equal(holdScrollSpeed(0, ERA_HOLD), ERA_HOLD.startSpeed);
  assert.equal(holdScrollSpeed(-1, ERA_HOLD), ERA_HOLD.startSpeed);
  assert.equal(holdScrollSpeed(Number.NaN, ERA_HOLD), ERA_HOLD.startSpeed);
  assert.equal(holdScrollSpeed(ERA_HOLD.rampSeconds * 3, ERA_HOLD), ERA_HOLD.maxSpeed);
  let last = 0;
  for (let t = 0; t <= 5; t += 0.05) {
    const speed = holdScrollSpeed(t, ERA_HOLD);
    assert.ok(speed >= last - 1e-12);
    last = speed;
  }
  // 누른 시간에 따라 움직인 거리(화면 높이)
  const travel = (seconds: number) => {
    let screens = 0;
    for (let t = 0; t < seconds; t += 0.001) screens += holdScrollSpeed(t, ERA_HOLD) * 0.001;
    return screens;
  };
  const average = ERA_SCROLL_SCREENS / eraSpans().length;
  assert.ok(travel(1) < average, `처음 1초 ${travel(1).toFixed(2)}화면, 평균 구간 ${average.toFixed(2)}화면`);
  let seconds = 0;
  while (travel(seconds) < ERA_SCROLL_SCREENS) seconds += 0.25;
  assert.ok(seconds <= 15, `끝까지 ${seconds}초`);
});
