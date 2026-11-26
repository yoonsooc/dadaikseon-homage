import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CRT_SPECS, CRT_SIZES, ORIGINAL_TOWER, type CrtSize } from "../config/originalTower.ts";
import { HALL, RAMP } from "../config/hall.ts";
import { CHARACTER } from "../config/world.ts";
import { buildOriginalTower, originalTowerColliders, type TowerUnit } from "./originalTower.ts";

const layout = buildOriginalTower();
const count = (filter: (u: TowerUnit) => boolean) => layout.units.filter(filter).length;

test("원작 탑은 TV 정확히 1,003대(시나리오 4절의 단별 표)", () => {
  assert.equal(layout.units.length, 1003);
  assert.equal(layout.units.length, ORIGINAL_TOWER.total);
  assert.equal(count((u) => u.part === "base"), 346);
  // 단별: 1층 32×3 + 윗면 31, 2층 24×3 + 30, 3층 23×3 + 30, 4층 21×3 + 50, 5층 16×9 + 12, 옥개 4×13, 수직봉 8
  const perTier = [127, 102, 99, 113, 156, 52];
  perTier.forEach((n, tier) => assert.equal(count((u) => u.tier === tier), n, `${ORIGINAL_TOWER.tiers[tier].name}`));
  assert.equal(count((u) => u.part === "pole"), 8);
  assert.equal(346 + perTier.reduce((a, b) => a + b, 0) + 8, 1003);
});

test("인치별 대수: 25인치 193, 20인치 105, 14인치 93, 10인치 552, 6인치 60(1층 한 줄을 25인치 30 + 20인치 2로 셈)", () => {
  const bySize = Object.fromEntries(CRT_SIZES.map((size) => [size, count((u) => u.size === size)]));
  assert.deepEqual(bySize, { 25: 193, 20: 105, 14: 93, 10: 552, 6: 60 });
});

test("기단: 위를 보는 4겹 동심원 87·87·86·86, 바깥 반지름 약 4.2~4.3m", () => {
  const base = layout.units.filter((u) => u.part === "base");
  assert.ok(base.every((u) => u.front[1] === 1), "모두 위를 봄");
  const rings = new Map<number, number>();
  for (const u of base) {
    const r = Math.round(Math.hypot(u.origin[0], u.origin[2]) * 100);
    rings.set(r, (rings.get(r) ?? 0) + 1);
  }
  assert.equal(rings.size, 4);
  assert.ok(layout.base.radius > 4.15 && layout.base.radius < 4.35, `바깥 반지름 ${layout.base.radius}`);
});

test("1층 반지름 약 3.2m(시나리오 약 3.3m), 단이 올라갈수록 가늘어지고 기단 안쪽 고리가 1층 벽 밖에 있음", () => {
  const radii = layout.tiers.map((t) => t.radius);
  assert.ok(radii[0] > 3.0 && radii[0] < 3.4, `1층 ${radii[0]}`);
  for (let i = 1; i < radii.length; i++) assert.ok(radii[i] < radii[i - 1], `${i}층이 아래보다 가늘어야 함`);
  const innerBase = ORIGINAL_TOWER.base.outerRadius - (ORIGINAL_TOWER.base.rings.length - 1) * ORIGINAL_TOWER.base.ringStep;
  assert.ok(innerBase - CRT_SPECS[10].size[0] / 2 >= radii[0], "기단 안쪽 고리가 1층 벽과 겹침");
});

test("전체 높이 18.5m(전구 꼭대기), 단은 겹치지 않고 위로 쌓임, 모니터 단의 합은 약 10m", () => {
  assert.ok(Math.abs(layout.bulb.y + layout.bulb.radius - 18.5) < 1e-9);
  let below = layout.base.top;
  let stacked = layout.base.top;
  for (const tier of layout.tiers) {
    assert.ok(tier.bottom > below, `${tier.name}가 아래 단과 겹침`);
    stacked += tier.top - tier.bottom;
    below = tier.top;
  }
  assert.ok(stacked > 9 && stacked < 11.5, `모니터 단의 합 ${stacked}`);
  assert.ok(layout.pole.bottom >= layout.tiers.at(-1)!.top - 1e-9);
  assert.ok(Math.max(...layout.units.map((u) => u.origin[1])) < layout.bulb.y);
});

test("같은 고리의 이웃 TV는 앞면(벽)·둘레(누운 TV)에서 겹치지 않음", () => {
  const groups = new Map<string, TowerUnit[]>();
  for (const u of layout.units) {
    const key = `${u.part}:${u.tier}:${u.rowY.toFixed(3)}:${Math.round(Math.hypot(u.origin[0], u.origin[2]) * 20)}`;
    groups.set(key, [...(groups.get(key) ?? []), u]);
  }
  for (const [key, units] of groups) {
    if (units.length < 2) continue;
    const span = (u: TowerUnit) => (u.part === "base" || u.part === "top" ? CRT_SPECS[u.size].size[1] : CRT_SPECS[u.size].size[0]);
    // 벽은 앞면(원점 + 깊이/2), 누운 TV는 몸통 가운데의 반지름에서 잽니다(원점이 둘레 방향으로 높이/2 비켜 있어 조금 크게 나옴 → 여유 12mm).
    const radius = (u: TowerUnit) =>
      Math.hypot(u.origin[0], u.origin[2]) + (u.part === "wall" || u.part === "pole" ? CRT_SPECS[u.size].size[2] / 2 : 0);
    const sorted = [...units].sort((a, b) => a.azimuth - b.azimuth);
    sorted.forEach((u, i) => {
      const o = sorted[(i + 1) % sorted.length];
      const gap = (((o.azimuth - u.azimuth) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const room = gap * Math.min(radius(u), radius(o));
      assert.ok(room >= (span(u) + span(o)) / 2 - 0.012, `${key}: 이웃 간격 ${room.toFixed(3)} < ${((span(u) + span(o)) / 2).toFixed(3)}`);
    });
  }
});

test("채널은 세 가지가 고르게 섞인 대각선 줄", () => {
  const per = [0, 1, 2].map((c) => count((u) => u.channel === c));
  for (const n of per) assert.ok(n > 250 && n < 420, `채널 대수 ${per}`);
  // 같은 줄에서 방위를 따라가면 채널이 바뀌고, 한 줄 위로 가면 바뀌는 자리가 비낌(대각선)
  const wall0 = layout.units.filter((u) => u.part === "wall" && u.tier === 0);
  assert.ok(new Set(wall0.map((u) => u.channel)).size === 3);
});

test("충돌체: 탑 안으로 걸어 들어가지 못하고, 기단에는 더블점프로도 올라서지 못함. 시작 자리·경사로와 떨어져 있음", () => {
  const colliders = originalTowerColliders(layout);
  const base = colliders[0];
  assert.equal(base.kind, "cylinder");
  assert.ok(base.yMax > 1.3 + 0.05, "더블점프 1.3m보다 높게 막음");
  if (base.kind === "cylinder") {
    assert.ok(base.radius >= layout.base.radius);
    assert.ok(Math.hypot(HALL.spawn.x, HALL.spawn.z) > base.radius + CHARACTER.radius + 3, "시작 자리가 탑에서 3m 넘게 떨어짐");
    assert.ok(RAMP.innerRadius > base.radius + 5);
  }
  for (const c of colliders) if (c.kind === "cylinder") assert.ok(c.yMax <= layout.height + 1e-9);
});

test("모델의 치수·화면 자리가 assets-src/model-specs.json(모델 빌드 결과)과 같음", () => {
  const specs = JSON.parse(readFileSync(new URL("../assets-src/model-specs.json", import.meta.url), "utf8")) as Record<
    string,
    { size: number[]; screenCenter: number[] }
  >;
  for (const size of CRT_SIZES as CrtSize[]) {
    assert.deepEqual([...CRT_SPECS[size].size], specs[`crt${size}`].size, `crt${size} 치수`);
    assert.deepEqual([...CRT_SPECS[size].screenCenter], specs[`crt${size}`].screenCenter, `crt${size} 화면`);
  }
});
