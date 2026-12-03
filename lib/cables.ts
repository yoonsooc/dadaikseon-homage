// 탑으로 모이는 케이블의 배치와 빛(config/world.ts의 CABLES). 그리기는 components/canvas/Cables.tsx입니다.

import { CABLES } from "../config/world.ts";
import { clamp01, hash01, smooth } from "./quat.ts";

export interface Cable {
  /** 바닥 위 꺾은선(x, z). 처음이 바깥 끝, 마지막이 받침에 닿는 끝 */
  points: [number, number][];
  /** 관 반지름(m) */
  radius: number;
  /** 빛 점선의 시작 위상(0~1, 케이블마다 어긋나게) */
  phase: number;
}

type CableConfig = typeof CABLES;

const TAU = Math.PI * 2;
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * 케이블들: 필드 TV 자리(받침대 밑)마다 하나, 지평선 쪽에서 오는 긴 것 far.count개. 모두 받침 둘레(plinthRadius − tuck)에서 끝납니다.
 * 긴 것은 받침 가까이에서 bundles개의 다발 방위로 모여 나란히 들어가고, 필드 TV 묶음의 방위(clusterAzimuths)에서 clear 안으로는 지나지 않습니다.
 * 번호만의 함수라 늘 같은 배치입니다.
 */
export function cableLayout(
  fieldTvs: readonly { x: number; z: number }[],
  clusterAzimuths: readonly number[],
  plinthRadius: number,
  config: CableConfig = CABLES,
): Cable[] {
  const end = plinthRadius - config.tuck;
  const pick = (i: number, k: number) => hash01(config.seed * 97 + i * 31 + k);
  const between = ([a, b]: readonly [number, number], t: number) => a + (b - a) * t;
  const cables: Cable[] = [];
  /** start(바깥 끝)에서 받침 둘레의 endAzimuth까지, 가운데 점들을 옆으로 흔든 꺾은선 */
  const route = (i: number, start: [number, number], endAzimuth: number, offset: number): [number, number][] => {
    const goal: [number, number] = [Math.sin(endAzimuth) * end, Math.cos(endAzimuth) * end];
    // 받침에 닿기 직전(2m)은 받침을 곧게 향함: 다발이 나란히 들어감
    const approach: [number, number] = [Math.sin(endAzimuth) * (end + 2.5), Math.cos(endAzimuth) * (end + 2.5)];
    const [sx, sz] = start;
    const dx = approach[0] - sx;
    const dz = approach[1] - sz;
    const length = Math.hypot(dx, dz);
    const [px, pz] = [-dz / length, dx / length];
    // 다발 안의 자리: 받침 둘레의 접선 방향으로 offset만큼(받침에 가까울수록 그 자리로)
    const [tx, tz] = [Math.cos(endAzimuth), -Math.sin(endAzimuth)];
    const amount = between(config.wander.amount, pick(i, 1)) * Math.min(1, length / 20);
    const n = config.wander.points;
    const points: [number, number][] = [start];
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1);
      const side = (pick(i, 10 + k) * 2 - 1) * amount * Math.sin(Math.PI * t);
      const slot = offset * smooth(t);
      points.push([sx + dx * t + px * side + tx * slot, sz + dz * t + pz * side + tz * slot]);
    }
    points.push([approach[0] + tx * offset, approach[1] + tz * offset], [goal[0] + tx * offset, goal[1] + tz * offset]);
    return points;
  };
  fieldTvs.forEach((tv, i) => {
    cables.push({ points: route(i, [tv.x, tv.z], Math.atan2(tv.x, tv.z), 0), radius: between(config.radius, pick(i, 2)), phase: pick(i, 3) });
  });
  // 긴 케이블: 방위를 고르게 나누고 흔든 뒤 필드 TV 묶음 방위에서 clear 밖으로 밀어냄. 다발은 bundles개로 고르게
  const bundleAzimuths = Array.from({ length: config.bundles }, (_, b) => ((b + 0.5) / config.bundles) * TAU + clusterAzimuths[0]);
  const inBundle = new Map<number, number>();
  for (let j = 0; j < config.far.count; j++) {
    const i = fieldTvs.length + j;
    let azimuth = ((j + 0.15 + pick(i, 4) * 0.7) / config.far.count) * TAU;
    for (const c of clusterAzimuths) {
      const d = wrapAngle(azimuth - c);
      if (Math.abs(d) < config.far.clear) azimuth = c + Math.sign(d || 1) * config.far.clear;
    }
    // 가장 가까운 다발 방위로 모임
    let bundle = 0;
    bundleAzimuths.forEach((b, k) => {
      if (Math.abs(wrapAngle(azimuth - b)) < Math.abs(wrapAngle(azimuth - bundleAzimuths[bundle]))) bundle = k;
    });
    const slot = inBundle.get(bundle) ?? 0;
    inBundle.set(bundle, slot + 1);
    const offset = (slot % 2 === 0 ? 1 : -1) * Math.ceil(slot / 2) * config.bundleGap;
    const start: [number, number] = [Math.sin(azimuth) * config.far.from, Math.cos(azimuth) * config.far.from];
    cables.push({ points: route(i, start, bundleAzimuths[bundle], offset), radius: between(config.radius, pick(i, 2)), phase: pick(i, 3) });
  }
  return cables;
}

/**
 * 케이블 빛의 세기(0~1): 탈출 전(E 0)에는 1, 안테나를 끊으면 E 0 ~ off초 동안 깜빡이며(flicker Hz) 꺼지고 그 뒤 0.
 * E만의 함수라 되감으면(E 0) 다시 켜집니다.
 */
export function cableGlow(e: number, config: CableConfig["glow"] = CABLES.glow): number {
  if (!(e > 0)) return 1;
  const fade = 1 - smooth(clamp01(e / config.off));
  if (fade <= 0) return 0;
  const blink = Math.sin(e * config.flicker * TAU) > -0.2 ? 1 : 0.15;
  return fade * blink;
}
