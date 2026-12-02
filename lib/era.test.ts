import { test } from "node:test";
import assert from "node:assert/strict";
import { ERA_FOLLOW, ERA_MESSAGE, ERA_SEGMENTS, type EraSegment, type EraSegmentId } from "../config/era.ts";
import {
  activeMarker,
  captionFor,
  eraAt,
  eraCrossings,
  eraFromQuery,
  eraMarkers,
  eraSpans,
  followProgress,
  jumpThreshold,
  progressFromScroll,
  scrollFromProgress,
  stepSegment,
  trackPosition,
} from "./era.ts";

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

test("설정의 구간: 시나리오의 13구간이 순서대로 0에서 1까지 빈틈없이 이어짐", () => {
  const spans = eraSpans();
  assert.deepEqual(
    spans.map((span) => span.id),
    ["0", "1", "2", "3", "4", "5a", "5b", "5c", "5d", "6", "7a", "7b", "7c"],
  );
  assert.equal(spans[0].start, 0);
  assert.equal(spans.at(-1)!.end, 1);
  for (let i = 1; i < spans.length; i += 1) assert.equal(spans[i].start, spans[i - 1].end);
  // 시나리오 표에서 시작해 조정한 경계(5c 0.06 → 0.12, 0~4와 6을 줄임. 0.62부터 뒤는 그대로)
  assert.deepEqual(
    spans.map((span) => span.end),
    [0.04, 0.12, 0.18, 0.23, 0.29, 0.34, 0.39, 0.51, 0.56, 0.62, 0.7, 0.92, 1],
  );
});

test("잘못된 구간 설정은 오류", () => {
  const caption = { kicker: "", title: "", body: "" };
  const bad = (ends: number[]) => ends.map((end, i) => ({ id: String(i), end, caption }) as unknown as EraSegment);
  assert.throws(() => eraSpans([]));
  assert.throws(() => eraSpans(bad([0.5, 0.4, 1])));
  assert.throws(() => eraSpans(bad([0.5, 0.9])));
  assert.throws(() => eraSpans(bad([0, 1])));
});

test("진행률 → 구간과 구간 안의 진행", () => {
  assert.deepEqual(eraAt(0), { id: "0", index: 0, local: 0 });
  assert.deepEqual(eraAt(0.02), { id: "0", index: 0, local: 0.5 });
  // 경계값은 뒤 구간의 시작
  assert.equal(eraAt(0.04).id, "1");
  assert.ok(near(eraAt(0.04).local, 0));
  assert.equal(eraAt(0.9).id, "7b");
  assert.ok(near(eraAt(0.81).local, 0.5));
  assert.deepEqual(eraAt(1), { id: "7c", index: 12, local: 1 });
  // 범위 밖과 NaN은 자름
  assert.deepEqual(eraAt(-3), eraAt(0));
  assert.deepEqual(eraAt(7), eraAt(1));
  assert.deepEqual(eraAt(Number.NaN), eraAt(0));
});

// 구획 13개: 위에서부터 차례로 쌓인 구획의 윗변 위치(px). 마지막 구획은 내용이 길어 설정보다 깁니다.
const spans = eraSpans();
const VIEW = 800;
const heights = spans.map((span, i) => (span.end - span.start) * 16 * VIEW + (i === spans.length - 1 ? VIEW + 900 : 0));
const anchors = heights.map((_, i) => heights.slice(0, i).reduce((sum, h) => sum + h, 0));
const maxScroll = heights.reduce((sum, h) => sum + h, 0) - VIEW;

test("스크롤 위치 → 진행률: 구획 경계가 구간 경계, 끝까지 내리면 1", () => {
  assert.equal(progressFromScroll(0, anchors, maxScroll), 0);
  spans.forEach((span, i) => assert.ok(near(progressFromScroll(anchors[i], anchors, maxScroll), span.start), span.id));
  assert.equal(progressFromScroll(maxScroll, anchors, maxScroll), 1);
  assert.equal(progressFromScroll(maxScroll + 50, anchors, maxScroll), 1);
  assert.equal(progressFromScroll(-20, anchors, maxScroll), 0);
  // 구획 가운데는 구간 가운데
  const mid = (anchors[3] + anchors[4]) / 2;
  assert.ok(near(progressFromScroll(mid, anchors, maxScroll), (spans[3].start + spans[3].end) / 2));
  // 마지막 구간은 내용이 길어도 그 구획 안에서 0.92 → 1로 고르게 감
  const lastMid = (anchors[12] + maxScroll) / 2;
  assert.ok(near(progressFromScroll(lastMid, anchors, maxScroll), 0.96));
  // 스크롤할 길이가 없으면 0
  assert.equal(progressFromScroll(10, anchors, 0), 0);
});

test("스크롤 위치는 진행률에 따라 늘기만 함(되돌아가지 않음)", () => {
  let last = -1;
  for (let y = 0; y <= maxScroll; y += 37) {
    const p = progressFromScroll(y, anchors, maxScroll);
    assert.ok(p >= last, `${y}px에서 ${p} < ${last}`);
    last = p;
  }
});

test("진행률 → 스크롤 위치(반대 방향)와 왕복", () => {
  assert.equal(scrollFromProgress(0, anchors, maxScroll), 0);
  assert.equal(scrollFromProgress(1, anchors, maxScroll), maxScroll);
  for (const p of [0.01, 0.04, 0.2, 0.333, 0.5, 0.62, 0.9, 0.95, 0.999]) {
    const y = scrollFromProgress(p, anchors, maxScroll);
    assert.ok(near(progressFromScroll(y, anchors, maxScroll), p, 1e-9), `${p} → ${y}px`);
  }
  assert.throws(() => scrollFromProgress(0.5, anchors.slice(1), maxScroll));
});

test("진행 표시의 눈금: 1988, 2003, 2018, 2022, 2026이 각 구간의 시작에", () => {
  const markers = eraMarkers();
  assert.deepEqual(
    markers.map(({ label, progress }) => [label, progress]),
    [
      ["1988", 0.04],
      ["2003", 0.18],
      ["2018", 0.23],
      ["2022", 0.56],
      ["2026", 0.62],
    ],
  );
  assert.equal(activeMarker(0.01, markers), null);
  assert.equal(activeMarker(0.04, markers), "1");
  assert.equal(activeMarker(0.3, markers), "4");
  assert.equal(activeMarker(0.5, markers), "4");
  assert.equal(activeMarker(1, markers), "7a");
});

test("진행 표시 막대의 자리: 눈금은 고르게, 그 사이는 비례, 위에서 아래로 늘기만 함", () => {
  const markers = eraMarkers();
  assert.equal(trackPosition(0, markers), 0);
  assert.equal(trackPosition(1, markers), 1);
  markers.forEach((marker, i) => assert.ok(near(trackPosition(marker.progress, markers), (i + 0.5) / 5), marker.label));
  // 1988(0.04)과 2003(0.18)의 가운데
  assert.ok(near(trackPosition(0.11, markers), 0.2));
  let last = -1;
  for (let p = 0; p <= 1; p += 0.01) {
    const y = trackPosition(p, markers);
    assert.ok(y >= last && y <= 1, `${p}`);
    last = y;
  }
  assert.equal(trackPosition(0.5, []), 0.5);
});

test("?era= 인자", () => {
  assert.equal(eraFromQuery("?era=0.9"), 0.9);
  assert.equal(eraFromQuery("?intro=off&era=0"), 0);
  assert.equal(eraFromQuery("?era=1.5"), 1);
  assert.equal(eraFromQuery("?era=-1"), 0);
  assert.equal(eraFromQuery("?era=abc"), null);
  assert.equal(eraFromQuery("?era="), null);
  assert.equal(eraFromQuery(""), null);
});

test("자막: 구간마다 제목과 한두 문장, 끝에 원문 전체와 무관 문구", () => {
  for (const segment of ERA_SEGMENTS) {
    const { title, body } = segment.caption;
    assert.ok(title.length > 0 && body.length > 0, segment.id);
    // 문장 수(마침표·물음표로 끝나는 덩어리)가 둘을 넘지 않음
    const sentences = body.split(/(?<=[.?!])\s+/).filter(Boolean);
    assert.ok(sentences.length <= 2, `${segment.id}: ${sentences.length}문장`);
  }
  assert.ok(ERA_MESSAGE.closing.includes("인간적인 의미와 진실한 연결을 지켜내고 있는가"));
  assert.equal(ERA_MESSAGE.list.length, 3);
  assert.equal(ERA_MESSAGE.disclaimer, "비공식 오마주이며 국립현대미술관과 무관합니다.");
});

// ---------- 빠른 스크롤 따라가기 ----------

const FRAME = 1 / 60;

/** target을 정해 둔(또는 시간마다 바꾸는) 채로 shown과 자막을 frames번 돌려, 프레임마다의 값을 모읍니다. */
function run(start: number, targetAt: (t: number) => number, seconds: number) {
  let shown = start;
  let caption: EraSegmentId | null = eraAt(start).id;
  const frames: Array<{ t: number; target: number; shown: number; caption: EraSegmentId | null; crossed: string[] }> = [];
  for (let t = FRAME; t <= seconds + 1e-9; t += FRAME) {
    const target = targetAt(t);
    const next = followProgress(shown, target, FRAME);
    const crossed = eraCrossings(shown, next).map((c) => `${c.from}>${c.to}`);
    shown = next;
    caption = captionFor(caption, shown, target);
    frames.push({ t, target, shown, caption, crossed });
  }
  return frames;
}

/** 자막이 바뀐 차례와 각각 떠 있던 시간(초) */
function captionRuns(frames: ReturnType<typeof run>) {
  const runs: Array<{ caption: EraSegmentId | null; seconds: number }> = [];
  for (const frame of frames) {
    const last = runs.at(-1);
    if (last && last.caption === frame.caption) last.seconds += FRAME;
    else runs.push({ caption: frame.caption, seconds: FRAME });
  }
  return runs;
}

test("따라가기: 작은 차이는 바로(0.3초에 95%), target을 넘지 않고, 가까우면 딱 맞춤", () => {
  let shown = 0.3;
  const target = 0.307; // 휠 한 칸(약 100px)쯤
  let t = 0;
  while (target - shown > 0.05 * 0.007) {
    const next = followProgress(shown, target, FRAME);
    assert.ok(next > shown && next <= target);
    shown = next;
    t += FRAME;
  }
  assert.ok(t <= 0.32, `95%까지 ${t.toFixed(3)}초`);
  for (let i = 0; i < 120; i += 1) shown = followProgress(shown, target, FRAME);
  assert.equal(shown, target);
  // 뒤로도 같음
  assert.ok(followProgress(0.5, 0.4, FRAME) < 0.5);
  assert.ok(followProgress(0.5, 0.4, FRAME) > 0.4);
});

test("따라가기: 한 프레임에 maxRate × dt보다 움직이지 않고, 끊긴 프레임은 maxStep으로 자름", () => {
  const step = followProgress(0, 1, FRAME);
  assert.ok(near(step, ERA_FOLLOW.maxRate * FRAME, 1e-12));
  assert.ok(near(followProgress(0, 1, 5), ERA_FOLLOW.maxRate * ERA_FOLLOW.maxStep, 1e-12));
  assert.ok(near(followProgress(1, 0, 5), 1 - ERA_FOLLOW.maxRate * ERA_FOLLOW.maxStep, 1e-12));
  assert.equal(followProgress(0.2, 0.8, 0), 0.2);
  assert.equal(followProgress(0.2, 0.8, Number.NaN), 0.2);
  assert.equal(followProgress(Number.NaN, 0.5, FRAME) <= ERA_FOLLOW.maxRate * FRAME, true);
  assert.equal(followProgress(0.5, 0.50005, FRAME), 0.50005); // snap
});

test("맨 위 → 맨 끝 점프: 순간이동 없이 약 2.5~3초, 경계 12개를 차례로 넘음", () => {
  const frames = run(0, () => 1, 4);
  const settled = frames.find((frame) => frame.shown === 1)!;
  assert.ok(settled, "4초 안에 닿음");
  assert.ok(settled.t > 2.5 && settled.t < 3.2, `${settled.t.toFixed(2)}초`);
  for (let i = 1; i < frames.length; i += 1) {
    assert.ok(frames[i].shown - frames[i - 1].shown <= ERA_FOLLOW.maxRate * FRAME + 1e-12);
    assert.ok(frames[i].shown >= frames[i - 1].shown);
  }
  const ids = eraSpans().map((span) => span.id);
  const expected = ids.slice(1).map((id, i) => `${ids[i]}>${id}`);
  assert.deepEqual(frames.flatMap((frame) => frame.crossed), expected);
});

test("큰 점프의 자막: 점프 중에는 비우고(지나가는 구간 자막 없음), 멈출 곳의 자막만 꼬리 동안 띄움", () => {
  assert.ok(near(jumpThreshold(), ERA_FOLLOW.maxRate * ERA_FOLLOW.timeConstant));
  for (const [from, to] of [
    [0, 1],
    [1, 0],
    [0.05, 0.6],
    [0.95, 0.3],
    [0.04, 0.56], // 눈금 1988 → 2022: target이 구간 6의 시작(경계)에 딱 있음
    [0.3, 0.5],
  ]) {
    const runs = captionRuns(run(from, () => to, 5));
    // 첫 프레임부터 자막이 비고, 다음에 나오는 자막은 멈출 곳의 것 하나뿐
    assert.deepEqual(
      runs.map((r) => r.caption),
      [null, eraAt(to).id],
      `${from}→${to}: ${runs.map((r) => r.caption).join(",")}`,
    );
    // 멈출 곳의 자막은 감쇠 꼬리(차이 0.04 이하) 동안 이미 떠 있음
    assert.ok(runs.at(-1)!.seconds >= 0.3, `${from}→${to}: 마지막 자막 ${runs.at(-1)!.seconds.toFixed(2)}초`);
  }
  // 같은 구간 안의 큰 이동(7b 안 0.72 → 0.9)은 자막이 그대로
  assert.deepEqual(
    captionRuns(run(0.72, () => 0.9, 2)).map((r) => r.caption),
    ["7b"],
  );
});

test("천천히 스크롤: 0.1초마다 휠 한 칸(0.007)이면 구간이 바뀌는 순간이 0.2초 안쪽으로 늦고, 자막이 모든 구간을 차례로 보여 줌", () => {
  const tick = 0.007;
  const target = (t: number) => Math.min(1, Math.floor(t / 0.1) * tick);
  const frames = run(0, target, 15);
  // 늦음: target이 구간 경계를 넘은 시각과 shown(장면·자막)이 같은 경계를 넘은 시각의 차이
  let worst = 0;
  for (const span of eraSpans().slice(1)) {
    const byTarget = frames.find((f) => f.target >= span.start)!;
    const byShown = frames.find((f) => f.shown >= span.start)!;
    worst = Math.max(worst, byShown.t - byTarget.t);
  }
  assert.ok(worst <= 0.2, `가장 늦은 경계 ${worst.toFixed(3)}초`);
  const shown = captionRuns(frames)
    .map((r) => r.caption)
    .filter((c) => c !== null);
  assert.deepEqual(shown, eraSpans().map((span) => span.id));
  assert.ok(frames.every((frame) => frame.caption !== null), "천천히 갈 때는 자막이 비지 않음");
});

test("경계 넘기: 앞으로·뒤로 순서대로, 경계값은 뒤 구간, 안 움직이면 없음", () => {
  assert.deepEqual(
    eraCrossings(0.03, 0.14).map((c) => [c.from, c.to, c.direction]),
    [
      ["0", "1", 1],
      ["1", "2", 1],
    ],
  );
  assert.deepEqual(
    eraCrossings(0.14, 0.03).map((c) => [c.from, c.to, c.direction]),
    [
      ["2", "1", -1],
      ["1", "0", -1],
    ],
  );
  assert.deepEqual(eraCrossings(0.03, 0.04).map((c) => c.to), ["1"]);
  assert.deepEqual(eraCrossings(0.04, 0.05), []);
  assert.deepEqual(eraCrossings(0.04, 0.039).map((c) => c.to), ["0"]);
  assert.deepEqual(eraCrossings(0.5, 0.5), []);
  assert.equal(eraCrossings(0, 1).length, ERA_SEGMENTS.length - 1);
});

test("자막: 문턱(0.04) 안쪽이면 target 구간, 멀면 비움(같은 구간에 이미 뜬 자막만 유지)", () => {
  assert.equal(captionFor("1", 0.1, 0.1), "1");
  assert.equal(captionFor("1", 0.11, 0.13), "2"); // 차이 0.02: 천천히 넘는 경계는 바로 다음 자막
  assert.equal(captionFor("1", 0.12, 0.9), null); // 큰 점프 시작: 떠 있던 자막도 내림
  assert.equal(captionFor(null, 0.5, 0.9), null); // 지나가는 중
  assert.equal(captionFor(null, 0.75, 0.9), null); // 빠른 스크롤에 shown이 target의 구간에 들어와도 아직 멀면 비움
  assert.equal(captionFor("7b", 0.75, 0.9), "7b"); // 같은 구간 안의 큰 이동은 그대로
  assert.equal(captionFor(null, 0.525, 0.56), "6"); // 꼬리: 경계 앞이어도 멈출 곳
  assert.equal(captionFor("7c", 0.95, 0.5), null);
});

test("1초에 maxRate보다 빠른 스크롤이 이어져도(0.45/초) 지나가는 자막이 번쩍이지 않음", () => {
  // 처음 0.2초쯤은 차이가 문턱보다 작아 보통 스크롤처럼 0 → 1로 바뀌고, 차이가 문턱을 넘은 뒤로는 비웠다가 멈출 곳(7c)만
  const runs = captionRuns(run(0, (t) => Math.min(1, 0.45 * t), 3.5));
  const label = runs.map((r) => `${r.caption}:${r.seconds.toFixed(2)}`).join(" ");
  const blank = runs.findIndex((r) => r.caption === null);
  assert.ok(blank > 0, label);
  assert.deepEqual(runs.slice(blank).map((r) => r.caption), [null, "7c"], label);
});

test("동작 줄이기처럼 shown이 한 번에 target으로 가도 넘은 경계는 차례대로 나옴", () => {
  const ids = eraSpans().map((span) => span.id);
  assert.deepEqual(
    eraCrossings(0, 1).map((c) => c.to),
    ids.slice(1),
  );
  assert.deepEqual(
    eraCrossings(1, 0).map((c) => c.to),
    ids.slice(0, -1).reverse(),
  );
});

test("?era=에 구간 id를 주면 그 구간의 시작(검증용)", () => {
  assert.equal(eraFromQuery("?era=7b"), 0.7);
  assert.equal(eraFromQuery("?era=7c"), 0.92);
  assert.equal(eraFromQuery("?era=1"), 1, "수로 읽히는 값은 진행률(구간 1이 아님)");
  assert.equal(eraFromQuery("?era=5c"), 0.39);
  assert.equal(eraFromQuery("?era=9z"), null);
});

test("▲▼ 한 칸: 다음은 다음 구간의 시작, 이전은 앞 구간의 시작이고 처음·끝에서는 갈 곳이 없음", () => {
  const spans = eraSpans();
  // 처음(프롤로그)에서 이전은 없고, 다음은 둘째 구간의 시작
  assert.equal(stepSegment(0, -1), null);
  assert.equal(stepSegment(0, 1), spans[1].start);
  // 구간 가운데에서도 이전은 앞 구간의 시작(지금 구간의 처음이 아님), 다음은 다음 구간의 시작
  const mid = (spans[3].start + spans[3].end) / 2;
  assert.equal(stepSegment(mid, -1), spans[2].start);
  assert.equal(stepSegment(mid, 1), spans[4].start);
  // 한 칸씩 끝까지 가면 구간마다 한 번 멈추고(자막이 하나씩 넘어감), 마지막에서 다음은 없음
  let at = 0;
  const visited = [eraAt(at).id];
  for (;;) {
    const next = stepSegment(at, 1);
    if (next === null) break;
    at = next;
    visited.push(eraAt(at).id);
  }
  assert.deepEqual(visited, spans.map((span) => span.id));
  assert.equal(stepSegment(1, 1), null);
  // 거꾸로도 구간마다 한 번
  const back = [eraAt(at).id];
  for (;;) {
    const prev = stepSegment(at, -1);
    if (prev === null) break;
    at = prev;
    back.push(eraAt(at).id);
  }
  assert.deepEqual(back, spans.map((span) => span.id).reverse());
});
