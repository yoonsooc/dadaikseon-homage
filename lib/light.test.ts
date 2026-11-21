import assert from "node:assert/strict";
import { test } from "node:test";
import { SKY } from "../config/sky.ts";
import { TOWER } from "../config/tower.ts";
import { OVERLAY_SIZE, SCREEN_SHAPE, glassAt, overlayAlpha, overlayPixels } from "./crtScreen.ts";
import {
  azimuthBins,
  colorAtAngle,
  fogFade,
  glassStrength,
  glowAt,
  glowPixels,
  glowPlateSize,
  poolAt,
  poolPixels,
  rampAverage,
  roundedRectDistance,
  type Rgb, lightChanged } from "./light.ts";
import { lookFromQuery } from "./look.ts";
import { relativeLuminance, skyAt } from "./sky.ts";

const { glassFace, glassPower } = TOWER.light;
const deg = (d: number) => Math.cos((d * Math.PI) / 180);
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

test("유리 반사: 정면에서 약하고 비스듬할수록 강해져 옆에서 설정한 최대 세기에 다가간다", () => {
  const strength = TOWER.look.glass;
  const at = (d: number) => glassStrength(deg(d), strength, glassFace, glassPower);
  assert.ok(close(at(0), strength * glassFace));
  for (let d = 0; d < 90; d += 5) assert.ok(at(d + 5) > at(d), `${d}° → ${d + 5}°`);
  // 비스듬히(45° 이상) 본 화면은 정면의 두 배 넘게 밝게 비칩니다(사진 검증의 기준).
  assert.ok(at(45) > at(0) * 2, `45°: ${at(45)} / 0°: ${at(0)}`);
  assert.ok(close(at(90), strength));
  assert.equal(glassStrength(deg(60), 0, glassFace, glassPower), 0);
});

test("안개 배율: 안개가 시작하기 전은 1, 끝난 뒤는 0, 사이는 선형이다", () => {
  assert.equal(fogFade(10, 30, 150), 1);
  assert.equal(fogFade(90, 30, 150), 0.5);
  assert.equal(fogFade(200, 30, 150), 0);
  // 안개가 없으면(near = far) 줄이지 않습니다.
  assert.equal(fogFade(500, 0, 0), 1);
});

test("색 램프의 평균색과 방위 고리: 빈 칸은 전체 평균으로 메우고 이웃과 섞어도 고른 색은 그대로다", () => {
  assert.deepEqual(rampAverage([255, 0, 0, 255, 0, 0, 255, 255]), [0.5, 0, 0.5]);
  const red: Rgb = [1, 0, 0];
  const blue: Rgb = [0, 0, 1];
  const uniform = azimuthBins([{ angle: 0.1, color: red }, { angle: 3, color: red }], 8);
  for (const bin of uniform) assert.deepEqual(bin, red);
  const bins = azimuthBins([{ angle: 0.05, color: red }, { angle: Math.PI + 0.05, color: blue }], 16);
  // 빨강이 있는 칸은 빨강 쪽, 반대편은 파랑 쪽이고, 둘 다 없는 칸은 둘의 평균입니다.
  assert.ok(bins[0][0] > bins[0][2] && bins[8][2] > bins[8][0]);
  assert.ok(close(bins[4][0], 0.5) && close(bins[4][2], 0.5));
  // 칸의 가운데에서는 그 칸의 색, 고리는 −π와 π에서 이어집니다.
  const ring: Rgb[] = [red, blue, red, blue];
  assert.deepEqual(colorAtAngle(Math.PI / 4, ring), red);
  assert.deepEqual(colorAtAngle(Math.PI / 4 - Math.PI * 2, ring), red);
});

test("화면 둘레 번짐: 화면 위에는 빛을 더하지 않고, 가장자리 바로 밖이 가장 밝고, 판 끝에서 0이 된다", () => {
  const shape = { width: SCREEN_SHAPE.width, height: SCREEN_SHAPE.height, radius: SCREEN_SHAPE.radius, margin: TOWER.light.glowMargin, gap: TOWER.light.glowGap };
  assert.ok(roundedRectDistance(0, 0, shape.width, shape.height, shape.radius) < 0);
  assert.ok(close(roundedRectDistance(shape.width / 2 + 0.05, 0, shape.width, shape.height, shape.radius), 0.05));
  assert.equal(glowAt(0, shape), 0);
  assert.ok(glowAt(shape.gap + 0.001, shape) > 0.9);
  assert.equal(glowAt(shape.margin, shape), 0);
  const [plateWidth, plateHeight] = glowPlateSize(shape);
  assert.ok(close(plateWidth, shape.width + shape.margin * 2) && close(plateHeight, shape.height + shape.margin * 2));
  const { pixels, width, height } = glowPixels(shape);
  const alpha = (column: number, row: number) => pixels[(row * width + column) * 4 + 3];
  assert.equal(alpha(width / 2, Math.floor(height / 2)), 0); // 화면 가운데(줌인한 DOM 화면의 구멍)
  assert.equal(alpha(0, 0), 0); // 판의 귀퉁이
  // 화면 오른쪽 가장자리 바로 바깥
  const edge = Math.round((0.5 + (shape.width / 2 + shape.gap + 0.01) / plateWidth) * width);
  assert.ok(alpha(edge, Math.floor(height / 2)) > 150, `가장자리 ${alpha(edge, Math.floor(height / 2))}`);
  for (let index = 0; index < pixels.length; index += 4) assert.equal(pixels[index], 255);
});

test("바닥 빛 웅덩이: 밑동에서 가장 밝고 reach만큼 가면 0이며, 그 방향의 화면 색을 띤다", () => {
  const shape = { inner: TOWER.tiers[0].radius, ...TOWER.light.pool };
  assert.equal(poolAt(shape.inner - 1, shape), 1);
  assert.ok(poolAt(shape.inner + shape.reach / 2, shape) > 0 && poolAt(shape.inner + shape.reach / 2, shape) < 0.5);
  assert.equal(poolAt(shape.inner + shape.reach, shape), 0);
  // +x 쪽(atan2(x, z) = π/2, 칸 1과 2의 경계)은 빨강, 나머지는 파랑
  const bins: Rgb[] = Array.from({ length: 8 }, (_, index) => (index === 1 || index === 2 ? [1, 0, 0] : [0, 0, 1]));
  const size = 64;
  const pixels = poolPixels(shape, bins, size);
  const outer = shape.inner + shape.reach;
  const at = (x: number, z: number) => {
    const column = Math.floor(((x + outer) / (2 * outer)) * size);
    const row = Math.floor(((z + outer) / (2 * outer)) * size);
    return Array.from(pixels.slice((row * size + column) * 4, (row * size + column) * 4 + 4));
  };
  const east = at(shape.inner + 0.5, 0);
  const south = at(0, shape.inner + 0.5);
  assert.ok(east[0] > east[2] && south[2] > south[0], `${east} / ${south}`);
  assert.deepEqual(at(outer * 0.99, outer * 0.99).slice(0, 3), [0, 0, 0]);
  assert.ok(east[0] <= Math.round(shape.peak * 255));
  for (let index = 3; index < pixels.length; index += 4) assert.equal(pixels[index], 255);
});

test("덮개 그림: 유리 반사는 RGB에만 굽고, 주사선·비네트의 알파는 그대로다", () => {
  const look = { scanlines: TOWER.look.scanlines, vignette: TOWER.look.vignette };
  const plain = overlayPixels({ ...look, glass: 0 });
  const glass = overlayPixels({ ...look, glass: TOWER.look.glass });
  assert.ok(plain && glass);
  let lit = 0;
  for (let index = 0; index < glass.length; index += 4) {
    assert.equal(glass[index + 3], plain[index + 3]);
    assert.equal(plain[index], 0);
    if (glass[index] > 128) lit += 1;
  }
  // 하이라이트는 화면의 일부(띠)만 차지합니다.
  const share = lit / (OVERLAY_SIZE * OVERLAY_SIZE);
  assert.ok(share > 0.05 && share < 0.4, `밝은 화소 ${share}`);
  // 띠는 왼쪽 위(u 작고 v 큼)에 있고 오른쪽 아래에는 거의 없습니다.
  assert.ok(glassAt(0.25, 0.55) > 0.8 && glassAt(0.85, 0.15) < 0.05);
  assert.equal(overlayAlpha(3, 0, look), overlayAlpha(3, 0, { ...look, glass: 1 }));
  // 반사 하나만 켜도 덮개가 생기고, ?look=plain은 반사·번짐까지 끕니다.
  assert.ok(overlayPixels({ scanlines: 0, vignette: 0, glass: 0.3 }));
  const off = lookFromQuery("?look=plain", TOWER.look);
  assert.equal(off.glass, 0);
  assert.equal(off.glow, 0);
  assert.equal(overlayPixels(off), null);
});

test("낮·밤 색 묶음: 번짐과 웅덩이는 밤에 세고 낮에 거의 없으며, 바닥은 낮에 밝고 밤에 어둡다", () => {
  const night = skyAt(SKY.keywords.night).palette;
  const dusk = skyAt(SKY.keywords.dusk).palette;
  const day = skyAt(14).palette;
  assert.ok(night.screenGlow > dusk.screenGlow && dusk.screenGlow > day.screenGlow && day.screenGlow <= 0.15);
  assert.ok(night.floorPool > dusk.floorPool && dusk.floorPool > day.floorPool && day.floorPool <= 0.15);
  assert.ok(relativeLuminance(day.ground) > relativeLuminance(dusk.ground) && relativeLuminance(dusk.ground) > relativeLuminance(night.ground));
  for (const { palette } of SKY.anchors) {
    assert.ok(palette.screenGlow >= 0 && palette.screenGlow <= 1 && palette.floorPool >= 0 && palette.floorPool <= 1);
    assert.match(palette.ground, /^#[0-9a-f]{6}$/);
  }
  // 두 시점 사이는 섞입니다(7시: 새벽과 낮의 가운데).
  const seven = skyAt(7).palette;
  assert.ok(seven.screenGlow < skyAt(6).palette.screenGlow && seven.screenGlow > day.screenGlow);
});

test("빛 다시 구하기: 처음과, 자리·안개가 문턱보다 크게 바뀌었을 때만. 작은 움직임이 쌓여 문턱을 넘으면 다시 구함", () => {
  const base = { x: 0, y: 2.4, z: 42.5, near: 30, far: 120 };
  assert.equal(lightChanged(null, base, 0.001), true);
  assert.equal(lightChanged(base, { ...base }, 0.001), false);
  assert.equal(lightChanged(base, { ...base, x: 0.0004, z: 42.5006 }, 0.001), false);
  assert.equal(lightChanged(base, { ...base, z: 42.502 }, 0.001), true);
  assert.equal(lightChanged(base, { ...base, far: 120.01 }, 0.001), true);
  // 0.0004m씩 세 번: 마지막으로 구한 자리에서 0.0012m라 다시 구함
  let last = base;
  let moved = base;
  let count = 0;
  for (let i = 0; i < 3; i++) {
    moved = { ...moved, z: moved.z + 0.0004 };
    if (lightChanged(last, moved, 0.001)) {
      last = moved;
      count++;
    }
  }
  assert.equal(count, 1);
});
