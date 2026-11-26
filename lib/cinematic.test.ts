import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL, RAMP } from "../config/hall.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { CINEMA } from "../config/transition.ts";
import { cinematicShot, gapHeight, monotone, type CameraShot } from "./cinematic.ts";
import { rampHeightAt, rampSolids, rampSweeps } from "./hall.ts";
import { buildMorph, towerReachAt, towerTopAt } from "./morph.ts";
import { buildOriginalTower } from "./originalTower.ts";
import { buildTower } from "./tower.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const FUTURE = buildTower(TOWER, CHASSIS, { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] });
const PLAN = buildMorph(buildOriginalTower().units, FUTURE.tvs, {
  chassis: CHASSIS,
  screen: { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerX: SCREEN_CENTER[0], centerY: SCREEN_CENTER[1], centerZ: SCREEN_CENTER[2] },
});

/** 시작할 때의 추적 자세: 캐릭터가 홀 바닥(반지름 r0)에 있고 카메라가 바깥쪽 뒤에 있음. 경사로 위(y)일 때도 */
function follow(theta: number, r: number, y: number): CameraShot {
  return { position: [Math.sin(theta) * r, y, Math.cos(theta) * r], target: [Math.sin(theta) * (r - 6), y, Math.cos(theta) * (r - 6)], fov: 42 };
}

const near = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);

test("단조 보간: 걸쇠에서 정확하고 사이에서 넘치지 않음, 같은 값 사이는 평평", () => {
  const t = [0, 1, 2, 3];
  const v = [0, 5, 5, 10];
  assert.equal(monotone(t, v, 1), 5);
  for (let x = 1; x <= 2; x += 0.05) assert.ok(Math.abs(monotone(t, v, x) - 5) < 1e-9);
  for (let x = 0; x <= 3; x += 0.01) {
    const y = monotone(t, v, x);
    assert.ok(y >= -1e-9 && y <= 10 + 1e-9);
  }
});

test("시작(A 0)과 끝(A 1)은 그 프레임의 추적 자세 그대로", () => {
  for (const theta of [0, 1, 2.5, 4]) {
    const f = follow(theta, 15, 2.4);
    const start = cinematicShot(0, theta, f);
    const end = cinematicShot(1, theta, f);
    assert.ok(near(start.position, f.position) && near(start.target, f.target) && start.fov === f.fov);
    assert.ok(near(end.position, f.position) && near(end.target, f.target) && end.fov === f.fov);
  }
});

test("경로가 경사로 판·난간에 박히지 않고, 자라는 탑과 1m 넘게 떨어지며, 홀 벽을 지날 때는 벽 조각이 다 떨어진 뒤", () => {
  // 시작 자리: 홀 바닥(카메라 높이 2.44), 탑 가까이, 그리고 그 방위의 경사로 바퀴마다 그 위(캐릭터가 경사로에 서면 추적 카메라는 면에서 약 2.4m 위)
  for (let k = 0; k < 48; k++) {
    const theta = (k / 48) * Math.PI * 2;
    const mid = RAMP.innerRadius + RAMP.width / 2;
    const turns = rampSweeps(Math.sin(theta) * mid, Math.cos(theta) * mid).map(rampHeightAt);
    const starts = [{ r: 15.1, y: 2.44 }, { r: 9.8, y: 2.4 }, ...turns.map((h) => ({ r: 14, y: h + 2.4 }))];
    for (const s of starts) {
      const p = [Math.sin(theta) * s.r, s.y, Math.cos(theta) * s.r];
      if (rampSolids(p[0], p[2], 0.3).some((solid) => s.y >= solid.lo - 0.3 && s.y <= solid.hi + 0.3)) continue;
      const f = follow(theta, s.r, s.y);
      let prev = cinematicShot(0, theta, f).position;
      for (let i = 1; i <= 400; i++) {
        const a = i / 400;
        const shot = cinematicShot(a, theta, f);
        const [x, y, z] = shot.position;
        const r = Math.hypot(x, z);
        const hit = rampSolids(x, z, 0.25).some((solid) => y >= solid.lo - 0.25 && y <= solid.hi + 0.25);
        assert.ok(!hit, `방위 ${k} 시작 ${JSON.stringify(s)} A ${a.toFixed(3)}: 경사로 판 (r ${r.toFixed(2)}, y ${y.toFixed(2)})`);
        // 탑: A에서의 밑동·꼭대기 안쪽이면 1m 넘게 떨어짐
        if (y < towerTopAt(PLAN, a) && a > CINEMA.enter[1] && a < CINEMA.leave[0] + 0.05) assert.ok(r > towerReachAt(PLAN, a) + 1, `A ${a.toFixed(3)}: 탑에 너무 가까움 r ${r.toFixed(2)}`);
        // 홀 벽(16m)을 지나는 때는 벽이 무너진 뒤(A 0.5 이후). 천장(22m)보다 위로는 홀 안에서 가지 않음
        if (Math.abs(r - HALL.wallRadius) < 0.6 && a > CINEMA.enter[1] && a < CINEMA.leave[0]) assert.ok(a > 0.5, `A ${a}: 벽이 서 있을 때 벽을 지남`);
        if (r < HALL.wallRadius && a < 0.6) assert.ok(y < HALL.ceiling - 1, `천장 위 ${y}`);
        // 끊기지 않음(한 걸음 400분의 1에 3m 이하)
        assert.ok(Math.hypot(x - prev[0], y - prev[1], z - prev[2]) < 3, `A ${a}: 튐`);
        prev = shot.position;
      }
    }
  }
});

test("먼 자리: 미래 탑 전체(첨탑 끝 37.6m)가 세로 화각 안에 들어옴(가로·세로 화면 모두)", () => {
  const theta = 0.7;
  const f = follow(theta, 15, 2.4);
  for (const portrait of [false, true]) {
    const shot = cinematicShot(CINEMA.leave[0], theta, f, portrait);
    const r = Math.hypot(shot.position[0], shot.position[2]);
    const half = (shot.fov / 2) * (Math.PI / 180);
    const pitch = Math.atan2(shot.target[1] - shot.position[1], r);
    const up = Math.atan2(TOWER.tiers.length * 2.8 + TOWER.spire.height - shot.position[1], r - 0.3);
    const down = Math.atan2(-shot.position[1], r - RAMP.innerRadius);
    assert.ok(up < pitch + half, `${portrait ? "세로" : "가로"} 첨탑이 위로 나감`);
    assert.ok(down > pitch - half, `${portrait ? "세로" : "가로"} 바닥이 아래로 나감`);
  }
  // 두 바퀴 사이 높이: 아래 바퀴 위 gapClearance
  for (let k = 0; k < 12; k++) {
    const y = gapHeight((k / 12) * Math.PI * 2);
    assert.ok(y >= CINEMA.gapClearance - 1e-9 && y < 6 + CINEMA.gapClearance);
  }
});
