import { test } from "node:test";
import assert from "node:assert/strict";
import { TOWER } from "../config/tower.ts";
import { antennaPoint, antennaYaw, beaconLevel, leverAngle, panelFit, panelHitBox, panelPick, signalLevel } from "./panels.ts";

const P = TOWER.panels;
const ids = Array.from({ length: 900 }, (_, i) => `tw-${i}`);

test("2026 화면 고르기: 같은 id는 같은 값, 곡면·은색이 정한 몫 근처, 곡면은 벽의 보통 TV만", () => {
  const picks = ids.map((id) => panelPick({ id, size: 1, pushed: 0 }, P));
  assert.deepEqual(picks, ids.map((id) => panelPick({ id, size: 1, pushed: 0 }, P)));
  const curved = picks.filter((p) => p.body === "curved").length / ids.length;
  const silver = picks.filter((p) => p.silver).length / ids.length;
  assert.ok(Math.abs(curved - P.curvedShare) < 0.05, `곡면 ${curved}`);
  assert.ok(Math.abs(silver - P.silverShare) < 0.05, `은색 ${silver}`);
  assert.ok(picks.some((p) => p.body === "flat"));
  for (const id of ids.slice(0, 200)) {
    assert.equal(panelPick({ id, size: 2, pushed: 0 }, P).body, "flat", "큰 TV는 평면");
    assert.equal(panelPick({ id, size: 1, pushed: 0.62 }, P).body, "block", "디딤돌은 밟는 상자");
    assert.equal(panelPick({ id, size: 2, pushed: 0.45 }, P).body, "block", "내민 큰 TV도 상자");
  }
});

test("패널 맞추기: 베젤 안쪽이 그림 자리(0.96 × 0.72)와 같고 베젤은 얇게 남음(1.2cm 이하)", () => {
  const picture = { width: 0.96, height: 0.72, center: [0, 0.03, 0.395] as const };
  for (const model of [P.flat, P.curved]) {
    const fit = panelFit(model, P.bezel, picture);
    assert.ok(Math.abs((model.width - 2 * P.bezel) * fit.scale[0] - picture.width) < 1e-9);
    assert.ok(Math.abs((model.height - 2 * P.bezel) * fit.scale[1] - picture.height) < 1e-9);
    assert.ok(P.bezel * fit.scale[0] <= 0.012 && P.bezel * fit.scale[1] <= 0.012, `베젤 ${P.bezel * fit.scale[0]} × ${P.bezel * fit.scale[1]}`);
    // 바깥 치수가 칸(1.10 × 0.92)보다 작아 이웃과 겹치지 않음
    assert.ok(model.width * fit.scale[0] < 1.1 && model.height * fit.scale[1] < 0.92);
    assert.equal(fit.translate[1], -model.height / 2);
  }
});

test("안테나: 차단기가 마지막 디딤돌의 방위를 봄, 배율 0.8이면 8m", () => {
  assert.equal(antennaYaw([]), 0);
  assert.equal(antennaYaw([{ steps: [{ yaw: 0.1 }, { yaw: 0.7 }] }]), 0.7);
  const yaw = 1.1;
  const [x, y, z] = antennaPoint([0, 0, 1], yaw, 30, 0.8);
  assert.ok(Math.abs(x - Math.sin(yaw) * 0.8) < 1e-9 && Math.abs(z - Math.cos(yaw) * 0.8) < 1e-9 && Math.abs(y - 30) < 1e-9);
  assert.ok(Math.abs(10 * TOWER.antenna.scale - TOWER.antenna.height) < 1e-9, "원본 10m × 배율 = height");
  assert.ok(TOWER.antenna.beaconY * TOWER.antenna.scale < TOWER.antenna.height);
});

test("레버·신호등: 누르는 만큼 레버가 내려가고 신호가 흐려지며, 끊으면 다 내려가고 꺼짐", () => {
  const drop = TOWER.antenna.leverDrop;
  assert.equal(leverAngle(0, false, drop), 0);
  assert.ok(Math.abs(leverAngle(0.5, false, drop) - drop / 2) < 1e-9);
  assert.equal(leverAngle(0.2, true, drop), drop);
  assert.equal(signalLevel(0, false), 1);
  assert.ok(signalLevel(0.9, false) < signalLevel(0.1, false));
  assert.equal(signalLevel(0, true), 0);
});

test("비컨: 3Hz 이하로 천천히 오르내리고, 동작 줄이기면 켜진 채", () => {
  const b = TOWER.antenna.beacon;
  assert.ok(b.hz <= 3);
  assert.equal(beaconLevel(0.37, true, b), b.intensity);
  const samples = Array.from({ length: 200 }, (_, i) => beaconLevel(i * 0.05, false, b));
  assert.ok(Math.min(...samples) >= b.intensity * b.low - 1e-9 && Math.max(...samples) <= b.intensity + 1e-9);
  assert.ok(Math.min(...samples) > 0, "꺼지지 않음(항상 보이는 꼭대기 불)");
});

test("포인터 판정 상자(Phase 16a): 그림 자리가 뚫린 테두리 몸이어도 화면 한가운데를 덮고, 몸의 경계도 덮는다", () => {
  const picture = { width: 0.96, height: 0.72, center: [0, 0.03, 0.27] as const };
  // 그림 자리만 뚫린 5mm 테두리(경계 상자는 그림보다 조금 크고 앞면은 유리보다 2mm 앞)와, 그림보다 좁은 몸(휜 패널처럼)
  const frame = { min: [-0.485, -0.335, 0.24] as const, max: [0.485, 0.395, 0.272] as const };
  const narrow = { min: [-0.3, -0.2, 0.25] as const, max: [0.3, 0.2, 0.26] as const };
  for (const bounds of [frame, narrow]) {
    const box = panelHitBox(bounds, picture, 0.05);
    // 그림의 가운데와 두 모서리가 상자 안
    for (const [x, y] of [[0, 0.03], [-0.48, -0.33], [0.48, 0.39]]) {
      assert.ok(x >= box.min[0] - 1e-9 && x <= box.max[0] + 1e-9 && y >= box.min[1] - 1e-9 && y <= box.max[1] + 1e-9, `${x},${y}`);
    }
    for (let k = 0; k < 3; k++) assert.ok(box.min[k] <= bounds.min[k] + 1e-9 && box.max[k] >= bounds.max[k] - 1e-9);
    // 앞면은 그림·몸 가운데 앞의 것, 두께는 적어도 minDepth
    assert.equal(box.max[2], Math.max(bounds.max[2], picture.center[2]));
    assert.ok(box.max[2] - box.min[2] >= 0.05 - 1e-9);
  }
});
