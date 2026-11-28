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
  /** 디딤돌 상자의 반 깊이(축 방향, m). 몸을 탑 겉면 밖·디딤돌 윗면 안에 세울 때 씁니다 */
  halfDepth: number;
  /** 디딤돌 상자의 반 폭(접선 방향, m). 턱 위에서 디딤돌 옆에 서서 오를 때 그 옆면에서 떨어지는 거리 */
  halfWidth: number;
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

/** 길이 비켜 가야 하는 몸: 앞장서는 몸의 반지름(m)과 꼭대기 안테나 충돌 원기둥의 반지름(m) */
export interface LeadBody {
  radius: number;
  spire: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const at = (angle: number, radius: number, y: number): RoutePoint => ({ x: Math.sin(angle) * radius, y, z: Math.cos(angle) * radius });

/**
 * 축 둘레의 원호를 걸을 꼭짓점 반지름: 꼭짓점 사이 곧은 마디의 가운데(반지름 × cos(반 각))도 lo 밖에 있도록 하고, hi 안에서 그 둘의 가운데.
 * 자리가 lo보다 좁으면 lo(벽 속보다 턱 끝에 걸치는 쪽)를 씁니다.
 */
function arcRadius(lo: number, hi: number, arcStep: number): number {
  const inner = lo / Math.cos(arcStep / 2);
  return hi > inner ? (inner + hi) / 2 : inner;
}

/** 축 둘레 반지름 radius·높이 y에서 각 a0 → a1(부호 있는 차이 delta)을 arcStep 이하로 나눈 점들(a0은 빼고 a1은 넣음) */
function arc(a0: number, delta: number, radius: number, y: number, arcStep: number): RoutePoint[] {
  const n = Math.max(1, Math.ceil(Math.abs(delta) / arcStep));
  return Array.from({ length: n }, (_, i) => at(a0 + (delta * (i + 1)) / n, radius, y));
}

/** 오르는 방향(direction)으로 a0 → a1의 각 차이. 반 바퀴 넘게 돌아야 하면 가까운 쪽 */
function turnToward(a0: number, a1: number, direction: 1 | -1): number {
  const short = wrap(a1 - a0);
  if (Math.sign(short) === direction || short === 0) return short;
  const long = short + direction * 2 * Math.PI;
  return Math.abs(long) <= 1.5 * Math.PI ? long : short;
}

/**
 * 땅 위 곧은 길 a → b(a는 빼고 b는 넣음). 받침의 단 높이(ground)가 바뀌는 곳마다 바뀌기 직전 자리(sample 간격)를 마디로 넣어,
 * settle이 거기서 디딤 턱처럼 오르내리게 합니다.
 */
function groundLine(a: RoutePoint, b: { x: number; z: number }, ground: (radius: number) => number, sample: number): RoutePoint[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / sample));
  const out: RoutePoint[] = [];
  let last = { x: a.x, y: a.y, z: a.z };
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const z = a.z + ((b.z - a.z) * i) / n;
    const y = ground(Math.hypot(x, z));
    if (Math.abs(y - last.y) > 1e-6 && i > 1) out.push(last);
    last = { x, y, z };
  }
  out.push(last);
  return out;
}

/**
 * 오르내림을 디딤 턱처럼: 마디 a → b에서 높이가 오르면 a 자리에서 먼저 오른 뒤 옆으로(오른 높이에서 b로),
 * 내려가면 b 자리까지 옆으로 간 뒤 내려섭니다. 그래서 길 위 어느 점도 그 아래 설 면(턱·디딤돌·받침)보다 낮지 않습니다.
 */
function settle(route: readonly RoutePoint[]): RoutePoint[] {
  const out: RoutePoint[] = [];
  for (const p of route) {
    const prev = out.at(-1);
    if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-6) {
      if (p.y > prev.y + 1e-6) out.push({ x: prev.x, y: p.y, z: prev.z });
      else if (p.y < prev.y - 1e-6) out.push({ x: p.x, y: prev.y, z: p.z });
    }
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) > 1e-6) out.push(p);
  }
  return out;
}

/**
 * 앞장서 걷는 길(Phase 15b, 17a에서 탑을 뚫지 않게 고침): 시작 자리(땅) → 맨 아래 단과 첫 계단 디딤돌 바깥의 원호로 탑을 돌아 → 첫 계단 어귀 →
 * 구간마다 디딤돌 윗면 → 그 단의 턱 위를 원호로 다음 구간 어귀 → … → 꼭대기 턱에서 차단기(cut) 옆(besideCut만큼 떨어져).
 * 몸(body.radius)이 늘 단의 원기둥·안테나에서 clearance 넘게 떨어지게 둡니다:
 * - 디딤돌: 그 단의 겉면 밖과 디딤돌 바깥 끝 사이 가운데. 턱 위: 바로 위 단(꼭대기면 안테나)의 겉면 밖과 이 단의 겉면 안 사이 가운데.
 * - 원호는 꼭짓점 사이 곧은 마디가 안쪽으로 파고들어도 벽에 닿지 않게 꼭짓점을 조금 바깥에 둡니다(arcRadius).
 * - 오르내림은 settle로 디딤 턱처럼(먼저 오르고 옆으로). ground(r)는 그 반지름의 땅 높이(받침의 단)입니다.
 */
export function leadRoute(
  from: { x: number; z: number },
  flights: readonly FlightLike[],
  tiers: readonly TierLike[],
  cut: { x: number; z: number },
  entrance: { x: number; z: number },
  ground: (radius: number) => number,
  config = GUIDE_LEAD,
  body: LeadBody = { radius: 0.24, spire: 0.6 },
): RoutePoint[] {
  const pad = body.radius + config.clearance;
  const start: RoutePoint = { x: from.x, y: ground(Math.hypot(from.x, from.z)), z: from.z };
  const route: RoutePoint[] = [start];
  // 땅: 맨 아래 단과 첫 구간 디딤돌의 바깥(ring)으로 나가거나 들어와, 그 반지름의 원호로 어귀의 방위까지 돈 뒤 어귀로 들어감
  const first = flights[0];
  const base = tiers[0]?.outerRadius ?? 0;
  const stepOut = Math.max(0, ...(first?.steps ?? []).map((s) => s.radius + s.halfDepth));
  const ring = Math.max(base, stepOut) + pad;
  const ringR = ring / Math.cos(config.arcStep / 2);
  const a0 = Math.atan2(from.x, from.z);
  const a1 = Math.atan2(entrance.x, entrance.z);
  const fromR = Math.hypot(from.x, from.z);
  // 처음부터 원호보다 바깥이고 어귀까지 곧게 가도 탑에 닿지 않으면 곧게
  const straightClear = (() => {
    const ex = entrance.x - from.x;
    const ez = entrance.z - from.z;
    const k = Math.max(0, Math.min(1, -(from.x * ex + from.z * ez) / Math.max(1e-9, ex * ex + ez * ez)));
    return Math.hypot(from.x + ex * k, from.z + ez * k) >= ring - 1e-6;
  })();
  const sample = 0.05;
  let cursor = start;
  const walk = (to: { x: number; z: number }) => {
    const next = groundLine(cursor, to, ground, sample);
    route.push(...next);
    cursor = route.at(-1)!;
  };
  if (!straightClear || fromR < ring) {
    const delta = wrap(a1 - a0);
    walk(at(a0, ringR, 0));
    for (const p of arc(a0, delta, ringR, 0, config.arcStep)) walk(p);
  }
  walk(entrance);

  let angle = a1;
  flights.forEach((flight, f) => {
    const own = tiers[flight.tier];
    // 디딤돌 사이를 곧게 건너는 마디가 안쪽으로 파고드는 몫(가장 벌어진 두 디딤돌의 반 각)
    const spread = flight.steps.reduce((m, step, i) => (i === 0 ? m : Math.max(m, Math.abs(wrap(step.yaw - flight.steps[i - 1].yaw)))), 0);
    for (const step of flight.steps) {
      // 디딤돌 윗면: 이 단의 겉면 밖(pad, 곧은 마디의 파고듦 포함)과 디딤돌 바깥 끝(clearance만큼 안) 사이
      const lo = ((own?.outerRadius ?? 0) + pad) / Math.cos(spread / 2);
      const hi = step.radius + step.halfDepth - config.clearance;
      route.push(at(step.yaw, hi > lo ? (lo + hi) / 2 : lo, step.yMax));
      angle = step.yaw;
    }
    // 올라선 턱: 이 단(flight.tier)의 턱 위. 바로 위 단(꼭대기면 안테나)의 겉면 밖과 이 단의 겉면 안 사이
    const upper = tiers[flight.tier + 1];
    const inner = (upper ? upper.outerRadius : body.spire) + pad;
    const ledge = arcRadius(inner, (own?.outerRadius ?? inner) - config.clearance, config.arcStep);
    route.push(at(angle, ledge, flight.top));
    const next = flights[f + 1];
    if (next?.steps[0]) {
      // 다음 구간 첫 디딤돌의 바로 앞(그 옆면에서 몸이 pad 넘게 떨어진 각, 적어도 0.35rad)에서 디딤돌 위로 오름
      const goal = next.steps[0].yaw - next.direction * Math.max(0.35, (next.steps[0].halfWidth + pad) / ledge);
      route.push(...arc(angle, turnToward(angle, goal, next.direction), ledge, flight.top, config.arcStep));
      angle = goal;
      return;
    }
    // 꼭대기: 턱 위의 원호로 차단기 앞까지 돌고, 차단기에서 besideCut만큼 떨어진 옆(오르던 방향 쪽)에 섬
    const cutA = Math.atan2(cut.x, cut.z);
    const cutR = Math.hypot(cut.x, cut.z);
    const cos = (ledge * ledge + cutR * cutR - config.besideCut * config.besideCut) / Math.max(1e-9, 2 * ledge * cutR);
    const side = cutA + flight.direction * (Math.abs(cos) <= 1 ? Math.acos(cos) : config.besideCut / Math.max(ledge, 0.5));
    route.push(...arc(angle, turnToward(angle, side, flight.direction), ledge, flight.top, config.arcStep));
  });
  return settle(route);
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
  // 오르내림(제자리에서 위아래) 마디는 방향이 없으므로 다음(없으면 앞) 옆으로 가는 마디의 방향을 봄
  let j = i;
  while (j < route.length - 1 && Math.hypot(route[j].x - route[j - 1].x, route[j].z - route[j - 1].z) < 1e-6) j++;
  while (j > 1 && Math.hypot(route[j].x - route[j - 1].x, route[j].z - route[j - 1].z) < 1e-6) j--;
  const u = route[j - 1] ?? a;
  const w = route[j] ?? b;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: Math.atan2(w.x - u.x, w.z - u.z) };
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
    const rise = b.y - a.y;
    // 제자리 오르내림 마디(Phase 17a)는 높이로 자리를 찾음
    const k = Math.max(0, Math.min(1, flat > 1e-9 ? ((p.x - a.x) * ex + (p.z - a.z) * ez) / flat : Math.abs(rise) > 1e-9 ? (p.y - a.y) / rise : 0));
    const qx = a.x + ex * k;
    const qy = a.y + rise * k;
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
