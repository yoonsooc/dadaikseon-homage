// 탈출 결말의 "갇혀 있던 사람들"이 무너진 더미를 지나 걸어 나오는 길(Phase 13d-2). React·three 없이 순수 계산만 합니다.
//
// 더미는 바닥 격자의 높이 마당(cell마다 그 위에 선 사람의 발 높이)으로 바꿉니다. 내려앉은 TV 상자는 사람의 반 폭(pad)만큼 부풀려 그 윗면 높이를,
// 주저앉은 턱 판은 축에서의 거리로 판 높이를 줍니다. 길은 그 마당 위의 최단 경로(거리 + 높이 + 오르내림의 값, 사람마다 자기 방위의 부채꼴 안)라
// 빈 땅이 있으면 상자 사이의 틈으로 돌아 나가고, 틈이 없는 더미 한가운데에서는 낮은 곳을 골라 그 위를 넘습니다. 길 위의 발 높이는 지나는 자리의
// 부풀린 높이보다 낮아지지 않으므로(pathY ≥ fieldHeight) 몸이 상자를 뚫고 지나가지 않습니다(lib/people.test.ts).

import type { Collider } from "./character.ts";

type BoxCollider = Extract<Collider, { kind: "box" }>;

export interface HeightField {
  /** 칸 크기(m), 한 변의 칸 수, 격자의 -x·-z 모서리(m) */
  cell: number;
  n: number;
  origin: number;
  /** 칸마다 발 높이(m) */
  h: Float32Array;
}

export interface FieldOptions {
  cell: number;
  /** 격자가 덮는 반 변(m, 축에서) */
  extent: number;
  /** 상자를 부풀리는 폭(m): 사람의 반 폭 */
  pad: number;
}

/** 내려앉은 상자와 바닥(축에서의 거리 r의 함수, 주저앉은 판)으로 높이 마당을 만듭니다. */
export function heightField(boxes: readonly BoxCollider[], floorAt: (r: number) => number, options: FieldOptions): HeightField {
  const { cell, extent, pad } = options;
  const n = Math.ceil((extent * 2) / cell);
  const origin = -extent;
  const h = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const x = origin + (ix + 0.5) * cell;
      const z = origin + (iz + 0.5) * cell;
      h[iz * n + ix] = floorAt(Math.hypot(x, z));
    }
  }
  for (const box of boxes) {
    const cos = Math.cos(box.yaw);
    const sin = Math.sin(box.yaw);
    const hx = box.halfX + pad;
    const hz = box.halfZ + pad;
    const reach = Math.hypot(hx, hz);
    const ix0 = Math.max(0, Math.floor((box.x - reach - origin) / cell));
    const ix1 = Math.min(n - 1, Math.floor((box.x + reach - origin) / cell));
    const iz0 = Math.max(0, Math.floor((box.z - reach - origin) / cell));
    const iz1 = Math.min(n - 1, Math.floor((box.z + reach - origin) / cell));
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        // character.ts의 상자 판정과 같은 회전
        const dx = origin + (ix + 0.5) * cell - box.x;
        const dz = origin + (iz + 0.5) * cell - box.z;
        // 칸 가운데가 반 칸 안쪽이면 그 칸을 덮는다고 봄(칸 안 어디에 서도 부풀린 상자 밖)
        const lx = Math.abs(dx * cos - dz * sin) - cell * 0.71;
        const lz = Math.abs(dx * sin + dz * cos) - cell * 0.71;
        if (lx < hx && lz < hz) {
          const k = iz * n + ix;
          if (box.yMax > h[k]) h[k] = box.yMax;
        }
      }
    }
  }
  return { cell, n, origin, h };
}

const cellOf = (field: HeightField, v: number) => Math.min(field.n - 1, Math.max(0, Math.floor((v - field.origin) / field.cell)));

/** (x, z)가 든 칸의 발 높이 */
export function fieldHeight(field: HeightField, x: number, z: number): number {
  return field.h[cellOf(field, z) * field.n + cellOf(field, x)];
}

export interface RouteCost {
  /** 높이 1m 위를 1m 걷는 값(빈 땅을 좋아하게) */
  height: number;
  /** 1m 오르내리는 값 */
  climb: number;
  /** 길이 오를 수 있는 가장 높은 발 높이(m, Phase 14a). 이보다 높은 칸은 지나지 않음(없으면 제한 없음) */
  maxHeight?: number;
}

const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/**
 * start에서 goal까지의 칸 길(A*, 여덟 이웃). allowed(x, z)가 false인 칸과 cost.maxHeight보다 높은 칸은 지나지 않습니다(사람마다 자기 방위의 부채꼴).
 * 돌려주는 점은 [x, z]이고 처음과 끝은 start·goal 그대로입니다. 길이 없으면 곧은 선(두 점)입니다.
 */
export function routeOnField(
  field: HeightField,
  start: readonly [number, number],
  goal: readonly [number, number],
  allowed: (x: number, z: number) => boolean,
  cost: RouteCost,
): Array<[number, number]> {
  return findRoute(field, start, goal, allowed, cost) ?? [[start[0], start[1]], [goal[0], goal[1]]];
}

/** routeOnField와 같되 길이 없으면 null(다른 나오는 자리를 고르게) */
export function findRoute(
  field: HeightField,
  start: readonly [number, number],
  goal: readonly [number, number],
  allowed: (x: number, z: number) => boolean,
  cost: RouteCost,
): Array<[number, number]> | null {
  const cap = cost.maxHeight ?? Infinity;
  const { n, cell, origin, h } = field;
  const center = (i: number) => origin + (i + 0.5) * cell;
  const s = cellOf(field, start[1]) * n + cellOf(field, start[0]);
  const g = cellOf(field, goal[1]) * n + cellOf(field, goal[0]);
  const gx = center(g % n);
  const gz = center(Math.floor(g / n));
  const dist = new Float32Array(n * n).fill(Infinity);
  const from = new Int32Array(n * n).fill(-1);
  const closed = new Uint8Array(n * n);
  // 작은 이진 힙(칸 번호, 값)
  const heapK: number[] = [];
  const heapF: number[] = [];
  const push = (k: number, f: number) => {
    let i = heapK.length;
    heapK.push(k);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= f) break;
      heapK[i] = heapK[p];
      heapF[i] = heapF[p];
      i = p;
    }
    heapK[i] = k;
    heapF[i] = f;
  };
  const pop = (): number => {
    const top = heapK[0];
    const lastK = heapK.pop()!;
    const lastF = heapF.pop()!;
    if (heapK.length > 0) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= heapK.length) break;
        const r = l + 1;
        const c = r < heapK.length && heapF[r] < heapF[l] ? r : l;
        if (heapF[c] >= lastF) break;
        heapK[i] = heapK[c];
        heapF[i] = heapF[c];
        i = c;
      }
      heapK[i] = lastK;
      heapF[i] = lastF;
    }
    return top;
  };
  const heuristic = (k: number) => Math.hypot(center(k % n) - gx, center(Math.floor(k / n)) - gz);
  dist[s] = 0;
  push(s, heuristic(s));
  while (heapK.length > 0) {
    const k = pop();
    if (closed[k]) continue;
    closed[k] = 1;
    if (k === g) break;
    const ix = k % n;
    const iz = Math.floor(k / n);
    for (const [ox, oz] of NEIGHBORS) {
      const jx = ix + ox;
      const jz = iz + oz;
      if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue;
      const j = jz * n + jx;
      if (closed[j] || (j !== g && (h[j] > cap || !allowed(center(jx), center(jz))))) continue;
      // 대각선은 옆의 두 칸이 양 끝보다 높지 않을 때만(모서리를 질러 상자 귀퉁이에 올라서지 않게)
      if (ox !== 0 && oz !== 0 && Math.max(h[iz * n + jx], h[jz * n + ix]) > Math.max(h[k], h[j])) continue;
      const step = (ox !== 0 && oz !== 0 ? Math.SQRT2 : 1) * cell;
      const d = dist[k] + step * (1 + cost.height * (h[k] + h[j]) * 0.5) + cost.climb * Math.abs(h[j] - h[k]);
      if (d < dist[j]) {
        dist[j] = d;
        from[j] = k;
        push(j, d + heuristic(j));
      }
    }
  }
  if (from[g] < 0 && g !== s) return null;
  const cells: number[] = [];
  for (let k = g; k !== s; k = from[k]) cells.push(k);
  cells.reverse();
  const points: Array<[number, number]> = [[start[0], start[1]]];
  // 마지막 칸 가운데 대신 goal 그대로
  for (const k of cells.slice(0, -1)) points.push([center(k % n), center(Math.floor(k / n))]);
  points.push([goal[0], goal[1]]);
  return points;
}

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  /** 처음부터의 수평 길이(m) */
  s: number;
}

/**
 * 칸 길을 고르게 폅니다: 수평은 이웃 점의 평균(앞뒤 window 점, 처음·끝은 그대로)으로 편 뒤 step(m)마다 점을 다시 찍고,
 * 발 높이는 그 점에서 앞뒤 reach(m) 안의 점들이 선 칸의 높이 가운데 가장 높은 값입니다.
 * 펴서 모서리를 질러도 지나는 자리의 높이를 다시 읽으므로 발이 상자 윗면보다 낮아지지 않고, 오르기 전에 미리 올라섭니다.
 */
export function smoothPath(field: HeightField, points: ReadonlyArray<readonly [number, number]>, window: number, step = 0.05, reach = 0.3): PathPoint[] {
  const m = points.length;
  const xz = points.map((point, i) => {
    if (i === 0 || i === m - 1) return [point[0], point[1]] as const;
    const w = Math.min(window, i, m - 1 - i);
    let x = 0;
    let z = 0;
    for (let k = -w; k <= w; k++) {
      x += points[i + k][0];
      z += points[i + k][1];
    }
    const ax = x / (w * 2 + 1);
    const az = z / (w * 2 + 1);
    // 편 점이 둘레의 칸 길보다 높은 칸에 들어가면(모서리를 질러 상자에 오름) 펴지 않음
    let around = 0;
    for (let k = -w; k <= w; k++) around = Math.max(around, fieldHeight(field, points[i + k][0], points[i + k][1]));
    return fieldHeight(field, ax, az) > around ? ([point[0], point[1]] as const) : ([ax, az] as const);
  });
  const dense: Array<{ x: number; z: number; s: number }> = [{ x: xz[0][0], z: xz[0][1], s: 0 }];
  let s = 0;
  for (let i = 1; i < m; i++) {
    const [ax, az] = xz[i - 1];
    const [bx, bz] = xz[i];
    const length = Math.hypot(bx - ax, bz - az);
    const parts = Math.max(1, Math.ceil(length / step));
    for (let k = 1; k <= parts; k++) dense.push({ x: ax + ((bx - ax) * k) / parts, z: az + ((bz - az) * k) / parts, s: s + (length * k) / parts });
    s += length;
  }
  const raw = dense.map((p) => fieldHeight(field, p.x, p.z));
  let lo = 0;
  let hi = 0;
  return dense.map((p, i) => {
    while (dense[lo].s < p.s - reach) lo++;
    while (hi + 1 < dense.length && dense[hi + 1].s <= p.s + reach) hi++;
    let y = 0;
    for (let k = Math.max(0, Math.min(lo, i - 1)); k <= Math.min(dense.length - 1, Math.max(hi, i + 1)); k++) y = Math.max(y, raw[k]);
    return { x: p.x, y, z: p.z, s: p.s };
  });
}

/** 길 위 수평 길이 s의 자리와 가는 방향(+Z가 0, atan2(dx, dz)) */
export function pathAt(path: readonly PathPoint[], s: number): { x: number; y: number; z: number; heading: number } {
  const last = path.length - 1;
  if (s <= 0 || last < 1) {
    const b = path[Math.min(1, last)];
    return { x: path[0].x, y: path[0].y, z: path[0].z, heading: Math.atan2(b.x - path[0].x, b.z - path[0].z) };
  }
  // 점이 고르게(step) 찍혀 있으므로 이분 탐색
  let lo = 1;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (path[mid].s < s) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const a = path[i - 1];
  const b = path[i];
  const k = b.s > a.s ? Math.min(1, (s - a.s) / (b.s - a.s)) : 1;
  // 방향은 조금 앞을 보고(꺾이는 곳에서 몸이 튀지 않게)
  const ahead = path[Math.min(last, i + 6)];
  const behind = path[Math.max(0, i - 7)];
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, heading: Math.atan2(ahead.x - behind.x, ahead.z - behind.z) };
}

/** 지나는 자리의 높이(점 사이를 step m마다)보다 발이 낮아진 가장 큰 값(m). 0이면 상자를 뚫지 않음 */
export function pathPenetration(field: HeightField, path: readonly PathPoint[], step = 0.05): number {
  let worst = 0;
  const total = path[path.length - 1].s;
  for (let s = 0; s <= total; s += step) {
    const p = pathAt(path, s);
    worst = Math.max(worst, fieldHeight(field, p.x, p.z) - p.y);
  }
  return worst;
}

/** [시각, 값] 표의 선형 보간(표 밖은 끝 값) */
export function curveAt(curve: ReadonlyArray<readonly [number, number]>, t: number): number {
  if (t <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    if (t <= curve[i][0]) {
      const [t0, v0] = curve[i - 1];
      const [t1, v1] = curve[i];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return curve[curve.length - 1][1];
}

// ---------- 차림(변형과 색) ----------

/** 변형: 보이는 머리 장식과 슬롯 사이의 짝(값이 다른 슬롯 이름이면 그 슬롯의 색) */
export interface LookVariant {
  id: string;
  gear: readonly string[];
  sleeve: string;
  forearm: string;
  shin: string;
  gearTint: string;
}

export interface LookPalette {
  skin: readonly string[];
  hair: readonly string[];
  top: readonly string[];
  bottom: readonly string[];
  shoe: readonly string[];
  /** 모자·조끼 속 셔츠처럼 따로 고르는 색 */
  accent: readonly string[];
}

export interface PersonLook {
  variant: number;
  gear: readonly string[];
  /** 슬롯(skin, hair, top, sleeve, forearm, bottom, shin, shoe, gear)마다 sRGB 색 */
  colors: Record<string, string>;
}

/** j번 사람의 차림: 변형은 여섯을 고르게 돌리고, 색은 슬롯마다 팔레트에서 고정 난수로 고릅니다. */
export function personLook(j: number, variants: readonly LookVariant[], palette: LookPalette, rand: (k: number) => number): PersonLook {
  // 변형 수와 서로소인 걸음(변형 수 - 1)으로 돌아 이웃한 사람(방위 차례)이 같은 변형이 되지 않게
  const variant = (j * (variants.length - 1)) % variants.length;
  const v = variants[variant];
  const pick = (list: readonly string[], salt: number) => list[Math.floor(rand(j * 13 + salt) * list.length) % list.length];
  const colors: Record<string, string> = {
    skin: pick(palette.skin, 1),
    hair: pick(palette.hair, 2),
    top: pick(palette.top, 3),
    bottom: pick(palette.bottom, 4),
    shoe: pick(palette.shoe, 5),
    accent: pick(palette.accent, 6),
  };
  // 윗옷과 바지가 같은 색이면 바지를 다음 색으로
  if (colors.top === colors.bottom) colors.bottom = palette.bottom[(palette.bottom.indexOf(colors.bottom) + 1) % palette.bottom.length];
  const resolve = (value: string) => colors[value] ?? value;
  colors.sleeve = resolve(v.sleeve);
  colors.forearm = resolve(v.forearm);
  colors.shin = resolve(v.shin);
  colors.gear = resolve(v.gearTint);
  return { variant, gear: v.gear, colors };
}

/** 정해 둔 차림(Phase 14a, NPC): 변형 id와 기본 슬롯 색으로 sleeve·forearm·shin·gear까지 채웁니다(personLook과 같은 짝). 없는 변형이면 첫 변형 */
export function fixedLook(id: string, variants: readonly LookVariant[], base: { skin: string; hair: string; top: string; bottom: string; shoe: string; accent: string }): PersonLook {
  const variant = Math.max(0, variants.findIndex((v) => v.id === id));
  const v = variants[variant];
  const colors: Record<string, string> = { ...base };
  const resolve = (value: string) => colors[value] ?? value;
  colors.sleeve = resolve(v.sleeve);
  colors.forearm = resolve(v.forearm);
  colors.shin = resolve(v.shin);
  colors.gear = resolve(v.gearTint);
  return { variant, gear: v.gear, colors };
}
