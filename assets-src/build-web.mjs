// 앱이 내려받는 모델(public/models/*.glb)을 Blender가 만든 원본(assets-src/build/*.glb)에서 만듭니다.
//   node assets-src/build-web.mjs            # 기본: KTX2(Basis) 텍스처 + meshopt 지오메트리
//   node assets-src/build-web.mjs --webp     # KTX2 대신 WebP(텍스처를 화면에서 풀어 쓰는 대체 경로, 비교용)
//
// 모델마다 정밀도 단계 두 파일을 만듭니다. 앱은 기기에 맞는 하나만 받습니다(lib/modelTier: 터치 기기 또는 ?lod=1이면 lite).
// - <이름>.glb(full, 데스크톱): LOD0 지오메트리, 원래 해상도 텍스처
// - <이름>.lite.glb(lite, 터치 기기): LOD1 지오메트리(LOD1 원본이 있는 CRT·봇·군중), 텍스처 가로세로 절반(LITE_TEXTURE_SCALE, 최소 64)
// 두 파일 모두 노드 이름에 _lod1이 없어(LOD1을 LOD0 이름으로 넣음) 앱은 같은 이름으로 꺼냅니다.
// 크기마다 GLB 하나로 묶습니다(crt25.glb …). 원본은 크기마다 네 파일(검정·은색 × LOD0·LOD1)이고 파일마다 텍스처를 품고 있어
// 같은 PNG가 여러 번 들어 있습니다. 묶을 때:
// - 노드: Body(검정), Body_silver(같은 지오메트리, 은색 재질), Screen
//   Body와 Body_silver는 정점 버퍼를 함께 씁니다(재질만 다름). 앱은 노드 이름으로 지오메트리와 재질을 꺼내 InstancedMesh로 그립니다.
// - 텍스처: 검정·은색이 함께 쓰는 normal 한 장, 색별 baseColor·ORM 두 장씩(dedup).
// - KTX2: baseColor는 ETC1S(sRGB), normal과 ORM은 UASTC(+ zstd). 은색 ORM의 플레이크 노이즈는 ETC1S로는 뭉개져 UASTC로 둡니다.
// - meshopt: EXT_meshopt_compression(+ KHR_mesh_quantization). 앱은 MeshoptDecoder로 풉니다.
// 인코더는 npm의 ktx2-encoder(Basis Universal의 WASM 빌드)라 toktx 같은 시스템 프로그램이 필요 없습니다.

import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRTextureBasisu } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, prune, reorder, quantize, unpartition } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";
import { encodeToKTX2 } from "ktx2-encoder";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(here, "build");
const OUT = process.env.MODELS_OUT ?? join(here, "..", "public", "models");
const WEBP = process.argv.includes("--webp");
/** --only=screen2026,antenna2026처럼 주면 그 모델만 다시 만듭니다(나머지 public/models 파일과 model-specs.json은 그대로). 두 단계 파일을 함께 만듭니다. */
const ONLY = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7).split(",") ?? null;
const wants = (name) => !ONLY || ONLY.includes(name);

const CRT_SIZES = [25, 20, 14, 10, 6];
/** lite 파일의 텍스처 배율(가로세로). 최소 LITE_TEXTURE_MIN 픽셀 */
const LITE_TEXTURE_SCALE = 0.5;
const LITE_TEXTURE_MIN = 64;
/** 정밀도 단계: 파일 이름 뒤에 붙는 말과 LOD 원본의 접미사 */
const TIERS = [
  { name: "full", file: "", lod: "" },
  { name: "lite", file: ".lite", lod: "_lod1" },
];
/** 7b 노이즈의 봇 「방울」(bot_human.py). 밝은 색 하나만 앱에 넣고, 색은 앱이 인스턴스 색으로 곱합니다. */
const BOT_SOURCE = "bot_human_light";
const LCD_SIZES = [10, 6];

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};

/** 노드 이름을 바꾸고, 같은 이름의 재질에도 접미사를 붙입니다(합친 뒤 재질 이름이 겹치지 않게). */
function rename(document, sceneIndex, suffix) {
  const scene = document.getRoot().listScenes()[sceneIndex];
  for (const node of scene.listChildren()) {
    node.setName(`${node.getName()}${suffix}`);
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const material = prim.getMaterial();
      if (material && !material.getName().endsWith(suffix)) material.setName(`${material.getName()}${suffix}`);
    }
  }
}

function nodeByName(document, name) {
  const node = document.getRoot().listNodes().find((n) => n.getName() === name);
  if (!node) throw new Error(`노드 ${name}이 없습니다`);
  return node;
}

/** 크기 하나의 CRT: 한 LOD(lod "" 또는 "_lod1")의 원본 두 파일(검정, 은색)을 한 문서로 합칩니다. 노드 이름에는 LOD 접미사를 붙이지 않습니다. */
async function crtDocument(size, lod = "") {
  const document = await io.read(join(SOURCE, `crt${size}_black${lod}.glb`));
  const other = await io.read(join(SOURCE, `crt${size}_silver${lod}.glb`));
  rename(other, 0, "_silver");
  mergeDocuments(document, other);
  // 은색 노드는 검정의 지오메트리를 쓰고 재질만 은색으로 둡니다(정점 버퍼 하나를 두 재질이 함께 씀).
  const black = nodeByName(document, "Body");
  const silver = nodeByName(document, "Body_silver");
  const silverMaterial = silver.getMesh().listPrimitives()[0].getMaterial();
  const mesh = document.createMesh("Body_silver");
  for (const prim of black.getMesh().listPrimitives()) mesh.addPrimitive(prim.clone().setMaterial(silverMaterial));
  silver.getMesh().dispose();
  silver.setMesh(mesh);
  // 은색 파일의 Screen은 검정과 같으므로 버립니다.
  nodeByName(document, "Screen_silver").dispose();
  // 장면을 하나로: 둘째 이후 장면의 노드를 첫 장면으로 옮깁니다.
  const [main, ...rest] = document.getRoot().listScenes();
  for (const scene of rest) {
    for (const node of scene.listChildren()) main.addChild(node);
    scene.dispose();
  }
  return document;
}

/**
 * 봇(과 사람 군중): 한 LOD의 원본 그대로입니다(LOD0 노드 열 개, 클립 Run·Tumble. LOD1 원본도 같은 노드 이름·같은 클립).
 * 예전에는 두 LOD를 한 GLB로 합쳤으나(LOD1 노드에 _lod1) 기기마다 하나만 쓰므로 단계별 파일로 나눴습니다.
 */
async function botDocument(source = BOT_SOURCE, lod = "") {
  return io.read(join(SOURCE, `${source}${lod}.glb`));
}

/**
 * 미래 탑의 2026 화면(Fable의 screen2026.py): 평면 32인치 급(flat32)과 1800R 곡면 34인치 급(curved34)의 은색 Body만 한 GLB로 합칩니다.
 * 노드 Body_flat, Body_curved. Screen(앱이 그림을 따로 그림)·Glow(60mm 띠, 탑 거리에서 안 보임)·Mount는 버립니다. 두 Body는 같은 512² 트림 시트를
 * 쓰므로 dedup이 텍스처를 한 벌로 합칩니다. 흑연색은 앱이 인스턴스 색으로 어둡게 곱해 만듭니다. LOD1은 넣지 않습니다(LOD0 Body가 평면 80, 곡면 358 삼각형).
 */
async function screen2026Document() {
  const pick = async (variant, suffix) => {
    const document = await io.read(join(SOURCE, `screen2026_${variant}_silver.glb`));
    for (const node of document.getRoot().listNodes()) {
      if (node.getName() === "Body") node.setName(`Body${suffix}`);
      else node.dispose();
    }
    return document;
  };
  const document = await pick("flat32", "_flat");
  mergeDocuments(document, await pick("curved34", "_curved"));
  const [main, ...rest] = document.getRoot().listScenes();
  for (const scene of rest) {
    for (const node of scene.listChildren()) main.addChild(node);
    scene.dispose();
  }
  return document;
}

/** 텍스처마다 쓰임(baseColor, normal, ORM)을 보고 인코딩 방식을 고릅니다. */
function textureRoles(document) {
  const roles = new Map();
  for (const material of document.getRoot().listMaterials()) {
    const set = (texture, role) => texture && roles.set(texture, role);
    set(material.getBaseColorTexture(), "color");
    set(material.getNormalTexture(), "normal");
    set(material.getMetallicRoughnessTexture(), "data");
    set(material.getOcclusionTexture(), "data");
    set(material.getEmissiveTexture(), "color");
  }
  return roles;
}

async function compressTextures(document, { normalSize, scale = 1 } = {}) {
  const roles = textureRoles(document);
  const report = [];
  for (const texture of document.getRoot().listTextures()) {
    let image = texture.getImage();
    if (!image) continue;
    const role = roles.get(texture) ?? "color";
    // 봇의 노멀 맵은 512에서 256으로 줄입니다(키 0.62m의 봇이라 차이가 거의 안 보이고, UASTC 노멀이 GLB의 절반을 차지함)
    if (role === "normal" && normalSize) image = new Uint8Array(await sharp(image).resize(normalSize, normalSize).png().toBuffer());
    // lite: 가로세로 scale배(최소 LITE_TEXTURE_MIN)
    if (scale !== 1) {
      const { width, height } = await sharp(image).metadata();
      const w = Math.max(LITE_TEXTURE_MIN, Math.round(width * scale));
      const h = Math.max(LITE_TEXTURE_MIN, Math.round(height * scale));
      if (w < width || h < height) image = new Uint8Array(await sharp(image).resize(w, h).png().toBuffer());
    }
    const before = image.byteLength;
    if (WEBP) {
      const out = await sharp(image).webp(role === "color" ? { quality: 86 } : { quality: 92, smartSubsample: false }).toBuffer();
      texture.setImage(new Uint8Array(out)).setMimeType("image/webp");
    } else {
      const options =
        role === "color"
          ? { isUASTC: false, qualityLevel: 200, compressionLevel: 4, isSetKTX2SRGBTransferFunc: true, isPerceptual: true }
          : role === "normal"
            ? { isUASTC: true, isNormalMap: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: 4, isPerceptual: false, isSetKTX2SRGBTransferFunc: false }
            : { isUASTC: false, qualityLevel: 230, compressionLevel: 4, isPerceptual: false, isSetKTX2SRGBTransferFunc: false };
      const out = await encodeToKTX2(image, { ...options, generateMipmap: true, isKTX2File: true, imageDecoder });
      texture.setImage(out).setMimeType("image/ktx2");
    }
    report.push(`${texture.getName() || texture.getURI() || "texture"} ${role} ${before} → ${texture.getImage().byteLength}`);
  }
  if (WEBP) document.createExtension(EXTTextureWebP).setRequired(true);
  else document.createExtension(KHRTextureBasisu).setRequired(true);
  return report;
}

/**
 * 군중(human_crowd)의 baseColor에 그려진 점 눈 두 개(512² 텍스처의 x 60~66·85~91, y 442~444)를 지웁니다. 얼굴 앞면 UV 안이라
 * 위아래 줄(y0 − 1, y1 + 1)의 피부색을 세로로 섞어 메웁니다. 눈과 입은 앱이 머리 부품을 따라가는 선으로 그립니다(components/canvas/faceParts).
 * 원본(assets-src/build/human_crowd.glb)은 그대로 두고 웹용 GLB만 바꿉니다. LOD1도 같은 텍스처라 baseColor를 모두 고칩니다.
 */
const CROWD_EYES = { x0: 56, x1: 95, y0: 439, y1: 447, size: 512 };
async function eraseCrowdEyes(document) {
  const { x0, x1, y0, y1, size } = CROWD_EYES;
  for (const texture of document.getRoot().listTextures()) {
    if (!/baseColor/i.test(texture.getName())) continue;
    const { data, info } = await sharp(texture.getImage()).raw().toBuffer({ resolveWithObject: true });
    if (info.width !== size || info.height !== size) throw new Error(`human_crowd: baseColor 크기가 ${info.width}×${info.height}(${size} 기대). 눈 자리를 다시 재야 합니다`);
    const c = info.channels;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const k = (y - (y0 - 1)) / (y1 + 1 - (y0 - 1));
        for (let ch = 0; ch < c; ch++) {
          const top = data[((y0 - 1) * size + x) * c + ch];
          const bottom = data[((y1 + 1) * size + x) * c + ch];
          data[(y * size + x) * c + ch] = Math.round(top + (bottom - top) * k);
        }
      }
    }
    texture.setImage(new Uint8Array(await sharp(data, { raw: { width: size, height: size, channels: c } }).png().toBuffer())).setMimeType("image/png");
  }
  return document;
}

async function finish(document, name, { quantizePositions = true, normalSize, tier = TIERS[0] } = {}) {
  // keepAttributes: Screen 재질에는 텍스처가 없어 prune이 화면의 UV(TEXCOORD_0)를 지우는데, 앱이 그 UV로 채널을 그립니다.
  await document.transform(dedup(), prune({ keepLeaves: true, keepAttributes: true }));
  const report = await compressTextures(document, { normalSize, scale: tier.name === "lite" ? LITE_TEXTURE_SCALE : 1 });
  await document.transform(
    reorder({ encoder: MeshoptEncoder }),
    // 봇은 노드 계층(관절)을 앱이 그대로 쓰므로 위치를 양자화하지 않습니다(양자화의 배율·이동이 노드 변환에 들어가 관절 자리가 바뀜).
    quantizePositions ? quantize() : quantize({ pattern: /^(NORMAL|TANGENT|TEXCOORD_\d+)$/ }),
    unpartition(),
  );
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
    method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
  });
  const file = join(OUT, `${name}${tier.file}.glb`);
  await io.write(file, document);
  const { size } = await stat(file);
  const nodes = document.getRoot().listNodes().map((n) => n.getName()).join(",");
  console.log(`[models] ${name}${tier.file}.glb ${size} bytes  nodes=${nodes}`);
  for (const line of report) console.log(`  ${line}`);
  return size;
}

await mkdir(OUT, { recursive: true });
const totals = { full: 0, lite: 0 };
/** 한 모델의 두 단계 파일: make(tier)가 그 단계의 문서를 새로 만듭니다(finish가 문서를 바꾸므로 단계마다 새로 읽음) */
async function both(name, make, options = {}) {
  if (!wants(name)) return;
  for (const tier of TIERS) totals[tier.name] += await finish(await make(tier), name, { ...options, tier });
}
for (const size of CRT_SIZES) await both(`crt${size}`, (tier) => crtDocument(size, tier.lod));
for (const size of LCD_SIZES) await both(`lcd${size}`, () => io.read(join(SOURCE, `lcd${size}.glb`)));
await both("bot", (tier) => botDocument(BOT_SOURCE, tier.lod), { quantizePositions: false, normalSize: 256 });
await both("screen2026", () => screen2026Document());
// 안테나(Fable의 antenna2026.py): 노드 계층(Lever·Signal의 축, 쓰러질 때의 마디)을 앱이 그대로 쓰므로 봇처럼 위치를 양자화하지 않습니다.
// LOD1(1,596 삼각형)은 넣지 않습니다. 탑 꼭대기에 한 개뿐이라 LOD0(4,292)으로 충분합니다.
await both("antenna2026", () => io.read(join(SOURCE, "antenna2026.glb")), { quantizePositions: false });
// 사람 가족(Fable의 human.py): 관절 노드 16개(Root > Pelvis > Torso > Head·팔 셋·다리 셋)의 단단한 노드 모형, 클립 Idle·Walk·Run·Stumble.
// 군중(human_crowd)은 봇처럼 LOD1(_lod1)을 합치고 노멀 맵을 256으로 줄입니다(키 1m의 사람을 결말의 넓은 자리에서 봄).
// 사용자 캐릭터(human_hidden)는 한 명뿐이라 LOD0만 넣고, 1024² 노멀 맵은 512로 줄입니다(가까이에서도 누빔 결이 남음). 둘 다 관절 자리를 지키려고 위치를 양자화하지 않습니다.
await both("human_crowd", async (tier) => eraseCrowdEyes(await botDocument("human_crowd", tier.lod)), { quantizePositions: false, normalSize: 256 });
await both("human_hidden", () => io.read(join(SOURCE, "human_hidden.glb")), { quantizePositions: false, normalSize: 512 });
// 스키닝 캐릭터(Fable의 skinned.py): 사용자 캐릭터(hero_skinned)와 GUIDE(guide_skinned), 뼈 22개·영향 최대 3개의 SkinnedMesh 하나씩.
// 위치를 양자화하지 않습니다(양자화의 배율이 메시 노드 변환에 들어가면 뼈의 역바인드 행렬과 어긋남). 양자화 대상은 NORMAL·TANGENT·TEXCOORD뿐이라
// JOINTS_0·WEIGHTS_0은 원본 그대로 남습니다. 노멀 맵은 human_hidden처럼 512로 줄입니다.
for (const name of ["hero_skinned", "guide_skinned"]) await both(name, () => io.read(join(SOURCE, `${name}.glb`)), { quantizePositions: false, normalSize: 512 });
console.log(`[models] 합계 full ${totals.full} bytes, lite ${totals.lite} bytes (${WEBP ? "WebP" : "KTX2"} + meshopt)`);

if (ONLY) process.exit(0);
// 앱이 쓰는 화면 사각형과 치수를 manifest.json에서 뽑아 둡니다(config/originalTower.ts의 값과 같은지 테스트가 봅니다).
const manifest = JSON.parse(await readFile(join(SOURCE, "manifest.json"), "utf8"));
const specs = {};
for (const asset of manifest.assets) {
  if (asset.lod !== 0 || asset.color === "silver" || asset.kind === "bot") continue;
  const key = asset.file.replace(/(_black)?\.glb$/, "");
  specs[key] = {
    size: [asset.dimensions.width, asset.dimensions.height, asset.dimensions.depth].map((v) => +v.toFixed(4)),
    screenCenter: asset.screen.center,
    screenMin: asset.screen.rect_min,
    screenMax: asset.screen.rect_max,
    triangles: asset.triangles.total,
  };
}
await writeFile(join(here, "model-specs.json"), `${JSON.stringify(specs, null, 2)}\n`);
