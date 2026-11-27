import { test } from "node:test";
import assert from "node:assert/strict";
import { SURFACE, SURFACE_FILES } from "../config/surface.ts";
import {
  alignsWithGrid,
  casingNeutralUv,
  casingUv,
  chipAt,
  diamondCell,
  diamondKey,
  surfaceFiles,
  surfaceTier,
  tileFbm,
  uvRepeat,
} from "./surface.ts";

test("기기 등급: 주소 인자가 먼저, 없으면 손가락 기기는 lite", () => {
  assert.equal(surfaceTier("", false), "full");
  assert.equal(surfaceTier("", true), "lite");
  assert.equal(surfaceTier("?surface=full", true), "full");
  assert.equal(surfaceTier("?surface=off", false), "off");
  assert.equal(surfaceTier("?surface=nope", true), "lite");
});

test("휴대폰(lite)은 작은 알베도에 노멀 맵이 없고, off는 아무것도 받지 않음", () => {
  const full = surfaceFiles("full");
  const lite = surfaceFiles("lite");
  assert.ok(full && lite);
  assert.equal(full.fieldAlbedo, SURFACE_FILES.fieldAlbedo);
  assert.equal(lite.fieldAlbedo, SURFACE_FILES.fieldAlbedoLite);
  assert.deepEqual([lite.fieldNormal, lite.terrazzoNormal, lite.plasterNormal, lite.casingNormal], [null, null, null, null]);
  assert.ok(full.fieldNormal && full.terrazzoNormal && full.plasterNormal && full.casingNormal);
  assert.equal(surfaceFiles("off"), null);
});

test("판석의 줄눈(알베도·노멀)은 격자선에 맞고, 거칠기·큰 얼룩은 어긋난 주기", () => {
  const f = SURFACE.field;
  assert.ok(alignsWithGrid(f.albedo.period, f.cell));
  assert.ok(alignsWithGrid(f.normal.period, f.cell));
  assert.ok(!alignsWithGrid(f.rough.period, f.cell));
  // 알베도 주기와 작은 분수(분모 ≤ 6)로 맞지 않아야 두 무늬의 겹침이 짧게 반복되지 않습니다.
  for (const period of [f.rough.period, f.macro.period]) {
    const ratio = period / f.albedo.period;
    for (let q = 1; q <= 6; q++) assert.ok(Math.abs(ratio * q - Math.round(ratio * q)) > 0.05, `${period}m`);
  }
  // 큰 얼룩은 뒤로 물러난 카메라(약 30~60m)의 화면보다 크고, 바닥 원판(560m)에는 여러 번 깔립니다.
  assert.ok(f.macro.period >= 30);
  assert.ok(uvRepeat(560, f.macro.period) > 5);
  assert.equal(uvRepeat(560, f.normal.period), 280); // 이전 격자 텍스처의 반복과 같음
});

test("마름모 칸: 가운데는 가장자리에서 가장 멀고, 캔버스가 반복되어도 같은 마름모는 같은 번호", () => {
  const half = 128;
  const center = diamondCell(128, 128, half);
  assert.ok(Math.abs(center.edge - half / Math.SQRT2) < 1e-9);
  assert.ok(Math.abs(diamondCell(128, 0.001, half).edge) < 0.01); // 꼭짓점 가까이
  const n = 2;
  const size = n * 2 * half;
  const keys = new Set<number>();
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const a = diamondCell(x + 0.5, y + 0.5, half);
      const k = diamondKey(a.p, a.q, n);
      keys.add(k);
      const b = diamondCell(x + 0.5 + size, y + 0.5, half);
      const c = diamondCell(x + 0.5, y + 0.5 + size, half);
      assert.equal(diamondKey(b.p, b.q, n), k);
      assert.equal(diamondKey(c.p, c.q, n), k);
    }
  }
  assert.equal(keys.size, 2 * n * n);
  for (const k of keys) assert.ok(k >= 0 && k < 2 * n * n);
});

test("밟는 상자의 uv1: 윗면은 B 칸, 옆면은 A 칸, 패널은 평평한 C 칸", () => {
  const { width, region } = SURFACE.casing;
  for (let face = 0; face < 6; face++) {
    for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.3]]) {
      const [x, y] = casingUv(face, u, v);
      const px = x * width;
      assert.ok(y > 0 && y < 1);
      if (face === 2) assert.ok(px > region && px < 2 * region);
      else assert.ok(px > 0 && px < region);
    }
  }
  const [nx] = casingNeutralUv();
  assert.ok(nx * width > 2 * region && nx * width < 3 * region);
});

test("테라초 조각과 잡음은 한 장마다 이음매 없이 이어짐", () => {
  const size = 512;
  for (const [x, y] of [[3, 5], [100, 400], [511, 0]]) {
    assert.deepEqual(chipAt(x, y, size, 14, 0.5, 2, 4.5, 13), chipAt(x + size, y - size, size, 14, 0.5, 2, 4.5, 13));
    const a = tileFbm(x / size, y / size, 4, 3, 1);
    assert.ok(Math.abs(a - tileFbm(x / size + 1, y / size + 1, 4, 3, 1)) < 1e-9);
    assert.ok(a >= 0 && a <= 1);
  }
});
