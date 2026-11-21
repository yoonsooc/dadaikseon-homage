import assert from "node:assert/strict";
import { test } from "node:test";
import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { TOWER } from "../config/tower.ts";
import {
  PLAIN_VERSION,
  STATIC_TILE,
  applyTone,
  dominantHue,
  hashId,
  lookFromQuery,
  pickVersion,
  rgbToHsv,
  tileId,
  tvLook,
  versionCounts,
  versionOf,
} from "./look.ts";
import { assignScreens, buildTower } from "./tower.ts";

const CHASSIS = { width: CHASSIS_SIZE[0], height: CHASSIS_SIZE[1], depth: CHASSIS_SIZE[2] };
const SCREEN = { width: CRT_DIMENSIONS.screenWidth, height: CRT_DIMENSIONS.screenHeight, centerY: SCREEN_CENTER[1] };
const { tvs } = buildTower(TOWER, CHASSIS, SCREEN);
const LOOK = TOWER.look;
const GRADIENTS = ["beam", "blobs", "cells", "conic", "fluids", "halo", "horizon", "pillars", "plasma", "rays"];
const share = <T>(items: readonly T[], test: (item: T) => boolean) => items.filter(test).length / items.length;

test("TV의 모습은 id에서 정해진다: 같은 id는 언제나 같고, 설정 하나를 꺼도 나머지 값은 그대로다", () => {
  for (const tv of tvs.slice(0, 50)) assert.deepEqual(tvLook(tv.id, LOOK), tvLook(tv.id, LOOK));
  assert.notDeepEqual(tvLook("tw-0-0-00", LOOK), tvLook("tw-0-0-01", LOOK));
  assert.equal(hashId("tw-3-1-07"), hashId("tw-3-1-07"));
  assert.notEqual(hashId("tw-3-1-07"), hashId("tw-3-1-08"));

  for (const tv of tvs.slice(0, 50)) {
    const full = tvLook(tv.id, LOOK);
    const noFlip = tvLook(tv.id, { ...LOOK, flip: false });
    assert.deepEqual([noFlip.flipX, noFlip.flipY], [false, false]);
    assert.deepEqual([noFlip.pick, noFlip.tint], [full.pick, full.tint]);
    const noTint = tvLook(tv.id, { ...LOOK, tint: 0, dim: 0 });
    assert.deepEqual(noTint.tint, [1, 1, 1]);
    assert.deepEqual([noTint.pick, noTint.flipX, noTint.flipY], [full.pick, full.flipX, full.flipY]);
  }
});

test("반전·색 판·색조가 타워 전체에 고르게 섞이고, 색은 설정한 폭 안에 있다", () => {
  const looks = tvs.map((tv) => tvLook(tv.id, LOOK));
  // 좌우·상하 반전의 네 조합이 각각 4분의 1쯤
  for (const [x, y] of [[false, false], [true, false], [false, true], [true, true]]) {
    const part = share(looks, (look) => look.flipX === x && look.flipY === y);
    assert.ok(Math.abs(part - 0.25) < 0.04, `반전 ${x}/${y}: ${part}`);
  }
  // 색 판 셋이 각각 3분의 1쯤
  for (let version = 0; version < 3; version++) {
    const part = share(looks, (look) => pickVersion(look.pick, 3) === version);
    assert.ok(Math.abs(part - 1 / 3) < 0.04, `${version}번 판: ${part}`);
  }
  // 색조는 여섯 방향에 고르게, 밝기는 위아래 절반에 고르게
  for (let sector = 0; sector < 6; sector++) {
    const part = share(looks, (look) => Math.floor(rgbToHsv(...look.tint)[0] * 6) % 6 === sector);
    assert.ok(Math.abs(part - 1 / 6) < 0.04, `색조 ${sector}: ${part}`);
  }
  const level = (look: (typeof looks)[number]) => Math.max(...look.tint);
  assert.ok(Math.abs(share(looks, (look) => level(look) < 1 - LOOK.dim / 2) - 0.5) < 0.05);
  for (const look of looks) {
    assert.ok(level(look) <= 1 && level(look) >= 1 - LOOK.dim - 1e-9);
    assert.ok(Math.min(...look.tint) >= (1 - LOOK.tint) * (1 - LOOK.dim) - 1e-9);
  }
  // 한 줄에서 이웃한 두 TV가 반전과 판까지 같은 경우는 드뭅니다(12가지 중 하나꼴).
  const key = (index: number) => `${looks[index].flipX}${looks[index].flipY}${pickVersion(looks[index].pick, 3)}`;
  const twins = tvs.filter((tv, index) => index > 0 && tvs[index - 1].row === tv.row && tvs[index - 1].tier === tv.tier && key(index) === key(index - 1));
  assert.ok(twins.length / tvs.length < 0.13, `이웃이 같은 모습: ${twins.length}`);
});

test("gradient 종류 하나(약 72대) 안에서도 판이 한쪽으로 몰리지 않는다", () => {
  const ids = tvs.map((tv) => tv.id);
  const { initial } = assignScreens(ids, GRADIENTS, ["v"], TOWER);
  const counts = versionCounts(GRADIENTS.length, LOOK.palettes, LOOK.maxTiles);
  GRADIENTS.forEach((gradientId, index) => {
    const users = ids.filter((id) => {
      const screen = initial[id];
      return screen.kind === "gradient" && screen.gradientId === gradientId;
    });
    for (let version = 0; version < counts[index]; version++) {
      const count = users.filter((id) => pickVersion(tvLook(id, LOOK).pick, counts[index]) === version).length;
      const expected = users.length / counts[index];
      assert.ok(count > expected * 0.5 && count < expected * 1.6, `${gradientId} ${version}번 판: ${count}/${users.length}`);
    }
  });
});

test("판 수는 상한(그림 30장) 안에서 앞 종류부터 채운다", () => {
  assert.deepEqual(versionCounts(10, 0, 30), Array(10).fill(1));
  assert.deepEqual(versionCounts(10, 1, 30), Array(10).fill(2));
  // 10종 × 3판 + 지지직 1장 = 31장이라 마지막 종류는 2판입니다.
  const capped = versionCounts(10, 2, 30);
  assert.deepEqual(capped, [...Array(9).fill(3), 2]);
  assert.equal(capped.reduce((sum, count) => sum + count, 0) + 1, 30);
  assert.deepEqual(versionCounts(10, 2, 100), Array(10).fill(3));
  // 종류가 상한보다 많아도 원본 한 판은 남습니다. 3 이상을 달라고 해도 색 판은 둘까지입니다.
  assert.deepEqual(versionCounts(40, 2, 30), Array(40).fill(1));
  assert.deepEqual(versionCounts(2, 9, 30), [3, 3]);

  assert.equal(tileId("blobs", 0), "blobs");
  assert.equal(tileId("blobs", 2), "blobs~2");
  assert.notEqual(STATIC_TILE, tileId("static", 0));
  assert.equal(pickVersion(0, 3), 0);
  assert.equal(pickVersion(0.999, 3), 2);
  assert.equal(pickVersion(0.999, 1), 0);
});

test("색 변환: 원본 판은 그대로, 색 판은 색상을 돌리고 밝게 올린다", () => {
  assert.deepEqual(applyTone([0.2, 0.5, 0.9], PLAIN_VERSION.tone), [0.2, 0.5, 0.9]);
  // 색상만 3분의 1바퀴: 빨강 → 초록
  const green = applyTone([1, 0, 0], { hue: 1 / 3, gamma: 1, lift: 0 });
  assert.ok(Math.abs(green[0]) < 1e-9 && Math.abs(green[1] - 1) < 1e-9 && Math.abs(green[2]) < 1e-9, String(green));
  // 밝기 곡선은 검정과 흰색을 두고 중간을 올리고, lift는 검정까지 올립니다.
  const curved = applyTone([0, 0.5, 1], { hue: 0, gamma: 1.7, lift: 0 });
  assert.equal(curved[0], 0);
  assert.ok(curved[1] > 0.5 && curved[1] < 1);
  assert.equal(curved[2], 1);
  assert.ok(Math.abs(applyTone([0, 0, 0], { hue: 0, gamma: 1, lift: 0.2 })[0] - 0.2) < 1e-9);
});

test("판마다 색·확대·박자가 다르고, 따뜻한 판은 주된 색을 주황~노랑으로 옮긴다", () => {
  // 어두운 남색에서 하늘색으로 가는 램프(RGBA 256칸)
  const ramp = Array.from({ length: 256 }, (_, index) => [index * 0.2, index * 0.5, index, 255]).flat();
  const baseHue = dominantHue(ramp);
  assert.ok(baseHue > 200 && baseHue < 230, `원본의 주된 색상 ${baseHue}`);

  assert.equal(versionOf("cells", 2, 0, baseHue, LOOK), PLAIN_VERSION);
  const warm = versionOf("cells", 2, 1, baseHue, LOOK);
  const bright = versionOf("cells", 2, 2, baseHue, LOOK);
  const toned = (tone: typeof warm.tone) =>
    Array.from({ length: 256 }, (_, index) => [
      ...applyTone([ramp[index * 4] / 255, ramp[index * 4 + 1] / 255, ramp[index * 4 + 2] / 255], tone).map((value) => value * 255),
      255,
    ]).flat();
  const warmHue = dominantHue(toned(warm.tone));
  assert.ok(warmHue < 70 || warmHue > 350, `따뜻한 판의 주된 색상 ${warmHue}`);
  const mean = (bytes: number[]) => bytes.reduce((sum, value, index) => (index % 4 === 3 ? sum : sum + value), 0) / (bytes.length * 0.75);
  assert.ok(mean(toned(bright.tone)) > mean(ramp) + 25, "밝은 판은 평균 밝기가 뚜렷이 높다");
  assert.ok(mean(toned(warm.tone)) > mean(ramp), "따뜻한 판도 조금 밝다");

  assert.ok(warm.zoom > 1 && warm.zoom < bright.zoom);
  assert.equal(bright.zoom, LOOK.zoom);
  assert.notEqual(warm.rate, bright.rate);
  assert.notEqual(warm.timeOffset, bright.timeOffset);
  for (const version of [warm, bright]) {
    assert.ok(version.anchorX >= 0 && version.anchorX < 1 && version.anchorY >= 0 && version.anchorY < 1);
    assert.ok(version.timeOffset > 0);
  }
  // 같은 종류·같은 판은 언제나 같은 값
  assert.deepEqual(versionOf("cells", 2, 2, baseHue, LOOK), bright);
  // 원본이 이미 따뜻한 색이면 조금만 돌아가는 대신 더 돌려, 원본과 구별됩니다.
  const alreadyWarm = versionOf("blobs", 0, 1, 20, LOOK);
  assert.ok(alreadyWarm.tone.hue * 360 >= 30, `이미 따뜻한 종류의 회전 ${alreadyWarm.tone.hue * 360}`);
  // 확대와 밝기를 끄면 색상만 남습니다.
  const flat = versionOf("cells", 2, 2, baseHue, { lift: 0, zoom: 1 });
  assert.deepEqual([flat.zoom, flat.tone.gamma, flat.tone.lift], [1, 1, 0]);
});

test("주소의 쿼리로 설정을 덮어쓴다: look=plain은 변형을 모두 끄고 palettes는 색 판 수만 바꾼다", () => {
  assert.deepEqual(lookFromQuery("", LOOK), LOOK);
  assert.deepEqual(lookFromQuery("?debug&renderer=webgl", LOOK), LOOK);
  const plain = lookFromQuery("?look=plain", LOOK);
  assert.deepEqual(plain, { ...LOOK, palettes: 0, zoom: 1, tint: 0, dim: 0, flip: false, scanlines: 0, vignette: 0, glass: 0, glow: 0 });
  assert.deepEqual(tvLook("tw-0-0-00", plain).tint, [1, 1, 1]);
  assert.equal(lookFromQuery("?palettes=1", LOOK).palettes, 1);
  assert.equal(lookFromQuery("?look=plain&palettes=2", LOOK).palettes, 2);
  // 범위를 벗어난 값은 무시합니다.
  assert.equal(lookFromQuery("?palettes=7", LOOK).palettes, LOOK.palettes);
  assert.equal(lookFromQuery("?palettes=x", LOOK).palettes, LOOK.palettes);
});
