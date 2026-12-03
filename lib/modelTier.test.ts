import { test } from "node:test";
import assert from "node:assert/strict";
import { modelTier, tieredModelUrl } from "./modelTier.ts";

test("모델 단계: 터치 기기는 lite, 데스크톱은 full, ?lod=0·1이 기기 판정보다 앞섬", () => {
  assert.equal(modelTier("", true), "lite");
  assert.equal(modelTier("", false), "full");
  assert.equal(modelTier("?lod=1", false), "lite");
  assert.equal(modelTier("?intro=off&lod=0", true), "full");
  assert.equal(modelTier("?lod=2", true), "lite");
});

test("모델 단계의 파일 주소: lite는 .glb 앞에 .lite", () => {
  assert.equal(tieredModelUrl("/models/crt20.glb", "full"), "/models/crt20.glb");
  assert.equal(tieredModelUrl("/models/crt20.glb", "lite"), "/models/crt20.lite.glb");
  assert.equal(tieredModelUrl("/models/human_crowd.glb", "lite"), "/models/human_crowd.lite.glb");
});
