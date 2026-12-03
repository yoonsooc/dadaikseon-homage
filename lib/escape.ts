// 순수 계산: 깨기(X 길게)의 게이지와 금이 번지는 거리, 봇 점령 잠금, 안테나의 "신호 끊기" 뒤 탈출 결말의 시간표
// (화면이 위에서부터 깨짐 → 암전 → 탑이 무너짐 → 갇혀 있던 사람들이 나옴 → 봇이 하나씩 사라짐 → 질문), 무너진 TV 더미의 자세와 충돌체,
// 쓰러진 TV의 기울어진 상자를 걷기 충돌체(요 상자)로 어림하기, NPC의 안내 자리, 탈출 연출의 카메라.
// 탈출의 모든 모습은 연출 시작부터의 시각 E만의 함수라 건너뛰기·동작 줄이기(바로 끝 상태)·되감기(7b 앞에서 모두 지움)가 저절로 맞습니다.
// three.js·DOM에 기대지 않아 node --test로 검증합니다. 값은 config/escape.ts.

import { BREAK, ESCAPE, GUIDE, OCCUPY, PEOPLE } from "../config/escape.ts";
import type { Collider } from "./character.ts";
import { clamp01, hash01, lerp, rotate, smooth, type Quat, type Vec3 } from "./quat.ts";
import { TOWER } from "../config/tower.ts";
import { panelPick, type PanelConfig } from "./panels.ts";
import { plinthHeightAt, towerPlinth } from "./tower.ts";
import { curveAt, fieldHeight, findRoute, heightField, pathAt, routeOnField, smoothPath, type HeightField, type PathPoint } from "./people.ts";

export type EscapePhase = "idle" | "running" | "done";

const GRAVITY = 9.81;

// ---------- 깨기: 길게 누르기 ----------

export interface BreakKick {
  /** 카메라 자리 흔들림(m, 월드)과 시선 축 기울기(rad), 시야각 더하기(°) */
  offset: Vec3;
  roll: number;
  fov: number;
  /** 깬 화면의 번쩍임 세기(0~1)와 둘레 번짐의 배율(1부터) */
  flash: number;
  grow: number;
}

const NO_KICK: BreakKick = { offset: [0, 0, 0], roll: 0, fov: 0, flash: 0, grow: 1 };

/**
 * 깬 순간의 반응(BREAK.kick): 깬 뒤 age초만의 함수. 흔들림·기울기는 (1 − t/seconds)²로 줄고, 시야각은 순간 당겼다가 fovSeconds에 풀리며,
 * 번쩍임은 바로 켜졌다가 flash.seconds에 꺼지고 둘레 번짐은 그동안 grow배까지 퍼집니다. 동작 줄이기(reduced)에서는 번쩍임만 합니다.
 */
export function breakKick(age: number, reduced: boolean, config = BREAK.kick): BreakKick {
  const end = Math.max(config.seconds, config.fovSeconds, config.flash.seconds);
  if (!(age >= 0) || age >= end) return NO_KICK;
  const flashLeft = clamp01(1 - age / config.flash.seconds);
  const flash = config.flash.peak * flashLeft ** 1.5;
  if (reduced) return { ...NO_KICK, flash };
  const left = clamp01(1 - age / config.seconds) ** 2;
  const wave = (k: number, phase: number) => Math.sin(2 * Math.PI * config.frequency * k * age + phase);
  const amp = config.amplitude * left;
  const fovLeft = clamp01(1 - age / config.fovSeconds) ** 2;
  return {
    offset: [amp * wave(1, 0.3), amp * 0.7 * wave(1.13, 1.9), amp * 0.5 * wave(0.87, 2.7)],
    roll: config.roll * left * wave(0.91, 0.8),
    fov: config.fovKick * fovLeft,
    flash,
    grow: 1 + config.flash.grow * (1 - flashLeft * flashLeft),
  };
}

export interface HoldState {
  /** 게이지(0~1) */
  value: number;
  /** 한 번 터진 뒤 손을 뗄 때까지 다시 차지 않음 */
  latched: boolean;
}

export const HOLD_IDLE: HoldState = { value: 0, latched: false };

export type HoldTarget = keyof typeof BREAK.holdSeconds;

/** 길게 누르기 대상(탑 화면 깨기 screen, 차단기 신호 끊기 antenna)마다 누르고 있어야 하는 시간(s). 게이지·터치 버튼·안내가 함께 씀 */
export function holdSecondsFor(target: HoldTarget | null, config = BREAK): number {
  return config.holdSeconds[target ?? "screen"];
}

/**
 * 한 프레임의 길게 누르기. 대상이 있고(available) 누르고 있으면 holdSeconds 동안 0 → 1로 차고, 1에 닿는 프레임에 fired가 참입니다.
 * 떼거나 대상이 없어지면 바로 0. 터진 뒤에는 손을 뗄 때까지 다시 차지 않습니다(누른 채 다음 화면으로 걸어가도 저절로 깨지 않음).
 */
export function stepHold(state: HoldState, held: boolean, available: boolean, dt: number, holdSeconds: number = BREAK.holdSeconds.screen): { state: HoldState; fired: boolean } {
  if (!held) return { state: HOLD_IDLE, fired: false };
  if (state.latched || !available) return { state: { value: 0, latched: state.latched }, fired: false };
  const value = Math.min(1, state.value + Math.max(0, dt) / holdSeconds);
  if (value >= 1) return { state: { value: 0, latched: true }, fired: true };
  return { state: { value, latched: false }, fired: false };
}

/** 깬 화면에서 since초 뒤 금이 번진 거리(m). 버블의 근원이면 더 멀리 번집니다. */
export function crackRadius(since: number, source: boolean, config = BREAK): number {
  if (!(since >= 0)) return -1;
  return Math.min(source ? config.sourceRadius : config.radius, config.spreadSpeed * since);
}

// ---------- 봇 점령 잠금 ----------

export interface OccupyState {
  locked: boolean;
  /** 둘러싸인 채 서 있던 시간(s) */
  dwell: number;
}

export const OCCUPY_IDLE: OccupyState = { locked: false, dwell: 0 };

/**
 * 점령 잠금의 한 스텝. 노이즈가 없으면(7b 앞으로 되감음, 미래 전환·탈출 중) 바로 풀리고, 잠긴 뒤에는 그때까지 풀리지 않습니다(
 * "스크롤로 이전 탑 버전으로 되돌려야 풀린다"). 잠기려면 점령 비율이 lockAt 이상인 채 캐릭터가 stillSpeed보다 느리게 dwell초 있어야 합니다
 * (부지런히 걷는 사람은 봇이 걷기보다 느려 피할 수 있음).
 */
export function stepOccupation(
  state: OccupyState,
  sample: { active: boolean; ratio: number; speed: number; dt: number },
  config = OCCUPY,
): OccupyState {
  if (!sample.active) return OCCUPY_IDLE;
  if (state.locked) return state;
  const surrounded = sample.ratio >= config.lockAt && sample.speed < config.stillSpeed;
  const dwell = surrounded ? state.dwell + Math.max(0, sample.dt) : 0;
  return { locked: dwell >= config.dwell, dwell };
}

// ---------- 안테나 ----------

export interface TierLike {
  yMin: number;
  yMax: number;
  outerRadius: number;
}

/**
 * 캐릭터가 안테나 밑동의 차단기(CutBox) 앞에 섰는지: 맨 위 단의 턱 위(발 높이가 턱 − minDrop 이상)이고, 차단기의 기준점(CutPoint의 월드 x·z,
 * lib/panels의 antennaPoint)에서 수평으로 reach(m) 안. 안테나 뒤쪽에 서면 닿지 않습니다(그 전에는 축에서 2.2m 안 어디든).
 */
export function atAntenna(
  x: number,
  y: number,
  z: number,
  tiers: readonly TierLike[],
  cut: { x: number; z: number },
  config = ESCAPE.antenna,
): boolean {
  const top = tiers.at(-1);
  if (!top) return false;
  return y >= top.yMax - config.minDrop && Math.hypot(x - cut.x, z - cut.z) <= config.reach;
}

// ---------- 레버 당기기(캐릭터의 Pull 클립) ----------

export interface PullPose {
  /** Pull 클립의 시각(s)과 몫(0~1) */
  time: number;
  weight: number;
}

/**
 * 차단기 레버를 당기는 동작. gauge는 누르는 게이지(0~1), since는 끊은 뒤 지난 시간(E, 끊기 전이면 null).
 * 누르는 동안은 버팀 구간(0 ~ grip초)을 게이지대로, 끊은 뒤는 잡아 내림(grip ~ end초)을 E로 재생하고 rest초 머문 뒤 release초에 풉니다.
 */
export function pullPose(gauge: number, since: number | null, config = ESCAPE.antenna.pull): PullPose {
  if (since !== null && since >= 0) {
    const yank = config.end - config.grip;
    return { time: Math.min(config.end, config.grip + since), weight: 1 - smooth(clamp01((since - yank - config.rest) / config.release)) };
  }
  if (gauge > 0) return { time: config.grip * clamp01(gauge), weight: smooth(clamp01(gauge / config.grab)) };
  return { time: 0, weight: 0 };
}

/**
 * 레버를 당기는 동안 모습이 설 자리와 요: 레버 끝(grip)에서 차단기의 바깥 방향(탑 축 → cut)으로 stand(m) 떨어진 곳에서 탑 축 쪽을 봄.
 * 레버는 그 방향과 위를 잇는 면에서 돌므로 잡아 내리는 손이 레버를 따라갑니다. 몸의 자리(x, z, yaw)에서 weight만큼 그쪽으로 옮깁니다(몸의 자리·충돌은 그대로, 그리기만).
 */
export function pullStand(
  body: { x: number; z: number; yaw: number },
  grip: { x: number; z: number },
  cut: { x: number; z: number },
  weight: number,
  config = ESCAPE.antenna.pull,
): { x: number; z: number; yaw: number } {
  if (!(weight > 0)) return { x: body.x, z: body.z, yaw: body.yaw };
  const length = Math.hypot(cut.x, cut.z);
  const [ox, oz] = length > 1e-6 ? [cut.x / length, cut.z / length] : [0, 1];
  const face = Math.atan2(-ox, -oz);
  const turn = Math.atan2(Math.sin(face - body.yaw), Math.cos(face - body.yaw));
  return {
    x: lerp(body.x, grip.x + ox * config.stand, weight),
    z: lerp(body.z, grip.z + oz * config.stand, weight),
    yaw: body.yaw + turn * weight,
  };
}

// ---------- 시간표 ----------

const window01 = (e: number, [a, b]: readonly [number, number]) => clamp01((e - a) / (b - a));

/** 화면 전체 암전(0~1): 암전 구간의 앞 0.3초에 덮고 끝 0.35초에 걷힘 */
export function escapeShade(e: number, config = ESCAPE): number {
  const [a, b] = config.blackout;
  if (e <= a || e >= b) return 0;
  if (e < a + 0.3) return (e - a) / 0.3;
  if (e > b - 0.35) return (b - e) / 0.35;
  return 1;
}

/** 결말의 새벽(0~1): dawn.at 구간에 부드럽게 차고 그 뒤로는 1. 되감기·건너뛰기는 E만 보면 맞습니다 */
export function escapeDawn(e: number, config = ESCAPE): number {
  return smooth(window01(e, config.dawn.at));
}

export interface DawnSun {
  visible: boolean;
  /** 해 원반 가운데의 월드 자리(m) */
  position: Vec3;
  /** 떠오른 몫(0 지평선 아래 → 1 다 뜸) */
  lift: number;
}

/**
 * 새벽의 해: 캐릭터가 내려선 방위(azimuth, lib/escape의 escapeGroundSpot과 같은 atan2(x, z))의 반대편, 곧 무너진 탑 너머에서
 * 새벽이 sun.rise 구간을 지나는 동안 elevation[0]°(지평선 아래)에서 elevation[1]°까지 떠오릅니다. 새벽만의 함수입니다.
 */
export function dawnSun(dawn: number, azimuth: number, config = ESCAPE.dawn.sun): DawnSun {
  if (!(dawn > 0)) return { visible: false, position: [0, 0, 0], lift: 0 };
  const lift = smooth(window01(dawn, config.rise));
  const elevation = (lerp(config.elevation[0], config.elevation[1], lift) * Math.PI) / 180;
  const away = azimuth + Math.PI;
  const flat = Math.cos(elevation) * config.distance;
  return { visible: true, position: [Math.sin(away) * flat, Math.sin(elevation) * config.distance, Math.cos(away) * flat], lift };
}

/**
 * 미래 하늘 스크린(7c에 꺼진 섀시·어두운 유리, 7b의 복제 포함)이 보이는지. 새벽이 skyHide만큼 밝아지면 숨김:
 * 아직 어두운 하늘에 검은 상자가 묻혀 있을 때 사라져, 밝아진 새벽 하늘에 두꺼운 검은 네모로 남지 않음. 새벽만의 함수라 되감으면(새벽 0) 다시 보임
 */
export function skyScreensShown(dawn: number, config = ESCAPE): boolean {
  return dawn < config.dawn.skyHide;
}

/**
 * 필드 TV 앞에 어두운 유리(꺼진 화면)를 놓을지. 7c 질문과 탈출 중에는 꺼지고(quiet), 탈출 결말이 끝나면(escape "done")
 * 다시 켜집니다. 그때부터 필드 TV는 YouTube를 다시 보여 주므로(lib/youtubePolicy의 fieldMayShowThumbnail) 그 앞에 아무것도 두지 않습니다.
 */
export function fieldScreensDark(quiet: boolean, escape: string): boolean {
  return quiet && escape !== "done";
}

/**
 * 무너진 더미의 화면이 탑의 금 간 화면(바뀌는 순간과 같은 그림·색)에서 깨진 유리의 색과 남은 빛으로 섞이는 몫(0~1).
 * 무너지기 시작(collapse[0])부터 dawn.glass.fadeIn초에 걸쳐 단조롭게 오르므로 깜빡이지 않습니다
 */
export function rubbleGlass(e: number, config = ESCAPE): number {
  return smooth((e - config.collapse[0]) / config.dawn.glass.fadeIn);
}

/** 무너진 더미의 i번째 깨진 화면에 남은 빛이 있는지(결정적, 약 glowShare만큼) */
export function glassGlows(i: number, config = ESCAPE): boolean {
  return hash01(i * 7 + 3) < config.dawn.glass.glowShare;
}

/** 캐릭터를 땅으로 옮기고 카메라를 넓은 자리로 컷하는 시각(암전의 한가운데) */
export const escapeCutAt = (config = ESCAPE) => (config.blackout[0] + config.blackout[1]) / 2;

/** 탑(TvTower)을 숨기고 무너지는 더미로 바꾸는 시각 */
export const towerDownAt = (config = ESCAPE) => config.collapse[0];

/** 높이 y(꼭대기 top)의 화면이 깨지는 시각. 위에서부터 */
export function shatterAt(y: number, top: number, config = ESCAPE): number {
  const [a, b] = config.shatter;
  return a + (b - a) * clamp01(1 - y / Math.max(1e-6, top));
}

/** 땅의 자리: 캐릭터가 있던 방위로 groundDistance만큼(시작 화면처럼 탑을 바라봄) */
export function escapeGroundSpot(x: number, z: number, config = ESCAPE): { x: number; z: number; yaw: number } {
  const azimuth = Math.hypot(x, z) > 1e-3 ? Math.atan2(x, z) : 0;
  const d = config.groundDistance;
  return { x: Math.sin(azimuth) * d, z: Math.cos(azimuth) * d, yaw: azimuth + Math.PI };
}

// ---------- 무너지는 TV 더미 ----------

export interface TowerTvLike {
  position: Vec3;
  /** 화면이 보는 방위(rad) */
  yaw: number;
  /** TV의 배율. 큰 TV(2×2·3×3)는 이미 칸 수만큼 큰 값입니다(lib/tower의 bigTvFrame.scale) */
  scale: number;
  /** 몇 칸짜리 TV인지(보통 1, 큰 TV 2·3) */
  size: number;
  /**
   * 탑에 그려진 몸의 상자(배율 전 TV 로컬 좌표의 반 치수와 가운데, lib/escape의 rubbleBody). 없으면 옛 섀시 상자(가운데 원점).
   * 더미의 조각은 탑에 서 있던 몸 그대로(얇은 2026 패널)라 바뀌는 순간 모양이 같습니다.
   */
  body?: { half: Vec3; center: Vec3 };
}

/** 탑 TV 몸의 종류(lib/panels의 PanelBody와 같음) */
export type RubbleBodyKind = "flat" | "curved" | "block";

export interface RubblePanelConfig {
  flat: { width: number; height: number; screenZ: number; depth: number };
  curved: { width: number; height: number; screenZ: number; depth: number };
  bezel: number;
}

/**
 * 탑에 그려진 몸 하나의 상자(배율 전 TV 로컬). block(디딤돌·내민 큰 TV)은 옛 섀시 크기의 상자(가운데 원점)이고,
 * flat·curved는 그림 자리(picture, 가운데 = 유리 면)에 맞춘 얇은 패널(components/canvas/panelBodies의 fitPanel과 같은 식: 폭·높이는 베젤 안쪽이
 * 그림 자리와 같게 늘리고 깊이는 1배)입니다.
 */
export function rubbleBody(
  kind: RubbleBodyKind,
  chassis: ChassisLike,
  picture: { width: number; height: number; center: Vec3 },
  panels: RubblePanelConfig,
): { half: Vec3; center: Vec3 } {
  if (kind === "block") return { half: [chassis.width / 2, chassis.height / 2, chassis.depth / 2], center: [0, 0, 0] };
  const model = panels[kind];
  const width = (picture.width * model.width) / (model.width - panels.bezel * 2);
  const height = (picture.height * model.height) / (model.height - panels.bezel * 2);
  // 모델의 원점은 깊이의 가운데라 panelFit으로 옮긴 뒤 상자 가운데는 유리 면에서 screenZ만큼 뒤
  return { half: [width / 2, height / 2, model.depth / 2], center: [picture.center[0], picture.center[1], picture.center[2] - model.screenZ] };
}

export interface ChassisLike {
  width: number;
  height: number;
  depth: number;
}

/** 내려앉은 모습: 0 똑바로 섬, 1 화면이 하늘을 봄(뒤로 누움), 2 옆으로 누움 */
export type RestOrient = 0 | 1 | 2;

export interface RubblePlan {
  index: number;
  start: Vec3;
  yaw0: number;
  /** 떨어지기 시작하는 E */
  at: number;
  velocity: Vec3;
  /** 내려앉는 데 걸리는 시간(s) */
  duration: number;
  rest: { position: Vec3; yaw: number; pitch: number; roll: number; orient: RestOrient };
  /** 내려앉은 상자의 반 치수(요 회전 좌표계: x, 세로, z) */
  half: Vec3;
  /** 몸 상자의 반 치수(TV 로컬, 배율을 곱한 값, 눕기 전). 물리 몸(NoisePhysics)과 쉬는 상자(restingBox)가 씀 */
  box: Vec3;
  /**
   * 몸 상자의 가운데가 TV 원점에서 떨어진 자리(TV 로컬, 배율을 곱한 값). start·자세의 position은 이 상자의 가운데이고, 그리는 쪽은
   * 행렬 = T(position) · R · T(−offset) · S로 TV 원점을 되찾아 탑과 같은 몸·화면을 그립니다(떨어지기 전 행렬이 탑의 TV 행렬과 같음)
   */
  offset: Vec3;
}

/** 내려앉은 모습에 따른 요 좌표계의 반 치수(box: TV 로컬의 반 치수, 배율을 곱한 값) */
export function restHalf(box: Vec3, orient: RestOrient): Vec3 {
  const [w, h, d] = box;
  if (orient === 1) return [w, d, h];
  if (orient === 2) return [h, w, d];
  return [w, h, d];
}

/** 얇은 몸(깊이가 높이의 이 몫 아래)은 판처럼 눕힘(세우면 더미 위의 칼날 같은 벽이 됨) */
const THIN_BODY = 0.25;

/**
 * 탑 TV 목록을 더미의 입력으로(앱의 Escape와 테스트가 같은 길을 씀): 몸의 종류는 탑을 그리는 쪽과 같은 panelPick, 상자는 rubbleBody.
 * picture는 그림 자리(가운데는 패널 유리 면, components/canvas/panelBodies의 PICTURE)입니다.
 */
export function rubbleInput(
  tvs: readonly { id: string; position: Vec3; yaw: number; scale: number; size: number; pushed: number }[],
  chassis: ChassisLike,
  picture: { width: number; height: number; center: Vec3 },
  panels: RubblePanelConfig & PanelConfig,
): TowerTvLike[] {
  return tvs.map((tv) => ({
    position: tv.position,
    yaw: tv.yaw,
    scale: tv.scale,
    size: tv.size,
    body: rubbleBody(panelPick(tv, panels).body, chassis, picture, panels),
  }));
}

/** 무너진 단의 턱 판 높이: 단 i(0이 밑)가 주저앉은 뒤의 윗면. 판은 맨 아래 단의 밑(받침 윗면)부터 쌓입니다 */
export const plateTop = (i: number, tiers: readonly TierLike[], config = ESCAPE) => (tiers[0]?.yMin ?? 0) + (i + 1) * config.plateStack;

/** 축에서 r만큼 떨어진 곳의 땅 높이: 탑 밑의 받침이 덮으면 그 단의 윗면, 아니면 0 */
export function groundAt(r: number, tiers: readonly TierLike[], plinth = TOWER.plinth): number {
  return plinthHeightAt(towerPlinth({ plinth }, tiers), r);
}

/** 축에서 r만큼 떨어진 곳의 주저앉은 판 높이(받침 윗면 + 그 반지름을 덮는 단 수 × 판 두께). 판이 없으면 땅(받침) 높이 */
export function plateHeightAt(r: number, tiers: readonly TierLike[], config = ESCAPE): number {
  let count = 0;
  for (const tier of tiers) if (tier.outerRadius >= r) count++;
  return count > 0 ? (tiers[0]?.yMin ?? 0) + count * config.plateStack : groundAt(r, tiers);
}

/**
 * 탑의 TV마다 떨어지는 계획: 위의 TV부터 collapse 구간 안에 떨어지기 시작해, 바깥(축에서 먼 쪽)으로 kick만큼 튀어 탄도로 내려앉습니다.
 * 내려앉는 자리는 격자 칸(cell)마다 앞에 내려앉은 TV 위에 쌓이고(무너진 판 위면 판 위에서부터), 모습은 셋 가운데 하나(고정 난수)입니다.
 * 결정적이라 되감기·새로 고침에도 같습니다.
 */
export function rubblePlans(tvs: readonly TowerTvLike[], tiers: readonly TierLike[], chassis: ChassisLike, config = ESCAPE): RubblePlan[] {
  const top = Math.max(1e-6, ...tvs.map((tv) => tv.position[1]));
  const [c0, c1] = config.collapse;
  const [k0, k1] = config.kick;
  const draft = tvs.map((tv, index) => {
    const body = tv.body ?? { half: [chassis.width / 2, chassis.height / 2, chassis.depth / 2] as Vec3, center: [0, 0, 0] as Vec3 };
    const box: Vec3 = [body.half[0] * tv.scale, body.half[1] * tv.scale, body.half[2] * tv.scale];
    const offset: Vec3 = [body.center[0] * tv.scale, body.center[1] * tv.scale, body.center[2] * tv.scale];
    // 상자 가운데의 월드 자리(요만 돈 TV: 로컬 +Z가 화면 방향)
    const [ox, , oz] = rotate([0, Math.sin(tv.yaw / 2), 0, Math.cos(tv.yaw / 2)], offset);
    const x = tv.position[0] + ox;
    const y = tv.position[1] + offset[1];
    const z = tv.position[2] + oz;
    const r = Math.hypot(x, z) || 1;
    const out: Vec3 = [x / r, 0, z / r];
    const tangent: Vec3 = [out[2], 0, -out[0]];
    const kick = lerp(k0, k1, hash01(index * 7 + 3));
    const side = (hash01(index * 11 + 5) - 0.5) * 0.7;
    const velocity: Vec3 = [out[0] * kick + tangent[0] * side, 0.6 + hash01(index * 13 + 1) * 0.6, out[2] * kick + tangent[2] * side];
    const at = c0 + (c1 - c0) * (0.82 * clamp01(1 - y / top) + 0.18 * hash01(index * 17 + 9));
    const pick = hash01(index * 19 + 2);
    // 큰 TV(2×2·3×3)와 얇은 패널은 눕혀서(서 있으면 더미 위로 2m 넘게 솟거나 칼날 같은 벽). 얇은 패널은 몇은 엎어짐(화면이 땅을 봄)
    const thin = box[2] < box[1] * THIN_BODY;
    const orient: RestOrient = tv.size > 1 || thin ? 1 : pick < 0.34 ? 0 : pick < 0.72 ? 1 : 2;
    const faceDown = thin && hash01(index * 29 + 4) < 0.25;
    const half = restHalf(box, orient);
    const t0 = fallTime(y, velocity[1], half[1]);
    const start: Vec3 = [x, y, z];
    return { index, tv, start, box, offset, velocity, at, orient, faceDown, half, land: [x + velocity[0] * t0, z + velocity[2] * t0] as const, t0 };
  });
  // 내려앉는 차례대로 칸마다 쌓음. 한 칸이 pileMax보다 높아지면 바깥쪽 칸으로 밀려 굴러감(같은 열의 TV가 한 칸에 탑처럼 쌓이지 않게)
  const columns = new Map<string, number>();
  const rests = new Array<{ x: number; z: number; y: number }>(draft.length);
  const order = draft.map((_, i) => i).sort((a, b) => draft[a].at + draft[a].t0 - (draft[b].at + draft[b].t0) || a - b);
  for (const i of order) {
    const d = draft[i];
    const r0 = Math.hypot(d.land[0], d.land[1]) || 1;
    const ux = d.land[0] / r0;
    const uz = d.land[1] / r0;
    let x = d.land[0];
    let z = d.land[1];
    let floor = 0;
    let key = "";
    for (let k = 0; k < 24; k++) {
      x = d.land[0] + ux * config.cell * k;
      z = d.land[1] + uz * config.cell * k;
      key = `${Math.round(x / config.cell)},${Math.round(z / config.cell)}`;
      const base = plateHeightAt(Math.hypot(x, z), tiers, config);
      floor = Math.max(columns.get(key) ?? 0, base);
      if (floor - base < config.pileMax) break;
    }
    rests[i] = { x, z, y: floor + d.half[1] };
    columns.set(key, floor + d.half[1] * 2);
  }
  return draft.map((d, i) => {
    const rest = rests[i];
    const duration = fallTime(d.start[1] - rest.y + d.half[1], d.velocity[1], d.half[1]);
    // 수평 빠르기는 내려앉을 자리에 닿도록 맞춤(밀려 굴러간 만큼)
    const velocity: Vec3 = [(rest.x - d.start[0]) / duration, d.velocity[1], (rest.z - d.start[2]) / duration];
    const yaw = d.tv.yaw + (hash01(i * 23 + 7) - 0.5) * 2.4;
    return {
      index: d.index,
      start: d.start,
      yaw0: d.tv.yaw,
      at: d.at,
      velocity,
      duration,
      rest: {
        position: [rest.x, rest.y, rest.z],
        yaw,
        pitch: d.orient === 1 ? (d.faceDown ? Math.PI / 2 : -Math.PI / 2) : 0,
        roll: d.orient === 2 ? Math.PI / 2 : 0,
        orient: d.orient,
      },
      half: d.half,
      box: d.box,
      offset: d.offset,
    };
  });
}

/** 가운데 높이 y에서 처음 위 빠르기 vy로 던졌을 때 가운데가 half(바닥 위 반 높이)에 닿기까지의 시간 */
function fallTime(y: number, vy: number, half: number): number {
  const h = Math.max(0, y - half);
  return (vy + Math.sqrt(vy * vy + 2 * GRAVITY * h)) / GRAVITY;
}

export interface RubblePose {
  position: Vec3;
  /** Euler YXZ */
  yaw: number;
  pitch: number;
  roll: number;
  /** 0 제자리, 0~1 떨어지는 중, 1 내려앉음 */
  progress: number;
}

/** E에서 TV 하나의 자세. 떨어지기 전에는 탑의 제자리, 내려앉은 뒤에는 쉬는 자세 */
export function rubblePose(plan: RubblePlan, e: number): RubblePose {
  const t = e - plan.at;
  if (t <= 0) return { position: plan.start, yaw: plan.yaw0, pitch: 0, roll: 0, progress: 0 };
  if (t >= plan.duration) return { ...plan.rest, progress: 1 };
  const k = t / plan.duration;
  const [x, y, z] = plan.start;
  const [vx, vy, vz] = plan.velocity;
  const spin = smooth(k);
  return {
    position: [x + vx * t, Math.max(plan.rest.position[1], y + vy * t - 0.5 * GRAVITY * t * t), z + vz * t],
    yaw: lerp(plan.yaw0, plan.rest.yaw, spin),
    pitch: lerp(0, plan.rest.pitch, spin),
    roll: lerp(0, plan.rest.roll, spin),
    progress: k,
  };
}

// ---------- 탑에 얹혀 있던 것의 낙하 ----------

/** 탑이 무너질 때 다시 내려앉힐 물체: 가운데와 세로 반 높이(기울어진 것은 세로로 차지하는 반 높이) */
export interface PerchItem {
  x: number;
  y: number;
  z: number;
  half: number;
}

/**
 * 탑이 무너진 뒤(towerDown) 7b의 스팸 블록·넘친 TV가 내려앉을 가운데 높이. 단의 충돌체가 빠져도 그 자세로 떠 있던 버그
 * (몸(Rapier)으로 떨어져 단 위에 쉰 블록이 무너진 뒤 9m 넘게 떠 있었음)와, 탈출이 시작될 때 아직 떨어지던 블록(계산식 비·몸)이
 * 노이즈 시계가 멈춰 공중에 남던 버그를 고칩니다.
 * - 모든 물체를 밑면이 낮은 차례로 놓습니다. 받침은 그 자리의 주저앉은 판(plateHeightAt, 탑 밖은 받침·땅)과, 앞에서 놓인 물체 가운데 같은 칸(cell)이거나
 *   가운데가 near 안인 것의 윗면 중 높은 쪽입니다.
 * - 밑면이 받침보다 tol 넘게 높으면 받침 위로 내려앉히고, 아니면(땅·받침·다른 물체 위에 쉬는 것, 받침보다 낮게 묻힌 것) 그대로 둡니다. 위로 올리지 않습니다.
 * 반환은 물체마다 내려앉은 가운데 높이(떠 있지 않으면 받은 y 그대로). 받은 자세만의 함수라 되감기·다시 보기에도 같습니다.
 */
export function perchDrops(items: readonly PerchItem[], tiers: readonly TierLike[], config = ESCAPE, near = 0.45, tol = 0.05): number[] {
  const out = items.map((item) => item.y);
  const order = items.map((item, index) => ({ item, index })).sort((a, b) => a.item.y - a.item.half - (b.item.y - b.item.half) || a.index - b.index);
  const cellOf = (x: number, z: number) => `${Math.round(x / config.cell)},${Math.round(z / config.cell)}`;
  const placed: Array<{ x: number; z: number; key: string; top: number }> = [];
  for (const { item, index } of order) {
    const key = cellOf(item.x, item.z);
    const bottom = item.y - item.half;
    let floor = plateHeightAt(Math.hypot(item.x, item.z), tiers, config);
    for (const other of placed) {
      if (other.top > bottom + tol) continue;
      if (other.key === key || Math.hypot(other.x - item.x, other.z - item.z) < near) floor = Math.max(floor, other.top);
    }
    if (bottom > floor + tol) out[index] = floor + item.half;
    placed.push({ x: item.x, z: item.z, key, top: out[index] + item.half });
  }
  return out;
}

/**
 * 내려앉기가 시작되는 E: 탑이 받치던 자리(축에서 맨 아래 단 반지름 + margin 안)는 탑이 무너지는 순간(towerDownAt), 탑 밖(받침이 바뀌지 않는 곳)은
 * 탈출이 시작될 때(0)부터. 탑 밖에서 떨어지던 블록이 무너질 때까지 공중에 멈춰 있지 않게 합니다.
 */
export function perchStart(item: { x: number; z: number }, tiers: readonly TierLike[], config = ESCAPE, margin = 0.6): number {
  return Math.hypot(item.x, item.z) <= (tiers[0]?.outerRadius ?? 0) + margin ? towerDownAt(config) : 0;
}

/** 내려앉는 것의 E에서 높이: start(기본 towerDownAt)부터 자유 낙하해 내려앉은 높이(to)에서 멈춤. 떨어질 것이 없으면(to ≥ from) from */
export function perchFall(from: number, to: number, e: number, config = ESCAPE, start: number = towerDownAt(config)): number {
  if (to >= from) return from;
  const t = Math.max(0, e - start);
  return Math.max(to, from - 0.5 * GRAVITY * t * t);
}

/** 사원수로 돈 상자(반 크기 half)가 세로로 차지하는 반 높이 */
export function verticalHalf(q: Quat, half: Vec3): number {
  const [x, y, z, w] = q;
  // 회전 행렬의 둘째 줄(월드 y에 대한 로컬 축의 몫)
  const r10 = 2 * (x * y + w * z);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - w * x);
  return Math.abs(r10) * half[0] + Math.abs(r11) * half[1] + Math.abs(r12) * half[2];
}

/** 내려앉은 TV의 걷기 충돌체(요 상자) */
export function rubbleCollider(plan: RubblePlan): Collider {
  const [x, y, z] = plan.rest.position;
  return { kind: "box", x, z, halfX: plan.half[0], halfZ: plan.half[2], yaw: plan.rest.yaw, yMin: y - plan.half[1], yMax: y + plan.half[1] };
}

/** 단 i(0이 밑)의 주저앉는 정도(0~1). 위의 단부터 */
export function tierSink(i: number, count: number, e: number, config = ESCAPE): number {
  const [a, b] = config.sink;
  const span = b - a;
  const start = a + span * 0.6 * (1 - i / Math.max(1, count - 1));
  return smooth((e - start) / (span * 0.4));
}

// ---------- 안테나가 쓰러지는 모습 ----------

/** 안테나의 자세: 밑동의 높이(축 위)와 쓰러진 방향으로 기운 각(rad, 0 = 똑바로) */
export interface AntennaPose {
  base: number;
  tilt: number;
}

/** 미리 계산한 안테나의 자세 표(antennaFall): start부터 step 간격 */
export interface AntennaFall {
  start: number;
  step: number;
  base: Float64Array;
  tilt: Float64Array;
}

/** 축 위 밑동 높이 base, 기운 각 tilt인 길이 length 막대가 판 더미(ground)를 뚫지 않는지(막대 위 여러 점을 봄) */
export function antennaClear(base: number, tilt: number, length: number, ground: (r: number) => number): boolean {
  for (let k = 0.1; k <= 1.0001; k += 0.05) {
    const r = Math.abs(Math.sin(tilt)) * length * k;
    if (base + Math.cos(tilt) * length * k < ground(r)) return false;
  }
  return true;
}

/** 안테나가 눕는 판 더미의 높이: 주저앉은 판 높이, 맨 위 판 밖은 무너진 TV 더미만큼(pile) 더 높음 */
export function antennaGround(tiers: readonly TierLike[], config = ESCAPE): (r: number) => number {
  const topRadius = tiers[tiers.length - 1]?.outerRadius ?? 0;
  return (r) => plateHeightAt(r, tiers, config) + (r > topRadius ? config.antennaFall.pile : 0);
}

/**
 * 무너질 때 안테나가 쓰러지는 자세를 처음 한 번 계산합니다(물리 엔진 없이, 결정적이라 되감기·건너뛰기·동작 줄이기에서 같은 자세).
 * - 받쳐 있는 동안(지금 가장 높은 단의 윗면 위, 또는 판 위에 내려앉은 뒤): 밑동을 축으로 넘어지는 막대 θ'' = (3g/2L)·sin θ. g는 받침이 내려가는 가속만큼 줄어듭니다.
 * - 받침이 중력보다 빨리 빠지면 밑동이 떨어져 자유 낙하하고, 그동안 기우는 빠르기는 그대로입니다(받침이 없으면 돌림힘도 없음).
 * - 판 더미(antennaGround)에 닿으면 bounce 몫으로 한 번 튕기고, 느려지면 닿은 각에 멈춥니다.
 */
export function antennaFall(tiers: readonly TierLike[], length: number, config = ESCAPE): AntennaFall {
  const g = 9.81;
  const { lean, spin, bounce, step } = config.antennaFall;
  const last = tiers.length - 1;
  const top = tiers[last].yMax;
  const rest = plateTop(last, tiers, config);
  // 받침: 지금 가장 높은 단의 윗면(단은 위에서부터 주저앉으므로, 떨어지던 안테나는 아직 서 있는 아래 단에 얹혀 함께 내려옴)
  const support = (e: number) =>
    tiers.reduce((high, tier, i) => Math.max(high, tier.yMax + (plateTop(i, tiers, config) - tier.yMax) * tierSink(i, tiers.length, e, config)), rest);
  const ground = antennaGround(tiers, config);
  const start = config.collapse[0];
  const n = Math.ceil((config.seconds - start) / step) + 1;
  const base = new Float64Array(n);
  const tilt = new Float64Array(n);
  let y = top;
  let vy = 0;
  let th: number = lean;
  let w: number = spin;
  let still = false;
  for (let i = 0; i < n; i++) {
    base[i] = y;
    tilt[i] = th;
    const e = start + i * step;
    // 밑동: 받침을 따라가되 받침이 자유 낙하보다 빨리 빠지면 떨어짐. 판(rest) 아래로는 가지 않음
    const free = y + vy * step - 0.5 * g * step * step;
    const s = support(e + step);
    const riding = s >= free;
    let next = riding ? Math.min(y, s) : free;
    let nextVy = riding ? (next - y) / step : vy - g * step;
    if (next <= rest) {
      next = rest;
      nextVy = 0;
    }
    const supported = riding || next <= rest;
    const accel = (nextVy - vy) / step;
    y = next;
    vy = nextVy;
    if (still) continue;
    // 밑동이 내려가며 기운 막대 끝이 더미에 닿으면 끝이 더미에 얹혀 덜 기울어짐(뚫지 않게)
    if (!antennaClear(y, th, length, ground)) {
      while (th > 0 && !antennaClear(y, th, length, ground)) th = Math.max(0, th - 0.002);
      w = Math.min(0, w);
    }
    // 기울기: 받쳐 있으면 넘어지는 막대(받침이 내려가는 가속만큼 g가 줄고, 내려앉는 충격만큼 늘어남), 떠 있으면 그대로
    if (supported) {
      const gEff = Math.min(3 * g, Math.max(0, g + accel));
      w += ((3 * gEff) / (2 * length)) * Math.sin(th) * step;
    }
    const nextTh = th + w * step;
    if (antennaClear(y, nextTh, length, ground)) {
      th = nextTh;
    } else if (Math.abs(w) * bounce > 0.25) {
      w = -w * bounce;
    } else {
      w = 0;
      still = y <= rest;
    }
  }
  return { start, step, base, tilt };
}

/** 시각 e의 안테나 자세(표 사이는 선형 보간). 무너지기 전은 똑바로 선 맨 위, 표 끝 뒤는 마지막 자세 */
export function antennaPoseAt(fall: AntennaFall, e: number): AntennaPose {
  const n = fall.base.length;
  const x = (e - fall.start) / fall.step;
  if (!(x > 0)) return { base: fall.base[0], tilt: 0 };
  if (x >= n - 1) return { base: fall.base[n - 1], tilt: fall.tilt[n - 1] };
  const i = Math.floor(x);
  const k = x - i;
  return { base: fall.base[i] + (fall.base[i + 1] - fall.base[i]) * k, tilt: fall.tilt[i] + (fall.tilt[i + 1] - fall.tilt[i]) * k };
}

/** 주저앉은 단의 걷기 충돌체: 판 두께만큼 겹친 원기둥 */
export function plateColliders(tiers: readonly TierLike[], config = ESCAPE): Collider[] {
  return tiers.map((tier, i) => ({ kind: "cylinder", x: 0, z: 0, radius: tier.outerRadius, yMin: plateTop(i, tiers, config) - config.plateStack, yMax: plateTop(i, tiers, config) }));
}

// ---------- 갇혀 있던 사람들 ----------

export type PersonClip = "Idle" | "Walk" | "Run" | "Stumble" | "Stretch" | "LookUp";

export interface PersonPlan {
  /** 나오는 방위(rad) */
  azimuth: number;
  /** 나오기 시작하는 E */
  at: number;
  /** 나오는 자리의 축에서 거리, 서는 고리의 반지름(m) */
  from: number;
  to: number;
  scale: number;
  /** 더미를 피해 가는 길(발 높이 포함)과 그 수평 길이(m) */
  path: PathPoint[];
  length: number;
  /** 비틀거린 뒤의 걸음과 빠르기(m/s), 고리에 닿는 E */
  gait: "Walk" | "Run";
  speed: number;
  arrive: number;
  /** Idle 클립을 사람마다 어긋나게 시작하는 시각(s) */
  idleOffset: number;
  /** 다 와서 선 뒤 기지개를 켜는 때와 하늘을 올려다보기 시작하는 때(선 뒤 초, 하지 않으면 null) */
  stretchAt: number | null;
  lookAt: number | null;
}

type RubbleBox = Extract<Collider, { kind: "box" }>;

/** 무너진 더미(내려앉은 TV 상자 + 주저앉은 턱 판)의 높이 마당. 사람들의 길과 테스트가 함께 씁니다 */
export function pileField(boxes: readonly RubbleBox[], tiers: readonly TierLike[], config = ESCAPE, people = PEOPLE): HeightField {
  return heightField(boxes, (r) => plateHeightAt(r, tiers, config), people.route);
}

/** 비틀거리며 d(m)를 가는 데 걸리는 시간(곡선의 역) */
function stumbleTime(d: number, people = PEOPLE): number {
  const curve = people.stumble.curve;
  for (let i = 1; i < curve.length; i++) {
    if (d <= curve[i][1]) {
      const [t0, v0] = curve[i - 1];
      const [t1, v1] = curve[i];
      return t0 + ((t1 - t0) * (d - v0)) / Math.max(1e-9, v1 - v0);
    }
  }
  return people.stumble.duration;
}

const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * 더미에서 고리까지 나가는 길(사람들과 NPC가 함께 씀, peoplePlans에서 뺌). walkOut(방위, 서는 반지름, 고리)는 나오는 자리·서는 자리를
 * 고르고 높이 마당 위의 최단 경로(route.maxHeight 아래)를 폅니다. 서는 자리는 앞서 부른 사람의 자리와 떨어지게 고릅니다(부르는 차례가 결과를 바꿈).
 */
export function pileRouter(rubble: readonly RubblePlan[], tiers: readonly TierLike[], config = ESCAPE, people = PEOPLE) {
  const boxes = rubble.map(rubbleCollider).filter((c): c is RubbleBox => c.kind === "box");
  const field = pileField(boxes, tiers, config, people);
  // 칸마다 마지막 TV가 내려앉는 E(같은 부풀림). 사람은 그 뒤에 그 칸을 지남(떨어지는 TV 아래나 아직 없는 더미 위를 걷지 않게)
  const landed = heightField(
    boxes.map((box, i) => ({ ...box, yMax: rubble[i].at + rubble[i].duration })),
    () => 0,
    people.route,
  );
  const { route } = people;
  const goals: Array<[number, number]> = [];
  const clearAt = (x: number, z: number) => {
    // 앞사람이 서는 자리와도 떨어지게
    for (const [gx, gz] of goals) if (Math.hypot(gx - x, gz - z) < 1) return false;
    for (let k = 0; k < 9; k++) {
      const r = k === 0 ? 0 : 0.6;
      if (fieldHeight(field, x + Math.sin(k * 0.785) * r, z + Math.cos(k * 0.785) * r) > 0) return false;
    }
    return true;
  };
  const walkOut = (azimuth: number, to: number, ring: readonly [number, number]) => {
    // 나오는 자리의 후보: 방위 둘레(±0.6rad, 반지름 −0.8 ~ +2m)에서 낮은 틈 차례. 바깥으로 갈수록 조금 손해라 대개 emerge 둘레이고,
    // 큰 판(여러 칸짜리 TV가 누운 것)이 덮은 곳에서는 그 가장자리 밖의 틈으로 밀려남(판 위로 솟아 나오지 않게).
    // 길이 오를 수 있는 높이(route.maxHeight)보다 높은 자리에서는 나오지 않고, 그 높이 아래로 고리까지 갈 수 있는 첫 후보를 씀.
    // 그런 후보가 없으면(남서쪽은 반지름 11m 안이 모두 큰 판) 더미 가장자리 쪽(+2 ~ +emergeOuter m)에서 다시 고름
    const candidates = (from: number, until: number) => {
      const list: Array<{ at: [number, number]; score: number; h: number }> = [];
      for (let dr = from; dr <= until + 1e-9; dr += route.cell) {
        for (let da = -0.6; da <= 0.6 + 1e-9; da += 0.025) {
          const r = people.emerge + dr;
          const x = Math.sin(azimuth + da) * r;
          const z = Math.cos(azimuth + da) * r;
          const h = fieldHeight(field, x, z);
          list.push({ at: [x, z], h, score: h + Math.abs(da) * 1.2 + Math.abs(dr) * 0.6 + (h > 0 ? 0 : 2) });
        }
      }
      return list.sort((p, q) => p.score - q.score);
    };
    // 서는 자리: 반지름 to 그대로, 둘레에 상자가 없을 때까지 방위를 조금씩 돌림
    // (그 둘레가 막혔으면 고리 안에서 반지름도 바꿈)
    let goalAngle = azimuth;
    let goalRadius = to;
    search: for (const dr of [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3.2]) {
      const r = Math.min(ring[1], Math.max(ring[0], to + dr));
      for (let k = 0; k < 40; k++) {
        const a = azimuth + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.02;
        if (clearAt(Math.sin(a) * r, Math.cos(a) * r)) {
          goalAngle = a;
          goalRadius = r;
          break search;
        }
      }
    }
    const goal: [number, number] = [Math.sin(goalAngle) * goalRadius, Math.cos(goalAngle) * goalRadius];
    const inner = people.emerge - 1.5;
    const outer = ring[1] + 1.5;
    const allowed = (x: number, z: number) => {
      const r = Math.hypot(x, z);
      return r >= inner && r <= outer && angleGap(Math.atan2(x, z), azimuth) <= route.sector;
    };
    // 높이 제한 아래로 나갈 수 있는 가장 좋은 후보(같은 칸은 한 번만 해 봄). 끝내 없으면 옛 방식(제한 없이 가장 낮은 틈)
    const near = candidates(-0.8, 2);
    let start: [number, number] = near[0].at;
    let cells: Array<[number, number]> | null = null;
    let outerStart = false;
    for (const list of [near, candidates(2 + route.cell, people.emergeOuter)]) {
      outerStart = list !== near;
      const tried = new Set<number>();
      for (const candidate of list) {
        if (candidate.h > route.maxHeight) continue;
        const key = Math.floor((candidate.at[1] - field.origin) / field.cell) * field.n + Math.floor((candidate.at[0] - field.origin) / field.cell);
        if (tried.has(key)) continue;
        tried.add(key);
        if (tried.size > 24) break;
        cells = findRoute(field, candidate.at, goal, allowed, route);
        if (cells) {
          start = candidate.at;
          break;
        }
      }
      if (cells) break;
    }
    if (!cells) cells = routeOnField(field, start, goal, allowed, { height: route.height, climb: route.climb });
    goals.push(goal);
    return { path: smoothPath(field, cells, route.smooth), outerStart, goalRadius };
  };
  return { field, landed, walkOut };
}

/**
 * 사람 n명의 계획: 방위를 고르게 나누고 조금씩 흔들어, people 구간 앞쪽에 차례로 더미에서 나와 고리까지 갑니다.
 * 나오는 자리는 자기 방위 둘레에서 가장 낮은 틈, 서는 자리는 둘레에 상자가 없는 고리 위의 점이고, 길은 그 사이의 높이 마당 위 최단 경로입니다.
 * 빠르기는 걸음 범위에서 고르되, 늦으면 더 빨리(뛰기로) 걸어 people 구간 끝까지는 모두 고리에 닿습니다. 결정적이라 되감기·새로 고침에도 같습니다.
 */
export function peoplePlans(n: number, rubble: readonly RubblePlan[], tiers: readonly TierLike[], config = ESCAPE, people = PEOPLE): PersonPlan[] {
  const [p0, p1] = config.people;
  const { landed, walkOut } = pileRouter(rubble, tiers, config, people);
  const { stumble, walk, run } = people;
  const reach = stumble.curve[stumble.curve.length - 1][1];
  return Array.from({ length: n }, (_, j) => {
    const azimuth = (j / Math.max(1, n)) * Math.PI * 2 + (hash01(j * 31 + 4) - 0.5) * (Math.PI / Math.max(1, n));
    const to = lerp(people.ring[0], people.ring[1], hash01(j * 41 + 6));
    const { path, outerStart, goalRadius } = walkOut(azimuth, to, people.ring);
    const length = path[path.length - 1].s;
    // 걸음과 빠르기: 늦으면 빠르게(걷기 → 뛰기), 그래도 늦으면 일찍 나옴
    let at = p0 + (p1 - p0) * people.startShare * hash01(j * 37 + 8);
    // 더미 가장자리 쪽에서 나오는 사람은 탑이 다 무너진 뒤에(무너지는 동안 더미 밖에 먼저 서 있지 않게)
    if (outerStart) at = Math.max(at, config.collapse[1] + 0.1);
    let gait: "Walk" | "Run" = hash01(j * 47 + 2) < run.share ? "Run" : "Walk";
    let speed = gait === "Run" ? lerp(run.speed[0], run.speed[1], hash01(j * 53 + 3)) : lerp(walk.speed[0], walk.speed[1], hash01(j * 53 + 3));
    const rest = Math.max(0, length - reach);
    // 길 위 s에 닿는 데 걸리는 시간(나온 때부터)
    const reachTime = (d: number) => (d <= reach ? stumbleTime(d, people) : stumble.duration + (d - reach) / speed);
    for (let pass = 0; pass < 3; pass++) {
      // 지나는 칸의 TV가 다 내려앉은 뒤에 지나도록 늦게 나옴
      for (let k = 0; k < path.length; k += 4) at = Math.max(at, fieldHeight(landed, path[k].x, path[k].z) - reachTime(path[k].s));
      const budget = p1 - at - stumble.duration;
      if (rest / speed > budget) {
        speed = rest / Math.max(budget, 1e-3);
        if (gait === "Walk" && speed > walk.speed[1]) {
          gait = "Run";
          speed = Math.max(speed, run.speed[0]);
        }
        if (speed > run.speed[1]) {
          speed = run.speed[1];
          at = Math.max(p0, p1 - stumble.duration - rest / speed);
        }
      }
    }
    // 그래도 늦으면(먼 길) 조금 더 빨리 뛰어 people 구간 끝에는 닿게
    if (at + stumble.duration + rest / speed > p1) {
      gait = "Run";
      speed = rest / Math.max(1e-3, p1 - at - stumble.duration);
    }
    return {
      azimuth,
      at,
      from: people.emerge,
      to: goalRadius,
      scale: lerp(people.scale[0], people.scale[1], hash01(j * 43 + 1)),
      path,
      length,
      gait,
      speed,
      arrive: at + stumble.duration + rest / speed,
      idleOffset: hash01(j * 59 + 7) * people.idle.duration,
      ...afterArrival(j, people),
    };
  });
}

/** 다 와서 선 뒤의 기지개·올려다보기 때(번호 j만의 함수) */
function afterArrival(j: number, people = PEOPLE): Pick<PersonPlan, "stretchAt" | "lookAt"> {
  const { stretch, lookUp } = people.after;
  const stretchAt = hash01(j * 71 + 3) < stretch.share ? lerp(stretch.delay[0], stretch.delay[1], hash01(j * 73 + 5)) : null;
  const free = stretchAt === null ? 0 : stretchAt + stretch.duration;
  const lookAt = hash01(j * 79 + 11) < lookUp.share ? free + lerp(lookUp.delay[0], lookUp.delay[1], hash01(j * 83 + 13)) : null;
  return { stretchAt, lookAt };
}

/** NPC가 사람들 맨 앞에서 나가는 길: 사람들과 같은 길 찾기(pileRouter, 높이 제한 포함)와 나오는 시각(at), 빠르기(m/s) */
export interface LeadPlan {
  path: PathPoint[];
  length: number;
  at: number;
  speed: number;
}

/**
 * NPC의 이끄는 길: 방위 azimuth(캐릭터를 옮긴 땅의 자리 쪽)에서 사람들처럼 더미 속 틈에서 나와 땅의 자리 앞(groundDistance − 3m)까지.
 * 사람들보다 조금 먼저(people 시작 − 0.6초) 나오되, 지나는 칸의 TV가 다 내려앉은 뒤에 그 칸을 지납니다. 빠르기는 walkSpeed의 1.4배(늦으면 people 끝에 닿게 더 빨리).
 */
export function leadPlan(azimuth: number, rubble: readonly RubblePlan[], tiers: readonly TierLike[], config = ESCAPE, people = PEOPLE): LeadPlan {
  const { landed, walkOut } = pileRouter(rubble, tiers, config, people);
  const stop = config.groundDistance - 3;
  const { path, outerStart } = walkOut(azimuth, stop, [stop, stop]);
  const length = path[path.length - 1].s;
  const speed = people.walkSpeed * 1.4;
  // 더미 가장자리 쪽에서 나오면 사람들처럼 탑이 다 무너진 뒤에
  let at = outerStart ? Math.max(config.people[0] - 0.6, config.collapse[1] + 0.1) : config.people[0] - 0.6;
  for (let k = 0; k < path.length; k += 4) at = Math.max(at, fieldHeight(landed, path[k].x, path[k].z) - path[k].s / speed);
  // 사람들이 다 나올 때(people 끝)까지는 땅의 자리 앞에 닿게(먼 길이면 조금 빨리)
  return { path, length, at, speed: Math.max(speed, length / Math.max(0.5, config.people[1] - at)) };
}

/** E에서 NPC의 자리(발 높이 포함): 나오기 전에는 숨김, 나올 때 사람들처럼 틈 아래에서 솟아 나옴(rise) */
export function leadPose(plan: LeadPlan, e: number, people = PEOPLE): { x: number; y: number; z: number; yaw: number; walking: boolean; visible: boolean } {
  const s = Math.min(plan.length, Math.max(0, plan.speed * (e - plan.at)));
  const p = pathAt(plan.path, s);
  const rise = smooth((e - plan.at) / people.rise.seconds);
  return { x: p.x, y: p.y - people.rise.depth * (1 - rise), z: p.z, yaw: p.heading, walking: e >= plan.at && s < plan.length, visible: e >= plan.at };
}

export interface PersonPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** 움직이는 중(비틀거림·걸음) */
  walking: boolean;
  visible: boolean;
  /** 지금 클립과 그 시각(s), 섞는 앞 클립과 그 시각, 지금 클립의 몫(1이면 섞지 않음) */
  clip: PersonClip;
  time: number;
  prev: PersonClip;
  prevTime: number;
  mix: number;
}

const wrap = (t: number, d: number) => ((t % d) + d) % d;

/**
 * E에서 사람 하나의 자세. 나오기 전에는 보이지 않고, 더미 틈에서 솟아 나오며 비틀거리고(Stumble, 뿌리 거리 곡선대로),
 * 걷거나 뛰다가(Walk·Run, 클립 시각 = 간 거리 / 클립 제 빠르기라 발이 미끄러지지 않음) 고리에 닿으면 더미 쪽으로 돌아 숨을 고릅니다(Idle).
 */
export function personPose(plan: PersonPlan, e: number, people = PEOPLE): PersonPose {
  const t = e - plan.at;
  const { stumble, blend } = people;
  const reach = stumble.curve[stumble.curve.length - 1][1];
  const gaitClip = plan.gait === "Run" ? people.run : people.walk;
  if (t < 0) {
    const p = pathAt(plan.path, 0);
    return { ...p, y: p.y - people.rise.depth, walking: false, visible: false, clip: "Stumble", time: 0, prev: "Stumble", prevTime: 0, mix: 1 };
  }
  if (t < stumble.duration) {
    const p = pathAt(plan.path, Math.min(plan.length, curveAt(stumble.curve, t)));
    const rise = people.rise.depth * (1 - smooth(t / people.rise.seconds));
    return { ...p, y: p.y - rise, walking: true, visible: true, clip: "Stumble", time: t, prev: "Stumble", prevTime: t, mix: 1 };
  }
  const gaitTime = (s: number) => wrap((s - reach) / gaitClip.clipSpeed, gaitClip.duration);
  const arrive = plan.arrive - plan.at;
  if (t < arrive) {
    const s = Math.min(plan.length, reach + plan.speed * (t - stumble.duration));
    const p = pathAt(plan.path, s);
    return { ...p, walking: true, visible: true, clip: plan.gait, time: gaitTime(s), prev: "Stumble", prevTime: stumble.duration, mix: smooth((t - stumble.duration) / blend) };
  }
  const end = pathAt(plan.path, plan.length);
  const face = Math.atan2(-end.x, -end.z);
  const turn = smooth((t - arrive) / people.turn);
  const heading = end.heading + Math.atan2(Math.sin(face - end.heading), Math.cos(face - end.heading)) * turn;
  // 선 뒤의 차례: Idle → (기지개) → Idle 또는 올려다보기. 지금 칸과 그 앞 칸을 blend초에 섞음
  const u = t - arrive;
  const { stretch, lookUp } = people.after;
  const steps: { clip: PersonClip; from: number }[] = [{ clip: "Idle", from: 0 }];
  if (plan.stretchAt !== null) steps.push({ clip: "Stretch", from: plan.stretchAt }, { clip: "Idle", from: plan.stretchAt + stretch.duration });
  if (plan.lookAt !== null) steps.push({ clip: "LookUp", from: plan.lookAt });
  let k = 0;
  while (k + 1 < steps.length && u >= steps[k + 1].from) k++;
  const timeIn = (step: { clip: PersonClip; from: number }, at: number): number => {
    if (step.clip === "Stretch") return Math.min(at - step.from, stretch.duration);
    if (step.clip === "LookUp") return wrap(at - step.from, lookUp.duration);
    return wrap(at + plan.idleOffset, people.idle.duration);
  };
  const step = steps[k];
  const before = k > 0 ? steps[k - 1] : null;
  return {
    x: end.x,
    y: end.y,
    z: end.z,
    heading,
    walking: false,
    visible: true,
    clip: step.clip,
    time: timeIn(step, u),
    prev: before ? before.clip : plan.gait,
    prevTime: before ? timeIn(before, step.from) : gaitTime(plan.length),
    mix: smooth((u - step.from) / blend),
  };
}

// ---------- 봇이 하나씩 사라짐 ----------

/** 차례 rank(0이 캐릭터에게 가장 가까움)의 봇이 사라지기 시작하는 E. n마리를 bots 구간에 고르게 */
export function botVanishAt(rank: number, n: number, config = ESCAPE): number {
  const [a, b] = config.bots;
  return a + ((b - a) * rank) / Math.max(1, n - 1);
}

/** 사라지는 봇의 크기 배율(1 → 0, 0.25초) */
export const vanishScale = (e: number, at: number) => 1 - clamp01((e - at) / 0.25);

// ---------- 카메라 ----------

export interface Shot {
  position: Vec3;
  target: Vec3;
  fov: number;
}

/**
 * 탈출 연출의 카메라(E의 함수). 처음(컷 전)에는 추적 자세에서 캐릭터 바깥 위로 물러나 아래로 깨져 내려가는 화면을 내려다보고,
 * 암전 한가운데(escapeCutAt)에 넓은 자리(땅의 자리 뒤, 탑 전체가 보임)로 컷해 천천히 돌며, cameraBack 구간에 추적 자세로 돌아옵니다.
 * 컷 전의 맨 앞(cutHold)에는 차단기(breaker, 월드 자리. 없으면 캐릭터 방위의 축 가까이)를 잠깐 비춥니다.
 * follow는 그 프레임의 추적 자세, azimuth는 땅의 자리 방위(rad), player는 캐릭터 발.
 */
export function escapeShot(
  e: number,
  follow: Shot,
  azimuth: number,
  player: Vec3,
  top: number,
  breaker: Vec3 | null = null,
  config = ESCAPE,
): { shot: Shot; weight: number } {
  const cut = escapeCutAt(config);
  if (e < cut) {
    // 끊은 직후(cutHold): 차단기를 비스듬히 비춰 내려간 레버와 꺼진 신호등을 보여 줌
    const hold = config.cutHold;
    const box: Vec3 = breaker ?? [Math.sin(azimuth) * 0.4, top + 0.6, Math.cos(azimuth) * 0.4];
    const out = Math.hypot(box[0], box[2]) > 1e-3 ? Math.atan2(box[0], box[2]) : azimuth;
    const near: Shot = {
      position: [box[0] + Math.sin(out + hold.side) * hold.distance, box[1] + hold.lift, box[2] + Math.cos(out + hold.side) * hold.distance],
      target: box,
      fov: hold.fov,
    };
    const toNear = smooth(e / hold.ease);
    // 그 뒤 탑 바깥(복제·하늘 판보다 먼 반지름)의 꼭대기 높이로 물러나, 깨짐이 내려가는 탑 몸통을 내려다봄
    const k = smooth((e - hold.seconds) / Math.max(0.1, config.blackout[0] - hold.seconds));
    const high: Shot = {
      position: [Math.sin(azimuth) * config.high.distance, top + config.high.lift, Math.cos(azimuth) * config.high.distance],
      target: [0, Math.max(0, top - config.high.drop), 0],
      fov: config.wide.fov,
    };
    return { shot: blendShot(blendShot(follow, near, toNear), high, k), weight: Math.max(toNear, k) };
  }
  const { distance, height, aim, orbit, fov, near } = config.wide;
  const spin = orbit * smooth((e - cut) / (config.cameraBack[0] - cut));
  const a = azimuth + spin;
  // 무너진 뒤에는 낮아진 더미와 걸어 나오는 사람들 쪽으로 다가감
  const dolly = smooth((e - config.collapse[1]) / (config.cameraBack[0] - config.collapse[1]));
  const d = lerp(distance, near.distance, dolly);
  const wide: Shot = { position: [Math.sin(a) * d, lerp(height, near.height, dolly), Math.cos(a) * d], target: [0, lerp(aim, near.aim, dolly), 0], fov };
  const back = smooth(window01(e, config.cameraBack));
  return { shot: blendShot(wide, follow, back), weight: 1 - back };
}

function blendShot(a: Shot, b: Shot, t: number): Shot {
  return {
    position: [lerp(a.position[0], b.position[0], t), lerp(a.position[1], b.position[1], t), lerp(a.position[2], b.position[2], t)],
    target: [lerp(a.target[0], b.target[0], t), lerp(a.target[1], b.target[1], t), lerp(a.target[2], b.target[2], t)],
    fov: lerp(a.fov, b.fov, t),
  };
}

// ---------- 쓰러진 TV를 걷기 충돌체로 ----------

/**
 * 돌아간 상자(가운데 center, 사원수 q, 반 치수 half)를 걷기 충돌체(요 상자 + 높이 구간)로 어림합니다. 가장 수직에 가까운 축을 세로로 보고,
 * 나머지 축 하나의 수평 방향을 요로 둔 뒤, 그 방향과 직각 방향으로 상자가 덮는 폭(지지 함수)을 반 치수로 씁니다. 높이는 상자의 세로 경계입니다.
 * 기울어진 TV는 실제보다 조금 크게 막습니다(위에 서면 가장 높은 모서리 높이에 섬).
 */
export function restingBox(center: Vec3, q: Quat, half: Vec3): Collider {
  const axes: Vec3[] = [rotate(q, [1, 0, 0]), rotate(q, [0, 1, 0]), rotate(q, [0, 0, 1])];
  let up = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(axes[k][1]) > Math.abs(axes[up][1])) up = k;
  const extentY = axes.reduce((sum, axis, k) => sum + Math.abs(axis[1]) * half[k], 0);
  const along = up === 0 ? 1 : 0;
  let dx = axes[along][0];
  let dz = axes[along][2];
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) {
    dx = 1;
    dz = 0;
  } else {
    dx /= length;
    dz /= length;
  }
  // 요 θ: 상자의 로컬 X가 (cos θ, 0, −sin θ)
  const yaw = Math.atan2(-dz, dx);
  const px: Vec3 = [dx, 0, dz];
  const pz: Vec3 = [-dz, 0, dx];
  // 로컬 Z = (sin θ, 0, cos θ) = (−dz, 0, dx)
  const support = (dir: Vec3) => axes.reduce((sum, axis, k) => sum + Math.abs(axis[0] * dir[0] + axis[2] * dir[2]) * half[k], 0);
  return { kind: "box", x: center[0], z: center[2], halfX: support(px), halfZ: support(pz), yaw, yMin: center[1] - extentY, yMax: center[1] + extentY };
}

// ---------- NPC 안내 ----------

/**
 * 7b에서 NPC가 서는 자리: 캐릭터에서 안테나로 오르는 길(계단 어귀) 쪽으로 distance만큼, 그 길을 바라봄. 캐릭터가 탑 위에 올라가 있으면 계단 어귀에서 기다림.
 */
export function guideSpot(player: { x: number; y: number; z: number }, entrance: { x: number; z: number }, config = GUIDE): { x: number; z: number; yaw: number } {
  const dx = entrance.x - player.x;
  const dz = entrance.z - player.z;
  const d = Math.hypot(dx, dz);
  if (player.y > 0.6 || d < config.distance + 0.4) return { x: entrance.x, z: entrance.z, yaw: Math.atan2(-entrance.x, -entrance.z) };
  const ux = dx / d;
  const uz = dz / d;
  // 길에서 옆으로 비켜 서(side) 추적 카메라에서 캐릭터에 가리지 않게
  return { x: player.x + ux * config.distance - uz * config.side, z: player.z + uz * config.distance + ux * config.side, yaw: Math.atan2(ux, uz) };
}

/**
 * 2026(7a, 노이즈 전)에 GUIDE가 서는 자리: 캐릭터에서 탑 축 쪽으로 ahead, 탑을 볼 때 왼쪽으로 side. 캐릭터를 마주 봅니다.
 * 시점이 아니라 캐릭터와 축으로만 정해 시점을 돌려도 GUIDE가 캐릭터 둘레를 돌지 않습니다. 탑 안이면 outsideTower로 밀어 냅니다.
 */
export function greetSpot(player: { x: number; z: number }, config: { ahead: number; side: number } = GUIDE.greet): { x: number; z: number; yaw: number } {
  const r = Math.hypot(player.x, player.z);
  // 축 쪽(앞)과 그 왼쪽. 축 위에 서 있으면 −z를 앞으로 봅니다.
  const fx = r > 1e-6 ? -player.x / r : 0;
  const fz = r > 1e-6 ? -player.z / r : -1;
  const x = player.x + fx * config.ahead + fz * config.side;
  const z = player.z + fz * config.ahead - fx * config.side;
  return { x, z, yaw: Math.atan2(player.x - x, player.z - z) };
}

/**
 * 자리가 탑(축에서 clear m) 안이면 같은 방위로 clear까지 밀어 냅니다. 바라보는 방향(yaw)은 그대로입니다.
 * GUIDE가 탑 밑동 바로 앞에 선 캐릭터 곁으로 올 때 탑 속에 묻히지 않게 합니다(clear는 lib/morph의 pushFromTower와 같은 거리).
 */
export function outsideTower<T extends { x: number; z: number }>(spot: T, clear: number): T {
  const r = Math.hypot(spot.x, spot.z);
  if (r >= clear) return spot;
  const angle = r > 1e-6 ? Math.atan2(spot.x, spot.z) : 0;
  return { ...spot, x: Math.sin(angle) * clear, z: Math.cos(angle) * clear };
}

/** NPC에게 말을 걸었을 때의 한 줄 */
export function guideLine(context: { escape: EscapePhase; noise: boolean; broke: boolean; atAntenna: boolean }, lines = GUIDE.lines): string | null {
  if (context.escape === "done") return lines.done;
  if (context.escape === "running") return lines.escape;
  if (!context.noise) return null;
  if (context.atAntenna) return lines.atAntenna;
  return context.broke ? lines.toAntenna : lines.breakFirst;
}

/** 목록에서 (x, z)를 둘레로 반지름 radius 안에 걸치는 충돌체만(캐릭터 둘레만 걷기·카메라 가림 판정에 넣어 비용을 줄임) */
export function collidersNear(list: readonly Collider[], x: number, z: number, radius: number): Collider[] {
  return list.filter((c) => {
    const reach = c.kind === "cylinder" ? c.radius : Math.hypot(c.halfX, c.halfZ);
    return Math.hypot(c.x - x, c.z - z) <= radius + reach;
  });
}
