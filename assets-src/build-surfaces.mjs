// 표면 질감 텍스처(Phase 14b): 미래 광장의 콘크리트 판석, 홀 바닥·경사로가 함께 쓰는 테라초 노멀, 밟는 TV 상자의 몸.
//   node assets-src/build-surfaces.mjs     # public/textures/*.ktx2 (+ 확인용 PNG는 assets-src/build/surfaces/)
//
// 원본(assets-src/textures/polyhaven/, 모두 CC0, Poly Haven):
// - concrete_floor_worn_001 (https://polyhaven.com/a/concrete_floor_worn_001): 판석의 알베도·노멀·거칠기 바탕
// - blue_metal_plate (https://polyhaven.com/a/blue_metal_plate): 상자 옆면의 도장 금속 노멀·거칠기(색은 쓰지 않음)
// 줄눈, 판석마다의 자리·방향·밝기, 큰 얼룩, 테라초, 미끄럼 방지 결은 여기서 코드로 만듭니다(같은 씨앗이면 같은 결과).
// 인코딩은 build-web.mjs와 같은 ktx2-encoder(Basis Universal WASM): 색은 ETC1S(sRGB), 노멀은 UASTC + zstd, 거칠기·얼룩은 ETC1S(선형).
// KTX2는 flipY 없이 읽히므로(이미지의 첫 줄 = v 0) 그림은 "줄 번호 = v"로 만들고, 원본 노멀(OpenGL)은 위아래를 뒤집어 맞춥니다.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeToKTX2 } from "ktx2-encoder";
import sharp from "sharp";
import { SURFACE } from "../config/surface.ts";
import { chipAt, hash2, tileFbm } from "../lib/surface.ts";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, "textures", "polyhaven");
const OUT = join(here, "..", "public", "textures");
const PREVIEW = join(here, "build", "surfaces");

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};

const ENCODE = {
  color: { isUASTC: false, qualityLevel: 200, compressionLevel: 4, isSetKTX2SRGBTransferFunc: true, isPerceptual: true },
  normal: { isUASTC: true, isNormalMap: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: 4, isPerceptual: false, isSetKTX2SRGBTransferFunc: false },
  data: { isUASTC: false, qualityLevel: 230, compressionLevel: 4, isPerceptual: false, isSetKTX2SRGBTransferFunc: false },
};

let total = 0;
async function emit(name, rgba, width, height, role) {
  const png = await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width, height, channels: 4 } }).png().toBuffer();
  await writeFile(join(PREVIEW, `${name}.png`), png);
  const out = await encodeToKTX2(new Uint8Array(png), { ...ENCODE[role], generateMipmap: true, isKTX2File: true, imageDecoder });
  await writeFile(join(OUT, `${name}.ktx2`), out);
  total += out.byteLength;
  console.log(`[surfaces] ${name}.ktx2 ${role} ${width}x${height} ${out.byteLength} bytes`);
}

/** 원본 JPG를 size²로 줄여 [0,1] 채널 배열로(c = 1 또는 3). flip이면 위아래를 뒤집음 */
async function readImage(file, size, { flip = false } = {}) {
  let image = sharp(file).removeAlpha();
  if (flip) image = image.flip();
  const { data, info } = await image.resize(size, size, { kernel: "lanczos3" }).raw().toBuffer({ resolveWithObject: true });
  const c = info.channels;
  const out = new Float32Array(size * size * c);
  for (let i = 0; i < out.length; i++) out[i] = data[i] / 255;
  return { data: out, size, c };
}

// ---------- 잡음·해시는 lib/surface.ts(앱의 캔버스 그림과 같은 식) ----------

const hash = hash2;
const wrap = (k, n) => ((k % n) + n) % n;
const fbm = tileFbm;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const byte = (x) => Math.round(clamp(x) * 255);

/** 높이 마당(이음매 없이 반복) → 노멀(OpenGL, 줄 번호 = v). strength는 픽셀당 높이 차의 배율 */
function heightToNormal(height, w, h, strength) {
  const n = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (height[y * w + wrap(x + 1, w)] - height[y * w + wrap(x - 1, w)]) * 0.5 * strength;
      const dy = (height[wrap(y + 1, h) * w + x] - height[wrap(y - 1, h) * w + x]) * 0.5 * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 3;
      n[i] = -dx / len;
      n[i + 1] = -dy / len;
      n[i + 2] = 1 / len;
    }
  }
  return n;
}

/** 두 노멀의 겹치기(whiteout): xy는 더하고 z는 곱함 */
function blendNormal(a, b) {
  const x = a[0] + b[0];
  const y = a[1] + b[1];
  const z = a[2] * b[2];
  const len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
}

function packNormal(out, i, n) {
  out[i] = byte(n[0] * 0.5 + 0.5);
  out[i + 1] = byte(n[1] * 0.5 + 0.5);
  out[i + 2] = byte(n[2] * 0.5 + 0.5);
  out[i + 3] = 255;
}

/** 0~1 배열을 2%·98% 백분위로 펴서 0~1로 */
function stretch(values) {
  const sorted = Float32Array.from(values).sort();
  const lo = sorted[Math.floor(sorted.length * 0.02)];
  const hi = sorted[Math.floor(sorted.length * 0.98)];
  return values.map((v) => clamp((v - lo) / Math.max(1e-6, hi - lo)));
}

// ---------- 미래 광장: 콘크리트 판석 ----------

const CONCRETE = join(SRC, "concrete_floor_worn_001", "concrete_floor_worn_001");

/** 줄눈까지의 거리(픽셀): 한 장(period px)마다 가장자리(0)에 줄눈. 픽셀 가운데에서 잰 값 */
function seamDistance(x, period) {
  const e = wrap(x + 0.5, period);
  return Math.min(e, period - e);
}

async function fieldAlbedo() {
  const { size } = SURFACE.field.albedo;
  const cells = SURFACE.field.albedo.period / SURFACE.field.cell; // 4
  const paver = size / cells; // 256
  // 원본 한 장(약 2m 크기의 사진)을 판석 2.5장 폭으로 펴 둔 뒤 판석마다 다른 창을 떼어 씁니다.
  const src = await readImage(`${CONCRETE}_diff_1k.jpg`, Math.round(paver * 1.6));
  const S = src.size;
  const lum = new Float32Array(S * S);
  let mean = 0;
  for (let i = 0; i < S * S; i++) {
    lum[i] = 0.2126 * src.data[i * 3] + 0.7152 * src.data[i * 3 + 1] + 0.0722 * src.data[i * 3 + 2];
    mean += lum[i];
  }
  mean /= S * S;
  const base = SURFACE.field.base.map((v) => v / 255);
  const out = new Uint8Array(size * size * 4);
  const pxPerM = size / SURFACE.field.albedo.period;
  const joint = 0.011 * pxPerM; // 줄눈의 반폭(약 1.1cm)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ci = Math.floor(x / paver);
      const cj = Math.floor(y / paver);
      const seed = cj * cells + ci;
      const ox = Math.floor(hash(ci, cj, 11) * S);
      const oy = Math.floor(hash(ci, cj, 12) * S);
      const rot = Math.floor(hash(ci, cj, 13) * 4);
      let lx = x - ci * paver;
      let ly = y - cj * paver;
      for (let r = 0; r < rot; r++) [lx, ly] = [paver - 1 - ly, lx];
      const s = lum[wrap(ly + oy, S) * S + wrap(lx + ox, S)];
      // 원본의 결은 1.6배로 키우고, 판석마다 밝기 ±5%와 미세한 색 온도, 판석 안의 넓은 얼룩(닳음)을 곱합니다.
      const detail = 1 + 1.6 * (s / mean - 1);
      const tone = 1 + (hash(seed, 0, 21) - 0.5) * 0.1;
      const warm = (hash(seed, 0, 22) - 0.5) * 0.03;
      const wear = 1 + (fbm(x / size, y / size, 8, 4, 31) - 0.5) * 0.16;
      const k = detail * tone * wear;
      let r = base[0] * k * (1 + warm);
      let g = base[1] * k;
      let b = base[2] * k * (1 - warm);
      // 줄눈: 밝은 이음 띠(알루미늄·에폭시 느낌)와 그 양옆의 가는 그늘
      const d = Math.min(seamDistance(x, paver), seamDistance(y, paver));
      const strip = clamp(joint + 0.5 - d);
      const shade = clamp(joint + 1.7 - d) - strip;
      const dark = 1 - 0.22 * shade;
      r = (r * dark) * (1 - strip) + 0.84 * strip;
      g = (g * dark) * (1 - strip) + 0.86 * strip;
      b = (b * dark) * (1 - strip) + 0.89 * strip;
      const i = (y * size + x) * 4;
      out[i] = byte(r);
      out[i + 1] = byte(g);
      out[i + 2] = byte(b);
      out[i + 3] = 255;
    }
  }
  await emit("field_albedo", out, size, size, "color");
  const lite = SURFACE.field.albedo.liteSize;
  const small = await sharp(Buffer.from(out.buffer), { raw: { width: size, height: size, channels: 4 } }).resize(lite, lite, { kernel: "lanczos3" }).raw().toBuffer();
  await emit("field_albedo_512", new Uint8Array(small), lite, lite, "color");
}

async function fieldNormal() {
  const { size, period } = SURFACE.field.normal;
  const src = await readImage(`${CONCRETE}_nor_gl_1k.jpg`, size, { flip: true });
  const pxPerM = size / period;
  const joint = 0.011 * pxPerM; // 줄눈 반폭(픽셀)
  const bevel = 0.008 * pxPerM; // 판석 모서리의 경사 폭
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 3;
      let n = [(src.data[i] * 2 - 1) * 0.9, (src.data[i + 1] * 2 - 1) * 0.9, src.data[i + 2] * 2 - 1];
      const len = Math.hypot(...n);
      n = n.map((v) => v / len);
      // 줄눈 홈: 반폭 안은 평평한 메움, 그 바깥 bevel 폭은 줄눈 쪽으로 기운 모서리
      let sx = 0;
      let sy = 0;
      let inJoint = false;
      for (const [axis, coord] of [[0, x], [1, y]]) {
        const e = wrap(coord + 0.5, size);
        const d = Math.min(e, size - e);
        const toward = e < size / 2 ? -1 : 1; // 가까운 줄눈의 방향(−: 0쪽)
        if (d < joint) inJoint = true;
        else if (d < joint + bevel) {
          const t = (d - joint) / bevel;
          const slope = 0.75 * Math.sin(Math.PI * t) + 0.25; // 모서리에서 가장 기움
          if (axis === 0) sx = toward * slope;
          else sy = toward * slope;
        }
      }
      if (inJoint) n = [0, 0, 1];
      else if (sx || sy) n = blendNormal(n, [sx, sy, 1].map((v, _, a) => v / Math.hypot(...a)));
      packNormal(out, (y * size + x) * 4, n);
    }
  }
  await emit("field_normal", out, size, size, "normal");
}

async function fieldRough() {
  const { size } = SURFACE.field.rough;
  const src = await readImage(`${CONCRETE}_rough_1k.jpg`, size);
  const t = stretch(Float32Array.from({ length: size * size }, (_, i) => src.data[i * src.c]));
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 연마한 콘크리트: 0.36~0.8, 넓은 얼룩(닦여 반들한 자리·덜 닦인 자리)을 더함
      const patch = fbm(x / size, y / size, 4, 4, 41) - 0.5;
      const r = clamp(0.36 + 0.36 * t[y * size + x] + 0.34 * patch, 0.22, 0.92);
      const i = (y * size + x) * 4;
      out[i] = out[i + 1] = out[i + 2] = byte(r);
      out[i + 3] = 255;
    }
  }
  await emit("field_rough", out, size, size, "data");
}

async function fieldMacro() {
  const { size } = SURFACE.field.macro;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const f = fbm(x / size, y / size, 3, 5, 51);
      const ao = 0.7 + 0.3 * smooth((f - 0.25) / 0.5);
      const i = (y * size + x) * 4;
      out[i] = out[i + 1] = out[i + 2] = byte(ao);
      out[i + 3] = 255;
    }
  }
  await emit("field_macro", out, size, size, "data");
}

// ---------- 공용 테라초 노멀 ----------

async function terrazzoNormal() {
  const size = SURFACE.terrazzo.size;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 연마한 면의 완만한 물결 + 박힌 조각의 미세한 높낮이(가장자리는 살짝 패임) + 작은 기공
      let h = (fbm(x / size, y / size, 6, 3, 61) - 0.5) * 1.6;
      const big = chipAt(x, y, size, 16, 0.6, 3, 7, 70);
      const small = chipAt(x, y, size, 7, 0.55, 1.2, 3, 80);
      const chip = big ?? small;
      if (chip) h += (chip.value * 2 - 1) * 0.18 - 0.3 * clamp(1 - chip.edge);
      const pit = chipAt(x, y, size, 5, 0.12, 0.6, 1.3, 90);
      if (pit) h -= 0.9 * clamp(pit.edge);
      height[y * size + x] = h;
    }
  }
  const n = heightToNormal(height, size, size, 0.9);
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) packNormal(out, i * 4, [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]);
  await emit("terrazzo_normal", out, size, size, "normal");
}

// ---------- 공용 미장 노멀(홀 벽·천장·무너지는 조각) ----------

async function plasterNormal() {
  const size = SURFACE.plaster.size;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // 뿜칠 미장: 흙손 자국의 완만한 굴곡 + 촘촘한 뿜칠 알갱이 + 드문 큰 방울
      let h = (fbm(u, v, 3, 3, 201) - 0.5) * 6;
      h += (fbm(u, v, 48, 2, 211) - 0.5) * 2.2;
      h += (fbm(u, v, 128, 1, 221) - 0.5) * 0.9;
      const blob = chipAt(x, y, size, 12, 0.35, 1.5, 4, 231);
      if (blob) h += 0.6 * clamp(blob.edge / 2);
      height[y * size + x] = h;
    }
  }
  const n = heightToNormal(height, size, size, 0.55);
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) packNormal(out, i * 4, [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]]);
  await emit("plaster_normal", out, size, size, "normal");
}

// ---------- 밟는 TV 상자의 몸(768 × 256, 세 칸) ----------

async function casing() {
  const { width, height: H, region } = SURFACE.casing;
  const metal = join(SRC, "blue_metal_plate", "blue_metal_plate");
  const nor = await readImage(`${metal}_nor_gl_1k.jpg`, region, { flip: true });
  const rough = await readImage(`${metal}_rough_1k.jpg`, region, { flip: true });
  const rt = stretch(Float32Array.from({ length: region * region }, (_, i) => rough.data[i * rough.c]));
  // B 칸의 높이: 미끄럼 방지 알갱이(촘촘한 잡음)와 발이 닿는 가운데의 닳은 자리(알갱이가 낮아짐)
  const grit = new Float32Array(region * region);
  const worn = new Float32Array(region * region);
  for (let y = 0; y < region; y++) {
    for (let x = 0; x < region; x++) {
      const u = x / region - 0.5;
      const v = y / region - 0.5;
      const w = smooth(1 - Math.hypot(u / 0.34, v / 0.26)) * (0.75 + 0.5 * (fbm(x / region, y / region, 4, 3, 101) - 0.5));
      worn[y * region + x] = clamp(w);
      const g = fbm(x / region, y / region, 64, 2, 111) - 0.5;
      // 가로 홈(5mm 간격 정도)으로 결을 줌
      const groove = 0.5 + 0.5 * Math.cos((y / region) * Math.PI * 2 * 24);
      grit[y * region + x] = (g * 1.4 + groove * 0.5) * (1 - 0.75 * worn[y * region + x]);
    }
  }
  const gritN = heightToNormal(grit, region, region, 2.6);
  const normalOut = new Uint8Array(width * H * 4);
  const roughOut = new Uint8Array(width * H * 4);
  const { panelRoughness } = SURFACE.casing;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const lx = x % region;
      const k = y * region + lx;
      let n;
      let r;
      let ao = 1;
      if (x < region) {
        // A: 도장 금속(긁힘은 원본, 오렌지 껍질 같은 도장 굴곡은 잡음)
        const peel = [(fbm(lx / region, y / region, 24, 2, 121) - 0.5) * 0.5, (fbm(lx / region, y / region, 24, 2, 131) - 0.5) * 0.5, 1];
        const s = [(nor.data[k * 3] * 2 - 1) * 0.8, (nor.data[k * 3 + 1] * 2 - 1) * 0.8, nor.data[k * 3 + 2] * 2 - 1];
        n = blendNormal(s.map((v, _, a) => v / Math.hypot(...a)), peel.map((v, _, a) => v / Math.hypot(...a)));
        r = 0.34 + 0.26 * rt[k];
        ao = 0.86 + 0.14 * (1 - rt[k]);
      } else if (x < 2 * region) {
        // B: 윗면의 결. 닳은 가운데는 반들하게(거칠기가 낮음)
        n = [gritN[k * 3], gritN[k * 3 + 1], gritN[k * 3 + 2]];
        r = 0.74 + 0.08 * (fbm(lx / region, y / region, 16, 2, 141) - 0.5) - 0.32 * worn[k];
        // 홈과 알갱이 사이는 간접광이 덜 들고(AO), 닳은 가운데는 밝게
        ao = clamp(0.8 + 0.28 * grit[k] + 0.12 * worn[k], 0.5, 1);
      } else {
        // C: 앞 패널이 쓰는 평평한 칸
        n = [0, 0, 1];
        r = panelRoughness;
      }
      packNormal(normalOut, i, n);
      // R = AO, G = 거칠기(B도 거칠기). 앱은 같은 텍스처를 aoMap(R)과 roughnessMap(G)으로 씁니다.
      roughOut[i] = byte(ao);
      roughOut[i + 1] = roughOut[i + 2] = byte(r);
      roughOut[i + 3] = 255;
    }
  }
  await emit("casing_normal", normalOut, width, H, "normal");
  await emit("casing_rough", roughOut, width, H, "data");
}

await mkdir(OUT, { recursive: true });
await mkdir(PREVIEW, { recursive: true });
await fieldAlbedo();
await fieldNormal();
await fieldRough();
await fieldMacro();
await terrazzoNormal();
await plasterNormal();
await casing();
console.log(`[surfaces] 합계 ${total} bytes`);
