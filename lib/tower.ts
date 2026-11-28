// TV 타워의 배치와 처음 화면 분포. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다.
// 설정(config/tower.ts)과 섀시 치수를 인자로 받아, 같은 입력이면 언제나 같은 결과를 냅니다.
import { separation, type Collider } from "./character.ts";
import { BROKEN_PATTERNS, isBroken, type ScreenState } from "./screens.ts";

export interface TowerTierConfig {
  /** 축에서 TV 앞면까지의 거리 */
  radius: number;
  rows: number;
  scale: number;
}

/** 타워를 점프로 오르는 나선 계단의 설정. 값의 뜻은 config/tower.ts에 적어 두었습니다. */
export interface TowerStairsConfig {
  /** 맨 아래 구간의 첫 디딤돌이 놓이는 방향(라디안, 0이 +Z) */
  startAngle: number;
  /** 오르는 방향: 1이면 열 번호가 커지는 쪽, -1이면 반대쪽 */
  direction: 1 | -1;
  /** TV를 바깥으로 밀어내는 거리(m) */
  push: number;
  /** 턱에 올라선 자리에서 다음 구간의 첫 디딤돌까지 비워 두는 길이(m) */
  landing: number;
  /** 구간 사이를 불규칙하게 띄웁니다: landing에 더해, 구간마다 0~turn(라디안)을 시드 고정 난수로 더 돌아간 곳에 놓습니다. */
  wander?: { turn: number; seed: number };
}

export interface TowerConfig {
  tiers: readonly TowerTierConfig[];
  gap: number;
  plate: number;
  antenna: { radius: number; height: number };
  /** 없으면 계단을 만들지 않습니다. */
  stairs?: TowerStairsConfig;
  /** 없으면 큰 TV를 두지 않습니다. */
  big?: TowerBigConfig;
  /** 탑 밑의 둥근 계단식 받침(Phase 16a). 없으면 맨 아래 단이 바닥(y 0)에서 시작합니다. 값의 뜻은 config/tower.ts에 적어 두었습니다. */
  plinth?: TowerPlinthConfig;
}

export interface TowerPlinthConfig {
  count: number;
  rise: number;
  tread: number;
  lip: number;
}

/** 받침의 한 단: 축이 가운데인 원기둥(바닥 y 0에서 yMax까지). 아래 단일수록 반지름이 큽니다. */
export interface PlinthStep {
  index: number;
  radius: number;
  yMax: number;
}

/** 받침의 높이(맨 아래 단 TV가 서는 높이). 받침이 없으면 0 */
export function plinthTop(config: Pick<TowerConfig, "plinth">): number {
  return config.plinth ? config.plinth.count * config.plinth.rise : 0;
}

/** 받침의 단들(아래에서 위로). 맨 위 단의 반지름은 맨 아래 단 TV 앞면의 모서리 + lip입니다. */
export function towerPlinth(config: Pick<TowerConfig, "plinth">, tiers: readonly { outerRadius: number }[]): PlinthStep[] {
  const plinth = config.plinth;
  if (!plinth || tiers.length === 0) return [];
  const top = tiers[0].outerRadius + plinth.lip;
  return Array.from({ length: plinth.count }, (_, index) => ({
    index,
    radius: top + (plinth.count - 1 - index) * plinth.tread,
    yMax: (index + 1) * plinth.rise,
  }));
}

/** 축에서 radius만큼 떨어진 곳의 받침 윗면 높이(그 반지름을 덮는 가장 높은 단). 받침 바깥이면 0 */
export function plinthHeightAt(steps: readonly PlinthStep[], radius: number): number {
  let y = 0;
  for (const step of steps) if (step.radius >= radius) y = Math.max(y, step.yMax);
  return y;
}

/**
 * 축에서 radius만큼 떨어진 곳에 몸통 반지름 bodyRadius인 캐릭터를 세울 때, 받침의 한 단 위에 온전히 서도록 고친 반지름과 그 높이.
 * radius가 놓인 단의 디딤면(그 단의 반지름과 한 단 위의 반지름 사이) 안으로 몸을 넣습니다. 받침 바깥이면 그대로, 높이 0입니다.
 */
export function plinthGround(
  steps: readonly PlinthStep[],
  radius: number,
  bodyRadius: number,
): { radius: number; y: number } {
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    const inner = steps[i + 1]?.radius ?? 0;
    if (radius > step.radius || radius < inner) continue;
    const lo = inner + bodyRadius + STAND_MARGIN;
    const hi = step.radius - bodyRadius - STAND_MARGIN;
    return { radius: lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, radius)), y: step.yMax };
  }
  return { radius, y: 0 };
}

/** 큰 TV(2×2칸, 3×3칸짜리)의 설정. 값의 뜻은 config/tower.ts에 적어 두었습니다. */
export interface TowerBigConfig {
  double: number;
  triple: number;
  doubleMaxTier: number;
  tripleMaxTier: number;
  perTier: number;
  seed: number;
  /** 앞으로 내미는 2×2의 대수(맨 아래 단은 빼고)와 내미는 거리(m). 없으면 내밀지 않습니다. */
  pushedDouble?: number;
  push?: number;
}

/** 화면 개구부의 치수(scale = 1 기준)와, 섀시 중심에서 본 그 중심의 높이 */
export interface ScreenSize {
  width: number;
  height: number;
  centerY: number;
}

/** 큰 TV 한 대가 차지하는 칸: 한 단 안의 size×size칸. row와 column은 맨 아랫줄·첫 열입니다. */
export interface TowerBlock {
  tier: number;
  row: number;
  column: number;
  size: number;
  /** 벽에서 앞으로 내민 거리(m). 내밀지 않은 것은 0입니다. */
  pushed: number;
}

/** 섀시 바깥 치수(scale = 1 기준) */
export interface ChassisSize {
  width: number;
  height: number;
  depth: number;
}

export interface TowerTier {
  index: number;
  radius: number;
  /** 축에서 TV 앞면의 모서리까지. 충돌체와 턱 판의 반지름입니다. */
  outerRadius: number;
  scale: number;
  rows: number;
  /** 한 줄의 TV 대수 */
  columns: number;
  yMin: number;
  /** 턱 판의 윗면. 그 위에 다음 단이 놓이고 캐릭터가 섭니다. */
  yMax: number;
}

export interface TowerTv {
  /** `tw-<단>-<줄>-<열 두 자리>`. 단·줄은 아래에서 위로, 열은 정면(+Z)에서 시작해 위에서 볼 때 반시계 방향입니다. */
  id: string;
  tier: number;
  row: number;
  column: number;
  /** 섀시 중심. 계단의 디딤돌로 쓰는 TV는 밀려 나온 자리입니다. */
  position: [number, number, number];
  /** Y축 회전만 씁니다(화면이 바깥을 봄) */
  rotation: [number, number, number];
  scale: number;
  focusDistance: number;
  /** 계단의 디딤돌로 바깥으로 밀려 나온 거리(m). 제자리의 TV는 0입니다. */
  pushed: number;
  /** 가로세로 몇 칸을 차지하는지. 보통 TV는 1, 큰 TV는 2나 3입니다(id·row·column은 맨 아랫줄·첫 열의 칸). */
  size: number;
  /** 큰 TV 전용: C 키 대상 지점들(덮은 열마다 하나, 세계 좌표). 없으면 앞면 중심 한 점입니다. */
  targets?: Array<[number, number, number]>;
  /** 큰 TV 전용: 섀시의 바깥 폭(m) */
  width?: number;
}

/** 계단의 디딤돌 하나: 한 열의 아래 몇 줄을 함께 밀어낸 것 */
export interface TowerStep {
  /** 구간 안의 순서. 0이 가장 낮은 디딤돌입니다. */
  index: number;
  column: number;
  /** 아래에서부터 밀어낸 줄 수. 디딤돌의 높이는 줄 수 × TV 높이입니다. */
  rows: number;
  /** 밀어낸 TV의 id(아랫줄부터) */
  tvIds: string[];
  /** 그 열이 바라보는 방향(요). 나선이 이어지는 순서를 알 수 있게, 한 바퀴를 넘어도 0~2π로 접지 않습니다. */
  yaw: number;
  /** 축에서 밀려 나온 상자의 중심까지 */
  radius: number;
  halfWidth: number;
  halfDepth: number;
  yMin: number;
  /** 윗면의 높이. 캐릭터가 딛는 면입니다. */
  yMax: number;
}

/** 계단의 한 구간: 한 단을 오르는 디딤돌들 */
export interface TowerFlight {
  /** 디딤돌로 쓰는 TV가 속한 단. 이 구간을 오르면 그 단의 턱 위에 섭니다. */
  tier: number;
  direction: 1 | -1;
  /** 디딤돌이 서 있는 바닥의 높이(아래 단의 턱, 맨 아래 구간은 0) */
  base: number;
  /** 올라서는 턱의 높이 */
  top: number;
  /** 낮은 것부터 */
  steps: TowerStep[];
}

interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** 줌인할 때 카메라가 화면에서 떨어지는 거리의 기준(scale = 1). 실제 거리는 화면이 뷰포트에 들어오도록 더 늘어납니다. */
const FOCUS_DISTANCE = 1.4;
/** 서는 자리를 정할 때 벽이나 디딤돌에서 몸통 반지름보다 더 띄우는 거리(m) */
const STAND_MARGIN = 0.06;

/** 단별 치수와 한 줄의 대수 */
export function towerTiers(config: TowerConfig, chassis: ChassisSize): TowerTier[] {
  // 받침(Phase 16a)이 있으면 맨 아래 단은 받침 위에서 시작합니다.
  let y = plinthTop(config);
  return config.tiers.map((tier, index) => {
    const width = chassis.width * tier.scale;
    // 앞면이 반지름 radius인 원에 접하도록 둘러 세울 때, 이웃한 앞면이 겹치지 않는 가장 큰 대수
    const columns = Math.max(1, Math.floor(Math.PI / Math.atan((width + config.gap) / (2 * tier.radius))));
    const yMin = y;
    y += tier.rows * chassis.height * tier.scale + config.plate;
    return {
      index,
      radius: tier.radius,
      outerRadius: Math.hypot(tier.radius, width / 2),
      scale: tier.scale,
      rows: tier.rows,
      columns,
      yMin,
      yMax: y,
    };
  });
}

export function towerTvId(tier: number, row: number, column: number): string {
  return `tw-${tier}-${row}-${String(column).padStart(2, "0")}`;
}

/**
 * 타워를 점프로 오르는 나선 계단. 단마다 한 구간이고, 구간은 오르는 방향으로 이웃한 열의 TV를 밀어낸 디딤돌들입니다.
 * 디딤돌은 "줄 수 − 1"개이고 n번째는 아래 n줄을 밉니다(3줄짜리 단이면 한 대짜리와 두 대짜리, 그다음이 턱).
 *
 * 단마다 열 수가 달라 열 번호로는 이어 붙일 수 없으므로 각도로 정합니다. 한 구간의 마지막 디딤돌 방향(= 턱에 올라서는 자리)에서
 * 오르는 방향으로 landing만큼 지나, 처음 만나는 열이 다음 구간의 첫 디딤돌입니다.
 */
export function towerStairs(
  config: TowerConfig,
  chassis: ChassisSize,
  tiers: readonly TowerTier[] = towerTiers(config, chassis),
): TowerFlight[] {
  const stairs = config.stairs;
  if (!stairs) return [];
  const flights: TowerFlight[] = [];
  const wander = stairs.wander && stairs.wander.turn > 0 ? { random: seededRandom(stairs.wander.seed), turn: stairs.wander.turn } : null;
  let cursor = stairs.startAngle;
  for (const tier of tiers) {
    // 한 줄짜리 단은 그대로 더블점프로 오르는 높이라 디딤돌이 필요 없습니다.
    const count = Math.min(tier.rows - 1, tier.columns - 1);
    if (count < 1) continue;
    const pitch = (Math.PI * 2) / tier.columns;
    // cursor에서 오르는 방향으로 처음 만나는 열(감은 횟수까지 센 번호)
    const first = stairs.direction > 0 ? Math.ceil(cursor / pitch - 1e-9) : Math.floor(cursor / pitch + 1e-9);
    const steps = Array.from({ length: count }, (_, index): TowerStep => {
      const turn = first + stairs.direction * index;
      const column = ((turn % tier.columns) + tier.columns) % tier.columns;
      const rows = index + 1;
      return {
        index,
        column,
        rows,
        tvIds: Array.from({ length: rows }, (__, row) => towerTvId(tier.index, row, column)),
        yaw: turn * pitch,
        radius: tier.radius - (chassis.depth * tier.scale) / 2 + stairs.push,
        halfWidth: (chassis.width * tier.scale) / 2,
        halfDepth: (chassis.depth * tier.scale) / 2,
        yMin: tier.yMin,
        yMax: tier.yMin + rows * chassis.height * tier.scale,
      };
    });
    flights.push({ tier: tier.index, direction: stairs.direction, base: tier.yMin, top: tier.yMax, steps });
    const next = tiers[tier.index + 1];
    // 다음 구간은 올라선 자리에서 landing만큼 지난 곳부터입니다. wander가 있으면 구간마다 다른 만큼 더 돌아가,
    // 디딤돌이 가지런한 나선으로 이어지지 않고 흩어집니다(오르는 방향은 그대로라 턱을 따라 앞으로 걸으면 만납니다).
    const extra = wander ? wander.random() * wander.turn : 0;
    if (next) cursor = steps[steps.length - 1].yaw + stairs.direction * (stairs.landing / next.radius + extra);
  }
  return flights;
}

/**
 * 큰 TV(size×size칸)의 치수. 옆·위 베젤은 보통 TV와 같은 두께로 얇게 두고 아래 턱을 두껍게 해서, 화면 구멍을
 * 보통 TV와 같은 비율(4:3)로 유지합니다.
 *
 * 큰 TV는 "scale배로 키운 보통 TV"처럼 다룹니다. 화면 구멍이 보통 TV의 구멍을 scale배 한 것과 같은 자리에 오도록
 * 원점(originY: 섀시 상자의 중심에서 본 높이)을 잡아 두면, 화면 면·DOM 화면·테두리·줌인 자세가 보통 TV의 코드 그대로
 * 맞습니다. 섀시만 따로 그리고, 그 모양은 local(키우기 전의 치수)로 만듭니다.
 */
export function bigTvFrame(size: number, chassis: ChassisSize, screen: ScreenSize) {
  const width = size * chassis.width;
  const height = size * chassis.height;
  const bezel = (chassis.width - screen.width) / 2;
  const scale = (width - bezel * 2) / screen.width;
  const openingHeight = screen.height * scale;
  const originY = height / 2 - bezel - openingHeight / 2 - screen.centerY * scale;
  return {
    width,
    height,
    /** 화면이 보통 TV의 몇 배인지 */
    scale,
    /** 옆·위 베젤과 아래 턱의 두께(m) */
    bezel,
    chin: height - bezel - openingHeight,
    originY,
    local: { width: width / scale, height: height / scale, centerY: -originY / scale },
  };
}

/**
 * 큰 TV를 둘 자리를 시드 고정 난수로 고릅니다. 같은 설정이면 언제나 같은 자리입니다.
 * - 한 단 안에만 둡니다(단마다 열 수가 다르고 사이에 턱이 있습니다). 3×3은 단의 세 줄을 다 쓰고 2×2는 아래나 위의 두 줄을 씁니다.
 * - 계단의 디딤돌이 있는 열과 그 옆 열, 정면(0번 열)은 비워 둡니다. 계단과 빠른 메뉴의 타워 입구가 그대로입니다.
 * - 큰 TV끼리는 옆으로 한 칸 이상 띄우고, 한 단에 perTier대까지만 둡니다.
 */
export function placeBigTvs(
  config: TowerConfig,
  tiers: readonly TowerTier[],
  flights: readonly TowerFlight[],
): TowerBlock[] {
  const big = config.big;
  if (!big) return [];
  const random = seededRandom(big.seed);
  const taken = new Set<string>();
  const perTier = new Map<number, number>();
  const blocks: TowerBlock[] = [];
  const wrap = (tier: TowerTier, column: number) => ((column % tier.columns) + tier.columns) % tier.columns;
  const reserved = tiers.map((tier) => {
    const columns = new Set<number>([0]);
    for (const flight of flights) {
      if (flight.tier !== tier.index) continue;
      for (const step of flight.steps) for (const offset of [-1, 0, 1]) columns.add(wrap(tier, step.column + offset));
    }
    return columns;
  });

  const place = (size: number, count: number, maxTier: number) => {
    for (let placed = 0, attempt = 0; placed < count && attempt < count * 400; attempt++) {
      const tier = tiers[Math.floor(random() * (Math.min(maxTier, tiers.length - 1) + 1))];
      const row = size >= tier.rows ? 0 : Math.floor(random() * (tier.rows - size + 1));
      const column = Math.floor(random() * tier.columns);
      // 좁은 단에서 큰 TV 한 대가 둘레의 4분의 1을 넘게 차지하지 않게 합니다.
      if (size > tier.rows || tier.columns < size * 4 || (perTier.get(tier.index) ?? 0) >= big.perTier) continue;
      const columns = Array.from({ length: size }, (_, offset) => wrap(tier, column + offset));
      if (columns.some((item) => reserved[tier.index].has(item))) continue;
      const cells: string[] = [];
      let free = true;
      for (let dr = 0; dr < size && free; dr++) {
        // 옆으로 한 칸씩 더 살펴, 큰 TV끼리 붙지 않게 합니다.
        for (let dc = -1; dc <= size; dc++) {
          const key = `${tier.index}:${row + dr}:${wrap(tier, column + dc)}`;
          if (taken.has(key)) free = false;
          else if (dc >= 0 && dc < size) cells.push(key);
        }
      }
      if (!free) continue;
      cells.forEach((key) => taken.add(key));
      perTier.set(tier.index, (perTier.get(tier.index) ?? 0) + 1);
      blocks.push({ tier: tier.index, row, column, size, pushed: 0 });
      placed++;
    }
  };
  place(3, big.triple, big.tripleMaxTier);
  place(2, big.double, big.doubleMaxTier);

  // 2×2 몇 대는 벽에서 앞으로 내밉니다. 내민 TV는 그 앞의 턱을 막으므로, 맨 아래 단은 빼고(바닥에서는 막을 턱이 없어
  // 입체감이 덜합니다) 계단을 오르며 걷는 길(앞 구간에서 올라선 자리부터 이 단의 첫 디딤돌까지) 위에 있는 것도 뺍니다.
  const push = big.push ?? 0;
  if (push > 0 && (big.pushedDouble ?? 0) > 0) {
    const TAU = Math.PI * 2;
    const onPath = (block: TowerBlock) => {
      const from = flights.find((flight) => flight.tier === block.tier - 1);
      const to = flights.find((flight) => flight.tier === block.tier);
      if (!from || !to) return false;
      const tier = tiers[block.tier];
      const pitch = TAU / tier.columns;
      const center = (block.column + (block.size - 1) / 2) * pitch;
      // 큰 TV의 절반 폭에 한 칸의 여유를 더한 각도
      const half = (block.size / 2 + 1) * pitch;
      const start = from.steps[from.steps.length - 1].yaw;
      const length = to.direction * (to.steps[0].yaw - start);
      const along = (((to.direction * (center - start)) % TAU) + TAU) % TAU;
      if (along <= length + half || along >= TAU - half) return true;
      // 이 단의 디딤돌 바로 옆도 피합니다. 디딤돌과 내민 TV 사이에 한 칸만 남으면 그 칸 앞에서는 옆으로 비켜설 자리가 없습니다.
      return to.steps.some((step) => {
        const apart = Math.abs((((center - step.yaw) % TAU) + TAU + Math.PI) % TAU - Math.PI);
        return apart < (block.size / 2 + 2.5) * pitch;
      });
    };
    const candidates = blocks.filter((block) => block.size === 2 && block.tier >= 1 && !onPath(block));
    for (let index = candidates.length - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));
      [candidates[index], candidates[swap]] = [candidates[swap], candidates[index]];
    }
    for (const block of candidates.slice(0, big.pushedDouble)) block.pushed = push;
  }
  return blocks.sort((a, b) => a.tier - b.tier || a.row - b.row || a.column - b.column);
}

/**
 * 모든 타워 TV(순서는 단 → 줄 → 열)와 계단. 디딤돌로 쓰는 TV는 밀려 나온 자리에 놓이고,
 * 큰 TV가 덮은 칸에는 TV가 없습니다(큰 TV는 맨 아랫줄·첫 열의 칸 자리에 한 번 나옵니다).
 * 큰 TV를 두려면 화면 개구부의 치수(screen)가 필요합니다.
 */
export function buildTower(
  config: TowerConfig,
  chassis: ChassisSize,
  screen?: ScreenSize,
): { tiers: TowerTier[]; tvs: TowerTv[]; flights: TowerFlight[]; blocks: TowerBlock[] } {
  const tiers = towerTiers(config, chassis);
  const flights = towerStairs(config, chassis, tiers);
  const blocks = placeBigTvs(config, tiers, flights);
  if (blocks.length > 0 && !screen) throw new Error("큰 TV를 두려면 buildTower에 화면 개구부의 치수를 넘겨야 합니다.");
  const push = config.stairs?.push ?? 0;
  const stepIds = new Set(flights.flatMap((flight) => flight.steps.flatMap((step) => step.tvIds)));
  // 칸 → 그 칸에서 시작하는 큰 TV, 또는 큰 TV에 덮여 비는 칸(null)
  const covered = new Map<string, TowerBlock | null>();
  for (const block of blocks) {
    const columns = tiers[block.tier].columns;
    for (let dr = 0; dr < block.size; dr++) {
      for (let dc = 0; dc < block.size; dc++) {
        covered.set(towerTvId(block.tier, block.row + dr, (block.column + dc) % columns), dr === 0 && dc === 0 ? block : null);
      }
    }
  }
  const tvs: TowerTv[] = [];
  for (const tier of tiers) {
    const centerRadius = tier.radius - (chassis.depth * tier.scale) / 2;
    for (let row = 0; row < tier.rows; row++) {
      const y = tier.yMin + (row + 0.5) * chassis.height * tier.scale;
      for (let column = 0; column < tier.columns; column++) {
        const id = towerTvId(tier.index, row, column);
        const block = covered.get(id);
        if (block === null) continue;
        if (block && screen) {
          const frame = bigTvFrame(block.size, chassis, screen);
          const scale = frame.scale * tier.scale;
          const yaw = ((column + (block.size - 1) / 2) / tier.columns) * Math.PI * 2;
          // 평평한 앞면의 양 끝이 보통 TV의 모서리(단의 바깥 반지름)에 오도록 가운데를 들여 놓습니다.
          // 단 밖으로 나오는 부분이 없어 충돌체(원기둥)와 턱의 폭이 그대로입니다.
          // 내민 큰 TV만 벽의 앞면에서 pushed만큼 나옵니다(상자 충돌체는 bigColliders가 따로 만듭니다).
          const front =
            block.pushed > 0
              ? tier.radius + block.pushed
              : Math.sqrt(tier.outerRadius ** 2 - ((frame.width * tier.scale) / 2) ** 2);
          const radius = front - (chassis.depth * scale) / 2;
          const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
          tvs.push({
            id,
            tier: tier.index,
            row,
            column,
            position: [
              Math.sin(yaw) * radius,
              tier.yMin + (row + block.size / 2) * chassis.height * tier.scale + frame.originY * tier.scale,
              Math.cos(yaw) * radius,
            ],
            rotation: [0, yaw, 0],
            scale,
            focusDistance: FOCUS_DISTANCE * scale,
            pushed: block.pushed,
            size: block.size,
            width: frame.width * tier.scale,
            // 덮은 열마다 그 앞에 한 점. 높이는 덮은 맨 아랫줄의 중심이라, 그 자리에 있던 보통 TV와 같은 조건으로 골라집니다.
            targets: Array.from({ length: block.size }, (_, index) => {
              const aside = (index - (block.size - 1) / 2) * chassis.width * tier.scale;
              return [Math.sin(yaw) * front + right.x * aside, y, Math.cos(yaw) * front + right.z * aside];
            }),
          });
          continue;
        }
        // yaw 0이 +Z(시작 지점 쪽)라서 0번 열이 처음 화면의 정면에 옵니다.
        const yaw = (column / tier.columns) * Math.PI * 2;
        const pushed = stepIds.has(id) ? push : 0;
        tvs.push({
          id,
          tier: tier.index,
          row,
          column,
          position: [Math.sin(yaw) * (centerRadius + pushed), y, Math.cos(yaw) * (centerRadius + pushed)],
          rotation: [0, yaw, 0],
          scale: tier.scale,
          focusDistance: FOCUS_DISTANCE * tier.scale,
          pushed,
          size: 1,
        });
      }
    }
  }
  return { tiers, tvs, flights, blocks };
}

/**
 * 앞으로 내민 큰 TV마다 요 회전한 상자 하나. 계단의 디딤돌과 같은 모양의 충돌체라서 캐릭터가 부딪히고 그 위에 설 수 있습니다.
 * 상자는 내민 앞면에서 보통 TV 한 대의 깊이만큼이고, 뒤쪽은 단의 원기둥과 겹칩니다.
 */
export function bigColliders(tvs: readonly TowerTv[], tiers: readonly TowerTier[], chassis: ChassisSize): Collider[] {
  return tvs
    .filter((tv) => tv.size > 1 && tv.pushed > 0)
    .map((tv): Collider => {
      const tier = tiers[tv.tier];
      const yaw = tv.rotation[1];
      const halfZ = (chassis.depth * tier.scale) / 2;
      const radius = Math.hypot(tv.position[0], tv.position[2]) + (chassis.depth * tv.scale) / 2 - halfZ;
      const yMin = tier.yMin + tv.row * chassis.height * tier.scale;
      return {
        kind: "box",
        x: Math.sin(yaw) * radius,
        z: Math.cos(yaw) * radius,
        halfX: (tv.width ?? chassis.width * tier.scale) / 2,
        halfZ,
        yaw,
        yMin,
        yMax: yMin + tv.size * chassis.height * tier.scale,
      };
    });
}

/**
 * 단의 속 기둥(TV 뒤를 막는 원기둥)의 반지름. 그 단에서 가장 안쪽에 있는 화면 면보다 margin만큼 안쪽입니다.
 * 보통 TV만 있는 단은 "앞면 반지름 − 베젤 깊이 − margin"이고, 가운데를 들여 놓은 큰 TV가 있으면 그만큼 더 물립니다.
 */
export function tierCoreRadius(
  tier: TowerTier,
  tvs: readonly TowerTv[],
  chassis: ChassisSize,
  bezelDepth: number,
  margin = 0.05,
): number {
  let nearest = tier.radius - bezelDepth * tier.scale;
  for (const tv of tvs) {
    if (tv.tier !== tier.index) continue;
    // 화면 면의 가운데가 축에 가장 가깝습니다.
    nearest = Math.min(nearest, Math.hypot(tv.position[0], tv.position[2]) + (chassis.depth / 2 - bezelDepth) * tv.scale);
  }
  return nearest - margin;
}

/**
 * 단 안에서 섀시 중심이 높이 height(세계 좌표)에 가장 가까운 줄. 줄은 아래에서 위로 0부터 셉니다.
 * C 키가 눈높이에 가까운 줄을 고르는 것과 같은 기준이라, 빠른 메뉴의 타워 입구를 정할 때 씁니다.
 */
export function nearestRow(tier: TowerTier, chassis: ChassisSize, height: number): number {
  const row = Math.round((height - tier.yMin) / (chassis.height * tier.scale) - 0.5);
  return Math.min(tier.rows - 1, Math.max(0, row));
}

/**
 * 디딤돌마다 요 회전한 상자 하나(필드 TV와 같은 모양의 충돌체). 두 대를 함께 민 디딤돌은 두 대 높이의 상자 하나입니다.
 * 상자의 뒤쪽은 단의 원기둥과 겹칩니다. 겹쳐도 밀어내기와 착지 판정은 충돌체마다 따로 하므로 문제가 없습니다.
 */
export function stairColliders(flights: readonly TowerFlight[]): Collider[] {
  return flights.flatMap((flight) =>
    flight.steps.map(
      (step): Collider => ({
        kind: "box",
        x: Math.sin(step.yaw) * step.radius,
        z: Math.cos(step.yaw) * step.radius,
        halfX: step.halfWidth,
        halfZ: step.halfDepth,
        yaw: step.yaw,
        yMin: step.yMin,
        yMax: step.yMax,
      }),
    ),
  );
}

/** 단마다 원기둥 하나, 꼭대기의 안테나, 그리고 계단의 디딤돌 상자. 캐릭터 충돌과 카메라 가림 판정이 함께 씁니다. */
export function towerColliders(
  tiers: readonly TowerTier[],
  antenna: TowerConfig["antenna"],
  flights: readonly TowerFlight[] = [],
  /** 받침의 단(towerPlinth). 단마다 바닥부터 그 단 윗면까지의 원기둥이고, 윗면에 섭니다. */
  plinth: readonly PlinthStep[] = [],
): Collider[] {
  const colliders: Collider[] = tiers.map((tier) => ({
    kind: "cylinder",
    x: 0,
    z: 0,
    radius: tier.outerRadius,
    yMin: tier.yMin,
    yMax: tier.yMax,
  }));
  const top = tiers.at(-1)?.yMax ?? 0;
  colliders.push({ kind: "cylinder", x: 0, z: 0, radius: antenna.radius, yMin: top, yMax: top + antenna.height });
  colliders.push(...stairColliders(flights));
  colliders.push(...plinthColliders(plinth));
  return colliders;
}

/** 받침의 단(Phase 16a): 단마다 바닥부터 그 단 윗면까지의 원기둥. 디딤 턱(step)이라 땅에 선 캐릭터가 걸어서 올라섭니다(Phase 15b, CHARACTER.stepUp) */
export function plinthColliders(plinth: readonly PlinthStep[]): Collider[] {
  return plinth.map((step): Collider => ({ kind: "cylinder", x: 0, z: 0, radius: step.radius, yMin: 0, yMax: step.yMax, step: true }));
}

/**
 * 탈출로 탑이 무너진 뒤(towerDown)의 바탕 충돌체(Phase 17a): 필드 TV와 받침의 단. 탑의 단·안테나·디딤돌·큰 TV는 더미가 대신하고,
 * 받침은 그대로 남아(더미가 그 위에 쌓임) 그 위를 걷고 디딤 턱으로 오릅니다.
 */
export function collapsedColliders(field: readonly Collider[], plinth: readonly PlinthStep[]): Collider[] {
  return [...field, ...plinthColliders(plinth)];
}

/**
 * 계단 한 구간의 어귀: 첫 디딤돌의 옆(오르는 방향에서 보면 바로 앞), 디딤돌이 서 있는 바닥 위에서 오르는 방향을 봅니다.
 * 여기서 앞으로 가며 더블점프하면 첫 디딤돌에 올라섭니다.
 */
export function flightEntrance(flight: TowerFlight, tiers: readonly TowerTier[], character: { radius: number }): Spot {
  const first = flight.steps[0];
  const radius = tiers[flight.tier].outerRadius + character.radius + STAND_MARGIN;
  // 디딤돌의 옆면에서 몸통 반지름보다 조금 더 떨어지는 각도
  const aside = Math.asin(Math.min(1, (first.halfWidth + character.radius + STAND_MARGIN) / radius));
  const angle = first.yaw - flight.direction * aside;
  return {
    x: Math.sin(angle) * radius,
    y: flight.base,
    z: Math.cos(angle) * radius,
    // 축을 도는 방향(접선)이 오르는 방향입니다.
    yaw: angle + (flight.direction * Math.PI) / 2,
  };
}

/**
 * 타워 TV에 줌인하는 동안 캐릭터를 세워 두는 자리.
 * 맨 아래 단은 바닥에서 조금 떨어진 곳, 그 위 단은 바로 아래 단의 턱 위입니다(턱이 좁으면 바닥으로 대신합니다).
 * 디딤돌이 있는 열(밀려 나온 TV와 그 위의 TV)은 화면 앞의 턱을 디딤돌이 차지하고 있으므로, 같은 턱의 계단 어귀에 섭니다.
 */
export function towerStandPoint(
  tv: TowerTv,
  tiers: readonly TowerTier[],
  character: { radius: number; height?: number },
  groundStandOff: number,
  flights: readonly TowerFlight[] = [],
  /** 앞으로 내민 큰 TV의 상자(bigColliders). 화면 앞의 턱이 이것에 막혀 있으면 그 옆에 섭니다. */
  obstacles: readonly Collider[] = [],
  /** 받침의 단(towerPlinth). 바닥에 설 자리가 받침 위면 그 단의 디딤면 안, 그 단의 높이에 섭니다. */
  plinth: readonly PlinthStep[] = [],
): Spot {
  const yaw = tv.rotation[1];
  const below = tiers[tv.tier - 1];
  // 맨 아래 단의 밀려 나온 TV는 그만큼 더 물러나, 화면에서 떨어진 거리가 다른 TV와 같습니다.
  let radius = tiers[0].outerRadius + groundStandOff + (below ? 0 : tv.pushed);
  let y = 0;
  if (below) {
    const inner = tiers[tv.tier].outerRadius + character.radius + STAND_MARGIN;
    const outer = below.outerRadius - character.radius;
    if (inner <= outer) {
      // 앞으로 내민 큰 TV가 화면 앞의 턱을 차지하고 있으면(그 TV 자신, 그 위아래의 TV, 바로 옆의 TV), 같은 턱에서
      // 그 상자의 옆에 서서 상자 쪽(턱을 따라가는 방향)을 봅니다. 계단 어귀에 서는 것과 같은 방식입니다.
      const head = below.yMax + (character.height ?? 1.7);
      const blocker = obstacles.find(
        (box) =>
          box.kind === "box" &&
          box.yMax > below.yMax &&
          box.yMin < head &&
          separation(box, Math.sin(yaw) * inner, Math.cos(yaw) * inner, character.radius) !== null,
      );
      if (blocker && blocker.kind === "box") {
        const aside = Math.asin(Math.min(1, (blocker.halfX + character.radius + STAND_MARGIN) / inner));
        const angle = blocker.yaw - aside;
        return { x: Math.sin(angle) * inner, y: below.yMax, z: Math.cos(angle) * inner, yaw: angle + Math.PI / 2 };
      }
      const flight = flights.find((item) => item.tier === tv.tier && item.steps.some((step) => step.column === tv.column));
      if (flight) return flightEntrance(flight, tiers, character);
      radius = inner;
      y = below.yMax;
    }
  }
  if (y === 0) ({ radius, y } = plinthGround(plinth, radius, character.radius));
  // 화면(바깥을 봄)의 반대, 즉 축을 바라보고 섭니다.
  return { x: Math.sin(yaw) * radius, y, z: Math.cos(yaw) * radius, yaw: yaw + Math.PI };
}

/**
 * 타워 TV의 옆자리: 줌인하며 서는 자리에서 축을 중심으로 offset만큼 돌아간 곳(좁은 턱 위에서도 턱을 벗어나지 않습니다).
 * NPC가 워프해 오는 자리입니다. 전처럼 열 번호가 커지는 쪽이 먼저이고, 그 자리가 디딤돌에 걸리면 반대쪽에 섭니다.
 */
export function towerSidePoint(
  tv: TowerTv,
  tiers: readonly TowerTier[],
  character: { radius: number; height: number },
  groundStandOff: number,
  offset: number,
  flights: readonly TowerFlight[] = [],
  /** 디딤돌 말고 더 피해야 할 상자(내민 큰 TV) */
  obstacles: readonly Collider[] = [],
  plinth: readonly PlinthStep[] = [],
): Spot {
  const stand = towerStandPoint(tv, tiers, character, groundStandOff, flights, obstacles, plinth);
  const radius = Math.hypot(stand.x, stand.z);
  const angle = Math.atan2(stand.x, stand.z);
  const turn = Math.min(offset / Math.max(radius, 1e-6), 0.8);
  const boxes = [...stairColliders(flights), ...obstacles].filter(
    (box) => box.yMax > stand.y && box.yMin < stand.y + character.height,
  );
  const spot = (around: number) => ({ x: Math.sin(angle + around) * radius, z: Math.cos(angle + around) * radius });
  const clear = (around: number) => {
    const { x, z } = spot(around);
    return boxes.every((box) => separation(box, x, z, character.radius) === null);
  };
  const { x, z } = spot(clear(turn) ? turn : -turn);
  return { x, y: stand.y, z, yaw: Math.atan2(-x, -z) };
}

/** 시드로 정해지는 난수(mulberry32). 0 이상 1 미만의 값을 냅니다. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ScreenMix {
  /** 종류별 비율(0~1). static(지지직)과 broken(깨짐)은 없으면 0입니다. 남는 몫이 꺼진 화면입니다. */
  mix: { gradient: number; trend: number; static?: number; broken?: number };
  maxTrends: number;
  seed: number;
}

/** 큰 TV의 화면 규칙: 3×3은 전부 Trend, 2×2는 brokenDouble대가 깨짐이고 나머지의 trendShare가 Trend, 그 밖은 gradient */
export interface BigScreens {
  /** 큰 TV의 id → 칸 수(2, 3) */
  sizes: Record<string, number>;
  brokenDouble: number;
  trendShare: number;
}

export interface TowerScreens {
  /** 처음 화면(TV id → 내용) */
  initial: Record<string, ScreenState>;
  /** 처음에 꺼져 있던 TV를 켰을 때 띄울 화면 */
  wake: Record<string, ScreenState>;
}

/**
 * 타워 TV의 처음 화면을 정합니다. gradient는 종류별로 같은 수(차이 1 이하)를 쓰고, Trend, 지지직, 깨짐, 꺼진 화면을
 * 섞어 시드 고정 셔플로 흩어 놓습니다. 영상 목록이 대수보다 짧으면 돌려 씁니다.
 *
 * 자리를 gradient → Trend → 지지직 → 깨짐 → 꺼짐 순으로 채운 뒤 섞으므로, 지지직과 깨짐의 비율을 바꿔도
 * gradient와 Trend가 놓이는 TV는 그대로이고 꺼진 화면의 몫에서만 덜어 냅니다.
 */
export function assignScreens(
  tvIds: readonly string[],
  gradientIds: readonly string[],
  trendVideoIds: readonly string[],
  { mix, maxTrends, seed }: ScreenMix,
  big?: BigScreens,
): TowerScreens {
  const total = tvIds.length;
  const trendCount = trendVideoIds.length > 0 ? Math.min(Math.round(total * mix.trend), maxTrends) : 0;
  const gradientCount = gradientIds.length > 0 ? Math.min(Math.round(total * mix.gradient), total - trendCount) : 0;

  const slots: ScreenState[] = [];
  for (let index = 0; index < gradientCount; index++) {
    slots.push({ kind: "gradient", gradientId: gradientIds[index % gradientIds.length] });
  }
  for (let index = 0; index < trendCount; index++) {
    slots.push({ kind: "youtube", videoId: trendVideoIds[index % trendVideoIds.length] });
  }
  const staticCount = Math.min(Math.round(total * (mix.static ?? 0)), total - slots.length);
  for (let index = 0; index < staticCount; index++) slots.push({ kind: "static" });
  const brokenCount = Math.min(Math.round(total * (mix.broken ?? 0)), total - slots.length);
  for (let index = 0; index < brokenCount; index++) slots.push({ kind: "broken", pattern: index % BROKEN_PATTERNS });
  while (slots.length < total) slots.push({ kind: "off" });

  // Fisher–Yates
  const random = seededRandom(seed);
  for (let index = slots.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [slots[index], slots[swap]] = [slots[swap], slots[index]];
  }

  // 큰 TV의 화면을 정해 둔 종류로 맞춥니다. 같은 종류를 띄운 보통 TV와 화면을 맞바꾸므로 종류별 대수는 그대로입니다.
  if (big) {
    const sizeOf = (index: number) => big.sizes[tvIds[index]] ?? 1;
    const triples = tvIds.flatMap((_, index) => (sizeOf(index) === 3 ? [index] : []));
    const doubles = tvIds.flatMap((_, index) => (sizeOf(index) === 2 ? [index] : []));
    for (let index = doubles.length - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));
      [doubles[index], doubles[swap]] = [doubles[swap], doubles[index]];
    }
    const broken = Math.min(big.brokenDouble, doubles.length);
    const trends = Math.round((doubles.length - broken) * big.trendShare);
    const wanted: Array<[number, ScreenState["kind"]]> = [
      ...triples.map((index): [number, ScreenState["kind"]] => [index, "youtube"]),
      ...doubles.map((index, order): [number, ScreenState["kind"]] => [
        index,
        order < broken ? "broken" : order < broken + trends ? "youtube" : "gradient",
      ]),
    ];
    for (const [index, kind] of wanted) {
      // 그 종류가 모자라면(영상 목록이 없을 때 등) gradient로 대신합니다. 큰 TV에 꺼진 화면은 남기지 않습니다.
      for (const want of kind === "gradient" ? [kind] : [kind, "gradient" as const]) {
        if (slots[index].kind === want) break;
        const from = Math.floor(random() * total);
        let donor = -1;
        for (let step = 0; step < total && donor < 0; step++) {
          const candidate = (from + step) % total;
          if (sizeOf(candidate) === 1 && slots[candidate].kind === want) donor = candidate;
        }
        if (donor < 0) continue;
        [slots[index], slots[donor]] = [slots[donor], slots[index]];
        break;
      }
    }
  }

  const initial: Record<string, ScreenState> = {};
  const wake: Record<string, ScreenState> = {};
  let woken = 0;
  tvIds.forEach((id, index) => {
    initial[id] = slots[index];
    if (slots[index].kind === "off" && gradientIds.length > 0) {
      wake[id] = { kind: "gradient", gradientId: gradientIds[woken++ % gradientIds.length] };
    }
  });
  return { initial, wake };
}

/**
 * 빠른 메뉴가 타워로 가는 입구로 쓸 TV를 한 줄에서 고릅니다: 정면(0번 열)에 가장 가까운, 켜져 있고 고장 나지 않은 화면.
 * 정면 TV가 꺼졌거나 깨졌으면 옆으로 한 칸씩 넓혀 찾습니다. 켜진 화면이 없으면 가장 가까운 고장 나지 않은 TV
 * (줌인해서 켤 수 있음)이고, 그 줄이 전부 고장이면 입구가 없습니다.
 *
 * columns는 그 단의 한 줄의 칸 수입니다. 큰 TV가 칸을 덮으면 줄의 TV 수가 칸 수보다 적어지므로,
 * "정면에서 몇 칸 떨어졌는지"는 TV 수가 아니라 칸 수로 셉니다.
 */
export function pickEntrance<T extends { id: string; column: number }>(
  row: readonly T[],
  screens: Record<string, ScreenState>,
  columns: number = row.length,
): T | undefined {
  const fromFront = (tv: T) => Math.min(tv.column, columns - tv.column);
  const nearestFirst = [...row].sort((a, b) => fromFront(a) - fromFront(b));
  const working = nearestFirst.filter((tv) => !isBroken(screens[tv.id]));
  return working.find((tv) => (screens[tv.id]?.kind ?? "off") !== "off") ?? working[0];
}
