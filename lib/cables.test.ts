import { test } from "node:test";
import assert from "node:assert/strict";
import { CABLES, WORLD } from "../config/world.ts";
import { cableGlow, cableLayout } from "./cables.ts";

const TVS = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => {
  const a = 0.45 + Math.floor(k / 3) * ((2 * Math.PI) / 3) + ((k % 3) - 1) * 0.12;
  return { x: Math.sin(a) * 20, z: Math.cos(a) * 20 };
});
const CLUSTERS = [0.45, 0.45 + (2 * Math.PI) / 3, 0.45 - (2 * Math.PI) / 3];
const PLINTH = 8;

test("케이블은 필드 TV마다 하나와 지평선에서 오는 것들이고, 모두 받침 둘레에서 끝나며 같은 배치를 냅니다", () => {
  const cables = cableLayout(TVS, CLUSTERS, PLINTH);
  assert.equal(cables.length, TVS.length + CABLES.far.count);
  assert.deepEqual(cableLayout(TVS, CLUSTERS, PLINTH), cables);
  const end = PLINTH - CABLES.tuck;
  cables.forEach((cable, i) => {
    const last = cable.points.at(-1)!;
    assert.ok(Math.abs(Math.hypot(...last) - end) < CABLES.bundleGap * 3 + 0.01, `${i}번 끝이 받침 둘레가 아님`);
    const first = cable.points[0];
    if (i < TVS.length) assert.deepEqual(first, [TVS[i].x, TVS[i].z]);
    else assert.ok(Math.hypot(...first) > WORLD.radius * 2, "긴 케이블이 걷는 영역 안에서 시작");
    assert.ok(cable.radius >= CABLES.radius[0] && cable.radius <= CABLES.radius[1]);
    // 받침 안쪽으로 파고들지 않음(끝 점 말고는 받침 둘레 밖)
    cable.points.slice(0, -1).forEach((p) => assert.ok(Math.hypot(...p) > end, `${i}번이 받침을 가로지름`));
  });
});

test("긴 케이블은 필드 TV 묶음의 방위를 피해 걷는 영역 끝을 지나고, 다발마다 나란히 들어갑니다", () => {
  const cables = cableLayout(TVS, CLUSTERS, PLINTH).slice(TVS.length);
  for (const cable of cables) {
    // 걷는 영역 끝(44m)을 지나는 점의 방위
    const p = cable.points.find((q) => Math.hypot(...q) < WORLD.radius) ?? cable.points[1];
    const a = Math.atan2(p[0], p[1]);
    for (const c of CLUSTERS) assert.ok(Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c))) > CABLES.far.clear * 0.5);
  }
  // 받침에 닿는 끝끼리는 bundleGap보다 가깝지 않음
  const ends = cables.map((c) => c.points.at(-1)!);
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) assert.ok(Math.hypot(ends[i][0] - ends[j][0], ends[i][1] - ends[j][1]) > CABLES.bundleGap - 1e-6);
});

test("케이블 빛: 탈출 전 1, 안테나를 끊으면 깜빡이며 꺼지고 off초 뒤 0", () => {
  assert.equal(cableGlow(0), 1);
  assert.equal(cableGlow(CABLES.glow.off), 0);
  assert.equal(cableGlow(100), 0);
  const early = Array.from({ length: 40 }, (_, k) => cableGlow((k / 40) * CABLES.glow.off));
  assert.ok(early.some((v) => v < 0.3) && early.some((v) => v > 0.6), "깜빡이지 않음");
  early.forEach((v) => assert.ok(v >= 0 && v <= 1));
});
