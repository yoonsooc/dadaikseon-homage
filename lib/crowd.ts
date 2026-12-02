// 7b ① 봇 무리의 움직임. 봇마다 번호(id = 자리 번호)가 고정되어 하나씩 부를 수 있고(나중의 "봇이 하나씩 사라짐"), 캐릭터 둘레의 점령 정도를
// 순수 함수(occupancy)로 잽니다(나중의 "봇이 점령하면 캐릭터가 못 움직임"). three.js·React에 기대지 않아 node --test로 검증합니다.
//
// 그리는 쪽(components/canvas/Noise)은 매 프레임 setCrowdSize(진행률에서 나온 수) → stepCrowd를 부르고 x·y·z·heading·phase를 인스턴스 행렬로 씁니다.
// 캐릭터 가까이의 봇은 NoisePhysics(Rapier)가 맡아(physical 1) 그 자리를 써 넣고, stepCrowd는 그 봇을 옮기지 않습니다.
// 규칙: 봇은 캐릭터를 막지 않습니다. 캐릭터 둘레 clearance 안에 들어온 봇은 바로 밀려나고, 봇의 빠르기는 걷기보다 느립니다.

import { NOISE } from "../config/noise.ts";

/** 봇의 상태 */
export const BOT = {
  /** 아직 나오지 않음(그리지 않음) */
  dormant: 0,
  /**
   * 화면에서 나와 땅으로 내려오는 중. stepCrowd에 emerge(lib/screenBots의 길)를 주면 나온 뒤의 시각 age만의 함수로
   * 자리가 정해지고(age < 0이면 아직 화면 속에서 기다림, 그리지 않음), 주지 않으면 예전처럼 중력으로 떨어집니다.
   */
  falling: 1,
  /** 땅 위에서 걷거나 서 있음 */
  walking: 2,
  /** 없앤 봇(removeBot). restoreBots 전까지 다시 나오지 않음 */
  removed: 3,
} as const;

export interface Crowd {
  capacity: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  /** 몸이 보는 방위(rad, atan2(x, z)) */
  heading: Float32Array;
  /** 달리기 주기 안의 자리(0~1) */
  phase: Float32Array;
  /** 키 배율 */
  scale: Float32Array;
  /** falling 봇이 화면에서 나온 뒤의 시각(s). 0보다 작으면 아직 기다림 */
  age: Float32Array;
  state: Uint8Array;
  /** 1이면 물리(Rapier)가 자리를 씀 */
  physical: Uint8Array;
  /** 지금 나와 있어야 하는 수(setCrowdSize). 번호 < size 이고 removed가 아니면 나옴 */
  size: number;
  /** 공간 해시 */
  grid: { head: Int32Array; next: Int32Array; mask: number };
}

export function createCrowd(capacity: number): Crowd {
  const table = 1 << Math.max(6, Math.ceil(Math.log2(Math.max(1, capacity) * 2)));
  const scale = new Float32Array(capacity);
  const [s0, s1] = NOISE.bots.scale;
  for (let i = 0; i < capacity; i++) scale[i] = s0 + (s1 - s0) * fract(Math.sin(i * 12.9898 + 4.1) * 43758.5453);
  return {
    capacity,
    x: new Float32Array(capacity),
    y: new Float32Array(capacity),
    z: new Float32Array(capacity),
    vx: new Float32Array(capacity),
    vy: new Float32Array(capacity),
    vz: new Float32Array(capacity),
    heading: new Float32Array(capacity),
    phase: new Float32Array(capacity),
    scale,
    age: new Float32Array(capacity),
    state: new Uint8Array(capacity),
    physical: new Uint8Array(capacity),
    size: 0,
    grid: { head: new Int32Array(table).fill(-1), next: new Int32Array(capacity), mask: table - 1 },
  };
}

const fract = (v: number) => v - Math.floor(v);

/** 봇이 태어날 자리 */
export interface Spawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  state: typeof BOT.falling | typeof BOT.walking;
  /** falling 봇의 처음 시각(s). 음수면 그만큼 기다렸다가 나옴. 없으면 0 */
  age?: number;
}

/**
 * 나와 있어야 하는 수를 n으로 맞춥니다. 새로 나오는 봇은 spawn(id, burst)으로 자리를 받고(burst: 이번에 한꺼번에 나오는 수가 많음),
 * n 밖으로 밀려난 봇은 dormant로 돌아갑니다(되감기). removed인 봇은 건드리지 않습니다. 반환: 이번에 새로 나온 봇의 번호들
 */
export function setCrowdSize(crowd: Crowd, n: number, spawn: (id: number, burst: boolean) => Spawn, burstLimit: number = NOISE.bots.burst): number[] {
  const target = Math.max(0, Math.min(crowd.capacity, Math.floor(n)));
  const born: number[] = [];
  let fresh = 0;
  for (let i = 0; i < target; i++) if (crowd.state[i] === BOT.dormant) fresh++;
  const burst = fresh > burstLimit;
  for (let i = 0; i < crowd.capacity; i++) {
    const state = crowd.state[i];
    if (state === BOT.removed) continue;
    if (i < target) {
      if (state !== BOT.dormant) continue;
      const s = spawn(i, burst);
      crowd.x[i] = s.x;
      crowd.y[i] = s.y;
      crowd.z[i] = s.z;
      crowd.vx[i] = s.vx;
      crowd.vy[i] = s.vy;
      crowd.vz[i] = s.vz;
      crowd.heading[i] = s.heading;
      crowd.phase[i] = fract(i * 0.618034);
      crowd.age[i] = s.age ?? 0;
      crowd.state[i] = s.state;
      born.push(i);
    } else if (state !== BOT.dormant) {
      crowd.state[i] = BOT.dormant;
      crowd.physical[i] = 0;
    }
  }
  crowd.size = target;
  return born;
}

/** 봇 하나를 없앱니다(나중의 탈출 결말: "봇이 하나씩 사라짐"). 이미 없거나 범위 밖이면 false */
export function removeBot(crowd: Crowd, id: number): boolean {
  if (id < 0 || id >= crowd.capacity || crowd.state[id] === BOT.removed) return false;
  crowd.state[id] = BOT.removed;
  crowd.physical[id] = 0;
  return true;
}

/** 없앤 봇을 모두 되살립니다(다음 setCrowdSize에서 다시 태어남). 되살린 수를 돌려줍니다. */
export function restoreBots(crowd: Crowd): number {
  let count = 0;
  for (let i = 0; i < crowd.capacity; i++) {
    if (crowd.state[i] === BOT.removed) {
      crowd.state[i] = BOT.dormant;
      count++;
    }
  }
  return count;
}

/** 지금 나와 있는 봇(떨어지는 중 포함) 수 */
export function liveCount(crowd: Crowd): number {
  let count = 0;
  for (let i = 0; i < crowd.capacity; i++) if (crowd.state[i] === BOT.falling || crowd.state[i] === BOT.walking) count++;
  return count;
}

/** 나와 있는 봇의 번호 목록(나중에 하나씩 없앨 때 고르는 쪽이 씀). 캐릭터에서 먼 차례로 주면 바깥부터 사라집니다. */
export function liveIds(crowd: Crowd, fromX?: number, fromZ?: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < crowd.capacity; i++) if (crowd.state[i] === BOT.falling || crowd.state[i] === BOT.walking) ids.push(i);
  if (fromX === undefined || fromZ === undefined) return ids;
  const d = (i: number) => (crowd.x[i] - fromX) ** 2 + (crowd.z[i] - fromZ) ** 2;
  return ids.sort((a, b) => d(b) - d(a) || a - b);
}

/**
 * 점령 정도: (x, z)에서 반지름 radius 안에 땅 위에 선 봇 수와, 그 원을 꽉 채우는 수(봇 하나가 차지하는 넓이 area) 대비 비율.
 * 나중 Phase에서 비율이 문턱을 넘으면 캐릭터 이동을 잠급니다(occupationLocked). 지금은 재기만 합니다.
 */
export function occupancy(
  crowd: Crowd,
  x: number,
  z: number,
  radius: number,
  area: number = NOISE.bots.prewarm.area,
  /** 캐릭터 발의 높이(m). 주면 높이 차가 yRange보다 큰 봇은 세지 않습니다(탑 위의 캐릭터를 땅의 봇이 점령하지 않게) */
  y?: number,
  yRange = OCCUPY_Y_RANGE,
): { count: number; ratio: number } {
  const r2 = radius * radius;
  let count = 0;
  for (let i = 0; i < crowd.capacity; i++) {
    if (crowd.state[i] !== BOT.walking) continue;
    if (y !== undefined && Math.abs(crowd.y[i] - y) > yRange) continue;
    const dx = crowd.x[i] - x;
    const dz = crowd.z[i] - z;
    if (dx * dx + dz * dz <= r2) count++;
  }
  const capacity = Math.max(1, (Math.PI * r2) / area);
  return { count, ratio: count / capacity };
}

/** 점령을 셀 때 캐릭터 발과 봇 발의 높이 차 상한(m): 받침대(0.75m) 위는 세고, 탑의 단·계단 위(2m 넘음)는 세지 않습니다 */
export const OCCUPY_Y_RANGE = 1.6;

/**
 * 점령 잠금의 판정(나중 Phase용, 히스테리시스): 잠기지 않았으면 ratio ≥ lockAt에서 잠기고, 잠겼으면 ratio < releaseAt에서 풀립니다.
 */
export function occupationLocked(locked: boolean, ratio: number, lockAt = 0.8, releaseAt = 0.5): boolean {
  return locked ? ratio >= releaseAt : ratio >= lockAt;
}

/** 큰 점프(?era=, 빠른 스크롤)에서 한꺼번에 나온 봇이 바로 서는 자리: 캐릭터 둘레 원판에 고르게(해바라기 배치) */
export function prewarmSpot(id: number, n: number, cx: number, cz: number, config = NOISE.bots.prewarm): { x: number; z: number; heading: number } {
  const outer = Math.sqrt(config.inner ** 2 + (Math.max(1, n) * config.area) / Math.PI);
  const r = Math.sqrt(config.inner ** 2 + (outer ** 2 - config.inner ** 2) * ((id + 0.5) / Math.max(1, n)));
  const angle = id * 2.399963229728653;
  const x = cx + Math.sin(angle) * r;
  const z = cz + Math.cos(angle) * r;
  return { x, z, heading: Math.atan2(cx - x, cz - z) };
}

export interface CrowdTarget {
  x: number;
  z: number;
  /** 캐릭터가 땅 위에 있는지(턱 위에 올라가 있으면 봇은 밑에서 모이기만 함) */
  grounded: boolean;
  /**
   * 캐릭터에서 추적 카메라 쪽을 가리키는 수평 단위 벡터. 주면 그 방향의 부채꼴(viewCone) 안에 든 봇이 옆으로 비켜
   * 카메라와 캐릭터 사이가 비고, 무리가 화면 아래를 자갈 더미처럼 메우지 않습니다. 없으면 비키지 않습니다.
   */
  view?: { x: number; z: number };
  /** 화면에서 나오는 봇의 길. 주면 falling 봇은 이 길을 따라 내려오고, 없으면 중력으로 떨어집니다 */
  emerge?: EmergeFn;
  /** 걷는 봇이 딛는 바닥 높이(탑 밑 받침의 단 등). 없으면 늘 0 그대로 */
  ground?: (x: number, z: number) => number;
}

/** 화면에서 나오는 봇의 자리(emerge가 채움). done이면 땅에 닿아 무리에 들어감(vx·vz로 걷기 시작) */
export interface EmergePose {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** 클립 위상(0~1): 밀고 나올 때는 달리기, 떨어지는 동안은 공중제비 */
  phase: number;
  vx: number;
  vz: number;
  done: boolean;
}

/** 봇 번호와 나온 뒤의 시각(s) → 자리. 순수 함수여야 합니다(lib/screenBots의 emergePose) */
export type EmergeFn = (id: number, age: number, out: EmergePose) => void;

const POSE: EmergePose = { x: 0, y: 0, z: 0, heading: 0, phase: 0, vx: 0, vz: 0, done: false };

/** falling 봇 하나를 길(emerge)대로 dt만큼 옮김. 땅에 닿으면 walking으로 바꿈 */
function stepOne(crowd: Crowd, i: number, step: number, emerge: EmergeFn): void {
  const age = crowd.age[i] + step;
  crowd.age[i] = age;
  if (age < 0) return;
  emerge(i, age, POSE);
  crowd.x[i] = POSE.x;
  crowd.y[i] = POSE.y;
  crowd.z[i] = POSE.z;
  crowd.heading[i] = POSE.heading;
  crowd.phase[i] = POSE.phase;
  if (POSE.done) {
    crowd.y[i] = POSE.y;
    crowd.vx[i] = POSE.vx;
    crowd.vy[i] = 0;
    crowd.vz[i] = POSE.vz;
    crowd.state[i] = BOT.walking;
  }
}

/** 화면에서 나오는 봇만 옮김(탈출 결말처럼 무리의 걷기는 멈췄을 때). 걷는 봇은 건드리지 않습니다 */
export function stepEmerging(crowd: Crowd, dt: number, emerge: EmergeFn): void {
  if (!(dt > 0)) return;
  const step = Math.min(dt, 0.05);
  for (let i = 0; i < crowd.capacity; i++) if (crowd.state[i] === BOT.falling && !crowd.physical[i]) stepOne(crowd, i, step, emerge);
}

/** 아직 화면 속에서 기다리는 봇인지(그리지 않음) */
export function waiting(crowd: Crowd, i: number): boolean {
  return crowd.state[i] === BOT.falling && crowd.age[i] < 0;
}

const GRAVITY = 9.81;

function rebuildGrid(crowd: Crowd, cell: number): void {
  const { head, next, mask } = crowd.grid;
  head.fill(-1);
  for (let i = 0; i < crowd.capacity; i++) {
    if (crowd.state[i] !== BOT.walking) continue;
    const key = hashCell(Math.floor(crowd.x[i] / cell), Math.floor(crowd.z[i] / cell)) & mask;
    next[i] = head[key];
    head[key] = i;
  }
}

const hashCell = (cx: number, cz: number) => Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663);

/**
 * 한 스텝: 떨어지는 봇은 탄도(땅에 닿으면 걷기), 걷는 봇은 캐릭터 쪽으로 다가가되(arrive 안에서 멈춤) 이웃과 떨어지고(공간 해시),
 * 캐릭터 둘레 clearance 안이면 바로 밀려납니다. physical인 봇은 옮기지 않습니다(물리가 씀). 걷는 빠르기는 maxSpeed까지.
 */
export function stepCrowd(crowd: Crowd, target: CrowdTarget, dt: number, config = NOISE.bots): void {
  if (!(dt > 0)) return;
  const step = Math.min(dt, 0.05);
  const { cell, maxSpeed, accel, separation, separationStrength, clearance, arrive } = config;
  const cone = config.viewCone;
  const view = target.view;
  rebuildGrid(crowd, cell);
  const { head, next, mask } = crowd.grid;
  const sep2 = separation * separation;
  for (let i = 0; i < crowd.capacity; i++) {
    const state = crowd.state[i];
    if (state === BOT.falling) {
      if (crowd.physical[i]) continue;
      if (target.emerge) {
        stepOne(crowd, i, step, target.emerge);
        continue;
      }
      crowd.vy[i] -= GRAVITY * step;
      crowd.x[i] += crowd.vx[i] * step;
      crowd.y[i] += crowd.vy[i] * step;
      crowd.z[i] += crowd.vz[i] * step;
      crowd.phase[i] = fract(crowd.phase[i] + step);
      if (crowd.y[i] <= 0) {
        crowd.y[i] = 0;
        crowd.vy[i] = 0;
        crowd.vx[i] *= 0.3;
        crowd.vz[i] *= 0.3;
        crowd.state[i] = BOT.walking;
      }
      continue;
    }
    if (state !== BOT.walking || crowd.physical[i]) continue;
    const x = crowd.x[i];
    const z = crowd.z[i];
    // 다가가기(도착 감속)
    let dx = target.x - x;
    let dz = target.z - z;
    const dist = Math.hypot(dx, dz) || 1e-6;
    // 카메라 쪽 부채꼴 안이면 다가오지 않고 옆으로 비킴(가운데일수록 세게)
    let side = 0;
    if (view && dist < cone.reach && dist > 1e-3) {
      const along = -(dx * view.x + dz * view.z) / dist;
      if (along > cone.cos) side = ((along - cone.cos) / (1 - cone.cos)) * cone.strength;
    }
    // 멈추는 거리는 번호마다 다름(먼저 나온 봇이 안쪽): 번호 i의 봇은 i마리가 area씩 차지한 원판의 가장자리에서 멈춰,
    // 무리가 캐릭터 둘레에 고른 간격의 원판을 이룹니다(640마리가 한가운데로 몰려 자갈 더미처럼 뭉치던 것을 풂).
    const stop = Math.sqrt(arrive * arrive + (i * config.prewarm.area) / Math.PI);
    const want = dist <= stop || side > 0 ? 0 : Math.min(maxSpeed, (dist - stop) * 1.6);
    let ax = (dx / dist) * want - crowd.vx[i];
    let az = (dz / dist) * want - crowd.vz[i];
    if (side > 0) {
      // 부채꼴의 가운데 선에서 먼 쪽(가까운 가장자리)으로
      const sign = -dx * view!.z + dz * view!.x >= 0 ? 1 : -1;
      ax += view!.z * sign * side * maxSpeed;
      az += -view!.x * sign * side * maxSpeed;
    }
    ax *= accel;
    az *= accel;
    // 떨어지기(이웃 칸 9개)
    const cx = Math.floor(x / cell);
    const cz = Math.floor(z / cell);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        for (let j = head[hashCell(cx + ox, cz + oz) & mask]; j !== -1; j = next[j]) {
          if (j === i) continue;
          const ex = x - crowd.x[j];
          const ez = z - crowd.z[j];
          const d2 = ex * ex + ez * ez;
          if (d2 >= sep2 || d2 < 1e-10) continue;
          const d = Math.sqrt(d2);
          const push = ((separation - d) / separation) * separationStrength;
          ax += (ex / d) * push * maxSpeed;
          az += (ez / d) * push * maxSpeed;
        }
      }
    }
    let vx = crowd.vx[i] + ax * step;
    let vz = crowd.vz[i] + az * step;
    const speed = Math.hypot(vx, vz);
    if (speed > maxSpeed) {
      vx = (vx / speed) * maxSpeed;
      vz = (vz / speed) * maxSpeed;
    }
    let nx = x + vx * step;
    let nz = z + vz * step;
    // 캐릭터가 밀어냄(바닥에 있을 때만): clearance 안이면 원 밖으로 옮김
    if (target.grounded) {
      dx = nx - target.x;
      dz = nz - target.z;
      const d = Math.hypot(dx, dz);
      if (d < clearance) {
        const k = d > 1e-6 ? clearance / d : 0;
        nx = target.x + (d > 1e-6 ? dx * k : clearance * Math.sin(i));
        nz = target.z + (d > 1e-6 ? dz * k : clearance * Math.cos(i));
      }
    }
    crowd.x[i] = nx;
    crowd.z[i] = nz;
    if (target.ground) crowd.y[i] = target.ground(nx, nz);
    crowd.vx[i] = vx;
    crowd.vz[i] = vz;
    const moving = Math.hypot(vx, vz);
    // 몸은 움직이는 쪽, 거의 서 있으면 캐릭터 쪽을 봄
    const face = moving > config.idleSpeed ? Math.atan2(vx, vz) : Math.atan2(target.x - nx, target.z - nz);
    crowd.heading[i] = turnToward(crowd.heading[i], face, step * 8);
    crowd.phase[i] = fract(crowd.phase[i] + (moving / 1.14) * step);
  }
}

/** 방위 a를 b 쪽으로 최대 k(rad)만큼 돌림(짧은 쪽) */
export function turnToward(a: number, b: number, k: number): number {
  let d = b - a;
  d = ((((d + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return a + Math.max(-k, Math.min(k, d));
}
