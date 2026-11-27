import { test } from "node:test";
import assert from "node:assert/strict";
import { ERA_SWITCH, HALL, RAMP } from "../config/hall.ts";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import { CINEMA, COLLAPSE, SHAKE, SHIFT } from "../config/transition.ts";
import { cameraShake, cinematicShot, heroShot, monotone, rewindShot, type CameraShot, type Subject } from "./cinematic.ts";
import { azimuthGap, chunkLayout, releaseTimes } from "./collapse.ts";
import { rampHeightAt, rampSolids, rampSweeps } from "./hall.ts";
import { buildMorph, firstReach, towerReachAt, towerTopAt } from "./morph.ts";
import { buildOriginalTower } from "./originalTower.ts";
import { buildTower } from "./tower.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const FUTURE = buildTower(TOWER, CHASSIS, { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] });
const PLAN = buildMorph(buildOriginalTower().units, FUTURE.tvs, {
  chassis: CHASSIS,
  screen: { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerX: SCREEN_CENTER[0], centerY: SCREEN_CENTER[1], centerZ: SCREEN_CENTER[2] },
});
const BREAK = firstReach(PLAN, HALL.ceiling - 0.5);
const SPIRE_TOP = FUTURE.tiers.at(-1)!.yMax + TOWER.antenna.height;
const deg = Math.PI / 180;

/** 시작할 때의 추적 자세: 카메라가 반지름 r·높이 y, 캐릭터는 그보다 6.5m 안쪽(발은 카메라 아래 2.4m) */
function follow(theta: number, r: number, y: number): { shot: CameraShot; subject: Subject } {
  const rc = Math.max(0, r - 6.5);
  return {
    shot: { position: [Math.sin(theta) * r, y, Math.cos(theta) * r], target: [Math.sin(theta) * (r - 6), y, Math.cos(theta) * (r - 6)], fov: 42 },
    subject: { x: Math.sin(theta) * rc, y: Math.max(0, y - 2.4), z: Math.cos(theta) * rc },
  };
}

const near = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < eps);
const hitsRamp = (x: number, y: number, z: number, margin = 0.25) => rampSolids(x, z, margin).some((s) => y >= s.lo - margin && y <= s.hi + margin);

/** 그 방위의 경사로 바퀴마다 위(캐릭터가 경사로에 서면 추적 카메라는 면에서 약 2.4m 위)와 바닥의 시작 자리들 */
function starts(theta: number): Array<{ r: number; y: number }> {
  const mid = RAMP.innerRadius + RAMP.width / 2;
  const turns = rampSweeps(Math.sin(theta) * mid, Math.cos(theta) * mid).map(rampHeightAt);
  return [{ r: 15.1, y: 2.44 }, { r: 9.8, y: 2.4 }, { r: 12.5, y: 2.4 }, ...turns.map((h) => ({ r: 14, y: h + 2.4 }))].filter((s) => {
    const p = [Math.sin(theta) * s.r, s.y, Math.cos(theta) * s.r];
    return !hitsRamp(p[0], p[1], p[2], 0.3);
  });
}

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

test("시작(A 0)은 그 프레임의 추적 자세 그대로, 끝(A 1)은 캐릭터 방위의 영웅 자세", () => {
  for (const theta of [0, 1, 2.5, 4]) {
    const { shot, subject } = follow(theta, 15, 2.4);
    const start = cinematicShot(0, theta, shot, subject);
    assert.ok(near(start.position, shot.position) && near(start.target, shot.target) && start.fov === shot.fov);
    const end = cinematicShot(1, theta, shot, subject);
    const hero = heroShot(subject, false, 1);
    assert.ok(near(end.position, hero.position) && near(end.target, hero.target) && end.fov === CINEMA.hero.fov);
    assert.ok(Math.abs(Math.atan2(end.position[0], end.position[2]) - Math.atan2(subject.x, subject.z)) < 1e-9, "캐릭터 방위");
  }
});

test("경로: 경사로 판·난간에 박히지 않고, 자라는 탑과 1m 넘게 떨어지며, 천장 높이는 그 부채꼴이 떨어진 뒤 반지름 11.3m 안에서만, 벽은 서 있을 때 지나지 않음", () => {
  const chunks = chunkLayout("desktop");
  for (let k = 0; k < 48; k++) {
    const theta = (k / 48) * Math.PI * 2;
    const times = releaseTimes(chunks, BREAK, theta);
    for (const s of starts(theta)) {
      const { shot, subject } = follow(theta, s.r, s.y);
      let prev = cinematicShot(0, theta, shot, subject).position;
      for (let i = 1; i <= 500; i++) {
        const a = i / 500;
        const pose = cinematicShot(a, theta, shot, subject);
        const [x, y, z] = pose.position;
        const r = Math.hypot(x, z);
        const az = Math.atan2(x, z);
        const where = `방위 ${k} 시작 ${JSON.stringify(s)} A ${a.toFixed(3)} (r ${r.toFixed(2)}, y ${y.toFixed(2)})`;
        assert.ok(!hitsRamp(x, y, z), `${where}: 경사로 판`);
        const middle = a > CINEMA.enter[1] && a < SHIFT.swapAt;
        if (middle && y < towerTopAt(PLAN, a)) assert.ok(r > towerReachAt(PLAN, a) + 1, `${where}: 탑에 너무 가까움`);
        if (middle && r < HALL.wallRadius + 0.6 && Math.abs(y - (HALL.ceiling + COLLAPSE.ceilingThickness / 2)) < 0.8) {
          assert.ok(r < 11.3, `${where}: 천장을 11.3m 밖에서 지남`);
          // 카메라 위의 천장 조각(같은 고리, 같은 부채꼴)은 0.6초 전에 이미 떨어짐
          chunks.forEach((chunk, j) => {
            if (chunk.kind !== "ceiling") return;
            const inner = chunk.ring === 0 ? 0 : COLLAPSE.ringRadii[chunk.ring - 1];
            const outer = COLLAPSE.ringRadii[chunk.ring];
            const width = Math.PI / COLLAPSE.desktop.rings[chunk.ring];
            if (r < inner - 0.5 || r > outer + 0.5 || azimuthGap(az, chunk.yaw) > width + 0.1) return;
            assert.ok(a > times[j] + 0.6 / SHIFT.forwardSeconds, `${where}: 천장 조각 ${j}가 아직 있음`);
          });
        }
        if (middle && Math.abs(r - (HALL.wallRadius + HALL.wallThickness / 2)) < 0.8 && y < HALL.ceiling + 0.5) {
          chunks.forEach((chunk, j) => {
            if (chunk.kind !== "wall" || azimuthGap(az, chunk.yaw) > Math.PI / COLLAPSE.desktop.columns + 0.05) return;
            if (Math.abs(y - chunk.center[1]) > chunk.size[1] / 2 + 0.5) return;
            assert.ok(a > times[j], `${where}: 서 있는 벽을 지남`);
          });
        }
        // 끊기지 않음(한 걸음 500분의 1에 3m 이하)
        assert.ok(Math.hypot(x - prev[0], y - prev[1], z - prev[2]) < 3, `${where}: 튐`);
        prev = pose.position;
      }
    }
  }
});

test("물러나기·먼 자리: 카메라에서 탑 밑동(앞면 아래 5m)까지의 시선이 서 있는 벽(떨어진 지 1초 안 된 조각 포함)을 지나지 않음(Phase 14c)", () => {
  const chunks = chunkLayout("desktop");
  const wallMid = HALL.wallRadius + HALL.wallThickness / 2;
  const front = TOWER.tiers[0].radius;
  const settle = 1.0 / SHIFT.forwardSeconds;
  let checked = 0;
  for (let k = 0; k < 16; k++) {
    const theta = (k / 16) * Math.PI * 2;
    const times = releaseTimes(chunks, BREAK, theta);
    const { shot, subject } = follow(theta, 15, 2.4);
    for (let i = 0; i <= 400; i++) {
      const a = CINEMA.keys[3].at + ((SHIFT.swapAt - CINEMA.keys[3].at) * i) / 400;
      const [cx, cy, cz] = cinematicShot(a, theta, shot, subject).position;
      const rc = Math.hypot(cx, cz);
      if (rc < wallMid + 0.5) continue;
      const dx = cx / rc;
      const dz = cz / rc;
      for (const side of [-6, -3, 0, 3, 6]) {
        const depth = Math.sqrt(front * front - side * side);
        for (const h of [0.5, 2.5, 5]) {
          const px = dx * depth + dz * side;
          const pz = dz * depth - dx * side;
          // 시선이 벽 반지름을 처음 지나는 자리(카메라 쪽)
          const ex = px - cx;
          const ez = pz - cz;
          const qa = ex * ex + ez * ez;
          const qb = 2 * (cx * ex + cz * ez);
          const qc = cx * cx + cz * cz - wallMid * wallMid;
          const t = (-qb - Math.sqrt(qb * qb - 4 * qa * qc)) / (2 * qa);
          const y = cy + t * (h - cy);
          if (y > HALL.ceiling) continue;
          const az = Math.atan2(cx + t * ex, cz + t * ez);
          checked++;
          chunks.forEach((chunk, j) => {
            if (chunk.kind !== "wall" || azimuthGap(az, chunk.yaw) > Math.PI / COLLAPSE.desktop.columns + 0.02) return;
            if (Math.abs(y - chunk.center[1]) > chunk.size[1] / 2 + 0.3) return;
            assert.ok(a > times[j] + settle, `방위 ${k} A ${a.toFixed(3)}(${(a * SHIFT.forwardSeconds).toFixed(2)}초) 밑동(${side}, ${h}) 시선이 서 있는 벽 ${j}(높이 ${y.toFixed(1)})를 지남`);
          });
        }
      }
    }
  }
  assert.ok(checked > 1000, `확인한 시선 ${checked}`);
});

test("먼 자리: 미래 탑 전체(첨탑 끝)와 경사로 바깥 끝이 레터박스 안쪽 화각에 들어옴(가로·세로 화면)", () => {
  const theta = 0.7;
  const { shot, subject } = follow(theta, 15, 2.4);
  for (const portrait of [false, true]) {
    // 가로 1440×900(띠 9vh), 세로 390×844(띠 4vh)
    const aspect = portrait ? 390 / 844 : 1440 / 900;
    const visible = portrait ? 0.92 : 0.82;
    for (const a of [CINEMA.keys[4].at, CINEMA.keys[5].at]) {
      const pose = cinematicShot(a, theta, shot, subject, portrait);
      const r = Math.hypot(pose.position[0], pose.position[2]);
      const tanHalf = Math.tan((pose.fov / 2) * deg);
      const halfV = Math.atan(tanHalf * visible);
      const halfH = Math.atan(tanHalf * aspect);
      const pitch = Math.atan2(pose.target[1] - pose.position[1], r);
      const up = Math.atan2(SPIRE_TOP - pose.position[1], r - 0.3);
      const down = Math.atan2(-pose.position[1], r - RAMP.innerRadius);
      const where = `${portrait ? "세로" : "가로"} A ${a.toFixed(3)}`;
      assert.ok(up < pitch + halfV, `${where}: 첨탑이 위 띠에 잘림 (${(up / deg).toFixed(1)} / ${((pitch + halfV) / deg).toFixed(1)})`);
      assert.ok(down > pitch - halfV, `${where}: 탑 밑동이 아래 띠에 잘림`);
      assert.ok(Math.atan2(RAMP.innerRadius + RAMP.width, r) < halfH, `${where}: 경사로가 옆으로 나감`);
    }
  }
});

test("영웅 자세: 첨탑 끝과 캐릭터의 발이 위아래 여유 안에 함께 들어옴(바닥·경사로 위, 가로·세로)", () => {
  for (const portrait of [false, true]) {
    for (const s of [
      { r: 9.6, y: 0 },
      { r: 10.6, y: 0 },
      { r: 13.5, y: 4.5 },
      { r: 13.5, y: 10.5 },
      { r: 30, y: 0 },
    ]) {
      const theta = 1.3;
      const subject = { x: Math.sin(theta) * s.r, y: s.y, z: Math.cos(theta) * s.r };
      const pose = heroShot(subject, portrait, 1);
      const r = Math.hypot(pose.position[0], pose.position[2]);
      const half = (pose.fov / 2) * deg;
      const pitch = Math.atan2(pose.target[1] - pose.position[1], r);
      const up = Math.atan2(SPIRE_TOP - pose.position[1], r);
      const down = Math.atan2(s.y - pose.position[1], Math.max(1, r - s.r));
      const where = `${portrait ? "세로" : "가로"} ${JSON.stringify(s)}`;
      assert.ok(up < pitch + half, `${where}: 첨탑이 잘림`);
      assert.ok(down > pitch - half, `${where}: 발이 잘림`);
      assert.ok(r >= CINEMA.hero.r - 1e-9, where);
      assert.ok(Math.abs(pose.position[1] - (s.y + CINEMA.hero.lift)) < 1e-9);
    }
  }
});

test("되감기 카메라: 처음부터 홀 안 넓은 자리(r 10.5), 끝은 추적 자세. 그 사이 경사로에 박히지 않고 끊기지 않음", () => {
  for (let k = 0; k < 24; k++) {
    const theta = (k / 24) * Math.PI * 2;
    for (const s of starts(theta)) {
      const { shot, subject } = follow(theta, s.r, s.y);
      const first = rewindShot(0, shot, subject);
      assert.ok(Math.abs(Math.hypot(first.position[0], first.position[2]) - CINEMA.rewind.r) < 1e-9);
      assert.equal(first.fov, CINEMA.rewind.fov);
      const end = rewindShot(SHIFT.reverseSeconds, shot, subject);
      assert.ok(near(end.position, shot.position) && near(end.target, shot.target) && end.fov === shot.fov);
      let prev = first.position;
      for (let i = 1; i <= 300; i++) {
        const t = (i / 300) * SHIFT.reverseSeconds;
        const [x, y, z] = rewindShot(t, shot, subject).position;
        assert.ok(!hitsRamp(x, y, z), `방위 ${k} ${JSON.stringify(s)} ${t.toFixed(2)}초: 경사로`);
        assert.ok(Math.hypot(x - prev[0], y - prev[1], z - prev[2]) < 1.5, `방위 ${k} ${t.toFixed(2)}초: 튐`);
        prev = [x, y, z];
      }
    }
  }
});

test("되감기 넓은 자리: 구출 자리(r 10.6)의 캐릭터 머리가 띠 안 화면에 들고, 시선은 탑과 경사로 사이 길을 위로 봄(Phase 14c)", () => {
  for (const phi of [0, 1.3, 2.9, 4.4]) {
    const subject: Subject = { x: Math.sin(phi) * ERA_SWITCH.rescueRadius, y: 0, z: Math.cos(phi) * ERA_SWITCH.rescueRadius };
    const { shot } = follow(phi, 15, 2.4);
    const pose = rewindShot(SHIFT.reverseBlackout + 0.1, shot, subject);
    const [px, py, pz] = pose.position;
    const f = [pose.target[0] - px, pose.target[1] - py, pose.target[2] - pz];
    const fl = Math.hypot(...f);
    const fw = f.map((v) => v / fl);
    // 카메라 기준의 오른쪽·위
    const rl = Math.hypot(fw[2], fw[0]);
    const right = [-fw[2] / rl, 0, fw[0] / rl];
    const up = [right[1] * fw[2] - right[2] * fw[1], right[2] * fw[0] - right[0] * fw[2], right[0] * fw[1] - right[1] * fw[0]];
    const tanHalf = Math.tan((pose.fov / 2) * deg);
    for (const h of [1.2, 1.6]) {
      const d = [subject.x - px, h - py, subject.z - pz];
      const depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
      const sy = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth / tanHalf;
      const sx = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tanHalf / (1440 / 900);
      assert.ok(depth > 2, `방위 ${phi}: 캐릭터가 너무 가까움 ${depth.toFixed(2)}`);
      assert.ok(Math.abs(sy) < 0.82 && Math.abs(sx) < 0.95, `방위 ${phi} 높이 ${h}: 캐릭터가 화면 밖 (${sx.toFixed(2)}, ${sy.toFixed(2)})`);
    }
    const pitch = Math.asin(fw[1]);
    assert.ok(pitch > 15 * deg, `방위 ${phi}: 위를 보지 않음 ${(pitch / deg).toFixed(1)}`);
  }
});

test("흔들림: 충돌 전에는 없고, 충돌에 가장 크고 잦아듦. 화각은 잠깐 커짐", () => {
  assert.deepEqual(cameraShake(BREAK - 0.01, BREAK), { offset: [0, 0, 0], roll: 0, fov: 0 });
  const size = (t: number) => Math.hypot(...cameraShake(BREAK + t / SHIFT.forwardSeconds, BREAK).offset);
  const early = Math.max(...Array.from({ length: 20 }, (_, i) => size(i * 0.005)));
  const late = Math.max(...Array.from({ length: 20 }, (_, i) => size(0.7 + i * 0.005)));
  assert.ok(early > SHAKE.amplitude * 0.5 && early < SHAKE.amplitude * 2, `처음 ${early}`);
  assert.ok(late < SHAKE.ceilingAmplitude * 2 + 0.02, `0.7초 ${late}`);
  assert.ok(cameraShake(BREAK + 0.01 / SHIFT.forwardSeconds, BREAK).fov > 0);
  assert.equal(cameraShake(BREAK + (SHAKE.fovSeconds + 0.01) / SHIFT.forwardSeconds, BREAK).fov, 0);
});

test("영웅 자세의 안테나 끝(CINEMA.hero.spireTop)이 미래 탑의 맨 위 턱 + 안테나 높이(Phase 13d, 8m)와 같음", () => {
  assert.ok(Math.abs(CINEMA.hero.spireTop - SPIRE_TOP) < 0.05, `spireTop ${CINEMA.hero.spireTop} / 탑 ${SPIRE_TOP.toFixed(2)}`);
});
