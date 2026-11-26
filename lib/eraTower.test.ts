import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL_LIGHT } from "../config/hall.ts";
import { eraSpans } from "./era.ts";
import { FUTURE_START, eraScene, rescueBlackout, switchBlackout, unitAt, type UnitKey } from "./eraTower.ts";
import { buildOriginalTower, unitKey } from "./originalTower.ts";

const layout = buildOriginalTower();
const KEYS: UnitKey[] = layout.units.map((u) => unitKey(u, layout));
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

test("5a~5d는 2018의 꺼진 모습, 6에서 아래 줄부터 다시 켜짐(은색)", () => {
  for (const id of ["5a", "5b", "5c", "5d"]) assert.deepEqual(tally(at(id, 0.5)), { on: 0, static: 0, off: 1003, silver: 1003 });
  const mid = at("6", 0.45);
  assert.ok(meanLevel(mid, "on") < meanLevel(mid, "off"));
  assert.deepEqual(tally(at("6", 0.95)), { on: 1003, static: 0, off: 0, silver: 1003 });
  assert.equal(eraScene(at("6", 0.95)).bulb, true);
});

test("7a부터 미래 세계, 경계에서 완전히 검고 앞뒤로 밝아짐", () => {
  assert.equal(eraScene(FUTURE_START - 1e-6).world, "hall");
  assert.equal(eraScene(FUTURE_START).world, "future");
  assert.equal(eraScene(0.9).world, "future");
  assert.equal(switchBlackout(FUTURE_START), 1);
  assert.equal(switchBlackout(FUTURE_START - 0.05), 0);
  assert.equal(switchBlackout(FUTURE_START + 0.05), 0);
  assert.ok(switchBlackout(FUTURE_START + 0.006) > 0.4);
});

test("되감기: 모습은 진행률만의 함수라 앞으로 갔다 돌아와도 같음, 구간 경계에서 끊기지 않음", () => {
  const forward = Array.from({ length: 200 }, (_, i) => i / 199 * 0.62).map((p) => JSON.stringify([tally(p), eraScene(p)]));
  const backward = Array.from({ length: 200 }, (_, i) => (199 - i) / 199 * 0.62).map((p) => JSON.stringify([tally(p), eraScene(p)]));
  assert.deepEqual(forward, backward.reverse());
  // 경계 바로 앞뒤의 TV 상태가 같음(0→1, 1→2, 2→3, 3→4, 4→5a, 5d→6)
  for (const id of ["1", "2", "3", "4", "5a", "6"]) {
    const p = span(id).start;
    const before = KEYS.map((key) => unitAt(p - 1e-7, key));
    const after = KEYS.map((key) => unitAt(p, key));
    const changed = before.filter((s, i) => s.screen !== after[i].screen || s.silver !== after[i].silver).length;
    assert.ok(changed <= 2, `${id} 경계에서 ${changed}대가 갑자기 바뀜`);
    assert.ok(Math.abs(eraScene(p - 1e-7).hallLight - eraScene(p).hallLight) < 0.01, `${id} 경계의 조명`);
  }
});

test("구출 암전: 0.4초, 처음 절반은 검고 그다음 밝아짐", () => {
  assert.equal(rescueBlackout(0), 1);
  assert.equal(rescueBlackout(0.19), 1);
  assert.ok(rescueBlackout(0.3) > 0 && rescueBlackout(0.3) < 1);
  assert.equal(rescueBlackout(0.4), 0);
  assert.equal(rescueBlackout(-1), 0);
});
