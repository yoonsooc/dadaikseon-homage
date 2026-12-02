// 미래 전환 연출의 카메라 경로. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/transition.ts의 CINEMA·SHAKE.
//
// 자리는 원기둥 좌표(방위 θ, 반지름 r, 높이 y)로 다룹니다. 경사로 높이는 방위만의 함수라(lib/hall), 방위를 그대로 두고 반지름만 바꾸면
// 그 높이의 경사로 판에 박히지 않습니다.
// - 시작: 추적 자세 → 첫 걸쇠(홀 안 낮은 자리). 곧게 가도 경사로에 닿지 않으면 반지름과 높이를 함께, 닿으면 같은 높이로 반지름 먼저.
// - 가운데: 걸쇠 자세들을 단조 3차 보간(넘치지 않음)으로 잇습니다. 경사로 안쪽 끝(13.5m)보다 안(10.5~10.8m)에서 수직으로 올라
//   천장(무너진 뒤)을 지나고, 방위를 조금씩 돌며 지붕 위에서 먼 자리로 물러납니다.
// - 끝: 번쩍임 뒤 캐릭터 방위의 영웅 자세(반지름 30m, 발 + 2.5m)로 내려와 머뭅니다. A 1의 카메라는 영웅 자세이고, 잠금이 풀리면
//   CameraRig가 추적 자세로 1.6초 보간합니다.
// - 되감기(rewindShot): 암전 동안 홀 안 넓은 자리로 컷하고 마지막에 추적 자세로 돌아옵니다.
// 추적 자세는 캐릭터가 밀려나는 등으로 매 프레임 조금씩 바뀌므로 그 프레임의 값을 받아 씁니다.

import { RAMP } from "../config/hall.ts";
import { CINEMA, SHAKE, SHIFT } from "../config/transition.ts";
import { rampHeightAt, rampSolids, rampSweeps } from "./hall.ts";
import { clamp01, lerp, smooth, type Vec3 } from "./quat.ts";

export interface CameraShot {
  position: Vec3;
  target: Vec3;
  /** 세로 화각(도) */
  fov: number;
}

/** 캐릭터의 자리(영웅 자세·되감기 카메라의 기준) */
export interface Subject {
  x: number;
  y: number;
  z: number;
}

const TAU = Math.PI * 2;

/**
 * 같은 높이 y로 경사로 안쪽 끝(난간벽)을 반지름 방향으로 지날 때, 난간벽과 손잡이 위로 띄워야 하는 양(m). 0이면 그대로 지나갑니다.
 * 난간벽 둘레(r 11.0~12.3)에서만 쓰고, 그 밖의 경사로 판은 같은 방위·같은 높이라 반지름만 바꾸면 박히지 않습니다.
 */
export function parapetLift(azimuth: number, y: number): number {
  const r = RAMP.innerRadius + RAMP.width / 2;
  const margin = 0.45;
  let lift = 0;
  for (const h of rampSweeps(Math.sin(azimuth) * r, Math.cos(azimuth) * r).map(rampHeightAt)) {
    const top = h + RAMP.parapetHeight + 0.06;
    const bottom = h - RAMP.thickness;
    if (y > bottom - margin && y < top + margin) lift = Math.max(lift, top + margin - y);
  }
  return lift;
}

/** 난간벽 둘레에서만 1인 무게(반지름의 함수, 이어짐) */
function parapetZone(r: number): number {
  const a = RAMP.innerRadius;
  if (r <= a - 0.5 || r >= a + 0.9) return 0;
  if (r < a - 0.2) return smooth((r - (a - 0.5)) / 0.3);
  if (r > a + 0.4) return smooth((a + 0.9 - r) / 0.5);
  return 1;
}

interface Key {
  at: number;
  r: number;
  y: number;
  look: number;
  fov: number;
  turn: number;
}

/** 걸쇠 자세(세로 화면이면 경사로 밖의 먼 자리를 portraitPullback만큼 멀리) */
export function resolveKeys(portrait: boolean): Key[] {
  return CINEMA.keys.map((key) => ({ ...key, r: portrait && key.r > 16 ? key.r * CINEMA.portraitPullback : key.r }));
}

/** 단조 3차 보간(Fritsch–Carlson): 걸쇠 사이에서 값이 넘치지 않고, 같은 값이 이어지면 그 사이는 평평합니다. */
export function monotone(times: readonly number[], values: readonly number[], t: number): number {
  const n = times.length;
  if (t <= times[0]) return values[0];
  if (t >= times[n - 1]) return values[n - 1];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) slopes.push((values[i + 1] - values[i]) / (times[i + 1] - times[i]));
  const tangents: number[] = [slopes[0]];
  for (let i = 1; i < n - 1; i++) tangents.push(slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2);
  tangents.push(slopes[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / slopes[i];
    const b = tangents[i + 1] / slopes[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      tangents[i] = k * a * slopes[i];
      tangents[i + 1] = k * b * slopes[i];
    }
  }
  let i = 0;
  while (i < n - 2 && t > times[i + 1]) i++;
  const dt = times[i + 1] - times[i];
  const s = (t - times[i]) / dt;
  const s2 = s * s;
  const s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * values[i] +
    (s3 - 2 * s2 + s) * dt * tangents[i] +
    (-2 * s3 + 3 * s2) * values[i + 1] +
    (s3 - s2) * dt * tangents[i + 1]
  );
}

const polar = (theta: number, r: number, y: number): Vec3 => [Math.sin(theta) * r, y, Math.cos(theta) * r];
const lerpVec = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** 짧은 쪽으로 도는 방위 보간 */
function lerpAngle(a: number, b: number, t: number): number {
  let d = (((b - a) % TAU) + TAU) % TAU;
  if (d > Math.PI) d -= TAU;
  return a + d * t;
}

interface Cyl {
  theta: number;
  r: number;
  y: number;
}

const toCyl = (p: Vec3, fallback: number): Cyl => {
  const r = Math.hypot(p[0], p[2]);
  return { theta: r > 1e-6 ? Math.atan2(p[0], p[2]) : fallback, r, y: p[1] };
};

/** 두 원기둥 자리 사이를 곧게(방위·반지름·높이를 함께) 갈 때 경사로 판·난간에 margin 안으로 다가가지 않는지 */
function straightClear(a: Cyl, b: Cyl, margin = 0.35): boolean {
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    const p = polar(lerpAngle(a.theta, b.theta, t), lerp(a.r, b.r, t), lerp(a.y, b.y, t));
    if (rampSolids(p[0], p[2], margin).some((s) => p[1] >= s.lo - margin && p[1] <= s.hi + margin)) return false;
  }
  return true;
}

/**
 * 홀 안쪽 자리(경사로 안쪽, r < 11.5)와 추적 자세 사이의 길. u 0이 inside, 1이 follow입니다.
 * 곧게 가도 경사로에 닿지 않으면 함께 보간하고, 닿으면 앞 절반은 경사로 안쪽에서 방위·높이를(추적 자세의 높이 + 난간 넘기),
 * 뒤 절반은 같은 방위·같은 높이로 반지름만 바꿉니다(그 방위의 경사로 판과 같은 높이를 지나지 않음).
 */
function insideToFollow(inside: Cyl, follow: Cyl, u: number): Vec3 {
  if (straightClear(inside, follow)) {
    const e = smooth(u);
    return polar(lerpAngle(inside.theta, follow.theta, e), lerp(inside.r, follow.r, e), lerp(inside.y, follow.y, e));
  }
  const yC = follow.y + parapetLift(follow.theta, follow.y);
  const split = 0.5;
  if (u < split) {
    const e = smooth(u / split);
    return polar(lerpAngle(inside.theta, follow.theta, e), inside.r, lerp(inside.y, yC, e));
  }
  const e = smooth((u - split) / (1 - split));
  const r = lerp(inside.r, follow.r, e);
  const lift = parapetLift(follow.theta, follow.y) * parapetZone(r);
  return polar(follow.theta, r, follow.y + lift);
}

/**
 * 영웅 자세: 캐릭터 방위, 반지름 r(세로 화면은 × portrait), 발 + lift. 시선은 기본으로 축 위 look이지만, 첨탑 끝과 캐릭터의 발이
 * 위아래 margin 안에 함께 들도록 필요하면 시선을 둘 사이로 옮기고 반지름을 늘립니다. settle(0~1)은 머무는 동안의 진행이라 반지름이
 * (r − rEnd)만큼 다가갑니다(끝이 맞춘 반지름).
 */
export function heroShot(subject: Subject, portrait: boolean, settle = 1): CameraShot {
  const { r, rEnd, lift, look, fov, portrait: pull, spireTop, margin } = CINEMA.hero;
  const theta = Math.hypot(subject.x, subject.z) > 1e-6 ? Math.atan2(subject.x, subject.z) : 0;
  const rc = Math.hypot(subject.x, subject.z);
  const y = subject.y + lift;
  const half = (fov / 2) * (Math.PI / 180);
  let radius = portrait ? r * pull : r;
  let pitch = Math.atan2(look - y, radius);
  for (let i = 0; i < 40; i++) {
    const up = Math.atan2(spireTop - y, radius);
    const down = Math.atan2(subject.y - y, Math.max(1, radius - rc));
    const fits = (p: number) => up < p + half - margin && down > p - half + margin;
    if (fits(pitch)) break;
    if (up - down < 2 * (half - margin)) {
      // 둘 다 들어갈 수 있으면 기본 시선에서 가장 덜 옮긴 시선
      pitch = Math.max(Math.min(pitch, down + half - margin), up - half + margin);
      break;
    }
    radius += 1;
    pitch = Math.atan2(look - y, radius);
  }
  radius += (r - rEnd) * (1 - settle);
  return { position: polar(theta, radius, y), target: [0, y + Math.tan(pitch) * radius, 0], fov };
}

/**
 * 연출 A(0~1)에서의 카메라. theta는 연출을 시작할 때 카메라가 있던 방위, follow는 그 프레임의 추적 자세, subject는 캐릭터입니다.
 * A 0은 정확히 추적 자세(끊기지 않음), A 1은 영웅 자세입니다.
 */
export function cinematicShot(a: number, theta: number, follow: CameraShot, subject: Subject, portrait = false): CameraShot {
  const keys = resolveKeys(portrait);
  const first = keys[0];
  const last = keys[keys.length - 1];
  const keyTarget = (k: Key): Vec3 => [0, k.look, 0];

  const [enterFrom, enterTo] = CINEMA.enter;
  if (a <= enterTo) {
    const u = clamp01((a - enterFrom) / (enterTo - enterFrom));
    const followCyl = toCyl(follow.position, theta);
    const position = insideToFollow({ theta: theta + first.turn, r: first.r, y: first.y }, followCyl, 1 - u);
    const e = smooth(u);
    return { position, target: lerpVec(follow.target, keyTarget(first), e), fov: lerp(follow.fov, first.fov, e) };
  }

  if (a <= last.at) {
    const times = keys.map((k) => k.at);
    const r = monotone(times, keys.map((k) => k.r), a);
    const y = monotone(times, keys.map((k) => k.y), a);
    const look = monotone(times, keys.map((k) => k.look), a);
    const fov = monotone(times, keys.map((k) => k.fov), a);
    const turn = monotone(times, keys.map((k) => k.turn), a);
    return { position: polar(theta + turn, r, y), target: [0, look, 0], fov };
  }

  // 번쩍임 뒤: 먼 자리 → 영웅 자세(캐릭터 방위)로 내려와 머묾(반지름 r → rEnd)
  const { from, arrive } = CINEMA.hero;
  const hold = clamp01((a - arrive) / (1 - arrive));
  const hero = heroShot(subject, portrait, smooth(hold));
  if (a >= arrive) return hero;
  const u = smooth(clamp01((a - from) / (arrive - from)));
  const heroCyl = toCyl(hero.position, theta);
  const farTheta = theta + last.turn;
  const position = polar(lerpAngle(farTheta, heroCyl.theta, u), lerp(last.r, heroCyl.r, u), lerp(last.y, heroCyl.y, u));
  return { position, target: lerpVec(keyTarget(last), hero.target, u), fov: lerp(last.fov, hero.fov, u) };
}

/**
 * 되감기 카메라. elapsed는 되감기가 시작된 뒤의 초입니다. 처음(암전 중)부터 홀 안 넓은 자리(캐릭터 방위 + turn, r 10.5, y 1.6)에 서서
 * 옆 위(벽·천장 쪽)를 보며 무너진 벽·천장이 다시 서고 탑이 줄어드는 것을 보다가, 마지막 back초에 추적 자세로 돌아옵니다. 끝(elapsed = reverseSeconds)은 추적 자세입니다.
 */
export function rewindShot(elapsed: number, follow: CameraShot, subject: Subject): CameraShot {
  const { r, y, look, fov, turn, back, aside, aimRadius } = CINEMA.rewind;
  const phi = Math.hypot(subject.x, subject.z) > 1e-6 ? Math.atan2(subject.x, subject.z) : 0;
  const inside: Cyl = { theta: phi + turn, r, y };
  const wide: CameraShot = { position: polar(inside.theta, r, y), target: polar(inside.theta + aside, aimRadius, look), fov };
  const from = SHIFT.reverseSeconds - back;
  if (elapsed <= from) return wide;
  const u = clamp01((elapsed - from) / back);
  const position = insideToFollow(inside, toCyl(follow.position, phi), u);
  const e = smooth(u);
  return { position, target: lerpVec(wide.target, follow.target, e), fov: lerp(fov, follow.fov, e) };
}

/** 카메라 흔들림: 자리 차(m), 시선 축 둘레의 기울기(rad), 화각 차(도) */
export interface Shake {
  offset: Vec3;
  roll: number;
  fov: number;
}

/**
 * 충돌(breakAt)의 흔들림: amplitude·roll이 frequency 사이의 사인 셋으로 흔들리며 decay초에 지수로 잦아들고, 화각이 fovSeconds 동안 커졌다 돌아옴.
 * 천장 고리가 떨어지는 동안(충돌 0.25 ~ 1.9초)은 ceilingAmplitude로 약하게 흔들립니다. A의 함수(앞으로 가는 연출에서만 씀)입니다.
 */
export function cameraShake(a: number, breakAt: number): Shake {
  const t = (a - breakAt) * SHIFT.forwardSeconds;
  if (!(t >= 0) || t > 2.2) return { offset: [0, 0, 0], roll: 0, fov: 0 };
  const [f0, f1] = SHAKE.frequency;
  const fm = (f0 + f1) / 2;
  const crash = SHAKE.amplitude * Math.exp((-t * 3) / SHAKE.decay) * (t < SHAKE.decay * 1.4 ? 1 : 0);
  const ceilingWindow = t > 0.25 && t < 1.9 ? Math.sin((Math.PI * (t - 0.25)) / 1.65) : 0;
  const amp = crash + SHAKE.ceilingAmplitude * ceilingWindow;
  const w = (f: number, p: number) => Math.sin(TAU * f * t + p);
  const offset: Vec3 = [amp * w(f0, 0.3), amp * 0.8 * w(f1, 1.7), amp * w(fm, 2.9)];
  const roll = SHAKE.roll * (crash / SHAKE.amplitude) * w(fm * 0.95, 0.9);
  const fov = t < SHAKE.fovSeconds ? SHAKE.fovKick * (1 - t / SHAKE.fovSeconds) : 0;
  return { offset, roll, fov };
}

/** 상승 구간(두 번째 걸쇠 ~ 지붕 위 걸쇠)인지: 이때 카메라 앞의 조각을 더 넓게(clearRise) 숨깁니다. */
export function risingAt(a: number): boolean {
  return a > CINEMA.keys[1].at && a < CINEMA.keys[3].at + 0.04;
}
