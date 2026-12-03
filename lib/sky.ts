import { CHASSIS_SIZE, CRT_DIMENSIONS, SCREEN_CENTER } from "../config/monitors.ts";
import { SKY, type SkyPalette, type SkyPhase, type SkyScreenConfig, type SkyScreenContent, type SkyScreenModel } from "../config/sky.ts";
import { seededRandom } from "./tower.ts";

// 하늘의 순수 계산: 시각 → 색 묶음(낮·밤), 거대 스크린과 배경 무늬의 자리. three.js와 DOM에 기대지 않아 node --test로 확인합니다.

type SkyConfig = typeof SKY;
type Anchor = SkyConfig["anchors"][number];
export type Vec3 = [number, number, number];

// ---------- 색 ----------

function channels(hex: string): Vec3 {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex([r, g, b]: Vec3): string {
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

/** 두 색(#rrggbb)을 sRGB 값 그대로 선형으로 섞습니다. 채널은 반올림합니다. */
export function mixHex(a: string, b: string, t: number): string {
  const from = channels(a);
  const to = channels(b);
  return toHex(from.map((value, index) => Math.round(value + (to[index] - value) * t)) as Vec3);
}

/** WCAG 상대 휘도(0 = 검정, 1 = 흰색) */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 대비(1~21). 4.5 이상이면 본문 글자로 읽기 좋은 대비입니다. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

// ---------- 시각 ----------

/**
 * `?time=` 인자 → 시각(0 이상 24 미만). 이름(night, dawn, day, dusk)이나 숫자(14, 6.5, 25는 1시)를 받습니다.
 * 없거나 읽을 수 없으면 null이고, 그때는 브라우저의 현지 시각을 씁니다.
 */
export function parseTime(query: string | null, config: SkyConfig = SKY): number | null {
  if (query === null || query === "") return null;
  if (Object.prototype.hasOwnProperty.call(config.keywords, query)) return config.keywords[query as SkyPhase];
  const value = Number(query);
  return Number.isFinite(value) ? ((value % 24) + 24) % 24 : null;
}

/** 현지 시각을 소수 시각으로(14:30 → 14.5) */
export function localHour(date: Date): number {
  return date.getHours() + date.getMinutes() / 60;
}

/** 시각이 놓인 두 시점과 그 사이의 비율. 마지막 시점 뒤는 다음 날 첫 시점으로 이어집니다. */
export function skySegment(hour: number, anchors: readonly Anchor[] = SKY.anchors): { from: Anchor; to: Anchor; t: number } {
  let index = anchors.length - 1;
  anchors.forEach((anchor, i) => {
    if (anchor.hour <= hour) index = i;
  });
  const from = anchors[index];
  const to = anchors[(index + 1) % anchors.length];
  let start = from.hour;
  let end = to.hour;
  if (hour < start) start -= 24;
  if (end <= start) end += 24;
  return { from, to, t: (hour - start) / (end - start) };
}

export type SkyTone = "light" | "dark";

export interface SkyState {
  hour: number;
  /** 가까운 쪽 시점의 이름 */
  phase: SkyPhase;
  /** HUD 글자색을 고르는 배경의 밝기: light면 어두운 글자, dark면 밝은 글자 */
  tone: SkyTone;
  palette: SkyPalette;
}

function mixPalette(a: SkyPalette, b: SkyPalette, t: number): SkyPalette {
  const n = (x: number, y: number) => Math.round((x + (y - x) * t) * 1000) / 1000;
  return {
    backdrop: a.backdrop.map((color, index) => mixHex(color, b.backdrop[index], t)) as unknown as SkyPalette["backdrop"],
    fog: mixHex(a.fog, b.fog, t),
    hemiSky: mixHex(a.hemiSky, b.hemiSky, t),
    hemiGround: mixHex(a.hemiGround, b.hemiGround, t),
    hemiIntensity: n(a.hemiIntensity, b.hemiIntensity),
    keyIntensity: n(a.keyIntensity, b.keyIntensity),
    environment: n(a.environment, b.environment),
    lineA: mixHex(a.lineA, b.lineA, t),
    lineB: mixHex(a.lineB, b.lineB, t),
    lineC: mixHex(a.lineC, b.lineC, t),
    patternOpacity: n(a.patternOpacity, b.patternOpacity),
    glow: n(a.glow, b.glow),
    ground: mixHex(a.ground, b.ground, t),
    screenGlow: n(a.screenGlow, b.screenGlow),
    floorPool: n(a.floorPool, b.floorPool),
  };
}

/** 배경 바깥쪽(셋째·넷째 색)의 평균 휘도로 HUD 글자의 톤을 고릅니다. */
export function toneOf(backdrop: SkyPalette["backdrop"], config: SkyConfig = SKY): SkyTone {
  const luminance = (relativeLuminance(backdrop[2]) + relativeLuminance(backdrop[3])) / 2;
  return luminance > config.lightToneLuminance ? "light" : "dark";
}

/** 시각 → 색 묶음. 첫 화면 전의 인라인 스크립트(skyBootScript)도 배경색과 톤을 같은 방법으로 계산합니다. */
export function skyAt(hour: number, config: SkyConfig = SKY): SkyState {
  const { from, to, t } = skySegment(hour, config.anchors);
  const palette = mixPalette(from.palette, to.palette, t);
  return { hour, phase: t < 0.5 ? from.phase : to.phase, tone: toneOf(palette.backdrop, config), palette };
}

/**
 * 첫 화면 전에 <head>에서 도는 스크립트. 페이지는 정적 프리렌더라 서버는 방문자의 시각을 모르므로,
 * 브라우저가 그리기 전에 배경 네 색(--sky-0~3)과 톤·시점 표시(data-sky-tone, data-sky-phase)를 <html>에 심습니다.
 * skyAt과 같은 계산을 작은 ES5 코드로 다시 쓴 것이고, 둘이 같은 값을 내는지는 lib/sky.test.ts가 확인합니다.
 */
export function skyBootScript(config: SkyConfig = SKY): string {
  const anchors = config.anchors.map((anchor) => [anchor.hour, anchor.phase, anchor.palette.backdrop]);
  return `(function(){try{var A=${JSON.stringify(anchors)},K=${JSON.stringify(config.keywords)},L=${config.lightToneLuminance};
var q=new URLSearchParams(location.search).get("time"),d=new Date(),h=d.getHours()+d.getMinutes()/60;
if(q!==null&&q!==""){if(Object.prototype.hasOwnProperty.call(K,q))h=K[q];else{var n=Number(q);if(isFinite(n))h=((n%24)+24)%24}}
var i=A.length-1;for(var j=0;j<A.length;j++)if(A[j][0]<=h)i=j;
var a=A[i],b=A[(i+1)%A.length],s=a[0],e=b[0];if(h<s)s-=24;if(e<=s)e+=24;var t=(h-s)/(e-s);
function c(x){var v=parseInt(x.slice(1),16);return[(v>>16)&255,(v>>8)&255,v&255]}
function m(x,y){var p=c(x),r=c(y),o=[];for(var k=0;k<3;k++)o.push(Math.round(p[k]+(r[k]-p[k])*t));return"#"+((1<<24)|(o[0]<<16)|(o[1]<<8)|o[2]).toString(16).slice(1)}
function l(x){var p=c(x),w=[.2126,.7152,.0722],s=0;for(var k=0;k<3;k++){var u=p[k]/255;s+=w[k]*(u<=.04045?u/12.92:Math.pow((u+.055)/1.055,2.4))}return s}
var r=document.documentElement,g=[];for(var k=0;k<4;k++){g.push(m(a[2][k],b[2][k]));r.style.setProperty("--sky-"+k,g[k])}
r.setAttribute("data-sky-tone",(l(g[2])+l(g[3]))/2>L?"light":"dark");r.setAttribute("data-sky-phase",t<.5?a[1]:b[1])}catch(x){}})()`;
}

// ---------- 거대 스크린 ----------

export interface SkyScreen {
  /** 화면 가운데 */
  position: Vec3;
  /** Euler 각(라디안, 순서 YXZ): [아래로 숙인 각, 방위, 면 안의 기울기] */
  rotation: Vec3;
  /** 화면이 바라보는 방향(단위 벡터) */
  normal: Vec3;
  width: number;
  height: number;
  model: SkyScreenModel;
  content: SkyScreenContent;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Euler(YXZ) [x, y, z]로 돌린 면의 앞(+Z) 방향 */
export function facing(tilt: number, yaw: number): Vec3 {
  return [Math.sin(yaw) * Math.cos(tilt), -Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)];
}

/** 설정의 자리(방위·거리·높이·기울기) → 화면의 위치와 방향. 화면은 탑의 축을 향한 뒤 아래로 숙입니다. */
export function skyScreenLayout(configs: readonly SkyScreenConfig[] = SKY.screens): SkyScreen[] {
  return configs.map((config) => {
    const azimuth = radians(config.azimuth);
    const x = Math.sin(azimuth) * config.radius;
    const z = Math.cos(azimuth) * config.radius;
    const yaw = Math.atan2(-x, -z) + radians(config.turn);
    const tilt = radians(config.tilt);
    return {
      position: [x, config.height, z],
      rotation: [tilt, yaw, radians(config.roll)],
      normal: facing(tilt, yaw),
      width: config.width,
      height: (config.width * 3) / 4,
      model: config.model ?? "flat",
      content: config.content,
    };
  });
}

/** 브라운관 TV의 배율: 타워 TV 화면(폭 0.96m)을 이 거대 스크린의 폭으로 키우는 값 */
export function crtScale(screen: Pick<SkyScreen, "width">): number {
  return screen.width / CRT_DIMENSIONS.screenWidth;
}

/**
 * 섀시까지 포함해 화면을 감싸는 구. 얇은 스크린은 화면 뒤로 깊이의 절반만큼 물린 상자를,
 * 브라운관 TV는 키운 타워 TV 섀시(화면 개구부가 위로 치우치고 뒤통수가 길다)를 감쌉니다.
 */
export function screenBounds(
  screen: Pick<SkyScreen, "position" | "normal" | "width" | "height" | "model">,
  config: Pick<SkyConfig, "screenBezel" | "screenDepth" | "crtDepthScale"> = SKY,
): { center: Vec3; radius: number } {
  let back: number;
  let radius: number;
  if (screen.model === "crt") {
    const scale = crtScale(screen);
    const depth = (CRT_DIMENSIONS.bodyDepth * config.crtDepthScale + CRT_DIMENSIONS.bezelDepth) * scale;
    // 화면 가운데에서 섀시 가장자리까지: 개구부가 섀시 가운데보다 SCREEN_CENTER[1]만큼 위라 아래쪽이 더 멉니다.
    const half = [CHASSIS_SIZE[0] / 2, CHASSIS_SIZE[1] / 2 + Math.abs(SCREEN_CENTER[1])].map((value) => value * scale);
    back = depth / 2 - CRT_DIMENSIONS.bezelDepth * scale;
    radius = Math.hypot(half[0], half[1], depth / 2);
  } else {
    back = config.screenDepth / 2;
    radius = Math.hypot(screen.width / 2 + config.screenBezel, screen.height / 2 + config.screenBezel, config.screenDepth / 2);
  }
  const [x, y, z] = screen.position;
  const [nx, ny, nz] = screen.normal;
  return { center: [x - nx * back, y - ny * back, z - nz * back], radius };
}

// ---------- 배경 무늬 ----------

export interface SkyPattern {
  position: Vec3;
  /** Euler(YXZ) [x, y]. z(면 안의 회전)는 phase + spin × 시간입니다. */
  tilt: number;
  yaw: number;
  phase: number;
  /** 도는 빠르기(rad/s), 부호가 방향 */
  spin: number;
  /** 판의 지름(m) */
  size: number;
  /** 무늬 번호(0 동심원, 1 톱니 바퀴, 2 구슬 고리, 3 굵은 호) */
  motif: number;
}

export const PATTERN_MOTIFS = 4;

/** 하늘 여러 곳에 크기·각도가 다른 무늬 판을 흩어 둡니다. 시드가 같으면 언제나 같은 배치입니다. */
/** 무늬 한 겹의 설정(SKY.patterns, SKY.farPatterns) */
export interface PatternLayerConfig {
  count: number;
  distance: readonly [number, number];
  size: readonly [number, number];
  elevation: readonly [number, number];
  spin: readonly [number, number];
  skew: readonly [number, number];
  seed: number;
}

export function skyPatternLayout(config: PatternLayerConfig = SKY.patterns): SkyPattern[] {
  const random = seededRandom(config.seed);
  const between = ([low, high]: readonly [number, number]) => low + (high - low) * random();
  return Array.from({ length: config.count }, (_, index) => {
    // 방위는 고르게 나눈 뒤 조금씩 흔들어, 한쪽에 몰리지 않게 합니다.
    const azimuth = ((index + random() * 0.8) / config.count) * Math.PI * 2;
    const distance = between(config.distance);
    const elevation = radians(between(config.elevation));
    const size = between(config.size);
    const horizontal = Math.cos(elevation) * distance;
    // 판의 아래쪽이 바닥 밑으로 많이 묻히지 않게 가운데 높이의 하한을 둡니다.
    const y = Math.max(Math.sin(elevation) * distance, size * 0.3);
    const position: Vec3 = [Math.sin(azimuth) * horizontal, y, Math.cos(azimuth) * horizontal];
    // 판의 앞(법선)을 탑 가운데 높이(20m)를 보는 방향에서 skew만큼, 판마다 다른 쪽으로 비낍니다.
    // 비낀 각이 곧 탑 쪽에서 본 시선과 법선의 각이라, 위 끝(skew[1])이 판이 납작해지는 한계입니다.
    const skew = radians(between(config.skew));
    const around = random() * Math.PI * 2;
    const normal = skewedNormal(unitVector([-position[0], PATTERN_TARGET_HEIGHT - position[1], -position[2]]), skew, around);
    const tilt = Math.asin(-normal[1]);
    const yaw = Math.atan2(normal[0], normal[2]);
    const spin = between(config.spin) * (random() < 0.5 ? -1 : 1);
    return { position, tilt, yaw, phase: random() * Math.PI * 2, spin, size, motif: index % PATTERN_MOTIFS };
  });
}

/** 무늬 판이 기본으로 바라보는 점의 높이(탑 가운데, m) */
export const PATTERN_TARGET_HEIGHT = 20;

function unitVector(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** 단위 벡터 d를 angle만큼 기울인 벡터. 기우는 쪽은 d에 수직인 평면에서 around(라디안)로 고릅니다. */
export function skewedNormal(d: Vec3, angle: number, around: number): Vec3 {
  // d에 수직인 두 축: 수평 축 u(= d × 위)와 그에 수직인 v. d가 거의 수직이면 +X를 씁니다.
  const flat = Math.hypot(d[0], d[2]);
  const u: Vec3 = flat < 1e-6 ? [1, 0, 0] : [-d[2] / flat, 0, d[0] / flat];
  const v: Vec3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const w = [0, 1, 2].map((k) => Math.cos(around) * u[k] + Math.sin(around) * v[k]);
  return unitVector([0, 1, 2].map((k) => Math.cos(angle) * d[k] + Math.sin(angle) * w[k]) as Vec3);
}

// ---------- 시야 ----------

/** 점이 카메라(eye에서 target을 봄, 세로 시야각 fovY도, 가로/세로 비 aspect)의 화면 안에 들어오는지 */
export function inView(point: Vec3, eye: Vec3, target: Vec3, fovY: number, aspect: number): boolean {
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: Vec3): Vec3 => {
    const length = Math.hypot(...a);
    return [a[0] / length, a[1] / length, a[2] / length];
  };
  const forward = unit(sub(target, eye));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const v = sub(point, eye);
  const depth = dot(v, forward);
  if (depth <= 0) return false;
  const half = Math.tan(radians(fovY) / 2);
  return Math.abs(dot(v, up) / depth) <= half && Math.abs(dot(v, right) / depth) <= half * aspect;
}

// ---------- 먼 배경 층(지평선의 기둥과 탑 실루엣) ----------

/** 상자 하나: 바닥 가운데 자리(y = 0), 폭(x)·깊이(z)·높이, 방위 회전, 새벽에 내려가기 시작하는 새벽 값 */
export interface SkylineBox {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  yaw: number;
  /** 바닥이 y = 0이 아닌 단(계단식 탑의 위쪽 단)의 바닥 높이 */
  base: number;
  /** 이 상자가 속한 더미(계단식 탑이면 탑 전체)의 꼭대기 높이. 새벽에 이만큼 내려가면 다 묻힙니다. */
  top: number;
  /** 0 가까운 줄, 1 먼 줄(계단식 탑 포함) */
  row: number;
  /** 새벽이 이 값을 넘으면 내려가기 시작해 sink.each 뒤에 다 묻힙니다 */
  sinkAt: number;
}

type SkylineConfig = SkyConfig["skyline"];

/** 방위(라디안)의 무리 세기(0~1): 낮은 주파수 사인 둘의 곱. 위상은 시드에서. */
function clusterAt(azimuth: number, [f1, f2]: readonly [number, number], phase1: number, phase2: number): number {
  return (0.5 + 0.5 * Math.sin(f1 * azimuth + phase1)) * (0.55 + 0.45 * Math.sin(f2 * azimuth + phase2));
}

/**
 * 지평선 둘레의 기둥과 계단식 탑. 시드가 같으면 언제나 같은 배치입니다. 기둥은 줄마다 tries번 방위·거리를 뽑아 무리 세기에 따른 확률로 세우고,
 * 탑은 방위를 고르게 나눠 세운 뒤 단마다 상자 하나씩(위로 좁아짐) 냅니다. 새벽에 내려가는 때(sinkAt)는 상자마다 sink 구간 안에서 고릅니다
 * (탑은 단이 함께 내려감).
 */
export function skylineLayout(config: SkylineConfig = SKY.skyline): SkylineBox[] {
  const random = seededRandom(config.seed);
  const between = ([low, high]: readonly [number, number]) => low + (high - low) * random();
  const phase1 = random() * Math.PI * 2;
  const phase2 = random() * Math.PI * 2;
  const sinkAt = () => between([config.sink.span[0], config.sink.span[1] - config.sink.each]);
  const boxes: SkylineBox[] = [];
  config.rows.forEach((row, rowIndex) => {
    for (let i = 0; i < row.tries; i++) {
      const azimuth = random() * Math.PI * 2;
      const distance = between(row.distance);
      const cluster = clusterAt(azimuth, config.cluster, phase1, phase2);
      const keep = random() < 0.15 + 0.85 * cluster;
      const width = between(row.width);
      const depth = width * between([0.6, 1.4]);
      const height = between(row.height) * (0.6 + 0.6 * cluster);
      const yaw = random() * Math.PI;
      const at = sinkAt();
      if (!keep) continue;
      boxes.push({ x: Math.sin(azimuth) * distance, z: Math.cos(azimuth) * distance, width, depth, height, yaw, base: 0, top: height, row: rowIndex, sinkAt: at });
    }
  });
  const { towers } = config;
  for (let i = 0; i < towers.count; i++) {
    const azimuth = ((i + 0.2 + random() * 0.6) / towers.count) * Math.PI * 2;
    const distance = between(towers.distance);
    const base = between(towers.base);
    const height = between(towers.height);
    const tiers = towers.tiers[0] + Math.floor(random() * (towers.tiers[1] - towers.tiers[0] + 1));
    const yaw = random() * Math.PI;
    const at = sinkAt();
    const x = Math.sin(azimuth) * distance;
    const z = Math.cos(azimuth) * distance;
    // 단마다 폭은 아래에서 위로 1 → 0.35배, 높이는 고르게 나눔(맨 위 단만 조금 높게)
    const step = height / (tiers + 0.5);
    for (let k = 0; k < tiers; k++) {
      const w = base * (1 - (0.65 * k) / Math.max(1, tiers - 1));
      const h = k === tiers - 1 ? step * 1.5 : step;
      boxes.push({ x, z, width: w, depth: w, height: h, yaw, base: step * k, top: step * (tiers + 0.5), row: 1, sinkAt: at });
    }
  }
  return boxes;
}

/** 새벽(0~1)에 상자가 땅속으로 내려간 몫(0 그대로 ~ 1 다 묻힘) */
export function skylineSink(dawn: number, sinkAt: number, each: number = SKY.skyline.sink.each): number {
  if (!(dawn > sinkAt)) return 0;
  const t = Math.min(1, (dawn - sinkAt) / each);
  return t * t * (3 - 2 * t);
}
