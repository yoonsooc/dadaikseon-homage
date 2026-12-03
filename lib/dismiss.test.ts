import { test } from "node:test";
import assert from "node:assert/strict";
import { PANEL_DISMISS } from "../config/era.ts";
import { dismissesPanel, isTap } from "./dismiss.ts";

test("짧게 누른 것만 누르기로 본다: 끌기·길게 누르기는 아님", () => {
  const down = { x: 100, y: 100, t: 1000 };
  assert.equal(isTap(down, { x: 103, y: 104, t: 1120 }), true);
  assert.equal(isTap(down, { x: 100 + PANEL_DISMISS.slop + 1, y: 100, t: 1100 }), false, "끌어서 시점을 돌림");
  assert.equal(isTap(down, { x: 100, y: 100, t: 1000 + PANEL_DISMISS.ms + 1 }), false, "길게 누름");
  assert.equal(isTap(down, { x: 100, y: 100, t: 999 }), false, "뗀 시각이 앞섬");
});

test("판은 바깥에서 누르고 바깥에서 뗀 짧은 누르기로만 닫힌다", () => {
  const at = (outside: boolean, x = 50, t = 0) => ({ x, y: 50, t, outside });
  assert.equal(dismissesPanel(at(true), at(true, 52, 90)), true);
  assert.equal(dismissesPanel(at(false), at(true, 52, 90)), false, "판 안에서 글을 고르다 바깥에서 뗌");
  assert.equal(dismissesPanel(at(true), at(false, 52, 90)), false, "바깥에서 눌러 판 안에서 뗌");
  assert.equal(dismissesPanel(at(true), at(true, 200, 90)), false, "바깥을 끌어 시점을 돌림");
  assert.equal(dismissesPanel(null, at(true, 52, 90)), false, "누른 기록 없음");
});
