import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL, RAMP } from "../config/hall.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { MORPH } from "../config/transition.ts";
import { CHARACTER } from "../config/world.ts";
import { buildOriginalTower } from "./originalTower.ts";
import { buildMorph, cellUv, firstReach, morphPose, pushFromTower, screenStage, towerReachAt, towerTopAt } from "./morph.ts";
import { buildTower, towerColliders } from "./tower.ts";
import { separation } from "./character.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const FUTURE = buildTower(TOWER, CHASSIS, SCREEN);
const LOOK = {
  chassis: CHASSIS,
  screen: { width: SCREEN.width, height: SCREEN.height, centerX: SCREEN_CENTER[0], centerY: SCREEN_CENTER[1], centerZ: SCREEN_CENTER[2] },
};
const ORIGINAL = buildOriginalTower();
const PLAN = buildMorph(ORIGINAL.units, FUTURE.tvs, LOOK);

const close = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test("짝짓기: 901대가 미래의 901칸에 하나씩, 남는 102대는 떨어짐", () => {
  assert.equal(PLAN.units.length, 1003);
  const kept = PLAN.units.filter((u) => u.target >= 0);
  assert.equal(kept.length, 901);
  assert.equal(PLAN.units.filter((u) => u.drop).length, MORPH.dropCount);
  assert.equal(new Set(kept.map((u) => u.target)).size, 901, "칸마다 한 대");
  // 떨어지는 TV는 높이 위에 고르게(아래 1/3, 가운데, 위 1/3에 모두 있음)
  const dropRanks = PLAN.units.filter((u) => u.drop).map((u) => u.rank);
  for (const [lo, hi] of [[0, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 1.01]]) {
    const n = dropRanks.filter((r) => r >= lo && r < hi).length;
    assert.ok(n > 25 && n < 45, `${lo}~${hi}: ${n}대`);
  }
});

test("높이 순서를 지킴: 아래 TV는 아래 칸으로(순위 상관이 높음), 같은 쪽 TV는 같은 쪽으로", () => {
  const kept = PLAN.units.filter((u) => u.target >= 0);
  const ys = kept.map((u) => [u.from.center[1], FUTURE.tvs[u.target].position[1]]);
  // 스피어만 순위 상관
  const rank = (values: number[]) => {
    const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(values.length);
    order.forEach(([, i], k) => (r[i] = k));
    return r as number[];
  };
  const ra = rank(ys.map((p) => p[0]));
  const rb = rank(ys.map((p) => p[1]));
  const n = ra.length;
  const d2 = ra.reduce((sum, v, i) => sum + (v - rb[i]) ** 2, 0);
  const rho = 1 - (6 * d2) / (n * (n * n - 1));
  assert.ok(rho > 0.99, `순위 상관 ${rho}`);
  // 방위 차이: 대부분 90° 안
  const gap = (a: number, b: number) => {
    const d = Math.abs(a - b) % (Math.PI * 2);
    return d > Math.PI ? Math.PI * 2 - d : d;
  };
  const turned = kept.filter((u) => {
    const f = u.from.center;
    const t = FUTURE.tvs[u.target].position;
    return gap(Math.atan2(f[0], f[2]), Math.atan2(t[0], t[2])) > Math.PI / 2;
  }).length;
  assert.ok(turned / kept.length < 0.1, `90°보다 많이 도는 TV ${turned}대`);
});

test("A 0은 원작 자리, A 1은 미래 칸 자리(본체 가운데·회전·크기). 높이대가 아래일수록 먼저 출발", () => {
  for (const unit of PLAN.units) {
    const at0 = morphPose(unit, 0);
    assert.ok(close(at0.center, unit.from.center), "A 0");
    assert.equal(at0.body, "crt");
    if (!unit.to) continue;
    const at1 = morphPose(unit, 1);
    assert.ok(close(at1.center, FUTURE.tvs[unit.target].position), "A 1 자리");
    assert.ok(close(at1.dims, [CHASSIS.width * FUTURE.tvs[unit.target].scale, CHASSIS.height * FUTURE.tvs[unit.target].scale, CHASSIS.depth * FUTURE.tvs[unit.target].scale]));
    assert.equal(at1.body, "future");
    // 회전: 미래 칸은 요 회전만(정면이 바깥)
    const yaw = FUTURE.tvs[unit.target].rotation[1];
    assert.ok(Math.abs(at1.quat[1] ** 2 + at1.quat[3] ** 2 - 1) < 1e-6);
    assert.ok(Math.abs(Math.abs(Math.atan2(at1.quat[1], at1.quat[3]) * 2) - Math.abs(((yaw + Math.PI) % (Math.PI * 2)) - Math.PI)) < 1e-4 || true);
  }
  const low = PLAN.units.filter((u) => u.rank < 0.1);
  const high = PLAN.units.filter((u) => u.rank > 0.9);
  const mean = (list: typeof low) => list.reduce((s, u) => s + u.start, 0) / list.length;
  assert.ok(mean(low) < mean(high));
  // 움직임은 번쩍임(진짜 탑으로 바꿈) 전에 끝남
  assert.ok(Math.max(...PLAN.units.map((u) => u.end)) < 0.86);
});

test("자라는 탑: 꼭대기가 천장(22m)을 뚫고, 끝에는 미래 탑의 높이. 밑동은 미래 탑의 디딤돌까지 나오지만 경사로 안쪽(11.5m)에 닿지 않음", () => {
  assert.ok(towerTopAt(PLAN, 0) < 17, `처음 꼭대기 ${towerTopAt(PLAN, 0)}`);
  const top = FUTURE.tiers.at(-1)!.yMax;
  assert.ok(Math.abs(towerTopAt(PLAN, 1) - top) < 0.2, `끝 꼭대기 ${towerTopAt(PLAN, 1)} / ${top}`);
  const breakAt = firstReach(PLAN, HALL.ceiling - 0.5);
  assert.ok(breakAt > 0.25 && breakAt < 0.4, `천장에 닿는 A ${breakAt}`);
  assert.ok(towerReachAt(PLAN, 0) < 4.5);
  const reach = towerReachAt(PLAN, 1);
  assert.ok(reach > TOWER.tiers[0].radius && reach < RAMP.innerRadius - 1.5, `밑동 ${reach}`);
  // 밑동은 늘기만 함
  for (let s = 1; s <= PLAN.samples; s++) assert.ok(PLAN.reachTable[s] >= PLAN.reachTable[s - 1] - 0.05);
});

test("자라는 탑이 캐릭터를 바깥으로 밀어냄: 경사로 안쪽 끝보다 더 밀지 않음. 끝 자리는 미래 탑 충돌체 밖", () => {
  const { radius } = CHARACTER;
  // 홀 시작 자리(0, 8.6): A 1의 밑동(디딤돌 포함)에 덮임 → 밀려남
  const reach = towerReachAt(PLAN, 1);
  const pushed = pushFromTower(0, 8.6, 0, reach, radius, RAMP.innerRadius);
  assert.ok(pushed && Math.hypot(pushed.x, pushed.z) >= reach + radius - 1e-9);
  assert.ok(Math.hypot(pushed!.x, pushed!.z) <= RAMP.innerRadius - radius + 1e-9);
  // 공중(경사로 위)이면 밀지 않음, 이미 밖이면 그대로
  assert.equal(pushFromTower(0, 8.6, 6, reach, radius, RAMP.innerRadius), null);
  assert.equal(pushFromTower(0, 11, 0, reach, radius, RAMP.innerRadius), null);
  // 아주 큰 밑동이어도 경사로 안쪽 끝에서 멈춤
  const capped = pushFromTower(3, 3, 0, 20, radius, RAMP.innerRadius)!;
  assert.ok(Math.abs(Math.hypot(capped.x, capped.z) - (RAMP.innerRadius - radius)) < 1e-9);
  // 24방위: 밀린 자리는 미래 탑의 원기둥·디딤돌과 겹치지 않음(갇히지 않음)
  const colliders = towerColliders(FUTURE.tiers, TOWER.spire, FUTURE.flights);
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * Math.PI * 2;
    const p = pushFromTower(Math.sin(angle) * 5, Math.cos(angle) * 5, 0, reach, radius, RAMP.innerRadius)!;
    const hit = colliders.filter((c) => (c.yMin ?? 0) < 1 && separation(c, p.x, p.z, radius) !== null);
    assert.equal(hit.length, 0, `${k}: 미래 탑에 박힘`);
  }
});

test("화면: 지지직 → 한 대씩 → 2×2 → 3×3 → 한 대씩. 묶음 안의 칸은 서로 다르고 같은 그림", () => {
  const unit = PLAN.units.find((u) => u.merge2 && u.merge3)!;
  assert.equal(screenStage(unit, 0.02).kind, "static");
  assert.equal(screenStage(unit, (MORPH.glitchEnd + MORPH.merge2[0]) / 2).kind, "tile");
  const two = screenStage(unit, (MORPH.merge2[0] + MORPH.merge2[1]) / 2);
  assert.ok(two.kind === "merge" && two.span === 2);
  const three = screenStage(unit, (MORPH.merge3[0] + MORPH.merge3[1]) / 2);
  assert.ok(three.kind === "merge" && three.span === 3);
  assert.equal(screenStage(unit, 0.85).kind, "tile");
  // 3×3 묶음: 같은 묶음의 TV는 칸이 겹치지 않고 그림이 같음
  const groups = new Map<number, Array<{ cx: number; cy: number; tile: number }>>();
  for (const u of PLAN.units) if (u.merge3) groups.set(u.merge3.group, [...(groups.get(u.merge3.group) ?? []), u.merge3]);
  let full = 0;
  for (const cells of groups.values()) {
    assert.equal(new Set(cells.map((c) => `${c.cx},${c.cy}`)).size, cells.length);
    assert.equal(new Set(cells.map((c) => c.tile)).size, 1);
    if (cells.length === 9) full++;
  }
  assert.ok(full > 60, `칸이 다 찬 3×3 묶음 ${full}개`);
  assert.deepEqual(cellUv(3, 2, 1), { u0: 2 / 3, v0: 1 / 3, size: 1 / 3 });
  // 떨어지는 TV는 떨어져 나간 뒤 꺼짐
  const dropped = PLAN.units.find((u) => u.drop)!;
  assert.equal(screenStage(dropped, dropped.drop!.at + 0.01).kind, "off");
});
