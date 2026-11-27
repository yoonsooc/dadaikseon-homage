// 표면 질감(Phase 14b)의 순수 계산: 기기 등급별 텍스처 고르기, 반복 수, 마름모 타일의 칸, 밟는 상자의 uv1 칸.
// 값은 config/surface.ts에 있고, 그리는 쪽은 components/canvas/surfaces.ts·World·Hall·Ramp·panelBodies입니다.

import { SURFACE, SURFACE_FILES } from "../config/surface.ts";

/** full: 모든 맵, lite: 휴대폰(알베도 512, 노멀 맵 없음), off: 텍스처를 받지 않음(이전 캔버스 격자, 비용 비교용) */
export type SurfaceTier = "full" | "lite" | "off";

/** 주소의 `?surface=full|lite|off`가 먼저, 없으면 손가락 기기(`pointer: coarse`)는 lite */
export function surfaceTier(search: string, coarse: boolean): SurfaceTier {
  const query = new URLSearchParams(search).get("surface");
  if (query === "full" || query === "lite" || query === "off") return query;
  return coarse ? "lite" : "full";
}

export interface SurfaceFileSet {
  fieldAlbedo: string;
  fieldNormal: string | null;
  fieldRough: string;
  fieldMacro: string;
  terrazzoNormal: string | null;
  plasterNormal: string | null;
  casingNormal: string | null;
  casingRough: string;
}

/** 등급별로 받을 파일. off는 null(아무것도 받지 않음) */
export function surfaceFiles(tier: SurfaceTier): SurfaceFileSet | null {
  if (tier === "off") return null;
  const lite = tier === "lite";
  return {
    fieldAlbedo: lite ? SURFACE_FILES.fieldAlbedoLite : SURFACE_FILES.fieldAlbedo,
    fieldNormal: lite ? null : SURFACE_FILES.fieldNormal,
    fieldRough: SURFACE_FILES.fieldRough,
    fieldMacro: SURFACE_FILES.fieldMacro,
    terrazzoNormal: lite ? null : SURFACE_FILES.terrazzoNormal,
    plasterNormal: lite ? null : SURFACE_FILES.plasterNormal,
    casingNormal: lite ? null : SURFACE_FILES.casingNormal,
    casingRough: SURFACE_FILES.casingRough,
  };
}

/** 길이 span(m)인 UV 0~1에 주기 period(m)의 텍스처를 깔 때의 반복 수 */
export function uvRepeat(span: number, period: number): number {
  return span / period;
}

/** 주기가 격자 칸의 정수 배인지(줄눈이 격자선에 맞는지) */
export function alignsWithGrid(period: number, cell: number): boolean {
  const ratio = period / cell;
  return ratio >= 1 && Math.abs(ratio - Math.round(ratio)) < 1e-9;
}

/**
 * 45° 돌린 정사각 타일(마름모)의 칸. 대각선의 절반이 half(픽셀)인 마름모가 평면을 덮을 때, 점 (x, y)이 든 마름모의
 * 번호(p, q)와 가장자리까지의 거리(픽셀)를 줍니다. 마름모의 가운데는 (p + q, p − q) · half 자리입니다.
 */
export function diamondCell(x: number, y: number, half: number): { p: number; q: number; edge: number } {
  const s = (x + y) / (2 * half);
  const d = (x - y) / (2 * half);
  const p = Math.round(s);
  const q = Math.round(d);
  // 돌린 좌표에서의 최대 거리 → 마름모 가장자리까지의 픽셀 거리
  const far = Math.max(Math.abs(s - p), Math.abs(d - q)) * 2 * half;
  return { p, q, edge: (half - far) / Math.SQRT2 };
}

/** 한 캔버스(가로·세로 타일 n장, 마름모 2n²개)에서 마름모의 고유 번호(0 ~ 2n² − 1). 캔버스가 반복되어도 같은 마름모는 같은 번호입니다. */
export function diamondKey(p: number, q: number, n: number): number {
  const m = 2 * n;
  const a = (((p + q) % m) + m) % m;
  const b = (((p - q) % m) + m) % m;
  // a와 b는 홀짝이 같습니다(둘 다 짝수거나 둘 다 홀수)
  return a * n + Math.floor(b / 2);
}

/** 상자의 면(BoxGeometry 순서: +x, −x, +y, −y, +z, −z)과 면 UV(0~1) → 몸 아틀라스의 uv1. 윗면(+y)은 B 칸, 나머지는 A 칸 */
export function casingUv(face: number, u: number, v: number): [number, number] {
  const { width, region } = SURFACE.casing;
  // 칸 가장자리의 밉맵 번짐을 줄이려고 2픽셀씩 들입니다.
  const inset = 2 / region;
  const x0 = face === 2 ? region : 0;
  const lu = inset + u * (1 - 2 * inset);
  const lv = inset + v * (1 - 2 * inset);
  return [(x0 + lu * region) / width, lv];
}

/** 앞 패널이 쓰는 평평한 칸(C)의 가운데 */
export function casingNeutralUv(): [number, number] {
  const { width, region } = SURFACE.casing;
  return [(2 * region + region / 2) / width, 0.5];
}

/** 정수 격자 (i, j)와 씨앗의 0~1 해시(빌드 스크립트의 것과 같은 식) */
export function hash2(i: number, j: number, seed: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1274126177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * 테라초의 박힌 조각: 칸 cell픽셀의 지터 격자에서 칸마다 확률 chance로 반지름 rMin~rMax의 둥근 조각 하나(size픽셀마다 반복).
 * 점 (x, y)가 조각 안이면 그 조각의 번호 값(0~1)과 가장자리까지의 거리, 아니면 null
 */
export function chipAt(
  x: number,
  y: number,
  size: number,
  cell: number,
  chance: number,
  rMin: number,
  rMax: number,
  seed: number,
): { value: number; edge: number } | null {
  const n = Math.round(size / cell);
  const cx = Math.floor(x / cell);
  const cy = Math.floor(y / cell);
  const wrap = (k: number) => ((k % n) + n) % n;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = wrap(cx + i);
      const gy = wrap(cy + j);
      if (hash2(gx, gy, seed) > chance) continue;
      const px = (cx + i + hash2(gx, gy, seed + 1)) * cell;
      const py = (cy + j + hash2(gx, gy, seed + 2)) * cell;
      const r = rMin + (rMax - rMin) * hash2(gx, gy, seed + 3);
      const squash = 0.7 + 0.6 * hash2(gx, gy, seed + 4);
      const d = Math.hypot((x - px) * squash, (y - py) / squash);
      if (d < r) return { value: hash2(gx, gy, seed + 5), edge: r - d };
    }
  }
  return null;
}

/** 주기 period(격자 칸 수)로 이어지는 값 잡음(0~1). x, y는 격자 단위 */
export function valueNoise(x: number, y: number, period: number, seed: number): number {
  const wrap = (k: number) => ((k % period) + period) % period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(wrap(xi), wrap(yi), seed);
  const b = hash2(wrap(xi + 1), wrap(yi), seed);
  const c = hash2(wrap(xi), wrap(yi + 1), seed);
  const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** u, v ∈ [0, 1)에서 한 장으로 이어지는(이음매 없는) fbm, 0~1. 기본 격자 base칸, octaves겹 */
export function tileFbm(u: number, v: number, base: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const p = base * 2 ** o;
    sum += amp * valueNoise(u * p, v * p, p, seed + o * 17);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}
