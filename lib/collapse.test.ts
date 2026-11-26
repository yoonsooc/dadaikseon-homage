import { test } from "node:test";
import assert from "node:assert/strict";
import { HALL } from "../config/hall.ts";
import { COLLAPSE } from "../config/transition.ts";
import { azimuthGap, ballisticPose, chunkLayout, crackAmount, hallDim, releaseTimes, restPose, rewindPose, sinkAmount } from "./collapse.ts";

const BREAK = 0.33;

test("조각 수: 데스크톱 150~300개(시나리오 6절), 휴대폰은 더 적음. 벽은 홀 벽 높이·둘레를 덮음", () => {
  const desktop = chunkLayout("desktop");
  const phone = chunkLayout("phone");
  assert.ok(desktop.length >= 150 && desktop.length <= 300, `데스크톱 ${desktop.length}`);
  assert.ok(phone.length < desktop.length * 0.6, `휴대폰 ${phone.length}`);
  const walls = desktop.filter((c) => c.kind === "wall");
  assert.equal(walls.length, COLLAPSE.desktop.columns * COLLAPSE.desktop.rows);
  // 줄마다 단 높이의 합이 천장 높이
  for (let c = 0; c < COLLAPSE.desktop.columns; c++) {
    const column = walls.slice(c * COLLAPSE.desktop.rows, (c + 1) * COLLAPSE.desktop.rows);
    const height = column.reduce((sum, chunk) => sum + chunk.size[1], 0);
    assert.ok(Math.abs(height - HALL.ceiling) < 1e-9);
    assert.ok(column.every((chunk) => chunk.size[1] >= 0.8));
  }
  // 둘레: 줄 폭의 합이 벽 바깥 둘레 이상(틈 없음)
  const perimeter = 2 * Math.PI * (HALL.wallRadius + HALL.wallThickness);
  assert.ok(walls[0].size[0] * COLLAPSE.desktop.columns >= perimeter);
  // 천장 조각은 천창 구멍 밖, 벽 안쪽까지
  for (const chunk of desktop.filter((c) => c.kind === "ceiling")) {
    const r = Math.hypot(chunk.center[0], chunk.center[2]);
    assert.ok(r > HALL.skylight / 2 && r < HALL.wallRadius + 1);
  }
  assert.equal(desktop.filter((c) => c.kind === "glass").length, 4);
});

test("무너지는 차례: 천창 → 천장(안쪽부터) → 벽(카메라 쪽, 위쪽부터)", () => {
  const chunks = chunkLayout("desktop");
  const camera = 0;
  const times = releaseTimes(chunks, BREAK, camera);
  const of = (kind: string) => times.filter((_, i) => chunks[i].kind === kind);
  assert.ok(Math.max(...of("glass")) < Math.min(...of("ceiling")));
  // 천장: 안쪽 고리의 평균이 바깥 고리보다 빠름
  const ceiling = chunks.map((c, i) => ({ c, t: times[i] })).filter((e) => e.c.kind === "ceiling");
  const ringMean = (lo: number, hi: number) => {
    const list = ceiling.filter((e) => Math.hypot(e.c.center[0], e.c.center[2]) >= lo && Math.hypot(e.c.center[0], e.c.center[2]) < hi);
    return list.reduce((s, e) => s + e.t, 0) / list.length;
  };
  assert.ok(ringMean(0, 7.5) < ringMean(13.5, 17));
  // 벽: 카메라 쪽이 반대쪽보다 먼저, 같은 줄에서는 위가 먼저
  const wall = chunks.map((c, i) => ({ c, t: times[i] })).filter((e) => e.c.kind === "wall");
  const near = wall.filter((e) => azimuthGap(e.c.yaw, camera) < 0.3);
  const far = wall.filter((e) => azimuthGap(e.c.yaw, camera) > Math.PI - 0.3);
  assert.ok(Math.max(...near.map((e) => e.t)) < Math.min(...far.map((e) => e.t)));
  const column = wall.filter((e) => e.c.yaw === wall[0].c.yaw).sort((a, b) => a.c.center[1] - b.c.center[1]);
  assert.ok(column[column.length - 1].t < column[0].t + 1e-9 + COLLAPSE.jitter, "위가 먼저");
  // 모두 카메라가 돌아가기 전(가라앉기 시작 전)에 떨어짐, 카메라 쪽 벽은 카메라가 지나가기(A 0.53~0.65) 한참 전
  assert.ok(Math.max(...times) < COLLAPSE.sink[0] - 0.1, `마지막 ${Math.max(...times)}`);
  assert.ok(Math.max(...near.map((e) => e.t)) < 0.5);
});

test("탄도: 떨어져 바닥에 멈추고, 벽 조각은 바깥으로 나감. 금·가라앉음·어두움은 0~1", () => {
  const chunks = chunkLayout("desktop");
  for (const chunk of chunks) {
    const rest = restPose(chunk);
    const floor = Math.min(...chunk.size) / 2;
    assert.ok(rest.center[1] >= floor && rest.center[1] < floor + 0.1, `${chunk.kind} 바닥 ${rest.center[1]}`);
    assert.deepEqual(ballisticPose(chunk, 0).center, chunk.center);
    if (chunk.kind === "wall") {
      assert.ok(Math.hypot(rest.center[0], rest.center[2]) > HALL.wallRadius, "벽 조각은 바깥에 쌓임");
    }
  }
  assert.equal(crackAmount(0.5, 0.4), 0);
  assert.equal(crackAmount(0.5, 0.5), 1);
  assert.equal(sinkAmount(0.5), 0);
  assert.equal(sinkAmount(1), 1);
  assert.equal(hallDim(0), 1);
  assert.ok(hallDim(0.16) < 0.5);
  assert.equal(hallDim(0.5), 1);
});

test("되감기: 조각은 A만의 함수로 쌓인 자리에서 원래 자리로 돌아옴(떨어진 A에서 정확히 제자리)", () => {
  const chunks = chunkLayout("phone");
  const times = releaseTimes(chunks, BREAK, 1.2);
  chunks.forEach((chunk, i) => {
    const home = rewindPose(chunk, times[i], times[i]);
    assert.deepEqual(home.center, chunk.center);
    assert.equal(home.visible, true);
    const gone = rewindPose(chunk, times[i], 1);
    assert.equal(gone.visible, false);
    // 같은 A면 같은 자리(경로와 상관없음)
    assert.deepEqual(rewindPose(chunk, times[i], times[i] + 0.05), rewindPose(chunk, times[i], times[i] + 0.05));
  });
});
