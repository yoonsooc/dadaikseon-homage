import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL_LIGHT } from "../config/hall.ts";
import { RELIGHT, TRIAL_RUN } from "../config/restoration.ts";
import { eraSpans } from "./era.ts";
import { FUTURE_START, eraScene, rescueBlackout, unitAt, type UnitKey } from "./eraTower.ts";
import { buildOriginalTower, unitKey } from "./originalTower.ts";
import { restoreKeys } from "./restoration.ts";

const layout = buildOriginalTower();
const RESTORE = restoreKeys(layout);
const KEYS: UnitKey[] = layout.units.map((u) => ({ ...unitKey(u, layout), restore: RESTORE[u.index] }));
const span = (id: string) => eraSpans().find((s) => s.id === id)!;
/** 구간 id 안의 진행 l(0~1)에 해당하는 진행률 */
const at = (id: string, l: number) => span(id).start + (span(id).end - span(id).start) * l;
const tally = (p: number) => {
  const states = KEYS.map((key) => unitAt(p, key));
  return {
    on: states.filter((s) => s.screen === "on").length,
    static: states.filter((s) => s.screen === "static").length,
    off: states.filter((s) => s.screen === "off").length,
    silver: states.filter((s) => s.silver).length,
  };
};
const lcdCount = (p: number) => KEYS.filter((key) => unitAt(p, key).lcd).length;
const inspectCount = (p: number) => KEYS.filter((key) => unitAt(p, key).screen === "inspect").length;
/** 켜진(또는 고장 난) TV의 평균 높이 */
const meanLevel = (p: number, mode: "on" | "static" | "off") => {
  const picked = KEYS.filter((key) => unitAt(p, key).screen === mode);
  return picked.reduce((sum, key) => sum + key.level, 0) / Math.max(1, picked.length);
};

test("0 프롤로그: 어두운 홀, 모두 꺼진 검은 탑, 전구 꺼짐", () => {
  assert.deepEqual(tally(0.01), { on: 0, static: 0, off: 1003, silver: 0 });
  const scene = eraScene(0.01);
  assert.equal(scene.world, "hall");
  assert.equal(scene.hallLight, HALL_LIGHT.dark);
  assert.equal(scene.bulb, false);
});

test("1 1988: 맨 아래 줄부터 위로 켜지고, 끝 무렵 빨간 전구가 켜짐", () => {
  let previous = -1;
  for (let l = 0; l <= 1.0001; l += 0.05) {
    const { on, silver } = tally(at("1", l));
    assert.equal(silver, 0);
    assert.ok(on >= previous, `l=${l} 켜진 수가 줄어듦`);
    previous = on;
  }
  // 중간: 켜진 TV는 아래쪽, 꺼진 TV는 위쪽
  const mid = at("1", 0.45);
  assert.ok(meanLevel(mid, "on") < meanLevel(mid, "off"));
  assert.equal(tally(at("1", 0.95)).on, 1003);
  assert.equal(eraScene(at("1", 0.5)).bulb, false);
  assert.equal(eraScene(at("1", 0.95)).bulb, true);
});

test("2 노후: 위쪽부터 지지직, 꺼짐이 늘어남", () => {
  const early = tally(at("2", 0.2));
  const late = tally(at("2", 0.99));
  assert.ok(late.static + late.off > early.static + early.off);
  assert.ok(late.off > 100 && late.on > 300, `${JSON.stringify(late)}`);
  assert.ok(meanLevel(at("2", 0.99), "off") > meanLevel(at("2", 0.99), "on") + 0.3, "고장이 위에 몰림");
});

test("3 2003: 아래에서 위로 은색 물결, 바뀐 TV는 다시 켜지고 끝나면 모두 켜짐", () => {
  const mid = at("3", 0.4);
  const keysSilver = KEYS.filter((key) => unitAt(mid, key).silver);
  const keysBlack = KEYS.filter((key) => !unitAt(mid, key).silver);
  assert.ok(keysSilver.length > 100 && keysBlack.length > 100);
  assert.ok(Math.max(...keysSilver.map((k) => k.rowFrac)) <= Math.min(...keysBlack.map((k) => k.rowFrac)), "물결이 아래부터");
  assert.ok(keysSilver.every((key) => unitAt(mid, key).screen === "on"));
  assert.deepEqual(tally(at("3", 0.9)), { on: 1003, static: 0, off: 0, silver: 1003 });
});

test("4 2018: 위쪽부터 다시 고장 → 모두 꺼짐, 홀이 어두워지고 전구도 꺼짐", () => {
  const aging = tally(at("4", 0.5));
  assert.ok(aging.static + aging.off > 50);
  assert.deepEqual(tally(at("4", 0.95)), { on: 0, static: 0, off: 1003, silver: 1003 });
  assert.ok(eraScene(at("4", 0.95)).hallLight < eraScene(at("4", 0.2)).hallLight);
  assert.equal(eraScene(at("4", 0.95)).bulb, false);
});

test("5a·5b와 5d 앞 절반은 꺼진 은색 탑, 5c는 점검 화면이 TV마다 잠깐 켜짐", () => {
  for (const p of [at("5a", 0.5), at("5b", 0.5), at("5d", 0.3), at("5d", TRIAL_RUN.rows.start - 0.01)]) {
    assert.deepEqual(tally(p), { on: 0, static: 0, off: 1003, silver: 1003 }, `${p}`);
  }
  // 5c: 처음과 끝은 꺼짐, 가운데에 점검 화면(켜짐·지지직은 없음)
  assert.equal(inspectCount(at("5c", 0.02)), 0);
  assert.equal(inspectCount(at("5c", 0.99)), 0);
  const middle = tally(at("5c", 0.5));
  assert.equal(middle.on + middle.static, 0);
  assert.ok(inspectCount(at("5c", 0.5)) > 50, `5c 가운데 점검 화면 ${inspectCount(at("5c", 0.5))}대`);
});

test("5d 뒤 절반 시험 가동: 맨 아래 줄부터 한 줄씩(줄마다 다른 순간) 어둡게 켜지고, 6은 그 모습에서 끝까지 밝아진 뒤 전구가 켜짐", () => {
  // 가운데: 켜진 TV가 꺼진 TV보다 아래, 켜진 줄 위로는 모두 꺼짐
  const mid = at("5d", (TRIAL_RUN.rows.start + TRIAL_RUN.rows.end) / 2);
  assert.ok(meanLevel(mid, "on") < meanLevel(mid, "off"));
  const lit = KEYS.filter((key) => unitAt(mid, key).screen === "on");
  const dark = KEYS.filter((key) => unitAt(mid, key).screen === "off");
  assert.ok(lit.length > 100 && dark.length > 100);
  assert.ok(Math.max(...lit.map((k) => k.rowFrac)) < Math.min(...dark.map((k) => k.rowFrac)), "아래 줄부터");
  // 한 줄씩: 줄(rowFrac)마다 켜지는 순간이 달라, 한 순간에 켜지는 줄은 하나
  const rows = [...new Set(KEYS.map((k) => k.rowFrac))].sort((a, b) => a - b);
  let previous = 0;
  for (let l = TRIAL_RUN.rows.start; l <= 1.0001; l += 0.001) {
    const count = rows.filter((r) => unitAt(at("5d", l), KEYS.find((k) => k.rowFrac === r)!).screen === "on").length;
    assert.ok(count >= previous && count - previous <= 1, `l=${l.toFixed(3)}: 줄 ${previous} → ${count}`);
    previous = count;
  }
  assert.equal(previous, rows.length);
  assert.deepEqual(tally(at("5d", 0.99)), { on: 1003, static: 0, off: 0, silver: 1003 });
  // 밝기: 시험 가동은 어둡고, 6에서 시험 가동의 밝기로 시작해 1까지
  assert.equal(eraScene(mid).screenLevel, TRIAL_RUN.level);
  assert.ok(TRIAL_RUN.level < 0.7);
  assert.ok(Math.abs(eraScene(at("6", 0)).screenLevel - TRIAL_RUN.level) < 1e-9);
  assert.deepEqual(tally(at("6", 0.01)), { on: 1003, static: 0, off: 0, silver: 1003 });
  let level = 0;
  for (let l = 0; l <= 1.0001; l += 0.02) {
    const now = eraScene(at("6", l)).screenLevel;
    assert.ok(now >= level - 1e-12);
    level = now;
  }
  assert.equal(eraScene(at("6", 0.95)).screenLevel, 1);
  assert.equal(eraScene(at("6", RELIGHT.bulbAt - 0.01)).bulb, false);
  assert.deepEqual(tally(at("6", 0.95)), { on: 1003, static: 0, off: 0, silver: 1003 });
  assert.equal(eraScene(at("6", 0.95)).bulb, true);
  // 다른 시기의 밝기는 1
  for (const p of [at("1", 0.9), at("3", 0.5), 0.8]) assert.equal(eraScene(p).screenLevel, 1);
});

test("LCD 266대: 5c 가운데에 위에서 아래로 바뀌고 5d·6·미래까지 남음, 그 앞은 모두 브라운관", () => {
  for (const p of [0.01, at("4", 0.9), at("5a", 0.5), at("5b", 0.99), at("5c", 0.3)]) assert.equal(lcdCount(p), 0, `${p}`);
  const half = KEYS.filter((key) => unitAt(at("5c", 0.6), key).lcd);
  assert.ok(half.length > 60 && half.length < 220, `5c 가운데 ${half.length}대`);
  // 먼저 바뀐 TV가 아직 안 바뀐 LCD 대상보다 높음
  const pending = KEYS.filter((key) => Number.isFinite(key.restore!.lcdAt) && !unitAt(at("5c", 0.6), key).lcd);
  const meanY = (list: UnitKey[]) => list.reduce((s, k) => s + k.level, 0) / list.length;
  assert.ok(meanY(half) > meanY(pending));
  for (const p of [at("5c", 0.85), at("5c", 1), at("5d", 0.5), at("6", 0.1), at("6", 0.95), 0.75]) assert.equal(lcdCount(p), 266, `${p}`);
  // 재점등이 끝나면 LCD도 켜짐(브라운관과 섞인 탑)
  const end = KEYS.map((key) => unitAt(at("6", 0.95), key));
  assert.equal(end.filter((s) => s.lcd && s.screen === "on").length, 266);
});

test("복원 중 홀 조명: 5a에 작업등이 켜지고 5d 가운데(시험 가동 앞) 2018의 어두움으로 돌아가 6에서 밝아짐", () => {
  assert.equal(eraScene(at("5a", 0)).hallLight, HALL_LIGHT.dim);
  assert.ok(eraScene(at("5b", 0.5)).hallLight > HALL_LIGHT.dim + 0.2);
  assert.ok(Math.abs(eraScene(at("5d", 0.999)).hallLight - HALL_LIGHT.dim) < 0.01);
  assert.ok(Math.abs(eraScene(at("5d", TRIAL_RUN.rows.start + 0.1)).hallLight - HALL_LIGHT.dim) < 0.01, "시험 가동은 어두운 홀에서");
  assert.ok(eraScene(at("5d", 0.2)).hallLight > HALL_LIGHT.dim + 0.2, "해체 중은 작업등");
});

test("7a부터 미래 세계(바뀌는 연출은 lib/transition, 진행률로는 경계에서 바로 바뀜)", () => {
  assert.equal(eraScene(FUTURE_START - 1e-6).world, "hall");
  assert.equal(eraScene(FUTURE_START).world, "future");
  assert.equal(eraScene(0.9).world, "future");
  // 2022 끝과 미래의 홀 조명이 같아(1) 연출이 끝나며 조명이 튀지 않음
  assert.equal(eraScene(FUTURE_START - 1e-6).hallLight, eraScene(FUTURE_START).hallLight);
});

test("되감기: 모습은 진행률만의 함수라 앞으로 갔다 돌아와도 같음, 구간 경계에서 끊기지 않음", () => {
  const forward = Array.from({ length: 200 }, (_, i) => i / 199 * 0.62).map((p) => JSON.stringify([tally(p), eraScene(p)]));
  const backward = Array.from({ length: 200 }, (_, i) => (199 - i) / 199 * 0.62).map((p) => JSON.stringify([tally(p), eraScene(p)]));
  assert.deepEqual(forward, backward.reverse());
  // 경계 바로 앞뒤의 TV 상태가 같음(0→1, 1→2, 2→3, 3→4, 4→5a, 5a→5b, 5b→5c, 5c→5d, 5d→6)
  for (const id of ["1", "2", "3", "4", "5a", "5b", "5c", "5d", "6"]) {
    const p = span(id).start;
    const before = KEYS.map((key) => unitAt(p - 1e-7, key));
    const after = KEYS.map((key) => unitAt(p, key));
    const changed = before.filter((s, i) => s.screen !== after[i].screen || s.silver !== after[i].silver || s.lcd !== after[i].lcd).length;
    assert.ok(changed <= 2, `${id} 경계에서 ${changed}대가 갑자기 바뀜`);
    assert.ok(Math.abs(eraScene(p - 1e-7).hallLight - eraScene(p).hallLight) < 0.01, `${id} 경계의 조명`);
    // 켜진 채널 화면이 있을 때만 밝기가 보임(5c → 5d는 모두 꺼진 채라 밝기가 바뀌어도 보이지 않음)
    if (tally(p).on > 0) assert.ok(Math.abs(eraScene(p - 1e-7).screenLevel - eraScene(p).screenLevel) < 0.01, `${id} 경계의 화면 밝기`);
  }
});

test("구출 암전: 0.4초, 처음 절반은 검고 그다음 밝아짐", () => {
  assert.equal(rescueBlackout(0), 1);
  assert.equal(rescueBlackout(0.19), 1);
  assert.ok(rescueBlackout(0.3) > 0 && rescueBlackout(0.3) < 1);
  assert.equal(rescueBlackout(0.4), 0);
  assert.equal(rescueBlackout(-1), 0);
});
