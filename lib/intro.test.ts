import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL } from "../config/hall.ts";
import { FOLLOW_CAMERA, INTRO } from "../config/world.ts";
import { CHASSIS_SIZE, INITIAL_MONITORS } from "../config/monitors.ts";
import { followRig } from "./camera.ts";
import { CLICK_ECHO_MS, IntroInputGate, introEnd, introPose, introStart, shouldPlayIntro } from "./intro.ts";

const DISTANCE = FOLLOW_CAMERA.distance;
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
/** 카메라에서 겨누는 점까지의 고도각(도) */
function elevation(aim: ReturnType<typeof introStart>): number {
  const { position: p, target: q } = aim;
  return (Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z)) * 180) / Math.PI;
}

test("인트로는 메인에서만, 동작 줄이기·다른 주소·?intro=off·?full=pose에서는 재생하지 않음", () => {
  const base = { pathname: "/", search: "", reducedMotion: false };
  assert.equal(shouldPlayIntro(base), true);
  assert.equal(shouldPlayIntro({ ...base, pathname: "/index.html" }), true);
  assert.equal(shouldPlayIntro({ ...base, search: "?debug&time=14&renderer=webgl" }), true);
  assert.equal(shouldPlayIntro({ ...base, reducedMotion: true }), false);
  // 사이트는 한 장이라 다른 주소는 404 화면뿐입니다(예전 글 주소도 이제 404).
  assert.equal(shouldPlayIntro({ ...base, pathname: "/posts/grid-system" }), false);
  assert.equal(shouldPlayIntro({ ...base, pathname: "/404" }), false);
  assert.equal(shouldPlayIntro({ ...base, search: "?era=0.9" }), true);
  assert.equal(shouldPlayIntro({ ...base, search: "?debug&intro=off" }), false);
  assert.equal(shouldPlayIntro({ ...base, search: "?full=pose" }), false);
});

test("시작 구도: 타워 왼쪽 앞 발치에서 타워 왼쪽 위를 올려다본 추적 카메라(바닥 가까이에서 약 60° 위, 타워는 시선의 오른쪽)", () => {
  const start = introStart(DISTANCE);
  const { position: p, target: q } = start;
  assert.ok(p.x < 0, `카메라 x ${p.x}`); // 타워 축(x 0)의 왼쪽
  assert.ok(p.y >= FOLLOW_CAMERA.minHeight - 1e-9 && p.y < 0.5, `카메라 높이 ${p.y}`);
  // 캐릭터 뒤로 약 6.5m
  assert.ok(p.z > INTRO.from.z + 6 && p.z < INTRO.from.z + 7, `카메라 z ${p.z}`);
  const gaze = elevation(start);
  assert.ok(gaze > 55 && gaze < 62, `고도각 ${gaze}`);
  // 수평면에서 시선과 타워 축 방향 사이의 각: 타워가 시선의 오른쪽으로 비낌(초점이 타워 왼쪽)
  const look = Math.hypot(q.x - p.x, q.z - p.z);
  const fx = (q.x - p.x) / look;
  const fz = (q.z - p.z) / look;
  const axis = Math.hypot(p.x, p.z);
  const side = (Math.asin((-p.x / axis) * -fz + (-p.z / axis) * fx) * 180) / Math.PI;
  assert.ok(side > 8 && side < 25, `타워가 시선 오른쪽으로 ${side}°`);
});

test("끝 자세는 시작 지점의 추적 카메라와 같음(인트로가 끝나면 추적이 끊기지 않고 이어짐)", () => {
  const end = introEnd(DISTANCE);
  const rig = followRig({ x: HALL.spawn.x, y: 0, z: HALL.spawn.z }, { yaw: HALL.spawn.yaw, pitch: FOLLOW_CAMERA.pitch }, DISTANCE);
  assert.deepEqual(end, { position: rig.position, target: rig.target });
  // 접속 화면의 카메라: 높이 약 2.44m, 시작 지점 뒤 약 6.5m
  assert.ok(near(end.position.y, 2.44, 0.02), `높이 ${end.position.y}`);
  assert.ok(near(end.position.z, HALL.spawn.z + 6.53, 0.02), `z ${end.position.z}`);
  const start = introStart(DISTANCE);
  for (const key of ["x", "y", "z"] as const) {
    assert.ok(near(introPose(0, start, end).position[key], start.position[key]));
    assert.ok(near(introPose(1, start, end).position[key], end.position[key]));
    assert.ok(near(introPose(1, start, end).target[key], end.target[key]));
  }
  assert.ok(Math.abs(elevation(introPose(1, start, end))) < 5);
});

test("경로: 위로 솟지 않고 곧바로 물러나며 시선이 내려옴. 홀 안에서 탑과 시작 자리의 캐릭터를 비켜 감", () => {
  const start = introStart(DISTANCE);
  const end = introEnd(DISTANCE);
  const low = Math.min(start.position.y, end.position.y);
  const high = Math.max(start.position.y, end.position.y);
  const rise = Math.sign(end.position.y - start.position.y);
  let previous = introPose(0, start, end);
  let nearestSpawn = Infinity;
  for (let i = 1; i <= 400; i++) {
    const t = i / 400;
    const pose = introPose(t, start, end);
    const p = pose.position;
    const q = previous.position;
    const step = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    assert.ok(step < 0.3, `t=${t}에서 ${step}m 건너뜀`);
    // 높이는 시작·끝 높이 사이에서 한쪽으로만 변함: 솟았다가 내려오는 구간이 없음
    assert.ok(p.y >= low - 1e-9 && p.y <= high + 1e-9, `t=${t} 높이 ${p.y}`);
    assert.ok((p.y - q.y) * rise >= -1e-12, `t=${t}에서 높이가 거꾸로 감`);
    assert.ok(p.z >= q.z - 1e-12, `t=${t}에서 앞으로 감`);
    // 올려다보던 시선은 내려오기만 함
    assert.ok(elevation(pose) <= elevation(previous) + 1e-9, `t=${t}에서 시선이 다시 올라감`);
    assert.ok(pose.target.z < p.z, `t=${t}에서 시선이 뒤를 봄`);
    // 필드 TV: 몸통을 감싸는 원(+0.4m) 안이면 윗면보다 0.4m 위
    for (const monitor of INITIAL_MONITORS) {
      const [mx, , mz] = monitor.position;
      const reach = (Math.hypot(CHASSIS_SIZE[0], CHASSIS_SIZE[2]) / 2) * monitor.scale + 0.4;
      const over = CHASSIS_SIZE[1] * monitor.scale + 0.4;
      assert.ok(Math.hypot(p.x - mx, p.z - mz) > reach || p.y > over, `t=${t}에 ${monitor.id}를 지남(높이 ${p.y})`);
    }
    // 원작 홀 안(벽 반지름 18m)이고 탑(기단 바깥 약 4.3m)에 닿지 않음. 필드 TV 검사는 미래 세계의 자리라 늘 통과합니다.
    const fromAxis = Math.hypot(p.x, p.z);
    assert.ok(fromAxis < HALL.wallRadius - 0.3 && fromAxis > 4.6, `t=${t} 축에서 ${fromAxis}m`);
    nearestSpawn = Math.min(nearestSpawn, Math.hypot(p.x - HALL.spawn.x, p.z - HALL.spawn.z));
    previous = pose;
  }
  // 시작 지점에 선 캐릭터의 옆을 1m 넘게 비켜 지나감
  assert.ok(nearestSpawn > 1, `캐릭터와 ${nearestSpawn}m`);
});

test("문지기: 인트로 중 처음 누른 키는 건너뛰기, 누르고 있는 키의 반복은 뗄 때까지 삼킴", () => {
  const gate = new IntroInputGate();
  assert.equal(gate.keyDown("KeyW", false, "intro"), "skip");
  assert.equal(gate.keyDown("KeyW", true, "intro"), "swallow");
  // 건너뛴 뒤(ready)에도 같은 키의 반복은 삼킴 → 캐릭터가 움직이지 않음
  assert.equal(gate.keyDown("KeyW", true, "ready"), "swallow");
  assert.equal(gate.keyUp("KeyW"), "pass");
  assert.equal(gate.keyDown("KeyW", false, "ready"), "pass");
  assert.equal(gate.keyDown("KeyW", true, "ready"), "pass");
  // 불러오는 동안에는 막지 않되, 그때 누르고 있던 키의 반복은 조작으로 넘기지 않음
  assert.equal(gate.keyDown("Space", false, "boot"), "pass");
  assert.equal(gate.keyDown("Space", true, "ready"), "swallow");
  // 다시 누르면 조작
  assert.equal(gate.keyDown("Space", false, "ready"), "pass");
});

test("문지기: 건너뛰기에 쓴 포인터의 pointerup과 바로 뒤의 click은 삼킴", () => {
  const gate = new IntroInputGate();
  assert.equal(gate.pointerDown(1, "boot"), "pass");
  assert.equal(gate.pointerDown(1, "ready"), "pass");
  assert.equal(gate.pointerDown(2, "intro"), "skip");
  assert.equal(gate.pointerUp(1, 100), "pass");
  assert.equal(gate.pointerUp(2, 1000), "swallow");
  assert.equal(gate.click(1010), "swallow");
  assert.equal(gate.click(1020), "pass"); // 한 번만
  gate.pointerDown(3, "intro");
  gate.pointerUp(3, 2000);
  assert.equal(gate.click(2000 + CLICK_ECHO_MS + 1), "pass"); // 늦게 온 click은 다른 누름
  gate.keyDown("KeyC", false, "intro");
  // 포커스가 흔들려도(blur) 누르고 있던 키의 반복은 계속 삼킴
  gate.pointerDown(4, "intro");
  gate.releasePointers();
  assert.equal(gate.pointerUp(4, 3000), "pass");
  assert.equal(gate.keyDown("KeyC", true, "ready"), "swallow");
  gate.reset();
  assert.equal(gate.keyDown("KeyC", true, "ready"), "pass");
});
