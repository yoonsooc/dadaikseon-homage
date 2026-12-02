// 스크롤 진행률(0~1)과 시기 구간의 계산. DOM·React에 기대지 않는 순수 함수라 node --test로 검증합니다.
// 구간 값은 config/era.ts에 있고, 스크롤을 읽어 스토어에 쓰는 쪽은 components/ui/EraScroll.tsx입니다.

import { ERA_FOLLOW, ERA_SEGMENTS, type EraFollow, type EraSegment, type EraSegmentId } from "../config/era.ts";

export interface EraSpan {
  id: EraSegmentId;
  /** 구간이 시작하는 진행률(앞 구간의 끝) */
  start: number;
  end: number;
}

/** 지금 진행률이 속한 구간과, 그 구간 안에서의 진행(0~1) */
export interface EraPosition {
  id: EraSegmentId;
  index: number;
  local: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** 진행률로 쓸 수 있게 다듬은 값: NaN·무한은 0, 범위 밖은 0~1로 자릅니다. */
const clean = (value: number) => (Number.isFinite(value) ? clamp01(value) : 0);

/**
 * 구간마다 시작과 끝을 붙입니다. 끝은 0보다 크고 앞 구간보다 커야 하며 마지막은 1이어야 합니다.
 * 설정이 어긋나면 조용히 넘기지 않고 오류를 냅니다(빌드와 테스트가 먼저 멈춥니다).
 */
export function eraSpans(segments: readonly EraSegment[] = ERA_SEGMENTS): EraSpan[] {
  if (segments.length === 0) throw new Error("era: 구간이 하나도 없습니다");
  let start = 0;
  return segments.map((segment, index) => {
    if (!(segment.end > start)) throw new Error(`era: ${segment.id}의 끝(${segment.end})이 시작(${start})보다 크지 않습니다`);
    if (index === segments.length - 1 && segment.end !== 1) throw new Error(`era: 마지막 구간의 끝은 1이어야 합니다`);
    const span = { id: segment.id, start, end: segment.end };
    start = segment.end;
    return span;
  });
}

/** 설정(config/era.ts)의 구간. 스크롤할 때마다 다시 만들지 않게 한 번만 구합니다. */
const CONFIG_SPANS = eraSpans();

/**
 * 진행률이 속한 구간. 경계값은 뒤 구간에 속합니다(0.04는 구간 "1"의 시작). 1은 마지막 구간의 끝(local 1)입니다.
 * 범위 밖의 값과 NaN은 0~1로 자릅니다.
 */
export function eraAt(progress: number, spans: readonly EraSpan[] = CONFIG_SPANS): EraPosition {
  const p = Number.isFinite(progress) ? clamp01(progress) : 0;
  let index = spans.findIndex((span) => p < span.end);
  if (index === -1) index = spans.length - 1;
  const span = spans[index];
  return { id: span.id, index, local: clamp01((p - span.start) / (span.end - span.start)) };
}

/**
 * 이웃 구간으로 한 칸(터치의 ▲▼ 단추): 다음(+1)은 다음 구간의 시작, 이전(−1)은 앞 구간의 시작입니다. 자막은 구간마다 하나라
 * 한 번 누르면 자막이 하나씩 넘어갑니다. 구간 가운데에 있어도 이전은 앞 구간의 시작입니다(지금 구간의 처음이 아님).
 * 처음·끝 구간에서 더 갈 곳이 없으면 null입니다.
 */
export function stepSegment(progress: number, direction: 1 | -1, spans: readonly EraSpan[] = CONFIG_SPANS): number | null {
  const { index } = eraAt(progress, spans);
  const to = index + direction;
  if (to < 0 || to >= spans.length) return null;
  return spans[to].start;
}

/**
 * 스크롤 위치(y, px)를 진행률로 바꿉니다. anchors[i]는 구간 i의 구획 윗변이 화면 위에 닿는 스크롤 위치이고,
 * 마지막 구간은 maxScroll(끝까지 내린 위치)에서 끝납니다. 구획 높이가 내용 때문에 설정보다 길어져도
 * 구간 경계가 구획 경계와 맞도록 구간마다 따로 비례 배분합니다.
 */
export function progressFromScroll(
  y: number,
  anchors: readonly number[],
  maxScroll: number,
  spans: readonly EraSpan[] = CONFIG_SPANS,
): number {
  if (anchors.length !== spans.length) throw new Error("era: 구획 수와 구간 수가 다릅니다");
  if (!(maxScroll > 0)) return 0;
  if (y >= maxScroll) return 1;
  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const from = anchors[index];
    if (y < from && index > 0) continue;
    const to = index === spans.length - 1 ? maxScroll : Math.min(anchors[index + 1], maxScroll);
    const span = spans[index];
    const ratio = to > from ? clamp01((y - from) / (to - from)) : 1;
    return span.start + ratio * (span.end - span.start);
  }
  return 0;
}

/** progressFromScroll의 반대: 진행률이 되는 스크롤 위치(px). `?era=`와 진행 표시의 눈금 누르기가 씁니다. */
export function scrollFromProgress(
  progress: number,
  anchors: readonly number[],
  maxScroll: number,
  spans: readonly EraSpan[] = CONFIG_SPANS,
): number {
  if (anchors.length !== spans.length) throw new Error("era: 구획 수와 구간 수가 다릅니다");
  const { index, local } = eraAt(progress, spans);
  if (progress >= 1) return maxScroll;
  const from = Math.min(anchors[index], maxScroll);
  const to = index === spans.length - 1 ? maxScroll : Math.min(anchors[index + 1], maxScroll);
  return from + local * (to - from);
}

/** 오른쪽 진행 표시의 눈금: 설정에 marker가 있는 구간의 시작 진행률 */
export function eraMarkers(
  segments: readonly EraSegment[] = ERA_SEGMENTS,
): Array<{ id: EraSegmentId; label: string; progress: number }> {
  const spans = eraSpans(segments);
  return segments.flatMap((segment, index) =>
    segment.marker ? [{ id: segment.id, label: segment.marker, progress: spans[index].start }] : [],
  );
}

/**
 * 진행 표시 막대 위의 자리(0 = 위, 1 = 아래). 눈금은 고르게 띄워 둡니다(i번째 눈금이 (i + 0.5) / n).
 * 구간 길이를 그대로 쓰면 2003과 2018(0.06 차이)처럼 가까운 눈금이 겹치므로, 진행률을 눈금 사이에서 구간별로 비례 배분합니다.
 */
export function trackPosition(progress: number, markers: ReturnType<typeof eraMarkers>): number {
  const p = Number.isFinite(progress) ? clamp01(progress) : 0;
  const n = markers.length;
  if (n === 0) return p;
  const knots: Array<[number, number]> = [[0, 0], ...markers.map((m, i): [number, number] => [m.progress, (i + 0.5) / n]), [1, 1]];
  for (let i = 1; i < knots.length; i += 1) {
    const [x1, y1] = knots[i];
    if (p > x1 && i < knots.length - 1) continue;
    const [x0, y0] = knots[i - 1];
    return x1 > x0 ? y0 + ((p - x0) / (x1 - x0)) * (y1 - y0) : y1;
  }
  return 1;
}

/** 지금 구간이 어느 눈금 뒤에 있는지(진행 표시에서 켜 둘 눈금). 첫 눈금보다 앞이면 null입니다. */
export function activeMarker(progress: number, markers: ReturnType<typeof eraMarkers>): EraSegmentId | null {
  let active: EraSegmentId | null = null;
  for (const marker of markers) if (progress >= marker.progress) active = marker.id;
  return active;
}

/** 검증용 `?era=0.9`: 0~1의 수면 그 진행률, 글자가 든 구간 id(`?era=7b`, `5c`)면 그 구간의 시작, 없거나 둘 다 아니면 null. 범위 밖은 0~1로 자릅니다. */
export function eraFromQuery(search: string, spans: readonly EraSpan[] = CONFIG_SPANS): number | null {
  const raw = new URLSearchParams(search).get("era");
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  // 수로 읽히는 값(구간 0~6의 id 포함)은 진행률로 봅니다. `?era=1`은 맨 끝입니다.
  const segment = Number.isNaN(value) ? spans.find((span) => span.id === raw.trim()) : undefined;
  if (segment) return segment.start;
  return Number.isFinite(value) ? clamp01(value) : null;
}

// ---------- 빠른 스크롤 따라가기(target → shown) ----------
// 스크롤 위치에서 바로 나온 진행률이 target, 장면·자막이 쓰는 진행률이 shown입니다. 값과 까닭은 config/era.ts의 ERA_FOLLOW.

/**
 * shown을 target 쪽으로 dt초만큼 옮깁니다. 지수 감쇠(시간 상수 timeConstant)로 다가가되 1초에 maxRate보다 빨리 움직이지 않고,
 * snap보다 가까우면 target에 딱 맞춥니다. dt는 maxStep에서 자릅니다(오래 끊긴 프레임에도 한 번에 크게 뛰지 않게).
 * 그래서 shown은 target을 넘어가지 않고, 어떤 점프에서도 구간 경계를 하나씩 차례로 넘습니다.
 */
export function followProgress(shown: number, target: number, dt: number, follow: EraFollow = ERA_FOLLOW): number {
  const from = clean(shown);
  const to = clean(target);
  const delta = to - from;
  if (Math.abs(delta) <= follow.snap) return to;
  if (!(dt > 0)) return from;
  const step = Math.min(dt, follow.maxStep);
  const limit = follow.maxRate * step;
  const eased = delta * (1 - Math.exp(-step / follow.timeConstant));
  const next = from + Math.max(-limit, Math.min(limit, eased));
  return Math.abs(to - next) <= follow.snap ? to : next;
}

/** shown이 구간 경계를 넘은 일 하나. 뒤 Phase의 물리·사건(붕괴, 되감기 등)이 이것을 차례로 받으면 됩니다. */
export interface EraCrossing {
  /** 넘은 경계의 진행률(뒤 구간의 시작) */
  at: number;
  /** 떠난 구간과 들어간 구간 */
  from: EraSegmentId;
  to: EraSegmentId;
  /** 1은 앞(아래로 스크롤), -1은 뒤(위로 되감기) */
  direction: 1 | -1;
}

/**
 * from에서 to로 갈 때 넘는 구간 경계를 지나는 차례대로 돌려줍니다. 경계값은 뒤 구간에 속하므로(eraAt와 같은 규칙)
 * 앞으로 갈 때는 from < 경계 ≤ to, 뒤로 갈 때는 to < 경계 ≤ from인 경계를 넘은 것입니다.
 * 한 프레임에 경계 여럿을 넘어도(짧은 구간, 느린 프레임) 빠짐없이 순서대로 나옵니다.
 */
export function eraCrossings(from: number, to: number, spans: readonly EraSpan[] = CONFIG_SPANS): EraCrossing[] {
  const a = clean(from);
  const b = clean(to);
  const crossings: EraCrossing[] = [];
  if (b > a) {
    for (let i = 1; i < spans.length; i += 1) {
      const at = spans[i].start;
      if (a < at && at <= b) crossings.push({ at, from: spans[i - 1].id, to: spans[i].id, direction: 1 });
    }
  } else if (b < a) {
    for (let i = spans.length - 1; i >= 1; i -= 1) {
      const at = spans[i].start;
      if (b < at && at <= a) crossings.push({ at, from: spans[i].id, to: spans[i - 1].id, direction: -1 });
    }
  }
  return crossings;
}

/** 큰 점프의 문턱: 이보다 멀면 followProgress가 속도 제한(maxRate)에 걸린 상태입니다(config/era.ts의 ERA_FOLLOW 주석). */
export const jumpThreshold = (follow: EraFollow = ERA_FOLLOW) => follow.maxRate * follow.timeConstant;

/**
 * 한 프레임 뒤의 자막(prev는 지금 떠 있는 자막). 규칙:
 * 1. target까지의 차이가 큰 점프의 문턱(maxRate × timeConstant) 이하면 target 구간의 자막. 천천히 스크롤할 때는 늘 이 경우라
 *    자막이 스크롤과 함께 바로 바뀌고, 큰 점프는 멈추기 약 0.6초 전(감쇠 꼬리)부터 멈출 곳의 자막이 나옵니다. 눈금 누르기처럼
 *    target이 구간 경계에 딱 있어도 앞 구간 자막이 꼬리 동안 떴다가 바뀌지 않습니다.
 * 2. 문턱보다 멀면(큰 점프 중) 자막을 비웁니다(null). 지나가는 구간의 자막은 길이와 상관없이 띄우지 않고, 점프를 시작할 때 떠 있던
 *    자막도 바로 내립니다. 다만 같은 구간 안의 큰 이동(target과 shown이 같은 구간이고 그 자막이 이미 떠 있음)은 그대로 둡니다.
 *    "이미 떠 있음"을 보는 까닭: 1초에 maxRate보다 빠른 스크롤이 계속되면 shown이 target의 구간에 잠깐씩 들어갔다 나오는데,
 *    그때마다 자막이 번쩍이지 않게 합니다.
 */
export function captionFor(
  prev: EraSegmentId | null,
  shown: number,
  target: number,
  follow: EraFollow = ERA_FOLLOW,
  spans: readonly EraSpan[] = CONFIG_SPANS,
): EraSegmentId | null {
  const goal = eraAt(target, spans);
  if (Math.abs(clean(target) - clean(shown)) <= jumpThreshold(follow)) return goal.id;
  return prev === goal.id && eraAt(shown, spans).index === goal.index ? prev : null;
}
