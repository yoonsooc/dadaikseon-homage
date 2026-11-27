import { test } from "node:test";
import assert from "node:assert/strict";
import { BUMP } from "../config/escape.ts";
import { CHARACTER, WORLD } from "../config/world.ts";
import { moversNear, resolveMovers, sidestep, type Mover } from "./bump.ts";
import { stepCharacter, type CharacterState } from "./character.ts";

// Phase 15a: 사람·NPC·봇과의 부딪힘(막힘·밀려 나옴·갇히지 않음)과 걷는 사람의 옆걸음.

const DT = 1 / 60;
const person = (x: number, z: number, soft = false): Mover => ({ x, z, radius: soft ? BUMP.bots.radius : BUMP.people.radius, yMin: 0, yMax: soft ? BUMP.bots.height : BUMP.people.height, soft });
const stand = (x = 0, z = 0): CharacterState => ({ x, y: 0, z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 });
/** Player와 같은 차례: 걸음(stepCharacter) 뒤 움직이는 원기둥을 풂 */
function frame(state: CharacterState, moveX: number, moveZ: number, movers: readonly Mover[]): CharacterState {
  const next = stepCharacter(state, { moveX, moveZ, run: false, jump: false }, [], CHARACTER, WORLD.radius, DT);
  return { ...next, ...resolveMovers(state, next, movers, CHARACTER, DT) };
}
const reachOf = (m: Mover) => m.radius + CHARACTER.radius;

test("부딪힘: 서 있는 사람에게 걸어 들어가면 닿은 자리에서 막힘(겹치지 않음)", () => {
  const m = person(2, 0);
  let s = stand();
  for (let k = 0; k < 120; k++) s = frame(s, 1, 0, [m]);
  const d = Math.hypot(s.x - m.x, s.z - m.z);
  assert.ok(d >= reachOf(m) - 1e-6, `가운데 거리 ${d.toFixed(3)} ≥ ${reachOf(m)}`);
  assert.ok(d < reachOf(m) + 0.05, "닿은 자리에 섬");
});

test("부딪힘: 사람이 걸어 들어오면 캐릭터는 순간 이동 없이 부드럽게 밀려 나옴", () => {
  let s = stand();
  // 뛰는 사람(3.2m/s)이 캐릭터의 자리를 곧장 지나감
  let maxJump = 0;
  for (let k = 0; k < 90; k++) {
    const m = person(-1.5 + 3.2 * DT * k, 0.05);
    const before = { x: s.x, z: s.z };
    s = frame(s, 0, 0, [m]);
    maxJump = Math.max(maxJump, Math.hypot(s.x - before.x, s.z - before.z));
  }
  assert.ok(maxJump <= BUMP.hardPush * DT + 1e-9, `한 프레임에 ${maxJump.toFixed(3)}m 넘게 움직이지 않음`);
  // 그 사람이 지나간 뒤에는 겹치지 않음
  const last = person(-1.5 + 3.2 * DT * 89, 0.05);
  assert.ok(Math.hypot(s.x - last.x, s.z - last.z) >= reachOf(last) - 1e-6 || Math.abs(s.x - last.x) > 0.3);
  // 가운데가 정확히 겹쳐도 한 방향으로 밀려 나옴(NaN 없음)
  const m = person(0, 0);
  const out = resolveMovers({ x: 0, z: 0 }, { x: 0, y: 0, z: 0 }, [m], CHARACTER, DT);
  assert.ok(Number.isFinite(out.x) && Number.isFinite(out.z) && Math.hypot(out.x, out.z) > 0);
});

test("갇히지 않음: 봇이 둘레를 빈틈없이 겹쳐 에워싸도 어느 방향으로든 걸어 나감(무른 밀기)", () => {
  for (let dir = 0; dir < 8; dir++) {
    const a = (dir / 8) * Math.PI * 2 + 0.1;
    const ring = Array.from({ length: 14 }, (_, k) => person(Math.sin((k / 14) * Math.PI * 2) * 0.4, Math.cos((k / 14) * Math.PI * 2) * 0.4, true));
    let s = stand();
    for (let k = 0; k < 120; k++) s = frame(s, Math.sin(a), Math.cos(a), ring);
    assert.ok(Math.hypot(s.x, s.z) > 1.2, `방위 ${dir}: 2초 뒤 가운데에서 ${Math.hypot(s.x, s.z).toFixed(2)}m`);
  }
  // 가만히 서 있으면(점령 잠금 중) 고른 고리의 밀기는 서로 상쇄되어 거의 제자리(튕겨 나가지 않음)
  const ring = Array.from({ length: 14 }, (_, k) => person(Math.sin((k / 14) * Math.PI * 2) * 0.4, Math.cos((k / 14) * Math.PI * 2) * 0.4, true));
  let s = stand();
  for (let k = 0; k < 60; k++) s = frame(s, 0, 0, ring);
  assert.ok(Math.hypot(s.x, s.z) < 0.05, `제자리 ${Math.hypot(s.x, s.z).toFixed(3)}`);
  assert.ok(BUMP.softPush < CHARACTER.walkSpeed, "무른 밀기는 걷는 빠르기보다 느림");
});

test("갇히지 않음: 사람들이 사방에서 밀려 들어와 겹치면 사이로 빠져나감", () => {
  const ring = Array.from({ length: 8 }, (_, k) => person(Math.sin((k / 8) * Math.PI * 2) * 0.42, Math.cos((k / 8) * Math.PI * 2) * 0.42));
  let s = stand();
  for (let k = 0; k < 150; k++) s = frame(s, 1, 0, ring);
  assert.ok(Math.hypot(s.x, s.z) > 0.9, `2.5초 뒤 가운데에서 ${Math.hypot(s.x, s.z).toFixed(2)}m`);
  // 겹치지 않은 사람 둘 사이의 좁은 틈은 막음(혼자일 때와 같은 단단함)
  const pair = [person(1, 0.3), person(1, -0.3)];
  let t = stand();
  for (let k = 0; k < 120; k++) t = frame(t, 1, 0, pair);
  assert.ok(t.x < 1, "좁은 틈은 지나지 못함");
});

test("부딪힘: 몸과 높이가 겹치는 것만(더미 위에 선 캐릭터 아래의 사람은 막지 않음)", () => {
  const m = person(0.3, 0);
  const out = resolveMovers({ x: 0, z: 0 }, { x: 0, y: 1.2, z: 0 }, [m], CHARACTER, DT);
  assert.deepEqual(out, { x: 0, z: 0 });
  assert.deepEqual(moversNear([person(3, 0), person(9, 0)], 0, 0).length, 1, "둘레 near 안의 것만");
});

test("옆걸음: 길이 캐릭터 곁을 지나면 반대쪽으로 비키고, 멀면 0, 앞뒤 끝에서 부드럽게 사라짐", () => {
  const dir = { x: 0, z: 1 };
  const { clear, ahead, behind } = BUMP.sidestep;
  assert.deepEqual(sidestep({ x: 0, z: 0 }, { x: clear + 0.01, z: 0 }, dir), { dx: 0, dz: 0 }, "옆으로 멀면 0");
  assert.deepEqual(sidestep({ x: 0, z: 0 }, { x: 0.2, z: ahead + 0.01 }, dir), { dx: 0, dz: 0 }, "앞으로 멀면 0");
  assert.deepEqual(sidestep({ x: 0, z: 0 }, { x: 0.2, z: -behind - 0.01 }, dir), { dx: 0, dz: 0 }, "지나간 뒤 멀면 0");
  // 바로 곁(길 방향 거리 0): 옆으로 clear만큼 떨어지게
  for (const lateral of [-0.5, -0.2, 0, 0.1, 0.4]) {
    const o = sidestep({ x: 0, z: 0 }, { x: lateral, z: 0 }, dir);
    const gap = Math.abs(lateral - o.dx);
    assert.ok(Math.abs(gap - clear) < 1e-9, `캐릭터 옆 ${lateral}: 비킨 뒤 옆 거리 ${gap.toFixed(3)}`);
    assert.ok(Math.abs(o.dz) < 1e-12, "길 방향으로는 움직이지 않음(계획의 시각 그대로)");
    if (lateral !== 0) assert.ok(Math.sign(o.dx) === -Math.sign(lateral), "캐릭터의 반대쪽으로");
  }
  // 다가오는 동안 비키는 양이 이어짐(한 프레임 걸음 2cm마다 크게 튀지 않음)
  let last = 0;
  for (let z = ahead + 0.2; z > -behind - 0.2; z -= 0.02) {
    const o = sidestep({ x: 0, z: -z }, { x: 0.15, z: 0 }, dir);
    assert.ok(Math.abs(o.dx - last) < 0.06, `길 위 ${z.toFixed(2)}에서 ${(o.dx - last).toFixed(3)}`);
    last = o.dx;
  }
  // 다른 방향의 길도 같은 규칙(회전해도 같은 크기)
  const a = 0.8;
  const r = sidestep({ x: 1, z: 1 }, { x: 1 + Math.cos(a) * 0.2, z: 1 - Math.sin(a) * 0.2 }, { x: Math.sin(a), z: Math.cos(a) });
  assert.ok(Math.abs(Math.hypot(r.dx, r.dz) - (clear - 0.2)) < 1e-9);
});

test("옆걸음 + 부딪힘: 서 있는 캐릭터 곁을 지나는 사람은 비켜 가 닿지 않음", () => {
  const dir = { x: 1, z: 0 };
  let minGap = Infinity;
  for (let k = 0; k < 200; k++) {
    const planned = { x: -2 + 1.4 * DT * k * 1.5, z: 0.1 };
    const o = sidestep(planned, { x: 0, z: 0 }, dir);
    const drawn = { x: planned.x + o.dx, z: planned.z + o.dz };
    minGap = Math.min(minGap, Math.hypot(drawn.x, drawn.z));
  }
  assert.ok(minGap >= BUMP.people.radius * 1.06 + CHARACTER.radius, `가장 가까울 때 ${minGap.toFixed(2)}m`);
});
