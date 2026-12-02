// 7b의 오류 화면과 화면에서 나오는 봇. 7b 문·하늘 판을 대신합니다.
// - 오류 화면: 7b가 시작하면(진행률 0.70, mayShowThumbnail이 이미 false라 YouTube 화면은 gradient로 바뀐 뒤) 화면이 하나씩
//   우리 오류 그림으로 바뀝니다. 화면마다 바뀌는 l은 고정 난수의 차례라 진행률만의 함수이고, 되감으면 그대로 돌아갑니다.
// - 봇의 나오는 곳: 봇 번호 id가 태어나는 l(botBirth, noiseAt의 봇 수의 역)에 이미 오류로 바뀐 화면 가운데 하나. 하늘은 고정 난수(botSource),
//   탑은 태어날 때 캐릭터에게 가까운 화면(botSourceNear)이라 탑 위에 올라가 있어도 곁에서 나옵니다.
// - 나오는 차례: 1초에 기기별 rate마리까지 줄을 서서 나옵니다(queueEmerge). 빠르게 스크롤해도 한꺼번에 와르르 나오지 않습니다.
// - 길: 화면 면 안쪽에서 밀고 나와(push) 탑이면 뛰어내리고, 하늘이면 천천히 떠 내려와 땅에 닿습니다. 나온 뒤의 시각 age만의 함수(emergePose).
// node --test로 검증하므로 상대 경로 .ts만 import합니다.
import { NOISE } from "../config/noise.ts";
import { hash01, NOISE_START, noiseLocal } from "./noise.ts";
import type { EmergePose } from "./crowd.ts";

/** 오류 화면 차례의 설정(config/noise.ts의 errors.tower·sky) */
export interface ErrorScheduleConfig {
  start: number;
  span: number;
  curve: number;
  bias: number;
}

export interface ErrorSchedule {
  /** 화면 번호 → 오류로 바뀌는 l */
  at: Float64Array;
  /** 바뀌는 차례(화면 번호, at 오름차순) */
  order: number[];
  /** 봇이 나올 수 있는 화면만 바뀌는 차례로 */
  spawnOrder: number[];
}

/**
 * 화면 n장의 오류 차례. 봇이 나올 수 있는 화면(spawn)은 key에 bias를 곱해 먼저 바뀌고, 맨 첫 화면은 늘 봇이 나올 수 있는 화면입니다
 * (첫 봇이 태어날 때 나올 화면이 있게).
 */
export function errorSchedule(spawn: readonly boolean[], config: ErrorScheduleConfig, salt: number): ErrorSchedule {
  const n = spawn.length;
  const key = spawn.map((can, i) => hash01(i * 2654435 + salt) * (can ? config.bias : 1));
  const order = spawn.map((_, i) => i).sort((a, b) => key[a] - key[b] || a - b);
  const first = order.findIndex((i) => spawn[i]);
  if (first > 0) order.unshift(...order.splice(first, 1));
  const at = new Float64Array(n);
  order.forEach((screen, rank) => {
    at[screen] = config.start + config.span * (n > 1 ? rank / (n - 1) : 0) ** (1 / config.curve);
  });
  return { at, order, spawnOrder: order.filter((i) => spawn[i]) };
}

/** 진행률 → 오류 차례를 재는 l. 7b 앞이면 −1(어느 화면도 오류가 아님) */
export function errorLocal(progress: number): number {
  return progress >= NOISE_START ? noiseLocal(progress) : -1;
}

/** at 오름차순의 목록(sorted)에서 l까지 바뀐 수 */
export function countUpTo(sorted: ArrayLike<number>, l: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= l) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 화면의 오류 그림 번호(0 ~ variants − 1) */
export function errorVariant(index: number, salt: number, variants: number = NOISE.errors.variants): number {
  return Math.floor(hash01(index * 7919 + salt) * variants) % variants;
}

/** 봇 id가 태어나는 l: botCount(l) > id가 되는 가장 이른 l(botCount = ⌊initial × 2^((l − firstAt) / doubleEvery)⌋의 역) */
export function botBirth(id: number, config = NOISE.bots): number {
  if (id < config.initial) return config.firstAt;
  return config.firstAt + config.doubleEvery * Math.log2((id + 1) / config.initial);
}

/** 하늘 화면에서 나오는 봇인지(다섯째마다) */
export function fromSky(id: number, every: number = NOISE.bots.skyEvery): boolean {
  return id % every === every - 1;
}

/** 봇 id가 태어날 때 이미 오류로 바뀐, 봇이 나올 수 있는 화면 수(spawnOrder의 앞 k개, 적어도 1) */
function switchedCount(id: number, schedule: ErrorSchedule, config: typeof NOISE.bots): number {
  const list = schedule.spawnOrder;
  const birth = botBirth(id, config);
  let k = 0;
  while (k < list.length && schedule.at[list[k]] <= birth) k++;
  return Math.max(1, k);
}

/** 봇 id가 나오는 화면: 태어날 때 이미 오류로 바뀐 화면(spawnOrder의 앞쪽) 가운데 고정 난수로 하나(하늘 화면) */
export function botSource(id: number, schedule: ErrorSchedule, config = NOISE.bots): number {
  const list = schedule.spawnOrder;
  if (list.length === 0) return -1;
  const k = switchedCount(id, schedule, config);
  return list[Math.floor(hash01(id * 977 + 5) * k) % k];
}

/**
 * 봇 id가 나오는 탑 화면: 태어날 때 이미 오류로 바뀐 화면 가운데 캐릭터(at)에게 가장 가까운 near대에서 고정 난수로 하나.
 * 캐릭터가 탑 높이 올라가 있어도 곁의 화면에서 나와 뛰어내리므로 떨어지는 봇이 화면에 들어옵니다. 화면이 없으면 -1
 */
export function botSourceNear(
  id: number,
  schedule: ErrorSchedule,
  anchors: ReadonlyArray<{ x: number; y: number; z: number }>,
  at: { x: number; y: number; z: number },
  near: number = NOISE.emerge.near,
  config = NOISE.bots,
): number {
  const list = schedule.spawnOrder;
  if (list.length === 0) return -1;
  const k = switchedCount(id, schedule, config);
  const n = Math.max(1, Math.min(near, k));
  // 가까운 n대(k는 많아야 수백이라 매번 훑음)
  const best: Array<[number, number]> = [];
  for (let j = 0; j < k; j++) {
    const a = anchors[list[j]];
    const d = (a.x - at.x) ** 2 + (a.y - at.y) ** 2 + (a.z - at.z) ** 2;
    if (best.length < n) best.push([d, list[j]]);
    else if (d < best[n - 1][0]) best[n - 1] = [d, list[j]];
    else continue;
    best.sort((p, q) => p[0] - q[0]);
  }
  return best[Math.floor(hash01(id * 977 + 5) * best.length) % best.length][1];
}

/**
 * 화면에서 나오는 차례: 줄(queue, 다음 봇이 나올 수 있는 가장 이른 시각)의 뒤에 서서 1초에 rate마리까지 나옵니다.
 * 봇마다 고정 난수 × jitter만큼 더 기다려 일정한 박자가 되지 않습니다. delay는 지금(now)부터 기다리는 시각(Spawn의 age는 그 음수)
 */
export function queueEmerge(queue: number, now: number, id: number, rate: number, config = NOISE.emerge): { delay: number; queue: number } {
  const start = Math.max(queue, now);
  const step = rate > 0 ? 1 / rate : 0;
  return { delay: start - now + hash01(id * 389 + 17) * config.jitter, queue: start + step };
}

/** 화면 하나의 자리: 화면 면 가운데와 바깥을 보는 단위 법선 */
export interface ScreenAnchor {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

/** 봇 하나의 길. 0 ~ push: 화면 안쪽(from) → 바깥(to), push ~ push + fall: 탑이면 포물선, 하늘이면 떠 내려옴 */
export interface EmergePath {
  sky: boolean;
  /** 밀고 나오는 시작점과 끝점 */
  from: [number, number, number];
  to: [number, number, number];
  push: number;
  /** 땅에 닿는 자리 */
  land: [number, number];
  fall: number;
  /** 탑: 뛰어오르는 처음 빠르기(m/s) */
  vy0: number;
  heading: number;
  /** 하늘: 떠 내려오며 살랑이는 위상 */
  sway: number;
}

const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** 탑 화면에서 나와 밑단 바깥(baseRadius + land)의 땅으로 뛰어내리는 길. 봇 발은 화면 가운데에서 0.3m 아래 */
export function towerPath(anchor: ScreenAnchor, id: number, baseRadius: number, config = NOISE.emerge): EmergePath {
  const h = Math.hypot(anchor.nx, anchor.nz) || 1;
  const nx = anchor.nx / h;
  const nz = anchor.nz / h;
  const feet = anchor.y - 0.3;
  const from: [number, number, number] = [anchor.x + nx * config.push.from, feet, anchor.z + nz * config.push.from];
  const to: [number, number, number] = [anchor.x + nx * config.push.to, feet, anchor.z + nz * config.push.to];
  const azimuth = Math.atan2(to[0], to[2]) + (hash01(id * 53 + 7) - 0.5) * 2 * config.land.turn;
  const r = baseRadius + config.land.inner + hash01(id * 61 + 11) * config.land.spread;
  const land: [number, number] = [Math.sin(azimuth) * r, Math.cos(azimuth) * r];
  const g = config.gravity;
  const free = Math.sqrt((2 * Math.max(0, feet)) / g);
  const fall = Math.min(config.drop.max, Math.max(config.drop.min, free * config.drop.stretch + config.drop.extra));
  const vy0 = (0.5 * g * fall * fall - feet) / fall;
  return { sky: false, from, to, push: config.push.seconds, land, fall, vy0, heading: Math.atan2(nx, nz), sway: 0 };
}

/** 하늘 화면에서 나와 걸어 다니는 영역 안(float.land)으로 떠 내려오는 길. 면 위의 흩어짐은 화면 크기(width·height)의 몫 */
export function skyPath(anchor: ScreenAnchor, width: number, height: number, id: number, config = NOISE.emerge): EmergePath {
  const { nx, ny, nz } = anchor;
  // 면 위의 두 방향: 수평(법선 × 위)과 그에 수직(법선 × 수평)
  let ux = -nz;
  let uz = nx;
  const uh = Math.hypot(ux, uz) || 1;
  ux /= uh;
  uz /= uh;
  const vx = ny * uz;
  const vy = nz * ux - nx * uz;
  const vz = -ny * ux;
  const a = (hash01(id * 71 + 3) - 0.5) * 2 * config.sky.spread * width;
  const b = (hash01(id * 73 + 9) - 0.5) * 2 * config.sky.spread * height;
  const cx = anchor.x + ux * a + vx * b;
  const cy = anchor.y + vy * b;
  const cz = anchor.z + uz * a + vz * b;
  const push = config.sky.push;
  const from: [number, number, number] = [cx + nx * push.from, cy + ny * push.from, cz + nz * push.from];
  const to: [number, number, number] = [cx + nx * push.to, cy + ny * push.to, cz + nz * push.to];
  const [r0, r1] = config.float.land;
  const azimuth = Math.atan2(to[0], to[2]) + (hash01(id * 79 + 1) - 0.5) * 0.5;
  const r = r0 + hash01(id * 83 + 2) * (r1 - r0);
  const land: [number, number] = [Math.sin(azimuth) * r, Math.cos(azimuth) * r];
  const fall = config.float.base + config.float.perRootMeter * Math.sqrt(Math.max(0, to[1]));
  return { sky: true, from, to, push: push.seconds, land, fall, vy0: 0, heading: Math.atan2(nx, nz), sway: hash01(id * 89 + 4) * Math.PI * 2 };
}

/** 길의 나온 뒤 시각 age(s) → 자리. done이면 땅에 닿음(vx·vz는 걸어 나가는 빠르기) */
export function emergePose(path: EmergePath, age: number, out: EmergePose, config = NOISE.emerge): EmergePose {
  const { from, to, land } = path;
  if (age < path.push) {
    const k = ease(Math.max(0, age) / path.push);
    out.x = from[0] + (to[0] - from[0]) * k;
    out.y = from[1] + (to[1] - from[1]) * k;
    out.z = from[2] + (to[2] - from[2]) * k;
    out.heading = path.heading;
    out.vx = 0;
    out.vz = 0;
    out.done = false;
    return out;
  }
  const t = Math.min(path.fall, age - path.push);
  const s = t / path.fall;
  const dx = land[0] - to[0];
  const dz = land[1] - to[2];
  const d = Math.hypot(dx, dz) || 1;
  if (path.sky) {
    const k = ease(s);
    const sway = Math.sin(path.sway + t * 2.1) * config.float.sway * Math.sin(Math.PI * s);
    out.x = to[0] + dx * k + (-dz / d) * sway;
    out.z = to[2] + dz * k + (dx / d) * sway;
    out.y = to[1] * (1 - k);
    out.heading = path.heading + t * 1.3;
  } else {
    out.x = to[0] + dx * s;
    out.z = to[2] + dz * s;
    out.y = Math.max(0, to[1] + path.vy0 * t - 0.5 * config.gravity * t * t);
    out.heading = path.heading;
  }
  out.done = s >= 1;
  if (out.done) out.y = 0;
  out.vx = (dx / d) * config.walkOut;
  out.vz = (dz / d) * config.walkOut;
  return out;
}

/** 길 위의 봇 키 배율: 하늘 길이면 화면 높이에서 skyScale배 → 땅에서 1배, 탑 길이면 늘 1 */
export function emergeScale(path: EmergePath, y: number, config = NOISE.emerge): number {
  if (!path.sky || !(path.to[1] > 0)) return 1;
  const k = Math.min(1, Math.max(0, y / path.to[1]));
  return 1 + (config.skyScale - 1) * k;
}

/** 길 전체의 시각(s) */
export function emergeSeconds(path: EmergePath): number {
  return path.push + path.fall;
}
