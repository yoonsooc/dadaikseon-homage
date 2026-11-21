import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CRT_DIMENSIONS } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import {
  DOM_CORNER_PX,
  DOM_WIDTH_PX,
  OVERLAY_SIZE,
  SCREEN_SHAPE,
  VIGNETTE_FROM,
  buildScreenMesh,
  bulgeAt,
  overlayAlpha,
  overlayPixels,
  screenOutline,
  vignetteAt,
} from "./crtScreen.ts";
import { lookFromQuery } from "./look.ts";

const CSS = fs.readFileSync(path.join(import.meta.dirname, "../app/globals.css"), "utf8");
const { width: W, height: H, radius: RADIUS } = SCREEN_SHAPE;
const mesh = buildScreenMesh(SCREEN_SHAPE);
const vertices = mesh.positions.length / 3;
const point = (index: number) => mesh.positions.slice(index * 3, index * 3 + 3);

test("화면 모서리는 줌인한 DOM 화면과 같은 비율로 둥글다(globals.css의 .crt-screen border-radius)", () => {
  const rule = CSS.match(/\.crt-screen \{[^}]*border-radius:\s*(\d+)px/);
  assert.ok(rule, ".crt-screen의 border-radius를 찾지 못함");
  assert.equal(Number(rule[1]), DOM_CORNER_PX);
  assert.equal(W, CRT_DIMENSIONS.screenWidth);
  assert.ok(Math.abs(RADIUS / W - DOM_CORNER_PX / DOM_WIDTH_PX) < 1e-12);
});

test("둘레는 화면 사각형 안의 둥근 사각형이고, 모서리의 점은 호 위에 있다", () => {
  const outline = screenOutline(SCREEN_SHAPE);
  assert.equal(outline.length, 4 * (SCREEN_SHAPE.cornerSegments + SCREEN_SHAPE.sideSegments));
  for (const [x, y] of outline) {
    assert.ok(Math.abs(x) <= W / 2 + 1e-9 && Math.abs(y) <= H / 2 + 1e-9);
    const cx = W / 2 - RADIUS, cy = H / 2 - RADIUS;
    if (Math.abs(x) > cx + 1e-9 && Math.abs(y) > cy + 1e-9) {
      assert.ok(Math.abs(Math.hypot(Math.abs(x) - cx, Math.abs(y) - cy) - RADIUS) < 1e-9, "모서리 점이 호 위에 있지 않음");
    }
  }
  // 네 변에 닿는 점이 있어 UV가 0~1을 다 씁니다.
  assert.ok(outline.some(([x]) => Math.abs(x - W / 2) < 1e-9) && outline.some(([, y]) => Math.abs(y + H / 2) < 1e-9));
});

test("UV는 위치에서 구해 0~1이 화면 사각형 전체다(줌인한 DOM 화면의 그림과 맞음)", () => {
  let [uMin, uMax, vMin, vMax] = [1, 0, 1, 0];
  for (let index = 0; index < vertices; index++) {
    const [x, y] = point(index);
    const [u, v] = mesh.uvs.slice(index * 2, index * 2 + 2);
    assert.ok(Math.abs(u - (x / W + 0.5)) < 1e-12 && Math.abs(v - (y / H + 0.5)) < 1e-12);
    [uMin, uMax, vMin, vMax] = [Math.min(uMin, u), Math.max(uMax, u), Math.min(vMin, v), Math.max(vMax, v)];
  }
  assert.ok(Math.abs(uMin) < 1e-9 && Math.abs(uMax - 1) < 1e-9 && Math.abs(vMin) < 1e-9 && Math.abs(vMax - 1) < 1e-9);
});

test("가운데가 bulge만큼 볼록하고 가장자리는 평면 그대로이며, 베젤을 뚫고 나오지 않는다", () => {
  assert.deepEqual(point(0), [0, 0, SCREEN_SHAPE.bulge]);
  let zMax = 0;
  for (let index = 0; index < vertices; index++) {
    const [, , z] = point(index);
    assert.ok(z >= 0 && z <= SCREEN_SHAPE.bulge + 1e-12);
    zMax = Math.max(zMax, z);
  }
  assert.equal(zMax, SCREEN_SHAPE.bulge);
  // 바깥 둘레의 점은 거의 평면(모서리 호 안쪽으로 들어온 만큼만 조금 뜸)
  const outer = vertices - screenOutline(SCREEN_SHAPE).length;
  for (let index = outer; index < vertices; index++) assert.ok(point(index)[2] < SCREEN_SHAPE.bulge * 0.08);
  assert.equal(bulgeAt(W / 2, 0, SCREEN_SHAPE), 0);
  assert.equal(bulgeAt(0, -H / 2, SCREEN_SHAPE), 0);
  // 큰 TV(3×3)는 이 면을 키워 쓰므로 볼록함도 커지지만, 베젤(키운 뒤 깊이도 같은 배율)보다 한참 얕습니다.
  assert.ok(SCREEN_SHAPE.bulge < CRT_DIMENSIONS.bezelDepth / 5);
});

test("삼각형은 모두 정면(+Z)을 보고, 합친 넓이가 둥근 사각형의 넓이와 같다", () => {
  let area = 0;
  for (let index = 0; index < mesh.indices.length; index += 3) {
    const [a, b, c] = [point(mesh.indices[index]), point(mesh.indices[index + 1]), point(mesh.indices[index + 2])];
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    assert.ok(cross > 0, `삼각형 ${index / 3}이 뒤집힘`);
    area += cross / 2;
  }
  const count = screenOutline(SCREEN_SHAPE).length;
  assert.equal(mesh.indices.length / 3, count * (2 * SCREEN_SHAPE.rings - 1));
  const rounded = W * H - (4 - Math.PI) * RADIUS * RADIUS;
  assert.ok(Math.abs(area - rounded) / rounded < 0.001, `넓이 ${area} / ${rounded}`);
});

test("덮개: 주사선은 2px마다 한 줄이라 밉맵 한 단계 아래에서 고른 값이 된다(무아레가 생기지 않음)", () => {
  const look = { scanlines: 0.2, vignette: 0 };
  const x = OVERLAY_SIZE / 2;
  assert.ok(Math.abs(overlayAlpha(x, 0, look) - 0.2) < 1e-12);
  assert.equal(overlayAlpha(x, 1, look), 0);
  const pixels = overlayPixels(look);
  assert.ok(pixels);
  const alpha = (px: number, py: number) => pixels[(py * OVERLAY_SIZE + px) * 4 + 3];
  const level1 = new Set<number>();
  for (let y = 0; y < OVERLAY_SIZE; y += 2) level1.add((alpha(x, y) + alpha(x, y + 1) + alpha(x + 1, y) + alpha(x + 1, y + 1)) / 4);
  assert.equal(level1.size, 1);
  for (let index = 0; index < pixels.length; index += 4) assert.equal(pixels[index] + pixels[index + 1] + pixels[index + 2], 0);
});

test("덮개: 비네트는 가운데에서 0, 귀퉁이로 갈수록 vignette에 다가간다", () => {
  const look = { scanlines: 0, vignette: 0.35 };
  const mid = OVERLAY_SIZE / 2;
  assert.equal(overlayAlpha(mid, mid + 1, look), 0);
  assert.ok(overlayAlpha(0, 1, look) > 0.33 && overlayAlpha(0, 1, look) <= 0.35);
  assert.ok(overlayAlpha(0, mid + 1, look) > 0 && overlayAlpha(0, mid + 1, look) < overlayAlpha(0, 1, look));
  assert.equal(vignetteAt(VIGNETTE_FROM, 1), 0);
  assert.equal(vignetteAt(1, 0.35), 0.35);
});

test("덮개: 설정값과 ?look=plain", () => {
  assert.ok(TOWER.look.scanlines > 0 && TOWER.look.scanlines <= 1 && TOWER.look.vignette >= 0 && TOWER.look.vignette <= 1);
  assert.ok(overlayPixels(TOWER.look));
  assert.equal(overlayPixels(lookFromQuery("?look=plain", TOWER.look)), null);
});

test("DOM 화면의 비네트(globals.css)는 덮개와 같은 곡선이다", () => {
  const rule = CSS.match(/\.crt-screen::after \{[^}]*radial-gradient\(([^;]*)\);/);
  assert.ok(rule, ".crt-screen::after의 radial-gradient를 찾지 못함");
  const stops = [...rule[1].matchAll(/var\(--crt-vignette, 0\) \* ([\d.]+)\)\) ([\d.]+)%/g)].map((m) => [Number(m[1]), Number(m[2]) / 100]);
  assert.ok(stops.length >= 3);
  assert.ok(rule[1].includes(`transparent ${VIGNETTE_FROM * 100}%`));
  for (const [factor, at] of stops) assert.ok(Math.abs(factor - vignetteAt(at, 1)) < 0.001, `${at}: ${factor}`);
});
