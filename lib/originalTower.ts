// 원작 탑(TV 1,003대)의 배치 계산. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/originalTower.ts.
//
// TV 하나의 자세는 정면(front)과 위(up) 두 방향으로 줍니다(그리는 쪽이 Matrix4.makeBasis(up × front, up, front)로 행렬을 만듭니다).
// - 단의 벽: 정면이 바깥(방위 방향), 위가 +Y. 고리의 둘레가 TV 폭 + 틈의 합이 되는 반지름에 앞면을 맞춥니다.
// - 기단과 단의 윗면: 위를 보고 누움(정면 +Y). TV의 위쪽이 둘레 방향을 보게 눕혀, 폭이 지름 방향, 높이가 둘레 방향입니다.
//   그래서 기단의 안쪽 고리(86대)도 반지름 3.33m에 들어갑니다(둘레 방향으로 0.234m씩).
// 모델의 원점은 바닥 가운데(바운딩 박스: x ±폭/2, y 0~높이, z ±깊이/2)입니다.

import { CRT_SPECS, ORIGINAL_TOWER, type CrtSize, type TierSpec } from "../config/originalTower.ts";
import type { Collider } from "./character.ts";

type Vec3 = [number, number, number];

export type UnitPart = "base" | "wall" | "top" | "pole";

export interface TowerUnit {
  index: number;
  size: CrtSize;
  part: UnitPart;
  /** 기단 -1, 1층 0 … 옥개 5, 수직봉 6 */
  tier: number;
  /** 본체 원점(바닥 가운데)의 세계 좌표 */
  origin: Vec3;
  /** 화면이 보는 방향과 TV의 위쪽(단위 벡터) */
  front: Vec3;
  up: Vec3;
  /** 놓인 방위(atan2(x, z)) */
  azimuth: number;
  /** 같은 높이에 놓인 TV 묶음("줄")을 아래부터 센 순서. 점등·고장이 줄 단위로 움직입니다. */
  row: number;
  /** 줄이 놓인 높이(m). 0이 바닥, 탑 꼭대기가 약 18.5m */
  rowY: number;
  /** 대각선 줄로 나눈 채널(0 시험 신호, 1 추상 도형, 2 gradient) */
  channel: 0 | 1 | 2;
  /** TV마다 고정된 0~1의 값(시드). 고장 나는 순서를 줄 안에서 흩어 놓습니다. */
  noise: number;
}

export interface TierLayout {
  name: string;
  /** 벽 앞면의 반지름 */
  radius: number;
  /** 첫 줄의 바닥 높이와 마지막 줄의 윗면 높이 */
  bottom: number;
  top: number;
  /** 윗면에 누운 TV까지 더한 높이 */
  crown: number;
}

export interface TowerLayout {
  units: TowerUnit[];
  /** 줄의 수(row의 최댓값 + 1) */
  rows: number;
  /** 기단의 바깥 반지름과 윗면 높이 */
  base: { radius: number; top: number };
  tiers: TierLayout[];
  /** 수직봉(옥개 윗면 ~ 전구 아래)과 빨간 전구의 가운데 */
  pole: { bottom: number; top: number; radius: number };
  bulb: { y: number; radius: number };
  height: number;
}

const TAU = Math.PI * 2;
const UP: Vec3 = [0, 1, 0];

function radial(angle: number): Vec3 {
  return [Math.sin(angle), 0, Math.cos(angle)];
}
/** 방위가 늘어나는 쪽의 둘레 방향 */
function tangent(angle: number): Vec3 {
  return [Math.cos(angle), 0, -Math.sin(angle)];
}

/** 0~1의 고정 난수(정수 해시). 같은 입력이면 늘 같습니다. */
export function unitNoise(index: number): number {
  let h = (index + 1) * 0x9e3779b1;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

interface Draft {
  size: CrtSize;
  part: UnitPart;
  tier: number;
  origin: Vec3;
  front: Vec3;
  up: Vec3;
  azimuth: number;
  rowY: number;
}

/** 벽 TV 하나: 정면을 방위 angle로, 앞면을 반지름 radius에, 바닥을 높이 y에 둡니다. */
function standing(size: CrtSize, angle: number, radius: number, y: number): Pick<Draft, "origin" | "front" | "up"> {
  const [, , depth] = CRT_SPECS[size].size;
  const out = radial(angle);
  const r = radius - depth / 2;
  return { origin: [out[0] * r, y, out[2] * r], front: out, up: UP };
}

/** 누운 TV 하나: 화면이 위, TV의 위쪽이 둘레 방향. 몸통 가운데를 반지름 center에, 뒷면을 높이 y에 둡니다. */
function lying(size: CrtSize, angle: number, center: number, y: number): Pick<Draft, "origin" | "front" | "up"> {
  const [, height, depth] = CRT_SPECS[size].size;
  const out = radial(angle);
  const along = tangent(angle);
  // 몸통 가운데 = 원점 + up × 높이/2. 원점은 그 가운데에서 둘레 방향으로 높이/2만큼 뒤입니다.
  const origin: Vec3 = [
    out[0] * center - (along[0] * height) / 2,
    y + depth / 2,
    out[2] * center - (along[2] * height) / 2,
  ];
  return { origin, front: UP, up: along };
}

/** 고리 하나의 둘레가 (폭 + 틈)의 합이 되는 반지름. 대수가 적은 옥개·수직봉은 이웃한 TV의 뒤가 서로 박히지 않는 최소 반지름을 씁니다. */
function ringRadius(widths: readonly number[], depth: number): number {
  const perimeter = widths.reduce((sum, w) => sum + w + ORIGINAL_TOWER.gap, 0);
  const circle = perimeter / TAU;
  if (widths.length > 4) return circle;
  return Math.max(circle, depth + Math.max(...widths) / 2 + ORIGINAL_TOWER.gap);
}

/** 1층처럼 크기가 섞인 줄: 적은 쪽을 고리 위에 고르게 흩어 놓습니다(1층의 20인치 2대는 서로 반대편). */
function ringSizes(ring: TierSpec["ring"]): CrtSize[] {
  const total = ring.reduce((sum, part) => sum + part.count, 0);
  if (ring.length === 1) return Array.from({ length: total }, () => ring[0].size);
  const [main, ...others] = [...ring].sort((a, b) => b.count - a.count);
  const sizes: CrtSize[] = Array.from({ length: total }, () => main.size);
  let offset = 0;
  for (const part of others) {
    for (let i = 0; i < part.count; i++) sizes[(Math.floor((i * total) / part.count) + offset) % total] = part.size;
    offset += 1;
  }
  return sizes;
}

/** 원작 탑 전체의 배치 */
export function buildOriginalTower(config: typeof ORIGINAL_TOWER = ORIGINAL_TOWER): TowerLayout {
  const drafts: Draft[] = [];

  // 기단: 바깥 고리부터. 고리마다 반 칸씩 엇갈려 둡니다.
  const base = config.base;
  const [baseWidth, , baseDepth] = CRT_SPECS[base.size].size;
  let baseTop = 0;
  base.rings.forEach((count, ring) => {
    const center = base.outerRadius - ring * base.ringStep;
    const y = base.floor + ring * base.rise;
    baseTop = Math.max(baseTop, y + baseDepth);
    for (let i = 0; i < count; i++) {
      const angle = ((i + (ring % 2) * 0.5) / count) * TAU;
      drafts.push({ size: base.size, part: "base", tier: -1, azimuth: angle, rowY: y, ...lying(base.size, angle, center, y) });
    }
  });

  // 단: 벽 rows줄, 그 위 턱에 누운 TV.
  const tiers: TierLayout[] = [];
  const radii = config.tiers.map((tier) => {
    const sizes = ringSizes(tier.ring);
    const depth = Math.max(...sizes.map((size) => CRT_SPECS[size].size[2]));
    return ringRadius(sizes.map((size) => CRT_SPECS[size].size[0]), depth);
  });
  let floor = baseTop;
  config.tiers.forEach((tier, t) => {
    const sizes = ringSizes(tier.ring);
    const radius = radii[t];
    const rowHeight = Math.max(...sizes.map((size) => CRT_SPECS[size].size[1])) + config.rowGap;
    const bottom = floor + tier.frame;
    const perimeter = sizes.reduce((sum, size) => sum + CRT_SPECS[size].size[0] + config.gap, 0);
    for (let row = 0; row < tier.rows; row++) {
      const y = bottom + row * rowHeight;
      let along = 0;
      sizes.forEach((size) => {
        const share = CRT_SPECS[size].size[0] + config.gap;
        // 홀수 단은 반 칸 돌려, 위아래 단의 세로줄이 한 줄로 이어 보이지 않게 합니다.
        const angle = ((along + share / 2) / perimeter) * TAU + (t % 2) * (Math.PI / sizes.length);
        along += share;
        drafts.push({ size, part: "wall", tier: t, azimuth: angle, rowY: y, ...standing(size, angle, radius, y) });
      });
    }
    const top = bottom + tier.rows * rowHeight - config.rowGap;
    let crown = top;
    if (tier.top) {
      // 턱: 이 단의 앞면(radius)과 위 단의 앞면(radii[t + 1]) 사이. 안쪽 고리부터 위 단 앞면에 붙여 지름 방향으로 이어 놓고,
      // 모자라면 바깥 고리가 이 단의 앞면 밖으로 조금 나갑니다(4층 윗면, 약 2cm).
      const inner = radii[t + 1] ?? 0;
      const [width, , depth] = CRT_SPECS[tier.top.size].size;
      const rings = tier.top.rings;
      const span = rings.length * width;
      const start = rings.length === 1 ? (inner + radius) / 2 - width / 2 : Math.max(inner, radius - span);
      rings.forEach((count, ring) => {
        const center = start + width * (ring + 0.5);
        for (let i = 0; i < count; i++) {
          const angle = ((i + 0.5 + ring * 0.25) / count) * TAU;
          drafts.push({ size: tier.top!.size, part: "top", tier: t, azimuth: angle, rowY: top, ...lying(tier.top!.size, angle, center, top) });
        }
      });
      crown = top + depth;
    }
    tiers.push({ name: tier.name, radius, bottom, top, crown });
    floor = top;
  });

  // 수직봉과 6인치 8대, 꼭대기의 빨간 전구.
  const roof = tiers[tiers.length - 1];
  const pole = config.pole;
  const [poleWidth, poleHeight, poleDepth] = CRT_SPECS[pole.size].size;
  const poleRadius = ringRadius(Array.from({ length: pole.perRow }, () => poleWidth), poleDepth);
  for (let row = 0; row < pole.rows; row++) {
    const y = roof.top + pole.monitorsAt + row * (poleHeight + config.rowGap);
    for (let i = 0; i < pole.perRow; i++) {
      const angle = ((i + 0.5) / pole.perRow) * TAU;
      drafts.push({ size: pole.size, part: "pole", tier: tiers.length, azimuth: angle, rowY: y, ...standing(pole.size, angle, poleRadius, y) });
    }
  }
  const bulbY = config.height - pole.bulbRadius;

  // 줄: 같은 높이(mm 단위)를 하나로 묶어 아래부터 번호를 매깁니다.
  const keys = [...new Set(drafts.map((d) => Math.round(d.rowY * 1000)))].sort((a, b) => a - b);
  const rowOf = new Map(keys.map((key, index) => [key, index]));
  const units: TowerUnit[] = drafts.map((draft, index) => {
    const row = rowOf.get(Math.round(draft.rowY * 1000)) ?? 0;
    // 대각선 줄: 방위(한 바퀴를 24칸으로)와 줄 번호를 더한 값을 stripe칸씩 묶어 세 채널을 번갈아 씁니다.
    const column = Math.floor((((draft.azimuth % TAU) + TAU) % TAU) / (TAU / 24));
    const channel = (Math.floor((column + row) / config.stripe) % 3) as 0 | 1 | 2;
    return { ...draft, index, row, channel, noise: unitNoise(index) };
  });

  return {
    units,
    rows: keys.length,
    base: { radius: base.outerRadius + baseWidth / 2, top: baseTop },
    tiers,
    pole: { bottom: roof.top, top: bulbY - pole.bulbRadius * 0.6, radius: pole.radius },
    bulb: { y: bulbY, radius: pole.bulbRadius },
    height: config.height,
  };
}

/**
 * 시기 판정(lib/eraTower)에 넘기는 TV 한 대의 값. 줄의 순서(rowFrac)는 줄 번호가 아니라 줄의 높이로 매깁니다:
 * 위쪽의 가는 몸통·옥개는 낮은 줄이 촘촘해(5층 9줄, 옥개 13줄) 줄 번호로 고르게 나누면 아래 네 단이 진행의 첫 40%에 다 켜지고
 * 나머지 60% 동안 가는 몸통만 켜집니다. 높이로 나누면 불이 탑을 일정한 빠르기로 타고 오릅니다(같은 높이의 TV는 함께 켜짐).
 */
export function unitKey(unit: TowerUnit, layout: TowerLayout): { rowFrac: number; level: number; noise: number } {
  const top = layout.units.reduce((max, u) => Math.max(max, u.rowY), 0);
  return { rowFrac: unit.rowY / top, level: unit.rowY / layout.height, noise: unit.noise };
}

/**
 * 원작 탑의 충돌체: 단마다 바닥부터 그 단의 꼭대기까지 원기둥(겹쳐 쌓인 모양). 기단은 실제 윗면(약 0.7m)보다 높은 1.4m까지 막아
 * 더블점프(1.3m)로도 올라서지 못하게 합니다(작품 위에 서지 않음). 캐릭터 충돌과 카메라 가림 판정이 함께 씁니다.
 */
export function originalTowerColliders(layout: TowerLayout): Collider[] {
  const cylinder = (radius: number, yMax: number): Collider => ({ kind: "cylinder", x: 0, z: 0, radius, yMin: 0, yMax });
  return [
    cylinder(layout.base.radius, Math.max(1.4, layout.base.top)),
    ...layout.tiers.map((tier) => cylinder(tier.radius, tier.crown)),
    cylinder(Math.max(layout.pole.radius, 0.3), layout.height),
  ];
}
