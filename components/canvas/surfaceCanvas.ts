import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import { chipAt, diamondCell, diamondKey, hash2, tileFbm } from "@/lib/surface";

// 원작 홀 쪽 표면의 색 그림(Phase 14b). 받는 파일 없이 캔버스에 픽셀 단위로 그립니다(512²에 수십 ms, 처음 한 번).
// - 테라초: 바탕색에 박힌 돌 조각(큰 것·작은 것), 넓은 얼룩. 마름모 줄눈을 켜면 홀 바닥 타일(타일마다 밝기가 조금씩 다름)
// - 미장: 바탕색에 넓은 얼룩과 뿜칠 알갱이. 판 줄을 켜면 천장의 거푸집 판
// 굴곡(노멀)은 공용 KTX2(terrazzo_normal, plaster_normal)라 조각 자리와 굴곡이 꼭 맞지는 않습니다(연마한 면이라 거의 평평함).

type Rgb = readonly [number, number, number];

function toTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function paint(size: number, pixel: (x: number, y: number) => Rgb): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y);
      const i = (y * size + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function hex(color: string): Rgb {
  const n = parseInt(color.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

export interface TerrazzoOptions {
  size: number;
  base: string;
  /** 박힌 조각의 색들 */
  chips: readonly string[];
  /** 마름모 줄눈: 가로·세로 타일 수와 줄 색·폭(픽셀). 없으면 줄눈 없는 면(경사로) */
  diamond?: { tiles: number; line: string; width: number };
  seed: number;
}

/** 테라초 그림. 캔버스 한 장이 반복될 때 이음매가 없습니다. */
export function terrazzoTexture({ size, base, chips, diamond, seed }: TerrazzoOptions): CanvasTexture {
  const baseRgb = hex(base);
  const chipRgb = chips.map(hex);
  const lineRgb = diamond ? hex(diamond.line) : baseRgb;
  const half = diamond ? size / diamond.tiles / 2 : 0;
  return toTexture(
    paint(size, (x, y) => {
      const u = x / size;
      const v = y / size;
      let c = scale(baseRgb, 1 + (tileFbm(u, v, 4, 3, seed) - 0.5) * 0.12);
      let edge = Infinity;
      if (diamond) {
        const cell = diamondCell(x + 0.5, y + 0.5, half);
        edge = cell.edge;
        // 타일마다 밝기 ±6%
        c = scale(c, 1 + (hash2(diamondKey(cell.p, cell.q, diamond.tiles), 0, seed + 3) - 0.5) * 0.12);
      }
      const chip = chipAt(x, y, size, 14, 0.4, 1.6, 3.8, seed + 10) ?? chipAt(x, y, size, 6, 0.55, 0.8, 1.9, seed + 20);
      if (chip) c = mix(c, chipRgb[Math.floor(chip.value * chipRgb.length) % chipRgb.length], Math.min(0.8, chip.edge * 1.5));
      // 아주 작은 알갱이
      const grain = hash2(x, y, seed + 30);
      if (grain < 0.12) c = scale(c, 0.9 + grain);
      if (diamond) c = mix(c, lineRgb, Math.min(1, Math.max(0, diamond.width / 2 + 0.5 - edge)));
      return c;
    }),
  );
}

export interface PlasterOptions {
  size: number;
  base: string;
  /** 판 줄의 간격(픽셀). 없으면 줄 없음 */
  panel?: number;
  seed: number;
}

/** 뿜칠 미장 그림: 넓은 얼룩(±7%)과 뿜칠 알갱이. 이음매 없이 반복합니다. */
export function plasterTexture({ size, base, panel, seed }: PlasterOptions): CanvasTexture {
  const baseRgb = hex(base);
  return toTexture(
    paint(size, (x, y) => {
      const u = x / size;
      const v = y / size;
      let k = 1 + (tileFbm(u, v, 3, 4, seed) - 0.5) * 0.14;
      k *= 1 + (tileFbm(u, v, 48, 2, seed + 5) - 0.5) * 0.08;
      const speck = hash2(x, y, seed + 9);
      if (speck < 0.16) k *= 0.93 + speck * 0.9;
      if (panel) {
        const d = Math.min((x + 0.5) % panel, (y + 0.5) % panel);
        if (d < 1) k *= 0.9;
      }
      return scale(baseRgb, k);
    }),
  );
}
