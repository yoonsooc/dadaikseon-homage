import assert from "node:assert/strict";
import { test } from "node:test";
import { GUIDE_LINES, GUIDE_MARK } from "../config/guide.ts";
import { NPC } from "../config/npc.ts";
import { advanceTalk, beamLevel, besideWarp, edgeArrow, freshTalk, guideTopic, markerShown, moreLines, pointsAtCut, speechMs, warpMoved, type GuideContext, type MarkerContext } from "./guide.ts";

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

test("대사: 모두 존댓말 초안의 짧은 줄이고 손짓이 있으며, 앞장서는 줄은 없고(Phase 17f) 깬 뒤의 마지막 줄이 차단기를 가리킴", () => {
  const all = Object.values(GUIDE_LINES).flat();
  for (const line of all) {
    assert.ok(line.text.length > 0 && line.text.length <= 30, line.text);
    assert.ok(["Wave", "Point", "Talk", "Beckon"].includes(line.gesture));
    assert.ok(!("lead" in line), `앞장서기 줄이 남음: ${line.text}`);
    assert.doesNotMatch(line.text, /따라오세요/);
    // 가리키는 줄은 손짓도 가리키기
    if (pointsAtCut(line)) assert.equal(line.gesture, "Point", line.text);
  }
  const last = GUIDE_LINES.afterBreak.at(-1)!;
  assert.ok(pointsAtCut(last));
  assert.match(last.text, /차단기/);
  assert.ok(GUIDE_LINES.antenna.every((l) => pointsAtCut(l)));
  assert.equal(pointsAtCut(GUIDE_LINES.beforeBreak[0]), false);
  // GUIDE는 꼭대기까지 가지 않으므로 봇이 나올 때(7b)와 불이 꺼졌을 때(7c) 차단기를 가리키며 끊어 달라고 부탁함
  assert.ok(GUIDE_LINES.beforeBreak.some((l) => pointsAtCut(l) && /차단기|꼭대기/.test(l.text)));
  assert.ok(GUIDE_LINES.quiet.some((l) => pointsAtCut(l) && /차단기/.test(l.text)));
  assert.equal(pointsAtCut(null), false);
});

const SHOWN: MarkerContext = { pointed: true, noise: true, escape: "idle", towerDown: false };

test("차단기 표시: 가리키는 줄을 들은 뒤 끊기 전까지만(깨기 전에도), 7b 앞으로 되감거나 탈출·무너진 뒤에는 꺼짐", () => {
  assert.equal(markerShown(SHOWN), true);
  assert.equal(markerShown({ ...SHOWN, pointed: false }), false);
  assert.equal(markerShown({ ...SHOWN, noise: false }), false, "7b 앞으로 되감으면 꺼짐");
  assert.equal(markerShown({ ...SHOWN, noise: false }), false);
  assert.equal(markerShown({ ...SHOWN, escape: "running" }), false);
  assert.equal(markerShown({ ...SHOWN, escape: "done" }), false);
  assert.equal(markerShown({ ...SHOWN, towerDown: true }), false);
});

test("빛기둥 밝기: 0~1 안, 3Hz 이하의 느린 숨(한 주기 뒤 같음), 동작 줄이기면 멈춘 base", () => {
  assert.ok(GUIDE_MARK.pulseHz > 0 && GUIDE_MARK.pulseHz <= 3);
  const period = 1 / GUIDE_MARK.pulseHz;
  let lo = 1;
  let hi = 0;
  for (let t = 0; t < 3; t += 0.01) {
    const v = beamLevel(t, false);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v - beamLevel(t + period, false)) < 1e-9);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  assert.ok(hi - lo > 0.2 && lo > 0.1, "빛기둥이 숨 쉬지만 꺼지지는 않음");
  for (const t of [0, 0.3, 1.7]) assert.equal(beamLevel(t, true), GUIDE_MARK.base);
  // 설정이 3Hz를 넘어도 3Hz로 묶임
  const fast = { base: 0.5, swing: 0.4, pulseHz: 20 };
  assert.ok(Math.abs(beamLevel(0.1, false, fast) - beamLevel(0.1 + 1 / 3, false, fast)) < 1e-9);
});

test("화면 끝 화살표: 화면 안이면 띄우지 않고, 밖이면 margin 안쪽 테두리에서 그쪽을 가리키며, 카메라 뒤면 반대쪽", () => {
  const W = 1280;
  const H = 720;
  const M = GUIDE_MARK.arrow.margin;
  assert.equal(edgeArrow(0.2, 0.3, false, W, H, M).onScreen, true);
  const right = edgeArrow(3, 0, false, W, H, M);
  assert.equal(right.onScreen, false);
  assert.ok(Math.abs(right.x - (W - M)) < 1e-6 && Math.abs(right.y - H / 2) < 1e-6);
  assert.ok(Math.abs(right.angle) < 1e-9);
  // 위(ndc y +)는 화면에서 위(y 작음), 각 −π/2
  const up = edgeArrow(0, 5, false, W, H, M);
  assert.ok(Math.abs(up.y - M) < 1e-6 && Math.abs(up.angle + Math.PI / 2) < 1e-9);
  // 구석: 테두리 안
  const corner = edgeArrow(-4, -4, false, W, H, M);
  assert.ok(corner.x >= M - 1e-6 && corner.x <= W - M + 1e-6 && corner.y >= M - 1e-6 && corner.y <= H - M + 1e-6);
  // 카메라 뒤: 오른쪽으로 투영되어도 왼쪽을 가리키고, 화면 가운데 근처여도 화면 밖으로 봄
  const behind = edgeArrow(0.3, 0, true, W, H, M);
  assert.equal(behind.onScreen, false);
  assert.ok(behind.x < W / 2 && Math.abs(Math.abs(behind.angle) - Math.PI) < 1e-9);
  const straightBehind = edgeArrow(0, 0, true, W, H, M);
  assert.equal(straightBehind.onScreen, false);
  assert.ok(Math.abs(straightBehind.y - (H - M)) < 1e-6);
});

test("말풍선은 긴 줄일수록 오래(최소 floor) 떠 있다", () => {
  assert.equal(speechMs(null, 2600), 2600);
  assert.equal(speechMs("네", 2600), 2600);
  const long = GUIDE_LINES.first[1].text;
  assert.ok(speechMs(long, 2600) > 2600 && speechMs(long, 2600) < 8000);
});

test("계속 표시: 그 묶음에 다음 줄이 남았을 때만, 마지막 줄(되풀이)에서는 사라짐", () => {
  let progress = {};
  const shown: boolean[] = [];
  for (let k = 0; k < GUIDE_LINES.first.length + 1; k++) {
    const step = advanceTalk(progress, "first");
    progress = step.progress;
    shown.push(moreLines(step.topic, step.index));
  }
  assert.deepEqual(shown, [...GUIDE_LINES.first.map((_, i) => i < GUIDE_LINES.first.length - 1), false]);
  // 한 줄짜리 묶음은 처음부터 표시 없음
  assert.equal(moreLines("sentinel", 0), GUIDE_LINES.sentinel.length > 1);
  assert.equal(moreLines(null, 0), false);
  assert.equal(moreLines("first", -1), false);
});

test("머리 위 C 표시: 지금 묶음을 아직 한 줄도 듣지 않았을 때만", () => {
  assert.equal(freshTalk({}, "first"), true);
  const step = advanceTalk({}, "first");
  assert.equal(freshTalk(step.progress, "first"), false, "한 줄 들으면 사라짐");
  // 시기가 바뀌어 묶음이 바뀌면 다시 뜸
  assert.equal(freshTalk(step.progress, "beforeBreak"), true);
  assert.equal(freshTalk(step.progress, null), false, "홀 시기(할 말 없음)");
});

test("TV 워프 따라오기: 멀리 옮겨 간 줌인만 워프로 보고, 캐릭터가 그 자리에서 멀어지면 GUIDE가 돌아감", () => {
  const { warp, leave } = NPC.follow;
  const here = { x: 0, y: 0, z: 10 };
  assert.equal(warpMoved(here, { x: 0, y: 0, z: 10 + warp * 0.5 }), false, "곁의 TV에 C로 줌인");
  assert.equal(warpMoved(here, { x: 2, y: 20, z: 3 }), true, "탑 위 화면을 클릭해 옮겨 감");
  const stand = { x: 2, y: 20, z: 3 };
  assert.equal(besideWarp({ x: 2.5, y: 20, z: 3 }, stand), true, "줌인을 풀고 그 자리에 서 있음");
  assert.equal(besideWarp({ x: 2, y: 20, z: 3 + leave + 0.1 }, stand), false, "턱을 따라 멀어짐");
  assert.equal(besideWarp({ x: 2, y: 0, z: 3 }, stand), false, "탑에서 내려감");
  assert.ok(leave > warp * 0.5, "곁에 서는 범위가 워프 판정보다 좁지 않음");
});
