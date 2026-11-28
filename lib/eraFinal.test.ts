import { test } from "node:test";
import assert from "node:assert/strict";
import { ERA_FINAL_MOTION } from "../config/era.ts";
import { minimizeMotion } from "./eraFinal.ts";

test("질문 판은 가운데가 '질문 보기' 버튼 가운데에 닿도록 줄어들며 옮겨 간다(Phase 17h)", () => {
  // 데스크톱 1152×720: 판(HUD 아래 ~ 버튼 위)과 오른쪽 아래의 버튼, 휴대폰 390×844: 판과 조이스틱 위 왼쪽의 버튼
  const cases = [
    { panel: { left: 128, top: 124, width: 896, height: 430 }, target: { left: 1018, top: 660, width: 122, height: 44 } },
    { panel: { left: 4, top: 120, width: 298, height: 428 }, target: { left: 16, top: 650, width: 122, height: 44 } },
  ];
  for (const { panel, target } of cases) {
    const m = minimizeMotion(panel, target);
    // 기준점이 판 가운데라 크기를 줄여도 가운데는 그대로이고, 옮긴 뒤 가운데가 버튼 가운데(0.01px 반올림)
    assert.equal(m.origin, "50% 50%");
    assert.ok(Math.abs(panel.left + panel.width / 2 + m.x - (target.left + target.width / 2)) < 0.02);
    assert.ok(Math.abs(panel.top + panel.height / 2 + m.y - (target.top + target.height / 2)) < 0.02);
    // 줄어든 판이 버튼 크기 언저리(버튼보다 작게 사라지지 않고, 판보다 크지 않음)
    assert.ok(m.scale >= ERA_FINAL_MOTION.minScale && m.scale <= 1);
    assert.ok(panel.width * m.scale >= target.width - 0.5 || panel.height * m.scale >= target.height - 0.5);
    assert.match(m.transform, /^translate\(-?[\d.]+px, -?[\d.]+px\) scale\([\d.]+\)$/);
  }
  // 크기 0인 판(숨긴 채 잰 경우)에서도 숫자가 깨지지 않음
  const zero = minimizeMotion({ left: 0, top: 0, width: 0, height: 0 }, { left: 10, top: 10, width: 44, height: 44 });
  assert.ok(Number.isFinite(zero.x) && Number.isFinite(zero.scale) && zero.scale <= 1);
  // 움직임은 300~400ms(요청), 동작 줄이기의 밝히기는 그보다 김
  assert.ok(ERA_FINAL_MOTION.ms >= 300 && ERA_FINAL_MOTION.ms <= 400);
  assert.ok(ERA_FINAL_MOTION.flashMs > ERA_FINAL_MOTION.ms);
});
