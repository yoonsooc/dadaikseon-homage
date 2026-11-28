import assert from "node:assert/strict";
import { test } from "node:test";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { CHARACTER, SHADOW_BLOB } from "../config/world.ts";
import type { Collider } from "./character.ts";
import { groundBelow, shadowBlob } from "./shadow.ts";
import { buildTower, plinthHeightAt, towerColliders, towerPlinth } from "./tower.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const { tiers, flights } = buildTower(TOWER, CHASSIS, SCREEN);
const PLINTH = towerPlinth(TOWER, tiers);
const COLLIDERS = towerColliders(tiers, TOWER.antenna, flights, PLINTH);
const R = CHARACTER.radius;
/** 디딤돌과 겹치지 않는 방위(가장 먼 디딤돌들에서 떨어진 곳을 고름) */
const clearYaw = (() => {
  for (let a = 0; a < Math.PI * 2; a += 0.05) {
    const x = Math.sin(a) * (tiers[0].outerRadius + 0.5);
    const z = Math.cos(a) * (tiers[0].outerRadius + 0.5);
    if (groundBelow(COLLIDERS.filter((c) => c.kind === "box"), 60, x, z, 100, R) === 0) return a;
  }
  return 0;
})();
const at = (r: number) => ({ x: Math.sin(clearYaw) * r, z: Math.cos(clearYaw) * r });

test("발밑 땅(Phase 17f): 탑의 단 턱 위에 서 있으면 그 단의 윗면", () => {
  const top = tiers.length > 1 ? tiers[1].outerRadius : 0;
  const p = at((top + tiers[0].outerRadius) / 2 + R / 2);
  assert.ok(Math.abs(groundBelow(COLLIDERS, 60, p.x, p.z, tiers[0].yMax, R) - tiers[0].yMax) < 1e-9);
});

test("높은 단에서 떨어지는 중: 그림자는 떠나온 턱이 아니라 바로 아래 받침(또는 땅)에 있고, 발보다 높지 않음", () => {
  const out = tiers[0].outerRadius + R + 0.6;
  const p = at(out);
  const below = plinthHeightAt(PLINTH, out);
  for (const feet of [tiers[0].yMax - 0.05, tiers[0].yMax / 2, below + 0.3]) {
    const g = groundBelow(COLLIDERS, 60, p.x, p.z, feet, R);
    assert.ok(g < tiers[0].yMax - 0.5, `feet ${feet}: ${g}`);
    assert.ok(g <= feet + SHADOW_BLOB.probe);
    assert.ok(g >= below - 0.3, `받침 위 ${g} vs ${below}`);
  }
  // 받침 밖으로 떨어지면 땅(0)
  const outer = PLINTH.reduce((m, s) => Math.max(m, s.radius), 0) + R + 1;
  const q = at(outer);
  assert.equal(groundBelow(COLLIDERS, 60, q.x, q.z, 2, R), 0);
});

test("쓰러진 더미·걷는 영역의 바닥도 들어오고, 발보다 높은 면은 그림자를 끌어올리지 않음", () => {
  const rubble: Collider[] = [{ kind: "box", x: 30, z: 0, halfX: 1, halfZ: 0.6, yaw: 0.4, yMin: 0, yMax: 1.2 }];
  assert.equal(groundBelow(rubble, 60, 30, 0, 3, R), 1.2);
  assert.equal(groundBelow(rubble, 60, 30, 0, 1.0, R), 0);
  assert.equal(groundBelow(rubble, 60, 40, 0, 3, R), 0);
  const area = { radius: 60, floor: (_x: number, _z: number, feet: number) => (feet >= 0.4 ? 0.4 : -Infinity) };
  assert.equal(groundBelow(rubble, area, 40, 0, 2, R), 0.4);
  assert.equal(groundBelow(rubble, area, 30, 0, 2, R), 1.2);
});

test("그림자 크기·짙기: 떠 있을수록 작고 옅으며, 땅에서는 그대로, fade 높이 위로는 사라짐", () => {
  assert.deepEqual(shadowBlob(0), { scale: 1, opacity: SHADOW_BLOB.opacity });
  let last = shadowBlob(0);
  for (let h = 0.1; h < 12; h += 0.1) {
    const b = shadowBlob(h);
    assert.ok(b.scale <= last.scale && b.opacity <= last.opacity);
    assert.ok(b.scale >= SHADOW_BLOB.minScale && b.opacity >= 0);
    last = b;
  }
  assert.equal(shadowBlob(SHADOW_BLOB.fade).opacity, 0);
  assert.deepEqual(shadowBlob(-1), shadowBlob(0));
});
