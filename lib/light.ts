// 후처리 없이 빛을 흉내 내는 순수 계산(화면 유리 반사, 켜진 화면 둘레의 번짐, 타워 밑동 바닥의 빛 웅덩이).
// three.js와 DOM에 기대지 않아 node --test로 확인합니다. 그리는 쪽은 components/canvas/screenLight.tsx입니다.
//
// 진짜 블룸은 렌더 결과를 흐리게 해 더하는 후처리 패스가 필요하고, WebGPU와 WebGL2의 후처리 경로가 달라 두 벌을 관리해야 합니다.
// 여기서는 빛이 번질 자리를 미리 그림(텍스처)으로 구워 두고, 가산 혼합(더하기)으로 장면 위에 얹어 비슷하게 보이게 합니다.

export type Rgb = [number, number, number];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

// ---------- 다시 구할지 ----------

/** 빛 세기를 구할 때의 카메라 자리와 안개 거리 */
export interface LightView {
  x: number;
  y: number;
  z: number;
  near: number;
  far: number;
}

/**
 * 반사·번짐 세기를 다시 구해야 하는지. 세기는 카메라 자리(화면까지의 각과 거리)와 안개 거리로만 정해지고 카메라 방향과는
 * 상관없습니다. 마지막으로 구한 때에서 자리가 epsilon(m) 넘게 움직였거나 안개 거리가 그만큼 바뀌었을 때만 다시 구합니다.
 * 마지막으로 구한 값과 견주므로 아주 작은 움직임이 쌓여도 epsilon을 넘는 순간 다시 구합니다.
 */
export function lightChanged(previous: LightView | null, next: LightView, epsilon: number): boolean {
  if (!previous) return true;
  return (
    Math.hypot(next.x - previous.x, next.y - previous.y, next.z - previous.z) > epsilon ||
    Math.abs(next.near - previous.near) > epsilon ||
    Math.abs(next.far - previous.far) > epsilon
  );
}

// ---------- 유리 반사 ----------

/**
 * 시선 각에 따른 유리 반사의 세기. cosView는 화면의 법선과 화면에서 카메라로 가는 방향의 코사인(정면 1, 옆에서 0)입니다.
 * 정면에서 strength × face, 비스듬할수록 (1 − cos)^power를 따라 strength에 다가갑니다(유리의 프레넬 반사를 근사하는 슐릭 식의 모양).
 * 실제 유리(슐릭 지수 5)는 거의 옆에서 볼 때만 밝아지므로, 걷는 시선(30~70°)에서도 보이게 지수를 낮춥니다.
 */
export function glassStrength(cosView: number, strength: number, face: number, power: number): number {
  if (strength <= 0) return 0;
  const c = clamp01(cosView);
  return strength * (face + (1 - face) * (1 - c) ** power);
}

/**
 * 선형 안개(three의 Fog)에 묻히는 만큼 가산 효과를 줄이는 배율(1이면 그대로, 0이면 다 묻힘).
 * 가산 혼합 재질에 안개를 걸면 안개색이 더해져 먼 화면이 뿌옇게 떠오르므로, 재질의 안개는 끄고 이 배율을 색에 곱합니다.
 */
export function fogFade(distance: number, near: number, far: number): number {
  if (!(far > near)) return 1;
  return 1 - clamp01((distance - near) / (far - near));
}

// ---------- 색 ----------

/** 색 램프(RGBA 바이트)의 평균색(sRGB 0~1). 화면 둘레 번짐과 바닥 빛 웅덩이의 색으로 씁니다. */
export function rampAverage(bytes: ArrayLike<number>): Rgb {
  const sum: Rgb = [0, 0, 0];
  let count = 0;
  for (let index = 0; index + 3 < bytes.length; index += 4) {
    sum[0] += bytes[index];
    sum[1] += bytes[index + 1];
    sum[2] += bytes[index + 2];
    count += 1;
  }
  return count === 0 ? [0, 0, 0] : (sum.map((value) => value / count / 255) as Rgb);
}

/**
 * 방위각(라디안, atan2(x, z))마다 색을 모아 count칸의 고리로 평균합니다. 빈 칸은 전체 평균으로 메우고,
 * 이웃 칸과 한 번 섞어(1:2:1) 칸 사이의 경계가 보이지 않게 합니다. 바닥 빛 웅덩이가 그 방향에 있는 화면의 색을 띠게 하는 데 씁니다.
 */
export function azimuthBins(items: ReadonlyArray<{ angle: number; color: Rgb }>, count: number): Rgb[] {
  const sums = Array.from({ length: count }, () => [0, 0, 0, 0]);
  const total = [0, 0, 0];
  for (const { angle, color } of items) {
    const turn = (((angle / (Math.PI * 2)) % 1) + 1) % 1;
    const bin = sums[Math.min(count - 1, Math.floor(turn * count))];
    for (let k = 0; k < 3; k++) {
      bin[k] += color[k];
      total[k] += color[k];
    }
    bin[3] += 1;
  }
  const mean = total.map((value) => (items.length ? value / items.length : 0)) as Rgb;
  const raw = sums.map((bin) => (bin[3] ? ([bin[0] / bin[3], bin[1] / bin[3], bin[2] / bin[3]] as Rgb) : mean));
  return raw.map((color, index) => {
    const before = raw[(index + count - 1) % count];
    const after = raw[(index + 1) % count];
    return [0, 1, 2].map((k) => (before[k] + color[k] * 2 + after[k]) / 4) as Rgb;
  });
}

/** 방위각에서 고리 칸의 색을 이웃 칸과 선형으로 보간해 읽습니다. */
export function colorAtAngle(angle: number, bins: readonly Rgb[]): Rgb {
  const n = bins.length;
  const at = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * n - 0.5;
  const low = Math.floor(at);
  const t = at - low;
  const a = bins[((low % n) + n) % n];
  const b = bins[(((low + 1) % n) + n) % n];
  return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Rgb;
}

// ---------- 화면 둘레의 번짐 ----------

export interface GlowShape {
  /** 화면(개구부) 폭·높이와 모서리 반지름(m) */
  width: number;
  height: number;
  radius: number;
  /** 화면 가장자리 바깥으로 번지는 거리(m). 판은 화면보다 사방으로 이만큼 큽니다. */
  margin: number;
  /** 화면 가장자리에서 번짐이 시작하는 거리(m). 화면 위(줌인한 DOM 화면의 구멍 포함)에는 빛을 더하지 않습니다. */
  gap: number;
}

/** 둥근 사각형(가운데가 원점) 바깥으로의 거리(m). 안쪽이면 0 이하입니다. */
export function roundedRectDistance(x: number, y: number, width: number, height: number, radius: number): number {
  const r = Math.min(radius, width / 2, height / 2);
  const qx = Math.abs(x) - (width / 2 - r);
  const qy = Math.abs(y) - (height / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** 화면 가장자리에서 distance(m) 떨어진 곳의 번짐 세기(0~1): gap 안쪽은 0, 그 바깥에서 1로 시작해 margin에서 0이 됩니다. */
export function glowAt(distance: number, shape: Pick<GlowShape, "margin" | "gap">): number {
  if (distance <= shape.gap) return 0;
  const t = clamp01((distance - shape.gap) / (shape.margin - shape.gap));
  return (1 - t) ** 2;
}

/** 번짐 판의 크기(m) */
export function glowPlateSize(shape: GlowShape): [number, number] {
  return [shape.width + shape.margin * 2, shape.height + shape.margin * 2];
}

/**
 * 번짐 판의 그림(RGBA 바이트, 흰색 + 알파). 첫 줄이 판의 아래(UV v = 0)입니다(DataTexture는 뒤집지 않으므로).
 * 가산 혼합은 색 × 알파를 더하므로 알파가 곧 세기이고, 화면 위는 알파 0이라 캔버스의 알파(DOM 화면의 구멍)도 건드리지 않습니다.
 */
export function glowPixels(shape: GlowShape, width = 128): { pixels: Uint8Array; width: number; height: number } {
  const [plateWidth, plateHeight] = glowPlateSize(shape);
  const height = Math.max(2, Math.round((width * plateHeight) / plateWidth));
  const pixels = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const y = ((row + 0.5) / height - 0.5) * plateHeight;
    for (let column = 0; column < width; column++) {
      const x = ((column + 0.5) / width - 0.5) * plateWidth;
      const offset = (row * width + column) * 4;
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 255;
      pixels[offset + 3] = Math.round(glowAt(roundedRectDistance(x, y, shape.width, shape.height, shape.radius), shape) * 255);
    }
  }
  return { pixels, width, height };
}

// ---------- 바닥의 빛 웅덩이 ----------

export interface PoolShape {
  /** 타워 밑동의 반지름(m). 이 안은 탑에 가려 보이지 않으므로 가장 밝은 값 그대로입니다. */
  inner: number;
  /** 밑동에서 빛이 퍼지는 거리(m). inner + reach가 원판의 반지름입니다. */
  reach: number;
  /** 가장 밝은 곳의 그림 값(0~1). 시각에 따른 세기는 재질의 불투명도로 따로 곱합니다. */
  peak: number;
}

/** 타워 축에서 r(m)인 곳의 웅덩이 세기(0~1) */
export function poolAt(r: number, shape: Pick<PoolShape, "inner" | "reach">): number {
  if (r <= shape.inner) return 1;
  const t = clamp01((r - shape.inner) / shape.reach);
  return (1 - t) ** 2;
}

/**
 * 웅덩이 원판의 그림(RGBA 바이트, 알파 255). 캔버스 그림이라 첫 줄이 위이고, 원판을 바닥에 눕히면
 * 열은 세계의 x, 줄은 세계의 z(첫 줄이 −z)가 됩니다. 색은 그 방향의 화면 색(bins), 밝기는 poolAt × peak입니다.
 */
export function poolPixels(shape: PoolShape, bins: readonly Rgb[], size = 128): Uint8ClampedArray {
  const outer = shape.inner + shape.reach;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) {
    const z = ((row + 0.5) / size) * 2 * outer - outer;
    for (let column = 0; column < size; column++) {
      const x = ((column + 0.5) / size) * 2 * outer - outer;
      const level = poolAt(Math.hypot(x, z), shape) * shape.peak;
      const color = level > 0 ? colorAtAngle(Math.atan2(x, z), bins) : ([0, 0, 0] as Rgb);
      const offset = (row * size + column) * 4;
      for (let k = 0; k < 3; k++) pixels[offset + k] = Math.round(clamp01(color[k] * level) * 255);
      pixels[offset + 3] = 255;
    }
  }
  return pixels;
}
