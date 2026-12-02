import assert from "node:assert/strict";
import { test } from "node:test";
import { FACE } from "../config/face.ts";
import { facePieces } from "./face.ts";

test("얼굴: 눈 둘은 좌우 대칭이고 입은 눈 아래 가운데, 캐릭터는 입 없음", () => {
  for (const key of ["crowd", "guide", "hero"] as const) {
    const layout = FACE[key];
    const pieces = facePieces(layout);
    const [left, right, mouth] = pieces;
    assert.equal(left.x, -right.x);
    assert.equal(left.y, right.y);
    assert.equal(left.yaw, -right.yaw);
    assert.ok(left.x < 0 && right.x > 0, "왼쪽·오른쪽");
    // 두 눈 사이는 눈 폭보다 넓음(붙어 보이지 않음)
    assert.ok(right.x - left.x - FACE.eye.width > FACE.eye.width * 0.8, key);
    // 바깥 끝이 내려감(웃는 선 눈): 오른쪽 눈은 roll < 0
    assert.ok(right.roll < 0 && left.roll > 0);
    if (key === "hero") assert.equal(pieces.length, 2);
    else {
      assert.equal(pieces.length, 3);
      assert.equal(mouth.x, 0);
      assert.ok(mouth.y < left.y - 0.02, `${key}: 입이 눈보다 충분히 아래`);
    }
    // 막대는 앞면 바로 앞(lift)에 서고 반은 묻힘
    assert.ok(left.z > layout.eyeZ && left.z - layout.eyeZ < FACE.depth / 2);
  }
});
