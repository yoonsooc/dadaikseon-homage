// 미래 전환 연출의 카메라 경로. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다. 값은 config/transition.ts의 CINEMA.
//
// 자리는 원기둥 좌표(방위 θ, 반지름 r, 높이 y)로 다룹니다. 경사로 높이는 방위만의 함수라(lib/hall), 방위를 그대로 두고 반지름만 바꾸면
// 그 높이의 경사로 판에 박히지 않습니다. 그래서
// - 시작: 추적 자세 → (같은 높이로) 홀 안 자리의 반지름까지 → (경사로 안쪽에서) 첫 걸쇠 높이까지
// - 가운데: 걸쇠 자세들을 단조 3차 보간(넘치지 않음)으로 잇습니다. 경사로 띠를 지나는 걸쇠는 그 방위의 두 바퀴 사이 높이("gap")입니다.
// - 끝: 마지막 걸쇠 → (홀 밖에서) 추적 자세의 높이까지 → (같은 높이로) 추적 자세의 반지름까지
// 추적 자세는 캐릭터가 밀려나는 등으로 매 프레임 조금씩 바뀌므로 그 프레임의 값을 받아 씁니다.

import { RAMP } from "../config/hall.ts";
import { CINEMA } from "../config/transition.ts";
import { rampHeightAt, rampSweeps } from "./hall.ts";
import { clamp01, lerp, smooth, type Vec3 } from "./quat.ts";

export interface CameraShot {
  position: Vec3;
  target: Vec3;
  /** 세로 화각(도) */
  fov: number;
}

const TAU = Math.PI * 2;

/** 이 방위에서 경사로 가장 아래 바퀴의 윗면 + gapClearance: 그 바퀴와 다음 바퀴 사이의 높이 */
export function gapHeight(azimuth: number): number {
  const r = RAMP.innerRadius + RAMP.width / 2;
  const heights = rampSweeps(Math.sin(azimuth) * r, Math.cos(azimuth) * r).map(rampHeightAt);
  return (heights[0] ?? 0) + CINEMA.gapClearance;
}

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

/** 이 방위에서 경사로 띠를 반지름 방향으로 가로질러도 판에 박히지 않는 높이 가운데 near에 가장 가까운 것 */
export function crossingHeight(azimuth: number, near: number): number {
  const r = RAMP.innerRadius + RAMP.width / 2;
  const turns = rampSweeps(Math.sin(azimuth) * r, Math.cos(azimuth) * r).map(rampHeightAt);
  const candidates = turns.map((h) => h + CINEMA.gapClearance);
  const below = (turns[0] ?? 6) - RAMP.thickness;
  if (below > 2.2) candidates.push(below / 2);
  return candidates.reduce((best, y) => (Math.abs(y - near) < Math.abs(best - near) ? y : best), candidates[0] ?? near);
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
}

/** 걸쇠 자세를 이 방위에 맞춰 풂("gap" 높이, 세로 화면의 먼 자리) */
export function resolveKeys(azimuth: number, portrait: boolean): Key[] {
  const gap = gapHeight(azimuth);
  return CINEMA.keys.map((key) => ({
    at: key.at,
    r: portrait && key.r > 16 ? key.r * CINEMA.portraitPullback : key.r,
    y: key.y === "gap" ? gap : key.y,
    look: key.look,
    fov: key.fov,
  }));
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

/**
 * 연출 A(0~1)에서의 카메라. theta는 연출을 시작할 때 카메라가 있던 방위(그쪽 벽으로 빠져나갑니다), follow는 그 프레임의 추적 자세입니다.
 * A 0과 1에서 정확히 추적 자세라 연출의 앞뒤가 끊기지 않습니다.
 */
export function cinematicShot(a: number, theta: number, follow: CameraShot, portrait = false): CameraShot {
  const keys = resolveKeys(theta, portrait);
  const first = keys[0];
  const last = keys[keys.length - 1];
  const rF = Math.hypot(follow.position[0], follow.position[2]);
  const yF = follow.position[1];
  const thetaF = rF > 1e-6 ? Math.atan2(follow.position[0], follow.position[2]) : theta;
  const keyTarget = (k: Key): Vec3 => [0, k.look, 0];

  const [enterFrom, enterTo] = CINEMA.enter;
  if (a <= enterTo) {
    const u = clamp01((a - enterFrom) / (enterTo - enterFrom));
    const inner = CINEMA.innerRadius;
    // 앞 절반: 같은 높이로 반지름만, 뒤 절반: 반지름 그대로 높이만
    const half = 0.5;
    let position: Vec3;
    if (u < half) {
      const e = smooth(u / half);
      const r = lerp(rF, inner, e);
      const lift = parapetLift(theta, yF) * parapetZone(r) * Math.min(1, e / 0.15);
      position = polar(lerpAngle(thetaF, theta, e), r, yF + lift);
    } else {
      const e = smooth((u - half) / half);
      position = polar(theta, lerp(inner, first.r, e), lerp(yF, first.y, e));
    }
    const e = smooth(u);
    return { position, target: lerpVec(follow.target, keyTarget(first), e), fov: lerp(follow.fov, first.fov, e) };
  }

  const [leaveFrom, leaveTo] = CINEMA.leave;
  if (a >= leaveFrom) {
    const u = clamp01((a - leaveFrom) / (leaveTo - leaveFrom));
    const approach = Math.max(CINEMA.crossRadius, rF);
    const half = 0.55;
    // 추적 자세가 경사로 띠 안이나 바깥이면 그 높이로 반지름만 바꿔 들어옵니다(같은 방위·같은 높이라 판에 박히지 않음).
    // 경사로 안쪽(탑과 경사로 사이)이면 띠를 가로지를 수 있는 높이(crossingHeight)로 안쪽 끝까지 들어온 뒤 추적 자세로 내려갑니다.
    const inside = rF < RAMP.innerRadius;
    const yC = inside ? crossingHeight(thetaF, yF) : yF;
    let position: Vec3;
    if (u < half) {
      const e = smooth(u / half);
      position = polar(lerpAngle(theta, thetaF, e), lerp(last.r, approach, e), lerp(last.y, yC, e));
    } else if (!inside) {
      const e = smooth((u - half) / (1 - half));
      const r = lerp(approach, rF, e);
      const lift = parapetLift(thetaF, yF) * parapetZone(r) * Math.min(1, (1 - e) / 0.15);
      position = polar(thetaF, r, yF + lift);
    } else {
      const v = (u - half) / (1 - half);
      const split = 0.6;
      if (v < split) {
        const e = smooth(v / split);
        const r = lerp(approach, CINEMA.innerRadius, e);
        position = polar(thetaF, r, yC + parapetLift(thetaF, yC) * parapetZone(r));
      } else {
        const e = smooth((v - split) / (1 - split));
        position = polar(thetaF, lerp(CINEMA.innerRadius, rF, e), lerp(yC, yF, e));
      }
    }
    const e = smooth(u);
    return { position, target: lerpVec(keyTarget(last), follow.target, e), fov: lerp(last.fov, follow.fov, e) };
  }

  const times = keys.map((k) => k.at);
  const r = monotone(times, keys.map((k) => k.r), a);
  const y = monotone(times, keys.map((k) => k.y), a);
  const look = monotone(times, keys.map((k) => k.look), a);
  const fov = monotone(times, keys.map((k) => k.fov), a);
  return { position: polar(theta, r, y), target: [0, look, 0], fov };
}
