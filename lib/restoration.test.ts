import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HALL, RAMP } from "../config/hall.ts";
import { CRT_SPECS, LCD_SPECS, LCD_SIZES } from "../config/originalTower.ts";
import { REPAIR, SCAFFOLD, SHROUD } from "../config/restoration.ts";
import { CHARACTER, WORLD } from "../config/world.ts";
import { advanceCharacter, type CharacterState } from "./character.ts";
import { eraSpans } from "./era.ts";
import { hallWalkArea, RAMP_OUTER } from "./hall.ts";
import { buildOriginalTower } from "./originalTower.ts";
import { rotate, type Quat, type Vec3 } from "./quat.ts";
import {
  SCAFFOLD_FULL,
  SCAFFOLD_RINGS,
  SHROUD_TOP,
  bandRange,
  bandSpan,
  bodyCenter,
  carryPose,
  deckSpan,
  deckTop,
  palletFrame,
  isLcdUnit,
  lcdSwap,
  poseFromCenter,
  rampTies,
  releaseCrossed,
  releaseMotion,
  removedPose,
  repairPlan,
  restoreAt,
  restoreClearFraction,
  restoreKeys,
  scaffoldAmount,
  scaffoldParts,
  scaffoldSolids,
  shroudCovers,
  shroudLids,
  shroudRadius,
  tagFrame,
  tieAmount,
  towerBands,
  type ScaffoldPart,
} from "./restoration.ts";

const layout = buildOriginalTower();
const PARTS = scaffoldParts();
const span = (id: string) => eraSpans().find((s) => s.id === id)!;
const at = (id: string, l: number) => span(id).start + (span(id).end - span(id).start) * l;
const built = (p: number) => PARTS.filter((part) => scaffoldAmount(part, restoreAt(p).build) >= 1).length;
const present = (p: number) => PARTS.filter((part) => scaffoldAmount(part, restoreAt(p).build) > 0).length;

test("LCD 266대 = 옥개·수직봉 6인치 60 + 5층 10인치 156 + 4층 윗면 10인치 50(시나리오 4절의 [추정] 경계)", () => {
  const lcd = layout.units.filter(isLcdUnit);
  assert.equal(lcd.length, 266);
  assert.equal(lcd.filter((u) => u.size === 6).length, 60);
  assert.equal(lcd.filter((u) => u.tier === 4).length, 156);
  assert.equal(lcd.filter((u) => u.tier === 3 && u.part === "top").length, 50);
  assert.ok(lcd.every((u) => u.size === 6 || u.size === 10));
  // 바뀌는 차례: 위에서 아래로, 5c의 LCD 구간 안
  const keys = restoreKeys(layout);
  const swaps = lcd.map((u) => ({ y: u.rowY, at: keys[u.index].lcdAt })).sort((a, b) => a.at - b.at);
  for (let i = 1; i < swaps.length; i++) assert.ok(swaps[i].y <= swaps[i - 1].y + 1e-9, "위에서 아래로");
  assert.ok(swaps[0].at - REPAIR.lcd.window / 2 >= REPAIR.lcd.start - 1e-9);
  assert.ok(swaps[swaps.length - 1].at + REPAIR.lcd.window / 2 <= REPAIR.lcd.end + 1e-9);
  // 교체의 움직임: 바뀌는 순간 가장 멀리 빠지고, 앞뒤 window/2 밖에서는 제자리
  const k = swaps[100].at;
  assert.ok(lcdSwap(k, k).offset > REPAIR.lcd.slide * 0.99 && lcdSwap(k, k).lcd);
  assert.equal(lcdSwap(k - REPAIR.lcd.window, k).offset, 0);
  assert.equal(lcdSwap(k + REPAIR.lcd.window, k).lcd, true);
});

test("LCD 치수·화면 자리가 assets-src/model-specs.json과 같고 브라운관과 같은 상자", () => {
  const specs = JSON.parse(readFileSync(new URL("../assets-src/model-specs.json", import.meta.url), "utf8")) as Record<
    string,
    { size: number[]; screenCenter: number[]; screenMin: number[]; screenMax: number[] }
  >;
  for (const size of LCD_SIZES) {
    const spec = specs[`lcd${size}`];
    assert.deepEqual([...LCD_SPECS[size].size], spec.size);
    assert.deepEqual([...LCD_SPECS[size].size], [...CRT_SPECS[size].size]);
    assert.deepEqual([...LCD_SPECS[size].screenCenter], spec.screenCenter);
    assert.ok(Math.abs(LCD_SPECS[size].screenSize[0] - (spec.screenMax[0] - spec.screenMin[0])) < 1e-3);
    assert.ok(Math.abs(LCD_SPECS[size].screenSize[1] - (spec.screenMax[1] - spec.screenMin[1])) < 1e-3);
  }
});

/** 부품을 0.05m 간격의 점(파이프)으로: [x, y, z, 반지름] */
function pipePoints(parts: readonly ScaffoldPart[]): Array<[number, number, number, number]> {
  const points: Array<[number, number, number, number]> = [];
  for (const p of parts) {
    if (p.kind !== "pipe") continue;
    const n = Math.max(1, Math.ceil(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) / 0.05));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      points.push([p.a[0] + (p.b[0] - p.a[0]) * t, p.a[1] + (p.b[1] - p.a[1]) * t, p.a[2] + (p.b[2] - p.a[2]) * t, p.radius]);
    }
  }
  return points;
}
const TOWER = towerBands(layout);
/** 그 높이에서 탑의 바깥 반지름(걸친 부분이 없으면 0) */
const towerRadiusAt = (y: number) => Math.max(0, ...TOWER.filter((b) => y >= b.lo && y <= b.hi).map((b) => b.radius));

test("비계: 48.6mm 파이프, 층마다 탑 단을 따라 계단꼴로 들어오고 탑과 겹치지 않음, 맨 위 발판 18.5m, 천장 아래", () => {
  const pipes = PARTS.filter((p) => p.kind === "pipe");
  assert.ok(pipes.filter((p) => p.group !== "jack").every((p) => Math.abs(p.radius * 2 - 0.0486) < 1e-6));
  assert.equal(SCAFFOLD_RINGS.length, SCAFFOLD.lifts);
  // 위로 갈수록 좁아지기만 함(넓어지지 않음), 폭은 일정, 칸 수는 짝수
  for (let k = 0; k < SCAFFOLD.lifts; k++) {
    const ring = SCAFFOLD_RINGS[k];
    assert.ok(Math.abs(ring.outer - ring.inner - SCAFFOLD.width) < 1e-9);
    assert.ok(ring.bays % 2 === 0 && ring.bays >= SCAFFOLD.minBays);
    if (k > 0) assert.ok(ring.inner <= SCAFFOLD_RINGS[k - 1].inner + 1e-9, `층 ${k}이 아래층보다 넓음`);
  }
  // 탑 단을 따라 붙음: 벽이 걸친 층(1~6층)은 그 높이 벽 앞면에서 안쪽 줄까지 0.6~0.9m(원통 한 겹이던 때는 4층 둘레에서 3.7m)
  for (let k = 1; k <= 6; k++) {
    const y0 = k * SCAFFOLD.liftHeight;
    const y1 = (k + 1) * SCAFFOLD.liftHeight;
    const wall = Math.max(...layout.tiers.filter((t) => t.bottom < y1 && t.top > y0).map((t) => t.radius));
    const gap = SCAFFOLD_RINGS[k].inner - wall;
    assert.ok(gap >= 0.6 && gap <= 0.9, `층 ${k}: 벽에서 ${gap.toFixed(2)}m`);
  }
  assert.ok(SCAFFOLD_RINGS[0].inner > layout.base.radius + 0.55 && SCAFFOLD_RINGS[0].inner < layout.base.radius + 0.7);
  assert.ok(SCAFFOLD_RINGS[SCAFFOLD.lifts - 1].outer < SCAFFOLD_RINGS[0].outer - 3, "꼭대기 둘레가 맨 아래보다 좁음");
  // 어느 파이프의 어느 점도 그 높이의 탑 바깥(파이프 반지름 + 2cm)
  for (const [x, y, z, r] of pipePoints(PARTS)) {
    const R = towerRadiusAt(y);
    assert.ok(Math.hypot(x, z) - r > R + 0.02, `파이프가 탑에 박힘 y=${y.toFixed(2)} r=${Math.hypot(x, z).toFixed(2)} < ${R.toFixed(2)}`);
  }
  // 상자(발판·클램프·잭)의 가운데도 탑 바깥
  for (const p of PARTS) {
    if (p.kind === "pipe") continue;
    assert.ok(Math.hypot(p.center[0], p.center[2]) - p.size[2] / 2 > towerRadiusAt(p.center[1]), `${p.kind}`);
  }
  // 계단을 닫음: 위층이 들어오는 발판은 아래층 바깥 줄부터 위층 안쪽 줄까지 발판이 깔림(구멍 없음)
  for (let d = 1; d < SCAFFOLD.lifts; d++) {
    const span = deckSpan(d);
    assert.equal(span.inner, Math.min(SCAFFOLD_RINGS[d - 1].inner, SCAFFOLD_RINGS[d].inner));
    assert.equal(span.outer, SCAFFOLD_RINGS[d - 1].outer);
    const planks = PARTS.filter((p) => p.kind === "plank" && p.lift === d - 1 && p.bay === 0);
    const edges = planks.map((p) => (p.kind === "plank" ? [Math.hypot(p.center[0], p.center[2]) - p.size[2] / 2, Math.hypot(p.center[0], p.center[2]) + p.size[2] / 2] : [0, 0]));
    assert.ok(Math.min(...edges.map((e) => e[0])) < span.inner + 0.05 && Math.max(...edges.map((e) => e[1])) > span.outer - 0.05, `발판 ${d}`);
    // 발판 사이 틈은 장 사이 틈(3cm)뿐
    const sorted = edges.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i][0] - sorted[i - 1][1] < SCAFFOLD.plank.gap + 1e-6);
  }
  const points = PARTS.flatMap((p) => (p.kind === "pipe" ? [p.a, p.b] : [p.center]));
  assert.ok(Math.max(...points.map((p) => Math.hypot(p[0], p[2]))) < shroudRadius(0) - 0.05);
  assert.ok(Math.max(...points.map((p) => p[1])) < HALL.ceiling - 2);
  assert.ok(Math.abs(deckTop(SCAFFOLD.lifts) - SCAFFOLD.pipeRadius - SCAFFOLD.plank.thickness - 18.5) < 1e-9);
  assert.ok(shroudRadius(0) < RAMP.innerRadius - 5);
  // 부품 수: 그리기는 InstancedMesh 몇 개(파이프·발판·클램프·잭). 원통 한 겹(2,420개)보다 적음
  assert.ok(PARTS.length > 1200 && PARTS.length < 2420, `${PARTS.length}`);
});

test("비계: 5a에 아래층부터 서고, 5b·5c는 다 서 있고, 5d에 위층부터 내려옴. 경계에서 끊기지 않음", () => {
  assert.equal(present(at("4", 0.99)), 0);
  assert.equal(present(at("5a", 0.02)), 0);
  let previous = 0;
  for (let l = 0; l <= 1.0001; l += 0.02) {
    const count = built(at("5a", l));
    assert.ok(count >= previous, `5a l=${l}`);
    previous = count;
  }
  assert.equal(built(at("5a", 0.99)), PARTS.length);
  assert.equal(built(at("5b", 0.5)), PARTS.length);
  assert.equal(built(at("5c", 0.5)), PARTS.length);
  // 세우는 중에는 서 있는 부품의 평균 층이 아직 안 선 것보다 낮고, 내리는 중에는 남은 것이 낮음(위에서부터 내려옴)
  const meanLift = (p: number, standing: boolean) => {
    const list = PARTS.filter((part) => (scaffoldAmount(part, restoreAt(p).build) > 0) === standing);
    return list.reduce((s, part) => s + part.lift, 0) / list.length;
  };
  assert.ok(meanLift(at("5a", 0.5), true) < meanLift(at("5a", 0.5), false));
  assert.ok(meanLift(at("5d", 0.3), true) < meanLift(at("5d", 0.3), false));
  previous = PARTS.length;
  for (let l = 0; l <= 1.0001; l += 0.02) {
    const count = present(at("5d", l));
    assert.ok(count <= previous, `5d l=${l}`);
    previous = count;
  }
  // 해체는 5d 앞 절반에 끝남(뒤 절반은 시험 가동)
  assert.equal(present(at("5d", SCAFFOLD.dismantle.end + 0.01)), 0);
  assert.equal(present(at("5d", 0.99)), 0);
  assert.equal(present(at("6", 0.01)), 0);
  for (const id of ["5a", "5b", "5c", "5d", "6"]) {
    const p = span(id).start;
    assert.ok(Math.abs(restoreAt(p - 1e-7).build - restoreAt(p).build) < 0.01, `${id} 경계의 비계`);
  }
  assert.equal(restoreAt(at("5c", 0.5)).build, SCAFFOLD_FULL);
});

test("장막: 5b에 아래 띠부터 덮고, 5c에 반투명했다 다시 짙어지고, 5d 처음에 위 띠부터 걷힘", () => {
  const bands = (p: number) => restoreAt(p).bands;
  assert.ok(bands(at("5a", 0.9)).every((b) => b === 0));
  const mid = bands(at("5b", 0.45));
  assert.ok(mid[0] === 1 && mid[SHROUD.bands - 1] === 0, `${mid}`);
  for (let j = 1; j < SHROUD.bands; j++) assert.ok(mid[j] <= mid[j - 1]);
  assert.ok(bands(at("5b", 0.95)).every((b) => b === 1));
  assert.ok(restoreAt(at("5c", 0.5)).opacity < 0.4);
  assert.ok(restoreAt(at("5c", 0.99)).opacity > 0.8);
  const off = bands(at("5d", 0.15));
  assert.ok(off[0] === 1 && off[SHROUD.bands - 1] === 0, `${off}`);
  assert.ok(bands(at("5d", 0.4)).every((b) => b === 0));
  for (const id of ["5b", "5c", "5d"]) {
    const p = span(id).start;
    const a = restoreAt(p - 1e-7);
    const b = restoreAt(p);
    assert.ok(a.bands.every((v, j) => Math.abs(v - b.bands[j]) < 0.01), `${id} 경계의 띠`);
    assert.ok(Math.abs(a.opacity - b.opacity) < 0.01, `${id} 경계의 불투명도`);
  }
  // 띠는 층마다 한 장, 빈틈없이 맨 위 난간까지 이어지고, 반지름이 그 층 고리 바로 바깥(위로 갈수록 안으로 들어옴)
  assert.equal(SHROUD.bands, SCAFFOLD.lifts);
  assert.equal(bandRange(0).bottom, 0);
  assert.ok(Math.abs(bandRange(SHROUD.bands - 1).top - SHROUD_TOP) < 1e-9 && Math.abs(SHROUD_TOP - 19.5) < 1e-9);
  for (let j = 0; j < SHROUD.bands; j++) {
    if (j > 0) assert.ok(Math.abs(bandRange(j).bottom - bandRange(j - 1).top) < 1e-9);
    if (j > 0) assert.ok(shroudRadius(j) <= shroudRadius(j - 1));
    assert.ok(shroudRadius(j) > SCAFFOLD_RINGS[j].outer + 0.05);
    // 그 띠가 덮는 높이의 비계는 모두 띠 안(다음 층의 난간·기둥도)
    const { bottom, top } = bandRange(j);
    for (const [x, y, z, r] of pipePoints(PARTS)) {
      if (y > bottom + 0.03 && y < top - 0.03) assert.ok(Math.hypot(x, z) + r < shroudRadius(j), `띠 ${j} 밖으로 나온 파이프 y=${y.toFixed(2)}`);
    }
  }
  // 덮개: 들어오는 곳마다 하나, 위 띠 반지름에서 아래 띠 반지름까지
  const lids = shroudLids();
  assert.ok(lids.length >= 5, `${lids.length}`);
  for (const lid of lids) assert.ok(lid.inner === shroudRadius(lid.band + 1) && lid.outer === shroudRadius(lid.band));
  // 덮인 높이: 띠의 위 끝에서 아래로
  const half = bands(at("5b", 0.08 + 0.8 * 0.05)); // 첫 띠가 반쯤
  const first = bandSpan(0);
  assert.ok(shroudCovers(half, first.top - 0.1));
  assert.ok(!shroudCovers(half, 0.1));
});

test("경사로 난간의 가로 파이프: 머리 위 높이, 장막에서 난간 위까지, 띠가 덮인 뒤 뻗고 장막과 함께 걷힘", () => {
  const ties = rampTies();
  assert.ok(ties.length >= 8 && ties.length <= 24, `${ties.length}`);
  for (const tie of ties) {
    assert.ok(tie.y >= 2.6 && tie.y <= 19);
    assert.ok(Math.hypot(tie.a[0], tie.a[2]) > shroudRadius(tie.band) && Math.hypot(tie.b[0], tie.b[2]) > RAMP.innerRadius);
    assert.ok(Math.hypot(tie.b[0], tie.b[2]) < RAMP_OUTER);
  }
  const tie = ties[0];
  assert.equal(tieAmount(tie, restoreAt(at("5a", 0.9)).bands), 0);
  assert.equal(tieAmount(tie, restoreAt(at("5c", 0.5)).bands), 1);
  assert.equal(tieAmount(tie, restoreAt(at("5d", 0.5)).bands), 0);
});

test("떼어 낼 모니터: 데스크톱 32대(휴대폰 16대), LCD 대상이 아님, 팰릿에 겹치지 않게 쌓임", () => {
  const plan = repairPlan(layout, "desktop");
  assert.equal(plan.length, 32);
  assert.equal(repairPlan(layout, "phone").length, 16);
  assert.equal(new Set(plan.map((p) => p.unit)).size, 32);
  assert.ok(plan.every((p) => !isLcdUnit(layout.units[p.unit])));
  for (const item of plan) {
    assert.ok(item.pull < item.release && item.release + REPAIR.fall < item.reinstall);
    assert.ok(item.reinstall + REPAIR.lift + REPAIR.carry < 0.95);
  }
  // 같은 팰릿의 쌓인 자리끼리 상자가 겹치지 않음(가운데 사이 거리가 치수의 합/2 이상인 축이 하나는 있음)
  for (const a of plan) {
    for (const b of plan) {
      if (a === b || a.pallet !== b.pallet) continue;
      const ca = bodyCenter(a.rest, a.dims);
      const cb = bodyCenter(b.rest, b.dims);
      const apart = Math.abs(ca[1] - cb[1]) >= a.dims[1] - 1e-6 || Math.hypot(ca[0] - cb[0], ca[2] - cb[2]) >= Math.min(a.dims[0], a.dims[2]) - 1e-6;
      assert.ok(apart, `${a.unit}와 ${b.unit}`);
    }
  }
  // 팰릿은 비계·장막 밖(맨 아래 층이 가장 넓음), 경사로 안쪽, 시작 자리와 떨어져 있음
  for (let p = 0; p < REPAIR.pallets.length; p++) {
    const r = Math.hypot(palletFrame(p).center[0], palletFrame(p).center[2]);
    assert.ok(r - Math.hypot(REPAIR.palletSize[0], REPAIR.palletSize[2]) / 2 > shroudRadius(0) + 0.3, `팰릿 ${p}`);
  }
  for (const item of plan) {
    const r = Math.hypot(item.rest.origin[0], item.rest.origin[2]);
    assert.ok(r > shroudRadius(0) + 0.6 && r < RAMP.innerRadius - 1);
    assert.ok(Math.hypot(item.rest.origin[0] - HALL.spawn.x, item.rest.origin[2] - HALL.spawn.z) > 2.5);
  }
});

/** 정면 방위만 돈 상자(본체: 원점이 바닥 가운데, x ±w/2, y 0~h, z ±d/2) 안의 점인지(inflate만큼 부풀림) */
function inBox(pose: { origin: Vec3; quat: Quat }, dims: Vec3, point: Vec3, inflate: number): boolean {
  const [qx, qy, qz, qw] = pose.quat;
  const local = rotate([-qx, -qy, -qz, qw], [point[0] - pose.origin[0], point[1] - pose.origin[1], point[2] - pose.origin[2]]);
  return Math.abs(local[0]) < dims[0] / 2 + inflate && local[1] > -inflate && local[1] < dims[1] + inflate && Math.abs(local[2]) < dims[2] / 2 + inflate;
}

/** 수평면에서 두 상자(가운데, 반 폭 x·z, 정면 방위)가 겹치는지(분리축) */
function boxesOverlap2d(a: [number, number, number, number, number], b: [number, number, number, number, number]): boolean {
  const axes = (yaw: number) => [
    [Math.cos(yaw), -Math.sin(yaw)],
    [Math.sin(yaw), Math.cos(yaw)],
  ];
  const project = (box: typeof a, axis: number[]) => {
    const [cx, cz, hx, hz, yaw] = box;
    const [ux, uz] = axes(yaw);
    const c = cx * axis[0] + cz * axis[1];
    const r = hx * Math.abs(ux[0] * axis[0] + ux[1] * axis[1]) + hz * Math.abs(uz[0] * axis[0] + uz[1] * axis[1]);
    return [c - r, c + r];
  };
  for (const axis of [...axes(a[4]), ...axes(b[4])]) {
    const [a0, a1] = project(a, axis);
    const [b0, b1] = project(b, axis);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

test("나르는 길: 탑·비계의 어느 부품(기둥, 가로대, 난간, 버팀대, 발판, 클램프)과 경사로 가로 파이프에도 박히지 않고 끊기지 않음", () => {
  const plan = repairPlan(layout, "desktop");
  const ties = rampTies();
  const points: Vec3[] = [];
  const radii: number[] = [];
  const tiePipes: ScaffoldPart[] = ties.map((t) => ({ kind: "pipe", group: "rail", lift: 0, bay: 0, a: t.a, b: t.b, radius: SCAFFOLD.pipeRadius }));
  for (const [x, y, z, r] of pipePoints([...PARTS, ...tiePipes])) {
    points.push([x, y, z]);
    radii.push(r);
  }
  // 0.5m 칸의 해시(가까운 점만 봄)
  const cell = (v: number) => Math.floor(v / 0.5);
  const grid = new Map<string, number[]>();
  points.forEach((p, i) => {
    const key = `${cell(p[0])},${cell(p[1])},${cell(p[2])}`;
    (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
  });
  const boxes = PARTS.filter((p): p is Extract<ScaffoldPart, { kind: "plank" | "clamp" | "jack" }> => p.kind !== "pipe");
  for (const item of plan) {
    const [w, h, d] = item.dims;
    for (let t = 0; t <= 1.0001; t += 0.004) {
      const pose = carryPose(item, t);
      const c = bodyCenter(pose, item.dims);
      const reach = Math.hypot(w, h, d) / 2 + 0.05;
      // 파이프
      for (let gx = cell(c[0] - reach); gx <= cell(c[0] + reach); gx++) {
        for (let gy = cell(c[1] - reach); gy <= cell(c[1] + reach); gy++) {
          for (let gz = cell(c[2] - reach); gz <= cell(c[2] + reach); gz++) {
            for (const i of grid.get(`${gx},${gy},${gz}`) ?? []) {
              assert.ok(!inBox(pose, item.dims, points[i], radii[i] + 0.005), `TV ${item.unit} t=${t.toFixed(3)}가 파이프(${points[i].map((v) => v.toFixed(2))})에 박힘`);
            }
          }
        }
      }
      // 발판·클램프·잭: 높이가 겹치면 수평면의 상자 겹침
      const yaw = 2 * Math.atan2(pose.quat[1], pose.quat[3]);
      for (const box of boxes) {
        if (Math.hypot(box.center[0] - c[0], box.center[2] - c[2]) > reach + Math.hypot(box.size[0], box.size[2]) / 2) continue;
        if (pose.origin[1] + h < box.center[1] - box.size[1] / 2 || pose.origin[1] > box.center[1] + box.size[1] / 2) continue;
        const hit = boxesOverlap2d([c[0], c[2], w / 2, d / 2, yaw], [box.center[0], box.center[2], box.size[0] / 2, box.size[2] / 2, box.yaw]);
        assert.ok(!hit, `TV ${item.unit} t=${t.toFixed(3)}가 ${box.kind}(층 ${box.lift})에 박힘`);
      }
      // 탑: 높이가 겹치는 탑 부분의 원기둥 안으로 상자가 들어가지 않음(제 단의 벽은 빠져나오는 동안 빼고)
      if (t > item.times[1]) {
        const [qx, qy, qz, qw] = pose.quat;
        const local = rotate([-qx, -qy, -qz, qw], [-pose.origin[0], 0, -pose.origin[2]]);
        const near = rotate(pose.quat, [Math.max(-w / 2, Math.min(w / 2, local[0])), 0, Math.max(-d / 2, Math.min(d / 2, local[2]))]);
        const nearest = Math.hypot(pose.origin[0] + near[0], pose.origin[2] + near[2]);
        for (const band of TOWER) {
          if (pose.origin[1] + h <= band.lo || pose.origin[1] >= band.hi) continue;
          assert.ok(nearest > band.radius + 0.01, `TV ${item.unit} t=${t.toFixed(3)} 탑 안 ${nearest.toFixed(2)} < ${band.radius.toFixed(2)}`);
        }
      }
    }
    // 비계 밖에서 내려옴: 내려오는 구간의 반지름이 맨 아래 장막 바깥(돌아도 모서리가 닿지 않음)
    assert.ok(item.route[3].r - Math.hypot(w, d) / 2 > shroudRadius(0) + 0.05);
    // 앞뒤로 고르게: 5c 안의 진행 0.0005(1440×900 스크롤 약 0.4px)마다 0.3m보다 크게 뛰지 않음(순간이동 없음)
    let last = removedPose(item, 0).pose.origin;
    for (let l = 0; l <= 1.0001; l += 0.0005) {
      const now = removedPose(item, l).pose.origin;
      assert.ok(Math.hypot(now[0] - last[0], now[1] - last[1], now[2] - last[2]) < 0.3, `l=${l}`);
      last = now;
    }
    assert.equal(removedPose(item, 0.99).phase, "slot");
    assert.equal(removedPose(item, 0.5).phase, "rest");
    // 나르는 길의 끝은 내려놓는 자리, 돌아올 때 끝은 제자리
    const end = carryPose(item, 1 - 1e-9).origin;
    assert.ok(Math.hypot(end[0] - item.rest.origin[0], end[1] - item.rest.origin[1] - REPAIR.dropHeight, end[2] - item.rest.origin[2]) < 1e-3);
  }
});

test("팰릿 위 TV: 화면이 탑 가운데를 봄(시작 자리에서 앞 팰릿 둘의 화면이 보임), 물리로 떨어뜨리는 자세도 같은 방향", () => {
  const plan = repairPlan(layout, "desktop");
  for (const item of plan) {
    const front = rotate(item.rest.quat, [0, 0, 1]);
    const r = Math.hypot(item.rest.origin[0], item.rest.origin[2]);
    // 정면이 탑 가운데 쪽(지름 방향 안쪽)과 거의 같음
    assert.ok(-(front[0] * item.rest.origin[0] + front[2] * item.rest.origin[2]) / r > 0.95, `TV ${item.unit}`);
    // 떨어뜨리는 처음 자세도 탑 쪽(작은 기울기만)
    const drop = rotate(releaseMotion(item).pose.quat, [0, 0, 1]);
    assert.ok(drop[0] * front[0] + drop[2] * front[2] > 0.9);
    // 나르는 길의 끝(내려놓는 순간)의 정면도 같음
    const carried = rotate(carryPose(item, 1 - 1e-9).quat, [0, 0, 1]);
    assert.ok(carried[0] * front[0] + carried[2] * front[2] > 0.999);
  }
  // 시작 자리에서 보면 앞(+z 쪽) 팰릿 둘의 TV 화면이 시작 자리를 향함
  for (const item of plan.filter((i) => i.rest.origin[2] > 0)) {
    const front = rotate(item.rest.quat, [0, 0, 1]);
    const toSpawn = [HALL.spawn.x - item.rest.origin[0], HALL.spawn.z - item.rest.origin[2]];
    assert.ok(front[0] * toSpawn[0] + front[2] * toSpawn[1] > 0, `TV ${item.unit}`);
  }
});

test("물리와 되감기: 몸은 앞으로 작게 넘을 때만 만들고, 기록한 쉬는 자세에서 다시 달기·되감기가 이어짐", () => {
  const item = repairPlan(layout, "desktop")[5];
  assert.ok(releaseCrossed(item.release - 0.001, item.release + 0.001, item.release));
  assert.ok(!releaseCrossed(item.release - 0.2, item.release + 0.2, item.release), "큰 점프");
  assert.ok(!releaseCrossed(item.release + 0.001, item.release - 0.001, item.release), "뒤로");
  // 물리로 떨어진 자세(조금 돌고 비켜남)를 쉬는 자세로 넘기면 쉬는 동안 그 자세, 다시 달 때 그 자세에서 들어 올림
  const physical = { origin: [item.rest.origin[0] + 0.05, item.rest.origin[1], item.rest.origin[2] - 0.03] as Vec3, quat: item.rest.quat };
  assert.deepEqual(removedPose(item, 0.5, physical).pose, physical);
  const lift = removedPose(item, item.reinstall + 1e-6, physical).pose.origin;
  assert.ok(Math.hypot(lift[0] - physical.origin[0], lift[2] - physical.origin[2]) < 1e-3);
  // 떨어지는 구간 끝 = 쉬는 자세(되감을 때 쉬는 자세에서 이어짐)
  const end = removedPose(item, item.release + REPAIR.fall - 1e-9, physical).pose.origin;
  assert.ok(Math.hypot(end[0] - physical.origin[0], end[1] - physical.origin[1], end[2] - physical.origin[2]) < 0.01);
  // 몸 가운데 ↔ 원점 자세
  const center = bodyCenter(item.rest, item.dims);
  const back = poseFromCenter(center, item.rest.quat, item.dims);
  assert.ok(Math.hypot(...(back.origin.map((v, i) => v - item.rest.origin[i]) as Vec3)) < 1e-9);
});

test("충돌: 발판만 설 수 있고 바닥에서는 발판 아래로 걸어 다님(갇히지 않음), 서 있던 발판이 사라지면 떨어짐", () => {
  // 어느 시기, 어느 방위·반지름에서도 바닥에 선 몸(0.05 ~ 1m)과 겹치는 발판이 없음
  for (let p = 0.26; p < 0.6; p += 0.004) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const r of [layout.base.radius + 0.3, 5, 5.5, 6.2]) {
        for (const solid of scaffoldSolids(Math.sin(a) * r, Math.cos(a) * r, CHARACTER.radius, p)) {
          assert.ok(solid.lo > CHARACTER.height + CHARACTER.stepHeight, `p=${p} 발판 ${solid.lo}`);
        }
      }
    }
  }
  // 발판마다 그 반지름 범위 가운데에서는 그 발판이 있고(계단을 닫는 늘어난 쪽 포함), 비계 밖·6에서는 없음
  const mid = at("5c", 0.5);
  for (let d = 1; d <= SCAFFOLD.lifts; d++) {
    const span = deckSpan(d);
    for (const r of [span.inner + 0.15, (span.inner + span.outer) / 2, span.outer - 0.15]) {
      assert.ok(scaffoldSolids(0, r, 0.05, mid).some((s) => s.hi === deckTop(d)), `발판 ${d} r=${r.toFixed(2)}`);
    }
  }
  assert.equal(scaffoldSolids(0, shroudRadius(0) + 0.5, CHARACTER.radius, mid).length, 0);
  assert.equal(scaffoldSolids(0, 5.4, CHARACTER.radius, at("6", 0.5)).length, 0);
  // 5층 발판 위에 선 캐릭터: 다 선 동안은 그대로, 위에서부터 내리다 그 발판이 사라지면 아래로 떨어짐
  const r = (deckSpan(5).inner + deckSpan(5).outer) / 2;
  let progress = at("5c", 0.5);
  const area = hallWalkArea(CHARACTER, true, WORLD.radius, (x, z, br) => scaffoldSolids(x, z, br, progress));
  let state: CharacterState = { x: 0, y: deckTop(5), z: r, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, jumpsUsed: 0 };
  for (let i = 0; i < 60; i++) state = advanceCharacter(state, { moveX: 0, moveZ: 0, run: false }, () => false, [], CHARACTER, area, 1 / 60);
  assert.ok(Math.abs(state.y - deckTop(5)) < 1e-6 && state.grounded);
  // 5d에서 5층 발판(그 칸)이 사라지는 진행까지 내림
  let l = SCAFFOLD.dismantle.start;
  while (scaffoldSolids(0, r, CHARACTER.radius, at("5d", l)).some((s) => s.hi === deckTop(5))) l += 0.002;
  assert.ok(l < SCAFFOLD.dismantle.end);
  progress = at("5d", l);
  for (let i = 0; i < 60; i++) state = advanceCharacter(state, { moveX: 0, moveZ: 0, run: false }, () => false, [], CHARACTER, area, 1 / 60);
  assert.ok(state.y < deckTop(5) - 0.5, `떨어지지 않음 y=${state.y}`);
});

test("카메라: 짙은 장막 안의 캐릭터를 밖에서 보면 장막 앞으로 당겨지고, 반투명(5c)이면 막지 않음. 발판도 막음", () => {
  const inside = { x: 0, y: 1.4, z: 5.4 };
  const outside = { x: 0, y: 2.4, z: 11.9 };
  const full = restoreClearFraction(inside, outside, at("5b", 0.99));
  assert.ok(full < 0.15, `5b ${full}`);
  assert.equal(restoreClearFraction(inside, outside, at("5c", 0.5)), 1);
  assert.equal(restoreClearFraction(inside, outside, at("4", 0.5)), 1);
  // 발판 1 아래의 캐릭터와 그 위의 카메라
  const under = { x: 0, y: 1.2, z: 5.4 };
  const above = { x: 0, y: 3.2, z: 5.5 };
  assert.ok(restoreClearFraction(under, above, at("5c", 0.5)) < 0.5);
  assert.equal(restoreClearFraction(under, above, at("6", 0.5)), 1);
});

test("번호표: 본체 앞면 바로 앞(누운 TV는 윗면), 화면 아래", () => {
  for (const unit of layout.units) {
    const tag = tagFrame(unit);
    const [, , d] = CRT_SPECS[unit.size].size;
    const rel: Vec3 = [tag.center[0] - unit.origin[0], tag.center[1] - unit.origin[1], tag.center[2] - unit.origin[2]];
    const along = rel[0] * unit.front[0] + rel[1] * unit.front[1] + rel[2] * unit.front[2];
    assert.ok(along > d / 2 && along < d / 2 + 0.01);
    const height = rel[0] * unit.up[0] + rel[1] * unit.up[1] + rel[2] * unit.up[2];
    assert.ok(height > 0 && height < CRT_SPECS[unit.size].screenCenter[1] * 0.5);
  }
});
