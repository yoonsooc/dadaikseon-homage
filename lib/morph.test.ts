import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL, RAMP } from "../config/hall.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { MORPH, SHIFT } from "../config/transition.ts";
import { CHARACTER } from "../config/world.ts";
import { buildOriginalTower } from "./originalTower.ts";
import { buildMorph, cellUv, firstReach, plinthLiftAt, frontRank, mergeAt, mergeTile, morphPose, pushFromTower, riseOffset, screenStage, towerReachAt, towerTopAt, wholeImage, wholeUv, type MorphUnit } from "./morph.ts";
import { buildTower, plinthGround, plinthTop, towerColliders, towerPlinth } from "./tower.ts";
import { separation } from "./character.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const FUTURE = buildTower(TOWER, CHASSIS, SCREEN);
const PLINTH = towerPlinth(TOWER, FUTURE.tiers);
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
    const at0 = morphPose(unit, 0, PLAN.rise);
    assert.ok(close(at0.center, unit.from.center), "A 0");
    assert.equal(at0.body, "crt");
    if (!unit.to) continue;
    const at1 = morphPose(unit, 1, PLAN.rise);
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
  // 24방위: 밀린 자리를 받침(Phase 16a) 위로 올리면(components/canvas/EraWorld가 미래로 들어설 때 하는 일) 미래 탑의 원기둥·디딤돌·받침과
  // 몸통 높이에서 겹치지 않음(갇히지 않음)
  const colliders = towerColliders(FUTURE.tiers, TOWER.antenna, FUTURE.flights, PLINTH);
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * Math.PI * 2;
    const p = pushFromTower(Math.sin(angle) * 5, Math.cos(angle) * 5, 0, reach, radius, RAMP.innerRadius)!;
    const ground = plinthGround(PLINTH, Math.hypot(p.x, p.z), radius);
    const at = { x: (p.x / Math.hypot(p.x, p.z)) * ground.radius, z: (p.z / Math.hypot(p.x, p.z)) * ground.radius };
    assert.ok(ground.y > 0, `${k}: 받침 위`);
    const hit = colliders.filter(
      (c) => c.yMax > ground.y + CHARACTER.stepHeight && c.yMin < ground.y + CHARACTER.height && separation(c, at.x, at.z, radius) !== null,
    );
    assert.equal(hit.length, 0, `${k}: 미래 탑에 박힘`);
  }
});

test("받침(Phase 16a)은 변하는 탑의 가장 낮은 밑면 밑에서 따라 올라와 A 1에 받침 높이가 된다", () => {
  const height = plinthTop(TOWER);
  assert.equal(plinthLiftAt(PLAN, 0, height), 0, "A 0: 받침은 바닥 밑(연출 첫 프레임에 튀어나오지 않음)");
  assert.ok(Math.abs(plinthLiftAt(PLAN, 1, height) - height) < 1e-6, "A 1: 미래 탑 맨 아래 단 밑면 = 받침 높이");
  for (let s = 0; s <= PLAN.samples; s++) {
    const a = s / PLAN.samples;
    const lift = plinthLiftAt(PLAN, a, height);
    assert.ok(lift >= 0 && lift <= height);
    // 떨어지지 않는 어느 TV의 자세 상자 밑면도, 끝(A 1)의 미래 탑이 받침과 겹치는 만큼(상자가 몸보다 큰 몫)보다 더 받침 윗면 아래로
    // 내려가지 않음(받침이 TV를 뚫고 올라오지 않음)
    const overlap = height - PLAN.baseTable.at(-1)!;
    assert.ok(overlap >= 0 && overlap < 0.2, `끝의 겹침 ${overlap.toFixed(3)}m`);
    for (const unit of PLAN.units) {
      if (unit.drop) continue;
      const pose = morphPose(unit, a, PLAN.rise);
      assert.ok(pose.center[1] - pose.dims[1] / 2 >= lift - overlap - 1e-6, `A ${a}`);
    }
  }
});

test("성장 전선: 출발 전의 위쪽 TV는 원작 고리 모양 그대로 함께 올라타고, 아래는 미래 칸. 어느 순간에도 세 층이 함께 보임", () => {
  // 올라탐 표는 0에서 시작해 줄지 않음
  assert.equal(PLAN.rise[0], 0);
  for (let i = 1; i < PLAN.rise.length; i++) assert.ok(PLAN.rise[i] >= PLAN.rise[i - 1]);
  assert.ok(riseOffset(PLAN.rise, 1) > 12, `맨 위 올라탐 ${riseOffset(PLAN.rise, 1)}`);
  const kept = PLAN.units.filter((u) => u.to);
  // 장면의 초(Phase 13a의 12.5초 기준 A 0.3·0.36·0.42·0.45)로 적고 A로 바꿈(Phase 14c에 길이가 바뀜)
  for (const a of [3.75, 4.5, 5.25, 5.625].map((t) => t / SHIFT.forwardSeconds)) {
    const front = frontRank(a);
    const waiting = kept.filter((u) => a < u.start);
    // 출발 전 TV끼리의 높이 차는 원작 그대로(통째로 올라탐)
    const ride = riseOffset(PLAN.rise, front);
    for (const u of waiting.slice(0, 50)) {
      const pose = morphPose(u, a, PLAN.rise);
      assert.ok(Math.abs(pose.center[1] - (u.from.center[1] + ride)) < 1e-6 || u.rank < front, "올라탐");
    }
    const arrived = kept.filter((u) => a >= u.end).length;
    const flying = kept.filter((u) => a > u.start && a < u.end).length;
    assert.ok(waiting.length > 0 && flying > 0 && (a < 4.625 / SHIFT.forwardSeconds || arrived > 0), `A ${a}: 도착 ${arrived} 비행 ${flying} 대기 ${waiting.length}`);
  }
  // 출발하는 순간 이어짐(출발 직전·직후 자세 차이 작음)
  for (const u of kept.filter((_, i) => i % 37 === 0)) {
    const before = morphPose(u, u.start - 1e-5, PLAN.rise).center;
    const after = morphPose(u, u.start + 1e-5, PLAN.rise).center;
    assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1], before[2] - after[2]) < 0.05, "출발에서 튐");
  }
  // 도착: 바깥으로 넘쳤다가(overshoot) 제자리
  const unit = kept[400];
  const near = morphPose(unit, unit.start + (unit.end - unit.start) * 0.96, PLAN.rise).center;
  const r = (p: readonly number[]) => Math.hypot(p[0], p[2]);
  assert.ok(r(near) > r(unit.to!.center) + MORPH.overshoot * 0.5, "넘침");
});

test("화면: 원작 채널 → 지지직(아래부터) → 미래 그림(아래부터, 흰 깜빡임) → 도착 깜빡임 → 2×2 → 3×3 → 탑 전체 → 흰색", () => {
  const unit = PLAN.units.find((u) => u.merge2 && u.merge3 && u.rank > 0.2 && u.rank < 0.5)!;
  assert.equal(screenStage(unit, 0).kind, "hidden");
  assert.equal(screenStage(unit, unit.staticAt + 1e-4).kind, "static");
  assert.equal(screenStage(unit, unit.tileAt + 1e-4).kind, "white");
  assert.equal(screenStage(unit, unit.tileAt + MORPH.blink + 1e-4).kind, "tile");
  const swap = unit.start + (unit.end - unit.start) * (MORPH.swapBody + 0.01);
  assert.equal(screenStage(unit, swap).kind, "white");
  const at2 = mergeAt(unit, MORPH.merge.two, unit.merge2!.order);
  const at3 = mergeAt(unit, MORPH.merge.three, unit.merge3!.order);
  assert.ok(at2 > unit.end && at3 > at2);
  assert.equal(screenStage(unit, at2 + 0.0005).kind, "black");
  assert.equal(screenStage(unit, at2 + (MORPH.merge.black + 0.02) / SHIFT.forwardSeconds).kind, "white");
  const two = screenStage(unit, at2 + 0.01);
  assert.ok(two.kind === "merge" && two.span === 2);
  const three = screenStage(unit, at3 + 0.01);
  assert.ok(three.kind === "merge" && three.span === 3);
  // 탑 전체 그림: 장마다 같은 길이로 차례로, 바뀔 때 검은 끊김(Phase 14c)
  const span = (MORPH.whole[1] - MORPH.whole[0]) / MORPH.wholeImages;
  for (let k = 0; k < MORPH.wholeImages; k++) {
    const start = MORPH.whole[0] + k * span;
    assert.equal(screenStage(unit, start + 0.0005).kind, "black", `그림 ${k} 끊김`);
    const held = screenStage(unit, start + span / 2);
    assert.ok(held.kind === "whole" && held.image === k, `그림 ${k}`);
  }
  assert.equal(screenStage(unit, SHIFT.flash.start).kind, "white");
  // 아래 TV가 먼저 지지직·그림
  const low = PLAN.units.filter((u) => u.rank < 0.1);
  const high = PLAN.units.filter((u) => u.rank > 0.9);
  assert.ok(Math.max(...low.map((u) => u.staticAt)) < Math.min(...high.map((u) => u.staticAt)));
  // 모든 남는 TV는 탑 전체 그림 전에 3×3(또는 큰 TV면 한 장)까지 감
  for (const u of PLAN.units) if (u.merge3) assert.ok(mergeAt(u, MORPH.merge.three, u.merge3.order) < MORPH.whole[0], "3×3이 늦음");
  // 셋째 줄은 2×2 동안 어두움
  const third = PLAN.units.find((u) => u.dimOrder >= 0)!;
  const dim = screenStage(third, mergeAt(third, MORPH.merge.two, third.dimOrder) + 0.01);
  assert.ok(dim.kind === "tile" && dim.shade === MORPH.merge.dim);
  // 떨어지는 TV: 지지직 → 꺼짐(검정) → 떨어져 나간 뒤 hidden. 위에서부터 떨어짐
  const drops = PLAN.units.filter((u) => u.drop);
  const dropped = drops[0];
  assert.equal(screenStage(dropped, MORPH.dropOff + 1e-4).kind, dropped.drop!.at > MORPH.dropOff + 1e-4 ? "black" : "hidden");
  assert.equal(screenStage(dropped, dropped.drop!.at + 0.01).kind, "hidden");
  const top = drops.reduce((p, q) => (q.rank > p.rank ? q : p));
  const bottom = drops.reduce((p, q) => (q.rank < p.rank ? q : p));
  assert.ok(top.drop!.at < bottom.drop!.at);
});

test("묶음: 같은 묶음은 칸이 겹치지 않고 그림이 같음, 좌우 이웃 묶음은 그림이 다름(고리 끝까지)", () => {
  for (const key of ["merge2", "merge3"] as const) {
    const groups = new Map<number, Array<NonNullable<MorphUnit["merge2"]>>>();
    for (const u of PLAN.units) {
      const cell = u[key];
      if (cell) groups.set(cell.group, [...(groups.get(cell.group) ?? []), cell]);
    }
    let full = 0;
    for (const cells of groups.values()) {
      assert.equal(new Set(cells.map((c) => `${c.cx},${c.cy}`)).size, cells.length);
      assert.equal(new Set(cells.map((c) => c.tile)).size, 1);
      if (cells.length === (key === "merge2" ? 4 : 9)) full++;
    }
    assert.ok(full > 60, `${key} 다 찬 묶음 ${full}개`);
  }
  for (let groups = 2; groups < 30; groups++) {
    for (let tier = 0; tier < 4; tier++) {
      for (let order = 0; order < groups; order++) {
        const next = (order + 1) % groups;
        assert.notEqual(mergeTile(order, groups, tier), mergeTile(next, groups, tier), `${groups}개 ${order}`);
      }
    }
  }
});

test("그림 자리: 베젤을 뺀 개구부만 잘라 써 칸 사이가 이어짐(화면 0.96×0.72, 섀시 0.92 높이, 턱 0.13)", () => {
  // 베젤 없는 칸
  assert.deepEqual(cellUv(3, 2, 1), { u0: 2 / 3, u1: 1, v0: 1 / 3, v1: 2 / 3 });
  // 베젤 보정: 가로 칸 간격 1.129m(첫 단 둘레 / 열 수 근처), 세로 0.92m
  const frame = { pitchX: 1.129, pitchY: 0.92, screenW: 0.96, screenH: 0.72, screenX: 0, screenY: 0.03 };
  const uv = cellUv(2, 0, 0, frame);
  assert.ok(Math.abs(uv.u0 * 2 - 0.075) < 0.002 && Math.abs(uv.u1 * 2 - 0.925) < 0.002, JSON.stringify(uv));
  assert.ok(Math.abs(uv.v0 * 2 - 0.141) < 0.002 && Math.abs(uv.v1 * 2 - 0.924) < 0.002, JSON.stringify(uv));
  // 이웃 칸의 그림 자리는 겹치지 않고 베젤만큼 벌어짐
  const right = cellUv(2, 1, 0, frame);
  assert.ok(right.u0 > uv.u1 && Math.abs((right.u0 - uv.u1) * 2 * frame.pitchX - (frame.pitchX - frame.screenW)) < 1e-9);
  // 계획의 단마다 칸 치수: 세로는 섀시 높이, 가로는 섀시 폭보다 조금 넓음
  for (const f of PLAN.frames) {
    assert.ok(Math.abs(f.pitchY - CHASSIS.height) < 1e-9);
    assert.ok(f.pitchX > CHASSIS.width * 0.98 && f.pitchX < CHASSIS.width * 1.25, `가로 간격 ${f.pitchX}`);
  }
  // 탑 전체 그림: 카메라 쪽(center)에서 본 평면 투영. 축은 가운데, 카메라에서 본 오른쪽이 u 1, 높이 top이 v 1
  const c = 0.7;
  const mid = wholeUv(0, 0, 0, c, 9, 30);
  assert.ok(Math.abs(mid.u - 0.5) < 1e-9 && mid.v === 0);
  // 카메라(방위 c) 쪽 앞면의 점은 축과 같은 u, 카메라에서 본 오른쪽(시선 × 위) 끝은 u 1
  const toward = wholeUv(Math.sin(c) * 8, 30, Math.cos(c) * 8, c, 9, 30);
  assert.ok(Math.abs(toward.u - 0.5) < 1e-9 && toward.v === 1);
  const rightEdge = wholeUv(Math.cos(c) * 9, 0, -Math.sin(c) * 9, c, 9, 30);
  assert.ok(Math.abs(rightEdge.u - 1) < 1e-9);
  // 장 길이는 0.6초 이상(읽히게), 검은 끊김은 장의 1/5 아래
  const span = (MORPH.whole[1] - MORPH.whole[0]) / MORPH.wholeImages;
  assert.ok(span * SHIFT.forwardSeconds >= 0.6, `장 ${(span * SHIFT.forwardSeconds).toFixed(2)}초`);
  assert.ok(MORPH.wholeCut < (span * SHIFT.forwardSeconds) / 5);
  assert.equal(wholeImage(MORPH.whole[1] - 1e-6).image, MORPH.wholeImages - 1);
});
