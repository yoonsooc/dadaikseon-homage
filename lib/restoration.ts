// 복원 네 단계(5a 비계 → 5b 장막 → 5c 수리 → 5d 해체·시험 가동)의 순수 계산. 모두 진행률(또는 구간 안의 진행)만의 함수라 되감기·큰 점프에서도
// 정확히 같은 모습이 나옵니다. 예외는 5c에서 떼어 낸 모니터가 팰릿에 떨어지는 짧은 순간의 물리(Rapier, components/canvas/RestorePhysics)이고,
// 그 앞뒤와 물리가 없을 때의 자세는 여기의 removedPose가 정합니다. 값은 config/restoration.ts.
// three.js에 기대지 않아 node --test로 검증합니다.
//
// - 비계: 층(10층, 층고 1.85m)마다 그 높이의 탑 단을 따라 안으로 들어오는 계단꼴 고리(안쪽·바깥 기둥 줄, scaffoldRings. 반지름은
//   lib/originalTower의 배치에서 읽음). 위층 고리가 안으로 들어오는 곳은 발판이 안쪽으로 늘어나(내민 장선과 그 끝의 가로대) 계단을 닫습니다.
//   부품은 받침 잭, 기둥, 가로대·장선·클램프, 발판, 난간·버팀대. 쌓인 양 B가 층마다 부품을 차례로 세우고(scaffoldAmount),
//   5d는 같은 함수를 거꾸로 써 위층·난간부터 내립니다.
// - 장막: 층마다 띠 한 장이 그 층 고리 바로 바깥에 걸려 계단꼴을 따릅니다(안으로 들어오는 곳은 띠 위 끝의 수평 덮개).
//   5b에 아래 띠부터 위 끝에 걸고 아래로 풀어 덮고, 5c에 반투명, 5d 처음에 위 띠부터 말아 올려 걷습니다.
// - 경사로 난간의 가로 파이프(노란 클램프): 그 높이의 띠가 덮이면 장막에서 난간까지 뻗습니다.
// - 5c: 벽 TV 일부를 떼어 비계의 통로 칸으로 빼내 팰릿에 내려놓았다가(나르는 길 → 떨어짐 → 쌓임) 다시 답니다. 팰릿 위 TV는 화면이 탑을 봅니다.
//   위쪽 266대는 브라운관이 빠지고 LCD가 들어옵니다.
// - 충돌(시나리오 3절): 발판만 설 수 있는 면이고 나머지(파이프, 장막, 팰릿, LCD)는 보이기만 합니다. 발판이 사라지면 그 위의 캐릭터는 떨어집니다.

import { RAMP } from "../config/hall.ts";
import { CRT_SPECS, type CrtSize } from "../config/originalTower.ts";
import { REPAIR, RAMP_TIES, RESTORE_PHYSICS, SCAFFOLD, SHROUD } from "../config/restoration.ts";
import { eraAt } from "./era.ts";
import { rampHeightAt, rampSweeps, type Solid } from "./hall.ts";
import { buildOriginalTower, type TowerLayout, type TowerUnit } from "./originalTower.ts";
import { add3, clamp01, cross3, hash01, lerp, lerp3, quatAxisAngle, quatFromBasis, quatMultiply, quatYaw, rotate, slerp, smooth, type Quat, type Vec3 } from "./quat.ts";

const TAU = Math.PI * 2;

/** 구간 안의 [start, end]를 0~1로 */
const span = (l: number, range: { start: number; end: number }) => clamp01((l - range.start) / (range.end - range.start));

function polar(r: number, angle: number, y: number): Vec3 {
  return [Math.sin(angle) * r, y, Math.cos(angle) * r];
}

// ---------------------------------------------------------------- 단계

export interface RestoreState {
  /** 비계가 쌓인 양(0 ~ SCAFFOLD_FULL) */
  build: number;
  /** 장막 띠마다 덮인 비율(0~1, 아래 띠부터) */
  bands: number[];
  /** 장막의 불투명도 */
  opacity: number;
  /** 5c 안의 진행. 5c 앞은 0, 뒤는 1(떼어 낸 모니터와 LCD 교체가 이 값의 함수) */
  repair: number;
  /** 5c 안인지(번호표·팰릿·점검 화면) */
  inRepair: boolean;
}

/** 비계가 다 선 쌓인 양: 마지막 층의 마지막 칸까지(둘레 지연 포함) */
export const SCAFFOLD_FULL = SCAFFOLD.lifts + SCAFFOLD.aroundDelay;

const bandsWith = (f: (j: number) => number) => Array.from({ length: SHROUD.bands }, (_, j) => clamp01(f(j)));

/** 진행률에서 비계·장막·수리의 상태 */
export function restoreAt(progress: number): RestoreState {
  const { id, local: l } = eraAt(progress);
  const none = bandsWith(() => 0);
  switch (id) {
    case "5a":
      return { build: SCAFFOLD_FULL * smooth(span(l, SCAFFOLD.build)), bands: none, opacity: 1, repair: 0, inRepair: false };
    case "5b": {
      const wrap = SHROUD.bands * span(l, SHROUD.wrap);
      return { build: SCAFFOLD_FULL, bands: bandsWith((j) => wrap - j), opacity: 1, repair: 0, inRepair: false };
    }
    case "5c": {
      const sheer = lerp(1, SHROUD.sheer.opacity, smooth(span(l, SHROUD.sheer)));
      const opacity = lerp(sheer, SHROUD.reseal.opacity, smooth(span(l, SHROUD.reseal)));
      return { build: SCAFFOLD_FULL, bands: bandsWith(() => 1), opacity, repair: l, inRepair: true };
    }
    case "5d": {
      const removed = SHROUD.bands * span(l, SHROUD.remove);
      return {
        build: SCAFFOLD_FULL * (1 - smooth(span(l, SCAFFOLD.dismantle))),
        bands: bandsWith((j) => 1 + (SHROUD.bands - 1 - j) - removed),
        opacity: SHROUD.reseal.opacity,
        repair: 1,
        inRepair: false,
      };
    }
    case "0":
    case "1":
    case "2":
    case "3":
    case "4":
      return { build: 0, bands: none, opacity: 1, repair: 0, inRepair: false };
    default:
      return { build: 0, bands: none, opacity: 1, repair: 1, inRepair: false };
  }
}

/** 비계·장막·팰릿 중 무엇이라도 보이는지(아니면 묶음을 통째로 숨김) */
export function restoreVisible(state: RestoreState): boolean {
  return state.build > 0 || state.bands.some((b) => b > 0) || state.inRepair;
}

// ---------------------------------------------------------------- 비계

export type ScaffoldGroup = keyof typeof SCAFFOLD.order;

interface PartBase {
  group: ScaffoldGroup;
  /** 층(0이 맨 아래). 층 k의 발판·가로대는 높이 (k + 1) × 층고에 있습니다. */
  lift: number;
  /** 그 층 고리의 칸 번호 */
  bay: number;
}

/** 파이프: a에서 b로(세울 때 a에서부터 자람) */
export interface PipePart extends PartBase {
  kind: "pipe";
  a: Vec3;
  b: Vec3;
  radius: number;
}

/** 상자: 가운데, 크기(x 둘레 방향, y 위, z 지름 방향), Y축 회전 */
export interface BoxPart extends PartBase {
  kind: "plank" | "clamp" | "jack";
  center: Vec3;
  size: Vec3;
  yaw: number;
}

export type ScaffoldPart = PipePart | BoxPart;

/** 층 하나의 고리: 안쪽·바깥 기둥 줄의 반지름과 둘레의 칸 수 */
export interface ScaffoldRing {
  inner: number;
  outer: number;
  bays: number;
}

/** 비계가 비켜야 할 탑의 한 부분: 바깥 반지름, 높이 범위, 그 바깥에 둘 여유 */
export interface TowerBand {
  radius: number;
  lo: number;
  hi: number;
  gap: number;
}

type TowerShape = Pick<TowerLayout, "units" | "tiers" | "base" | "pole" | "bulb">;

/** 탑을 높이 범위마다의 원기둥으로: 기단, 단마다 벽(앞면)과 윗면에 누운 TV, 수직봉의 TV·봉·전구 */
export function towerBands(layout: TowerShape): TowerBand[] {
  const bands: TowerBand[] = [{ radius: layout.base.radius, lo: 0, hi: layout.base.top, gap: SCAFFOLD.baseClearance }];
  for (const tier of layout.tiers) {
    bands.push({ radius: tier.radius, lo: tier.bottom, hi: tier.top, gap: SCAFFOLD.clearance });
    if (tier.crown > tier.top) bands.push({ radius: tier.radius, lo: tier.top, hi: tier.crown, gap: SCAFFOLD.crownGap });
  }
  const pole = layout.units.filter((u) => u.part === "pole");
  if (pole.length > 0) {
    bands.push({
      radius: Math.max(...pole.map((u) => Math.hypot(u.origin[0], u.origin[2]) + CRT_SPECS[u.size].size[2] / 2)),
      lo: Math.min(...pole.map((u) => u.rowY)),
      hi: Math.max(...pole.map((u) => u.rowY + CRT_SPECS[u.size].size[1])),
      gap: SCAFFOLD.clearance,
    });
  }
  bands.push({ radius: layout.pole.radius, lo: layout.pole.bottom, hi: layout.pole.top, gap: SCAFFOLD.clearance });
  bands.push({ radius: layout.bulb.radius, lo: layout.bulb.y - layout.bulb.radius, hi: layout.bulb.y + layout.bulb.radius, gap: SCAFFOLD.clearance });
  return bands;
}

/**
 * 층마다의 고리. 안쪽 줄 = 그 층 높이(k × 층고 ~ (k + 1) × 층고)에 걸친 탑 부분의 (반지름 + 여유) 중 가장 큰 값(cm로 올림),
 * 바깥 줄 = 안쪽 + width. 위층이 아래층보다 넓어지지 않게 위에서부터 맞춥니다(아래층은 위층보다 작아지지 않음).
 * 칸 수는 바깥 줄의 칸 길이가 bayLength에 가깝도록 짝수로 고릅니다.
 */
export function scaffoldRings(layout: TowerShape): ScaffoldRing[] {
  const bands = towerBands(layout);
  const L = SCAFFOLD.liftHeight;
  const inner = Array.from({ length: SCAFFOLD.lifts }, (_, k) => {
    const y0 = k * L;
    const y1 = (k + 1) * L;
    const need = bands.filter((b) => b.lo < y1 && b.hi > y0).map((b) => b.radius + b.gap);
    return Math.ceil(Math.max(SCAFFOLD.minInner, ...need) * 100) / 100;
  });
  for (let k = SCAFFOLD.lifts - 2; k >= 0; k--) inner[k] = Math.max(inner[k], inner[k + 1]);
  return inner.map((ri) => {
    const outer = ri + SCAFFOLD.width;
    const bays = Math.max(SCAFFOLD.minBays, 2 * Math.round((TAU * outer) / (2 * SCAFFOLD.bayLength)));
    return { inner: ri, outer, bays };
  });
}

/** 원작 탑에 맞춘 고리(한 번만 계산). 그리기·충돌·카메라·나르는 길이 모두 이것을 씁니다. */
export const SCAFFOLD_RINGS: readonly ScaffoldRing[] = scaffoldRings(buildOriginalTower());

/** 층 k 고리의 칸 j 기둥이 선 방위. 반 칸 돌려 시작 자리 정면(+z)에 기둥이 서지 않게 합니다. */
export const postAngle = (j: number, bays: number) => ((j + 0.5) / bays) * TAU;

/** 발판 d(1 ~ lifts)의 가로대 높이와 발판 윗면 높이 */
export const deckHeight = (d: number) => d * SCAFFOLD.liftHeight;
export const deckTop = (d: number) => deckHeight(d) + SCAFFOLD.pipeRadius + SCAFFOLD.plank.thickness;

/**
 * 발판 d가 덮는 반지름 범위. 아래층(d − 1) 고리 위에 놓이고, 위층(d) 고리가 더 안쪽이면 그 안쪽 줄까지 늘어나 계단을 닫습니다
 * (늘어난 쪽은 내민 장선과 그 끝의 가로대가 받침). 칸은 아래층 고리의 칸입니다.
 */
export function deckSpan(d: number, rings: readonly ScaffoldRing[] = SCAFFOLD_RINGS): { inner: number; outer: number; lift: number } {
  const below = rings[d - 1];
  const above = rings[d];
  if (!above) return { inner: below.inner, outer: below.outer, lift: d - 1 };
  return { inner: Math.min(below.inner, above.inner), outer: Math.max(below.outer, above.outer), lift: d - 1 };
}

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turnOf = (a: number) => ((a % TAU) + TAU) % TAU;

/** 그 방위가 든 칸(층 고리의 칸 번호) */
export function bayAtAngle(azimuth: number, bays: number): number {
  const turned = turnOf(azimuth - postAngle(0, bays));
  return Math.min(bays - 1, Math.floor(turned / (TAU / bays)));
}

/** 층 lift에서 그 방위가 든 칸의 가운데 방위(떼어 낸 TV가 그 층을 지나가는 통로) */
export function gateAngle(lift: number, azimuth: number, rings: readonly ScaffoldRing[] = SCAFFOLD_RINGS): number {
  const { bays } = rings[lift];
  return ((bayAtAngle(azimuth, bays) + 1) / bays) * TAU;
}

/** 통로 칸인지: 팰릿 방위가 든 칸(버팀대를 두지 않음) */
function isGate(lift: number, bay: number, rings: readonly ScaffoldRing[]): boolean {
  return REPAIR.pallets.some((p) => bayAtAngle(p.azimuth, rings[lift].bays) === bay);
}

/** 비계 전체의 부품. 한 번 만들어 그리기와 충돌이 함께 씁니다. */
export function scaffoldParts(rings: readonly ScaffoldRing[] = SCAFFOLD_RINGS): ScaffoldPart[] {
  const parts: ScaffoldPart[] = [];
  const { lifts, liftHeight: L, pipeRadius: pr } = SCAFFOLD;
  const railTop = SCAFFOLD.rails[SCAFFOLD.rails.length - 1];
  const top = lifts * L + railTop;
  const pipe = (group: ScaffoldGroup, lift: number, bay: number, a: Vec3, b: Vec3, radius: number = pr) =>
    parts.push({ kind: "pipe", group, lift, bay, a, b, radius });
  const box = (kind: BoxPart["kind"], group: ScaffoldGroup, lift: number, bay: number, center: Vec3, size: Vec3, yaw: number) =>
    parts.push({ kind, group, lift, bay, center, size, yaw });
  const clampSize: Vec3 = [SCAFFOLD.clamp, SCAFFOLD.clamp, SCAFFOLD.clamp];

  for (let k = 0; k < lifts; k++) {
    const ring = rings[k];
    const { inner: ri, outer: ro, bays } = ring;
    const deck = deckSpan(k + 1, rings);
    const y = deckHeight(k + 1);
    // 위층이 안으로 들어오면 이 층 바깥 기둥을 위 발판의 난간 높이까지 올려 그 난간을 받침
    const stepped = deck.outer > (rings[k + 1]?.outer ?? deck.outer) + 0.01;
    const cantilever = deck.inner < ri - 0.01;
    for (let j = 0; j < bays; j++) {
      const angle = postAngle(j, bays);
      const next = postAngle(j + 1, bays);
      const mid = (angle + next) / 2;
      for (const r of [ri, ro]) {
        if (k === 0) {
          // 받침 잭(바닥판 + 나사 기둥)과 맨 아래 가로대
          box("jack", "jack", 0, j, polar(r, angle, 0.005), [SCAFFOLD.jack.plate, 0.01, SCAFFOLD.jack.plate], angle);
          pipe("jack", 0, j, polar(r, angle, 0.01), polar(r, angle, SCAFFOLD.jack.height), SCAFFOLD.jack.stem);
          pipe("ledger", 0, j, polar(r, angle, SCAFFOLD.kicker), polar(r, next, SCAFFOLD.kicker));
        }
        // 기둥: 층마다 한 토막(맨 아래는 잭 위, 맨 위는 난간 높이까지, 위층이 들어오는 곳의 바깥 줄은 위 발판 난간 높이까지)
        const y0 = k === 0 ? SCAFFOLD.jack.height : k * L;
        const y1 = k === lifts - 1 ? top : r === ro && stepped ? y + railTop : y;
        pipe("post", k, j, polar(r, angle, y0), polar(r, angle, y1));
        // 위 발판의 가로대와 클램프
        pipe("ledger", k, j, polar(r, angle, y), polar(r, next, y));
        box("clamp", "ledger", k, j, polar(r, angle, y), clampSize, angle);
      }
      // 장선(지름 방향). 위층이 안으로 들어오면 늘어난 발판 끝까지 내밀고 그 끝을 가로대로 이음(계단을 닫는 발판의 받침)
      pipe("ledger", k, j, polar(deck.inner, angle, y), polar(ro, angle, y));
      if (cantilever) pipe("ledger", k, j, polar(deck.inner, angle, y), polar(deck.inner, next, y));
      // 발판: 지름 방향으로 여러 장(늘어난 발판은 장 수가 늘어남). 장선 위에 얹힙니다(두께의 가운데).
      const { perBay, thickness, gap } = SCAFFOLD.plank;
      const r0 = deck.inner + 0.02;
      const r1 = deck.outer - 0.02;
      const count = Math.max(perBay, Math.round((r1 - r0) / SCAFFOLD.plankWidth));
      const width = (r1 - r0 - gap * (count - 1)) / count;
      for (let p = 0; p < count; p++) {
        const rc = r0 + width / 2 + p * (width + gap);
        const chord = 2 * rc * Math.sin(Math.PI / bays) - 0.06;
        box("plank", "plank", k, j, polar(rc, mid, y + pr + thickness / 2), [chord, thickness, width], mid);
      }
      // 발판 바깥 끝의 난간 두 줄
      for (const h of SCAFFOLD.rails) pipe("rail", k, j, polar(deck.outer, angle, y + h), polar(deck.outer, next, y + h));
      // 바깥 면의 대각 버팀대: 칸 하나 건너 하나, 층마다 방향을 바꿈. 통로 칸은 비움
      if (j % SCAFFOLD.braceEvery === 0 && !isGate(k, j, rings)) {
        const b0 = k === 0 ? SCAFFOLD.kicker : k * L;
        const [a0, a1] = k % 2 === 0 ? [angle, next] : [next, angle];
        pipe("rail", k, j, polar(ro, a0, b0), polar(ro, a1, y));
      }
    }
  }
  return parts;
}

/** 부품 하나가 선 정도(0 없음 ~ 1 제자리). B가 그 층·칸·부품의 차례를 지나며 0 → 1 */
export function scaffoldAmount(part: Pick<PartBase, "group" | "lift" | "bay">, build: number): number {
  const [start, length] = SCAFFOLD.order[part.group];
  const delay = (SCAFFOLD.aroundDelay * part.bay) / SCAFFOLD_RINGS[part.lift].bays;
  return clamp01((build - part.lift - start - delay) / length);
}

// ---------------------------------------------------------------- 장막과 난간의 가로 파이프

const RAIL_TOP = SCAFFOLD.rails[SCAFFOLD.rails.length - 1];
/** 장막의 맨 위(맨 위 발판의 난간 높이) */
export const SHROUD_TOP = SCAFFOLD.lifts * SCAFFOLD.liftHeight + RAIL_TOP;

/** 띠 j(층 j)가 덮는 높이 범위: 층 j 바닥 발판의 난간 위 ~ 위 발판의 난간 위(맨 아래 띠는 바닥부터) */
export function bandRange(j: number): { bottom: number; top: number } {
  const L = SCAFFOLD.liftHeight;
  return { bottom: j === 0 ? 0 : j * L + RAIL_TOP, top: (j + 1) * L + RAIL_TOP };
}

/** 띠 j의 반지름(층 j 고리의 바깥 줄 바로 바깥) */
export const shroudRadius = (j: number) => SCAFFOLD_RINGS[j].outer + SHROUD.offset;

/** 그 높이의 띠 */
export function bandAt(y: number): number {
  const j = Math.floor((y - RAIL_TOP) / SCAFFOLD.liftHeight);
  return Math.min(SHROUD.bands - 1, Math.max(0, j));
}

/** 띠 j의 위 끝(걸어 두는 곳)과 덮였을 때의 길이 */
export function bandSpan(j: number): { top: number; length: number } {
  const { bottom, top } = bandRange(j);
  return { top: top - SHROUD.seam, length: top - bottom - SHROUD.seam };
}

/** 그 높이를 띠가 덮었는지(위 끝에서 아래로 풀린 길이 안) */
export function shroudCovers(bands: readonly number[], y: number): boolean {
  if (y < 0 || y > SHROUD_TOP) return false;
  const j = bandAt(y);
  const { top, length } = bandSpan(j);
  return y <= top && y >= top - length * bands[j];
}

/** 띠 j의 위 끝에서 장막이 안으로 들어가는 수평 덮개(다음 띠가 더 안쪽일 때만): 높이와 안·바깥 반지름 */
export function shroudLids(): Array<{ band: number; y: number; inner: number; outer: number }> {
  const lids = [];
  for (let j = 0; j < SHROUD.bands - 1; j++) {
    const outer = shroudRadius(j);
    const inner = shroudRadius(j + 1);
    if (outer - inner > 0.02) lids.push({ band: j, y: bandSpan(j).top, inner, outer });
  }
  return lids;
}

export interface RampTie {
  azimuth: number;
  y: number;
  /** 이 높이를 덮는 띠 */
  band: number;
  /** 장막 쪽 끝, 난간 쪽 끝, 난간 위 클램프 자리 */
  a: Vec3;
  b: Vec3;
  clamp: Vec3;
}

/** 경사로 난간에 걸친 가로 파이프들. 방위마다 그 방위를 지나는 경사로 바퀴의 난간 높이에, 머리 위 높이만 둡니다. */
export function rampTies(): RampTie[] {
  const ties: RampTie[] = [];
  for (let k = 0; k < RAMP_TIES.azimuths; k++) {
    const angle = ((k + 0.5) / RAMP_TIES.azimuths) * TAU;
    for (const sweep of rampSweeps(Math.sin(angle), Math.cos(angle))) {
      const y = rampHeightAt(sweep) + RAMP.parapetHeight + RAMP_TIES.above;
      if (y < RAMP_TIES.minHeight || y > RAMP_TIES.maxHeight) continue;
      const band = bandAt(y);
      ties.push({
        azimuth: angle,
        y,
        band,
        a: polar(shroudRadius(band) + 0.03, angle, y),
        b: polar(RAMP.innerRadius + RAMP.parapetThickness + RAMP_TIES.overhang, angle, y),
        clamp: polar(RAMP.innerRadius + RAMP.parapetThickness / 2, angle, y),
      });
    }
  }
  return ties;
}

/** 가로 파이프가 뻗은 정도: 그 높이의 띠가 거의 다 덮였을 때 뻗기 시작해 다 덮이면 다 뻗음(걷힐 때는 거꾸로) */
export function tieAmount(tie: Pick<RampTie, "band">, bands: readonly number[]): number {
  return clamp01((bands[tie.band] - 0.6) / 0.4);
}

// ---------------------------------------------------------------- LCD 교체와 점검 화면

/**
 * 위쪽 266대(LCD로 바뀜): 옥개와 수직봉의 6인치 60대 + 5층의 10인치 156대(벽 144 + 윗면 12) + 4층 윗면의 10인치 50대.
 * 시나리오 4절의 나눔이고 경계는 [추정]입니다(자료에 확인되지 않음). 이 나눔이면 266대가 정확히 맞습니다.
 */
export function isLcdUnit(unit: Pick<TowerUnit, "size" | "tier" | "part">): boolean {
  return unit.size === 6 || unit.tier === 4 || (unit.tier === 3 && unit.part === "top");
}

export interface RestoreKey {
  /** LCD로 바뀌는 순간(5c 안의 진행). 브라운관으로 남는 TV는 Infinity */
  lcdAt: number;
  /** 점검 화면이 켜지는 순간(5c 안의 진행). LCD로 바뀌는 TV는 Infinity(교체 뒤에 켜짐) */
  testAt: number;
}

/** TV마다의 복원 시각. LCD 교체는 위에서 아래로(높이 순), 점검 화면은 TV마다 흩어 놓습니다. */
export function restoreKeys(layout: Pick<TowerLayout, "units">): RestoreKey[] {
  const lcd = layout.units.filter(isLcdUnit).sort((a, b) => b.rowY - a.rowY || a.index - b.index);
  const rank = new Map(lcd.map((u, i) => [u.index, i]));
  const { start, end, window } = REPAIR.lcd;
  const n = Math.max(1, lcd.length - 1);
  return layout.units.map((unit) => {
    const r = rank.get(unit.index);
    if (r !== undefined) return { lcdAt: start + window / 2 + ((end - start - window) * r) / n, testAt: Infinity };
    const { tests } = REPAIR;
    return { lcdAt: Infinity, testAt: tests.start + (tests.end - tests.start) * hash01(unit.index * 7 + 3) };
  });
}

/** LCD 교체의 움직임: 바뀌는 순간 앞뒤 window/2 동안 브라운관이 앞으로 빠지고 LCD가 들어옴. offset은 정면 방향 거리(m) */
export function lcdSwap(repair: number, lcdAt: number): { lcd: boolean; offset: number } {
  if (!Number.isFinite(lcdAt)) return { lcd: false, offset: 0 };
  const half = REPAIR.lcd.window / 2;
  const d = Math.abs(repair - lcdAt);
  return { lcd: repair >= lcdAt, offset: d < half ? REPAIR.lcd.slide * smooth(1 - d / half) : 0 };
}

/** 5c 안의 진행에서 점검 화면을 띄우는지(브라운관은 testAt부터 window 동안, LCD는 들어온 뒤 testEnd까지) */
export function testing(repair: number, key: RestoreKey): boolean {
  if (Number.isFinite(key.lcdAt)) return repair >= key.lcdAt + REPAIR.lcd.window / 2 && repair < REPAIR.lcd.testEnd;
  return repair >= key.testAt && repair < key.testAt + REPAIR.tests.window;
}

// ---------------------------------------------------------------- 떼어 낸 모니터

/** 본체 원점(바닥 가운데)과 회전 */
export interface Pose {
  origin: Vec3;
  quat: Quat;
}

/** 나르는 길의 들름 곳: 반지름·방위·높이(본체 원점)와 정면 방위(yaw, 0이면 +z) */
export interface RouteStop {
  r: number;
  azimuth: number;
  y: number;
  yaw: number;
}

export interface RemovedUnit {
  /** 원작 탑의 TV 번호 */
  unit: number;
  size: CrtSize;
  dims: Vec3;
  /** 탑의 제자리와 팰릿 위의 쌓인 자리(화면이 탑 가운데를 봄) */
  home: Pose;
  rest: Pose;
  pallet: number;
  layer: number;
  /** 나르는 길(carryRoute)과 들름 곳마다의 시각(0 ~ 1, 나르는 길이 안의 비율) */
  route: RouteStop[];
  times: number[];
  /** 떼기 시작, 내려놓음(떨어지기 시작), 다시 달기 시작(5c 안의 진행) */
  pull: number;
  release: number;
  reinstall: number;
}

export type RepairLevel = "desktop" | "phone";

/** 탑 TV의 제자리 자세 */
export function unitPose(unit: Pick<TowerUnit, "origin" | "front" | "up">): Pose {
  return { origin: [...unit.origin] as Vec3, quat: quatFromBasis(cross3(unit.up, unit.front), unit.up, unit.front) };
}

const angleGap = (a: number, b: number) => Math.abs(wrapAngle(a - b));

/** 팰릿 p의 가운데(윗면 높이)와 둘레·지름 방향 */
export function palletFrame(p: number): { center: Vec3; tangent: Vec3; radial: Vec3; azimuth: number } {
  const { azimuth } = REPAIR.pallets[p];
  return {
    center: polar(REPAIR.palletRadius, azimuth, REPAIR.palletSize[1]),
    tangent: [Math.cos(azimuth), 0, -Math.sin(azimuth)],
    radial: [Math.sin(azimuth), 0, Math.cos(azimuth)],
    azimuth,
  };
}

/** 팰릿 위에 쌓인 TV의 정면 방위: 탑 가운데를 봄(팰릿 방위 + π). 시작 자리에서 탑을 보면 앞 팰릿의 화면이 보입니다. */
export const restYaw = (p: number) => REPAIR.pallets[p].azimuth + Math.PI;

/**
 * 나르는 길(본체 원점, 모두 비계와 탑을 비킴. lib/restoration.test가 부품마다 확인):
 * 0 제자리 → 1 벽에서 정면으로 빼 벽 앞(standoff) → 2 그 높이 층(TV 가운데 높이의 층)의 통로 칸 가운데 방위로 돌며 층 바닥 발판 위 gateLevel로
 * (안쪽 기둥 줄 안, 난간 위·위 발판 아래) → 3 통로 칸으로 곧게 비계 밖 exitRadius까지 → 4 거기서 팰릿 위 hover 높이까지 내리며 탑 쪽으로 돎
 * → 5 쌓을 자리 위로 → 6 내려놓는 자리.
 */
export function carryRoute(
  home: Pose,
  dims: Vec3,
  tierRadius: number,
  rest: Pose,
  yawAtRest: number,
  palletAzimuth: number,
  rings: readonly ScaffoldRing[] = SCAFFOLD_RINGS,
): RouteStop[] {
  const [, h, d] = dims;
  const L = SCAFFOLD.liftHeight;
  const homeAzimuth = Math.atan2(home.origin[0], home.origin[2]);
  const homeR = Math.hypot(home.origin[0], home.origin[2]);
  const lift = Math.min(SCAFFOLD.lifts - 1, Math.max(0, Math.floor((home.origin[1] + h / 2) / L)));
  const gate = homeAzimuth + wrapAngle(gateAngle(lift, palletAzimuth, rings) - homeAzimuth);
  const standoff = tierRadius + d / 2 + REPAIR.standoff;
  const level = lift * L + REPAIR.gateLevel;
  const slotAzimuth = Math.atan2(rest.origin[0], rest.origin[2]);
  const slotR = Math.hypot(rest.origin[0], rest.origin[2]);
  const hover = rest.origin[1] + h + REPAIR.hover;
  const drop = rest.origin[1] + REPAIR.dropHeight;
  const turned = gate + wrapAngle(yawAtRest - gate);
  const slot = gate + wrapAngle(slotAzimuth - gate);
  return [
    { r: homeR, azimuth: homeAzimuth, y: home.origin[1], yaw: homeAzimuth },
    { r: standoff, azimuth: homeAzimuth, y: home.origin[1], yaw: homeAzimuth },
    { r: standoff, azimuth: gate, y: level, yaw: gate },
    { r: REPAIR.exitRadius, azimuth: gate, y: level, yaw: gate },
    { r: REPAIR.exitRadius, azimuth: gate, y: hover, yaw: turned },
    { r: slotR, azimuth: slot, y: hover, yaw: turned },
    { r: slotR, azimuth: slot, y: drop, yaw: turned },
  ];
}

/** 들름 곳 사이의 시각: 구간 길이(m, 도는 구간은 돈 각도 × 0.4m를 더함) + pause에 비례해 0 ~ 1을 나눔 */
export function routeTimes(route: readonly RouteStop[]): number[] {
  const at = (s: RouteStop) => polar(s.r, s.azimuth, s.y);
  const weights = route.slice(1).map((s, i) => {
    const a = at(route[i]);
    const b = at(s);
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + Math.abs(s.yaw - route[i].yaw) * 0.4 + REPAIR.pause;
  });
  const total = weights.reduce((s, w) => s + w, 0);
  const times = [0];
  for (const w of weights) times.push(times[times.length - 1] + w / total);
  times[times.length - 1] = 1;
  return times;
}

/**
 * 떼어 낼 TV와 그 차례. 팰릿마다 그 단의 벽 TV 가운데 팰릿 방위에 가장 가까운 것(같은 크기만)을 골라, 한 단에 2 × 2로 탑 쪽을 보게 세워 쌓습니다.
 * 떼는 차례는 층(아래층 먼저) → 팰릿 → 칸이라 네 팰릿이 함께 차고, 다시 다는 차례는 그 반대입니다(위층 먼저).
 */
export function repairPlan(layout: Pick<TowerLayout, "units" | "tiers">, level: RepairLevel = "desktop"): RemovedUnit[] {
  const layers = REPAIR.layers[level];
  const perPallet = layers * REPAIR.perLayer;
  const picked: Array<Omit<RemovedUnit, "pull" | "release" | "reinstall">> = [];
  REPAIR.pallets.forEach((pallet, p) => {
    const wall = layout.units.filter((u) => u.part === "wall" && u.tier === pallet.tier && !isLcdUnit(u));
    const size = wall.reduce((best, u) => (wall.filter((v) => v.size === u.size).length > wall.filter((v) => v.size === best).length ? u.size : best), wall[0].size);
    const chosen = wall
      .filter((u) => u.size === size)
      .sort((a, b) => angleGap(a.azimuth, pallet.azimuth) - angleGap(b.azimuth, pallet.azimuth) || b.rowY - a.rowY)
      .slice(0, perPallet)
      // 위의 TV부터 떼어 아래 단에 놓음
      .sort((a, b) => b.rowY - a.rowY || a.index - b.index);
    const frame = palletFrame(p);
    const [w, h, d] = CRT_SPECS[size].size;
    const yaw = restYaw(p);
    chosen.forEach((unit, q) => {
      const layer = Math.floor(q / REPAIR.perLayer);
      const slot = q % REPAIR.perLayer;
      const tx = (slot % 2 === 0 ? -1 : 1) * (w / 2 + 0.01);
      const rz = (slot < 2 ? -1 : 1) * (d / 2 + 0.01);
      const origin: Vec3 = [
        frame.center[0] + frame.tangent[0] * tx + frame.radial[0] * rz,
        frame.center[1] + layer * (h + 0.002),
        frame.center[2] + frame.tangent[2] * tx + frame.radial[2] * rz,
      ];
      const home = unitPose(unit);
      const rest: Pose = { origin, quat: quatYaw(yaw) };
      const dims = [...CRT_SPECS[size].size] as Vec3;
      const route = carryRoute(home, dims, layout.tiers[unit.tier].radius, rest, yaw, pallet.azimuth);
      picked.push({ unit: unit.index, size, dims, home, rest, pallet: p, layer, route, times: routeTimes(route) });
    });
  });
  // 떼는 차례: 층 → 팰릿 → 그 팰릿 안의 차례
  const order = picked
    .map((item, i) => ({ item, i }))
    .sort((a, b) => a.item.layer - b.item.layer || a.item.pallet - b.item.pallet || a.i - b.i)
    .map(({ item }) => item);
  const n = Math.max(1, order.length - 1);
  return order.map((item, i) => {
    const pull = REPAIR.pull.start + ((REPAIR.pull.end - REPAIR.pull.start) * i) / n;
    return {
      ...item,
      pull,
      release: pull + REPAIR.carry,
      reinstall: REPAIR.reinstall.start + ((REPAIR.reinstall.end - REPAIR.reinstall.start) * (order.length - 1 - i)) / n,
    };
  });
}

/** 내려놓는 자리(쌓인 자리 바로 위) */
export function dropPose(item: Pick<RemovedUnit, "rest">): Pose {
  return { origin: add3(item.rest.origin, [0, REPAIR.dropHeight, 0]), quat: item.rest.quat };
}

/**
 * 나르는 길 위의 자세(t 0 제자리 ~ 1 내려놓는 자리). 들름 곳 사이를 반지름·방위·높이·정면 방위로 이어(돌아가는 구간이 탑 쪽으로 파고들지 않음)
 * 구간마다 천천히 떠나 천천히 닿습니다.
 */
export function carryPose(item: Pick<RemovedUnit, "home" | "rest" | "route" | "times">, t: number): Pose {
  if (t <= 0) return item.home;
  if (t >= 1) return dropPose(item);
  const { route, times } = item;
  let i = 1;
  while (i < times.length - 1 && t > times[i]) i++;
  const a = route[i - 1];
  const b = route[i];
  const u = smooth((t - times[i - 1]) / (times[i] - times[i - 1]));
  return { origin: polar(lerp(a.r, b.r, u), lerp(a.azimuth, b.azimuth, u), lerp(a.y, b.y, u)), quat: quatYaw(lerp(a.yaw, b.yaw, u)) };
}

export type RemovedPhase = "slot" | "carry" | "fall" | "rest" | "lift" | "return";

/**
 * 5c 안의 진행 repair에서 떼어 낸 TV의 자세(물리 없이). rest는 쌓인 자세: 기본은 계획의 자리이고, 물리로 떨어진 뒤에는 그 자세를 넘겨
 * (components/canvas/restorePlan의 기록) 다시 달기와 되감기가 거기서 이어지게 합니다.
 */
export function removedPose(item: RemovedUnit, repair: number, rest: Pose = item.rest): { phase: RemovedPhase; pose: Pose } {
  const { pull, release, reinstall } = item;
  const { carry, fall, lift } = REPAIR;
  if (repair < pull || repair >= reinstall + lift + carry) return { phase: "slot", pose: item.home };
  if (repair < release) return { phase: "carry", pose: carryPose(item, (repair - pull) / carry) };
  const drop = dropPose(item);
  if (repair < release + fall) {
    const f = (repair - release) / fall;
    return { phase: "fall", pose: { origin: lerp3(drop.origin, rest.origin, f * f), quat: slerp(drop.quat, rest.quat, f) } };
  }
  if (repair < reinstall) return { phase: "rest", pose: rest };
  if (repair < reinstall + lift) {
    const u = smooth((repair - reinstall) / lift);
    return { phase: "lift", pose: { origin: lerp3(rest.origin, drop.origin, u), quat: slerp(rest.quat, drop.quat, u) } };
  }
  return { phase: "return", pose: carryPose(item, 1 - (repair - reinstall - lift) / carry) };
}

/** 물리로 떨어뜨릴 때의 처음 자세와 빠르기(TV마다 고정된 작은 기울기·흔들림) */
export function releaseMotion(item: Pick<RemovedUnit, "unit" | "rest">): { pose: Pose; velocity: Vec3; spin: Vec3 } {
  const drop = dropPose(item);
  const h = (k: number) => hash01(item.unit * 13 + k) * 2 - 1;
  const tilt = quatAxisAngle([1, 0, 0], RESTORE_PHYSICS.tilt * h(1));
  const roll = quatAxisAngle([0, 0, 1], RESTORE_PHYSICS.tilt * h(2));
  const j = RESTORE_PHYSICS.jitter;
  return {
    pose: { origin: add3(drop.origin, [j * h(3), 0, j * h(4)]), quat: quatMultiply(drop.quat, quatMultiply(tilt, roll)) },
    velocity: [0, -0.3, 0],
    spin: [0.4 * h(5), 0.3 * h(6), 0.4 * h(7)],
  };
}

/**
 * 물리 몸을 만들지: 이번 프레임에 내려놓는 순간을 앞으로 넘었고, 많이 지나치지 않았을 때만(큰 점프·`?era=`로 건너뛰면 물리 없이 계산식 자세).
 * margin은 내려놓는 순간 뒤로 몇까지 받아 주는지(5c 안의 진행)입니다.
 */
export function releaseCrossed(previous: number, next: number, release: number, margin = REPAIR.fall + 0.05): boolean {
  return previous < release && next >= release && next < release + margin;
}

/** 본체 원점 자세 ↔ 물리 몸의 가운데(원점에서 위로 반 높이) */
export function bodyCenter(pose: Pose, dims: Vec3): Vec3 {
  return add3(pose.origin, rotate(pose.quat, [0, dims[1] / 2, 0]));
}
export function poseFromCenter(center: Vec3, quat: Quat, dims: Vec3): Pose {
  return { origin: add3(center, rotate(quat, [0, -dims[1] / 2, 0])), quat };
}

/** 두 자세를 섞음(물리 자세 → 계산식 자세로 넘길 때) */
export function blendPose(a: Pose, b: Pose, t: number): Pose {
  return { origin: lerp3(a.origin, b.origin, t), quat: slerp(a.quat, b.quat, t) };
}

// ---------------------------------------------------------------- 번호표

/** 번호표 자리: 본체 앞면 아래 베젤 가운데(누운 TV는 윗면). 가운데, 오른쪽·위 반쪽 벡터(크기 포함), 앞 방향 */
export function tagFrame(unit: Pick<TowerUnit, "size" | "origin" | "front" | "up">): { center: Vec3; right: Vec3; up: Vec3; normal: Vec3 } {
  const [w, , d] = CRT_SPECS[unit.size].size;
  const right = cross3(unit.up, unit.front);
  const width = 0.2 * w;
  const height = width * 0.4;
  const y = 0.2 * CRT_SPECS[unit.size].screenCenter[1];
  const center = add3(add3(unit.origin, [unit.up[0] * y, unit.up[1] * y, unit.up[2] * y]), [
    unit.front[0] * (d / 2 + 0.004),
    unit.front[1] * (d / 2 + 0.004),
    unit.front[2] * (d / 2 + 0.004),
  ]);
  const half = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k];
  return { center, right: half(right, width / 2), up: half(unit.up as Vec3, height / 2), normal: [...unit.front] as Vec3 };
}

// ---------------------------------------------------------------- 충돌과 카메라

/** 층 lift 고리에서 그 자리(x, z)의 칸 번호 */
export function bayAt(x: number, z: number, lift: number): number {
  return bayAtAngle(Math.atan2(x, z), SCAFFOLD_RINGS[lift].bays);
}

/** 발판 d(1 ~ lifts)의 칸(아래층 고리의 칸)이 제자리에 놓였는지(내려앉는 중·들어 올리는 중은 아님) */
export function deckBuilt(d: number, bay: number, build: number): boolean {
  return scaffoldAmount({ group: "plank", lift: d - 1, bay }, build) >= 0.999;
}

/**
 * (x, z)에 반지름 bodyRadius인 몸이 있을 때 겹치는 비계 발판(설 수 있는 면, lib/hall의 Solid와 같은 꼴). 파이프·난간·장막은 보이기만 하므로
 * 넣지 않습니다(시나리오 3절의 얇은 물체). 발판마다 그 반지름 범위(deckSpan, 계단을 닫는 늘어난 발판 포함)만 봅니다.
 * 발판 사이 높이는 층고 1.85m라 바닥에서는 그 아래로 걸어 다닐 수 있고, 갇히는 곳이 없습니다.
 */
export function scaffoldSolids(x: number, z: number, bodyRadius: number, progress: number): Solid[] {
  const r = Math.hypot(x, z);
  if (r - bodyRadius > SCAFFOLD_RINGS[0].outer) return [];
  const { build } = restoreAt(progress);
  if (build <= 0) return [];
  const solids: Solid[] = [];
  for (let d = 1; d <= SCAFFOLD.lifts; d++) {
    const span = deckSpan(d);
    if (r + bodyRadius < span.inner || r - bodyRadius > span.outer) continue;
    if (deckBuilt(d, bayAt(x, z, d - 1), build)) solids.push({ lo: deckHeight(d) + SCAFFOLD.pipeRadius, hi: deckTop(d) });
  }
  return solids;
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * from(시선 목표)에서 to(카메라)까지의 선분이 비계 발판이나 짙은 장막에 막히는지(lib/hall의 hallClearFraction과 같은 꼴: 막히지 않으면 1).
 * 발판은 그 높이의 평면과 만나는 점이 그 발판의 반지름 범위·칸 위인지, 장막은 띠마다 그 반지름의 원통과 만나는 점을 그 띠가 덮었는지로 봅니다
 * (계단의 수평 덮개는 보지 않음). 표본을 찍지 않고 식으로 풀어 얇은 판도 놓치지 않고 가볍습니다.
 */
export function restoreClearFraction(from: Point, to: Point, progress: number, margin = 0.2): number {
  const state = restoreAt(progress);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-6) return 1;
  let hit = 1;
  if (state.build > 0 && Math.abs(dy) > 1e-6) {
    for (let d = 1; d <= SCAFFOLD.lifts; d++) {
      const t = (deckTop(d) - from.y) / dy;
      if (t <= 0 || t >= hit) continue;
      const x = from.x + dx * t;
      const z = from.z + dz * t;
      const r = Math.hypot(x, z);
      const span = deckSpan(d);
      if (r < span.inner - margin || r > span.outer + margin) continue;
      if (deckBuilt(d, bayAt(x, z, d - 1), state.build)) hit = t;
    }
  }
  if (state.opacity >= SHROUD.occludeAt && state.bands.some((b) => b > 0)) {
    // 띠마다 |from + t·d|² = R² (수평면만)
    const a = dx * dx + dz * dz;
    if (a > 1e-9) {
      const b = 2 * (from.x * dx + from.z * dz);
      const c0 = from.x * from.x + from.z * from.z;
      state.bands.forEach((amount, j) => {
        if (amount <= 0) return;
        const R = shroudRadius(j);
        const disc = b * b - 4 * a * (c0 - R * R);
        if (disc < 0) return;
        const s = Math.sqrt(disc);
        const { top, length: full } = bandSpan(j);
        for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
          if (t <= 0 || t >= hit) continue;
          const y = from.y + dy * t;
          if (y <= top && y >= top - full * amount) hit = t;
        }
      });
    }
  }
  if (hit >= 1) return 1;
  return clamp01(hit - margin / length);
}
