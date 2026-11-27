// GUIDE(안내 NPC)의 말과 앞장서기(Phase 15b). 순수 계산이라 node --test로 검증합니다.
// - guideTopic: 지금 상황(시기·부하·깨기·안테나·점령·탈출) → 대사 묶음(config/guide.ts의 GUIDE_LINES)
// - advanceTalk: C를 누를 때마다 그 묶음의 다음 줄(마지막 줄은 되풀이). 묶음마다 어디까지 말했는지 기억합니다.
// - leadRoute·routeProject·leadStep: "따라오세요" 뒤 탑 계단 → 꼭대기 차단기 옆까지의 길과, 캐릭터보다 조금 앞서 걷다 기다리는 규칙

import { GUIDE_BUBBLE, GUIDE_LEAD, GUIDE_LINES, type GuideLine, type GuideTopic } from "../config/guide.ts";

export interface GuideContext {
  /** 미래 세계(7a 이상)인지, 7b 노이즈 중인지, 7c(조용해진 뒤)인지 */
  future: boolean;
  noise: boolean;
  quiet: boolean;
  escape: "idle" | "running" | "done";
  /** 부하 초과로 GUIDE가 파수꾼 노릇 중(머리 위 !) */
  sentinel: boolean;
  occupied: boolean;
  broke: boolean;
  /** 캐릭터가 꼭대기 차단기 앞(lib/escape의 atAntenna) */
  atAntenna: boolean;
}

/** 상황 → 대사 묶음. 앞의 것이 먼저입니다(탈출 > 파수꾼 > 점령 > 7c > 7b(안테나 > 깬 뒤 > 깨기 전) > 7a). 홀 시기는 null */
export function guideTopic(context: GuideContext): GuideTopic | null {
  if (context.escape === "running") return "escape";
  if (context.escape === "done") return "done";
  if (context.sentinel) return "sentinel";
  if (context.occupied) return "occupied";
  if (context.quiet) return "quiet";
  if (context.noise) {
    if (context.atAntenna) return "antenna";
    return context.broke ? "afterBreak" : "beforeBreak";
  }
  return context.future ? "first" : null;
}

/** 묶음마다 다음에 말할 줄 번호 */
export type TalkProgress = Partial<Record<GuideTopic, number>>;

export interface TalkStep {
  progress: TalkProgress;
  topic: GuideTopic | null;
  /** 이번에 말한 줄 번호와 줄(없으면 말없이 쳐다봄) */
  index: number;
  line: GuideLine | null;
}

/** C 한 번: 그 묶음의 다음 줄을 말하고 번호를 하나 올림(마지막 줄에 이르면 그 줄을 되풀이) */
export function advanceTalk(
  progress: TalkProgress,
  topic: GuideTopic | null,
  lines: Record<GuideTopic, readonly GuideLine[]> = GUIDE_LINES,
): TalkStep {
  if (!topic) return { progress, topic, index: -1, line: null };
  const list = lines[topic];
  if (list.length === 0) return { progress, topic, index: -1, line: null };
  const index = Math.min(progress[topic] ?? 0, list.length - 1);
  return { progress: { ...progress, [topic]: index + 1 }, topic, index, line: list[index] };
}

/** 말풍선이 떠 있는 시간(ms): 짧은 줄은 floor, 긴 줄은 글자 수만큼 더(GUIDE_BUBBLE). 줄이 없으면(말줄임표) floor */
export function speechMs(text: string | null, floor: number, config = GUIDE_BUBBLE): number {
  if (!text) return floor;
  return Math.max(floor, config.baseMs + text.length * config.msPerChar);
}

// ---------- 앞장서기 ----------

export interface RoutePoint {
  x: number;
  y: number;
  z: number;
}

interface StepLike {
  yaw: number;
  radius: number;
  yMax: number;
}

interface FlightLike {
  tier: number;
  direction: 1 | -1;
  base: number;
  top: number;
  steps: readonly StepLike[];
}

interface TierLike {
  outerRadius: number;
  yMax: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** 축 둘레 반지름 radius·높이 y에서 각 a0 → a1(부호 있는 차이 delta)을 arcStep으로 나눈 점들(a0은 빼고 a1은 넣음) */
function arc(a0: number, delta: number, radius: number, y: number, arcStep: number): RoutePoint[] {
  const n = Math.max(1, Math.ceil(Math.abs(delta) / arcStep));
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + (delta * (i + 1)) / n;
    return { x: Math.sin(a) * radius, y, z: Math.cos(a) * radius };
  });
}

/** 오르는 방향(direction)으로 a0 → a1의 각 차이. 반 바퀴 넘게 돌아야 하면 가까운 쪽 */
function turnToward(a0: number, a1: number, direction: 1 | -1): number {
  const short = wrap(a1 - a0);
  if (Math.sign(short) === direction || short === 0) return short;
  const long = short + direction * 2 * Math.PI;
  return Math.abs(long) <= 1.5 * Math.PI ? long : short;
}

/**
 * 앞장서 걷는 길: 시작 자리(땅) → 첫 계단 어귀 → 구간마다 디딤돌 윗면 → 그 단의 턱 위를 원호로 다음 구간 어귀 → … →
 * 꼭대기 턱에서 차단기(cut) 옆(besideCut만큼 비켜). 디딤돌은 TV를 밀어낸 상자라 그 가운데(반지름 radius)를 밟고,
 * 턱 위는 바로 위 단의 겉면에서 ledgeInset만큼 띄운 원호입니다. ground(r)는 그 반지름의 땅 높이(받침)입니다.
 */
export function leadRoute(
  from: { x: number; z: number },
  flights: readonly FlightLike[],
  tiers: readonly TierLike[],
  cut: { x: number; z: number },
  entrance: { x: number; z: number },
  ground: (radius: number) => number,
  config = GUIDE_LEAD,
): RoutePoint[] {
  const route: RoutePoint[] = [{ x: from.x, y: ground(Math.hypot(from.x, from.z)), z: from.z }];
  route.push({ x: entrance.x, y: ground(Math.hypot(entrance.x, entrance.z)), z: entrance.z });
  let angle = Math.atan2(entrance.x, entrance.z);
  flights.forEach((flight, f) => {
    for (const step of flight.steps) {
      route.push({ x: Math.sin(step.yaw) * step.radius, y: step.yMax, z: Math.cos(step.yaw) * step.radius });
      angle = step.yaw;
    }
    // 올라선 턱: 이 단(flight.tier)의 턱 위. 바로 위 단이 있으면 그 겉면과 이 단의 겉면 사이 가운데(둘 다 ledgeInset 안쪽으로),
    // 꼭대기 단이면 차단기와 같은 반지름의 원호
    const own = tiers[flight.tier];
    const upper = tiers[flight.tier + 1];
    const ledge = upper && own
      ? Math.min(own.outerRadius - config.ledgeInset, Math.max(upper.outerRadius + config.ledgeInset, (upper.outerRadius + own.outerRadius) / 2))
      : Math.hypot(cut.x, cut.z);
    route.push({ x: Math.sin(angle) * ledge, y: flight.top, z: Math.cos(angle) * ledge });
    const next = flights[f + 1];
    const goal = next?.steps[0] ? next.steps[0].yaw - next.direction * 0.35 : Math.atan2(cut.x, cut.z);
    route.push(...arc(angle, turnToward(angle, goal, next?.direction ?? flight.direction), ledge, flight.top, config.arcStep));
    angle = goal;
  });
  // 꼭대기: 차단기 앞에서 옆(접선 쪽)으로 비켜 섬
  const top = tiers.at(-1);
  if (top) {
    const a = Math.atan2(cut.x, cut.z);
    const r = Math.hypot(cut.x, cut.z);
    const side = a + config.besideCut / Math.max(r, 0.5);
    route.push({ x: Math.sin(side) * r, y: top.yMax, z: Math.cos(side) * r });
  }
  return route;
}

/** 길의 마디마다 처음부터의 길이(m, 수평 + 높이) */
export function routeLengths(route: readonly RoutePoint[]): number[] {
  const out = [0];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    out.push(out[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return out;
}

/** 길 위 길이 s의 점 */
export function routeAt(route: readonly RoutePoint[], lengths: readonly number[], s: number): RoutePoint & { yaw: number } {
  const total = lengths.at(-1) ?? 0;
  const t = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < route.length - 1 && lengths[i] < t) i++;
  const a = route[i - 1] ?? route[0];
  const b = route[i] ?? a;
  const span = (lengths[i] ?? 0) - (lengths[i - 1] ?? 0);
  const k = span > 1e-9 ? (t - lengths[i - 1]) / span : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
}

/** 캐릭터가 길 위 어디쯤인지(가장 가까운 마디 위의 점의 길이 s). 높이 차이는 두 배로 쳐서 다른 턱의 길에 붙지 않게 합니다 */
export function routeProject(route: readonly RoutePoint[], lengths: readonly number[], p: RoutePoint): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const flat = ex * ex + ez * ez;
    const k = flat > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / flat)) : 0;
    const qx = a.x + ex * k;
    const qy = a.y + (b.y - a.y) * k;
    const qz = a.z + ez * k;
    const d = Math.hypot(p.x - qx, 2 * (p.y - qy), p.z - qz);
    if (d < bestD) {
      bestD = d;
      best = lengths[i - 1] + k * (lengths[i] - lengths[i - 1]);
    }
  }
  return best;
}

export interface LeadState {
  /** GUIDE가 길 위에 있는 자리(길이 m)와 걷는 중인지 */
  s: number;
  walking: boolean;
}

/**
 * 한 프레임의 앞장서기: 캐릭터의 자리(길이 playerS)보다 ahead 앞을 목표로 걷되, 목표보다 앞서 있거나 캐릭터가 gap(곧은 거리)보다 멀면 기다림.
 * 기다리다 다시 걷는 것은 목표가 resume만큼 앞서야(깜빡임 없게). 길 끝(차단기 옆)에서 멈춥니다.
 */
export function leadStep(
  state: LeadState,
  input: { playerS: number; distance: number; total: number; dt: number },
  config = GUIDE_LEAD,
): LeadState & { arrived: boolean; waiting: boolean } {
  const goal = Math.min(input.total, input.playerS + config.ahead);
  const far = input.distance > config.gap;
  const lead = goal - state.s;
  const go = !far && (state.walking ? lead > 0.02 : lead > config.resume);
  const s = go ? Math.min(goal, state.s + config.speed * input.dt) : state.s;
  const arrived = s >= input.total - 0.05;
  return { s, walking: go && !arrived, arrived, waiting: !go && !arrived };
}
