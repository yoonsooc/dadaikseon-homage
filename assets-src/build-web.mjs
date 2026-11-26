// 앱이 내려받는 모델(public/models/*.glb)을 Blender가 만든 원본(assets-src/build/*.glb)에서 만듭니다.
//   node assets-src/build-web.mjs            # 기본: KTX2(Basis) 텍스처 + meshopt 지오메트리
//   node assets-src/build-web.mjs --webp     # KTX2 대신 WebP(텍스처를 화면에서 풀어 쓰는 대체 경로, 비교용)
//
// 크기마다 GLB 하나로 묶습니다(crt25.glb …). 원본은 크기마다 네 파일(검정·은색 × LOD0·LOD1)이고 파일마다 텍스처를 품고 있어
// 같은 PNG가 여러 번 들어 있습니다. 묶을 때:
// - 노드: Body(검정), Body_silver(같은 지오메트리, 은색 재질), Screen, Body_lod1, Body_silver_lod1, Screen_lod1
//   Body와 Body_silver는 정점 버퍼를 함께 씁니다(재질만 다름). 앱은 노드 이름으로 지오메트리와 재질을 꺼내 InstancedMesh로 그립니다.
// - 텍스처: 검정·은색이 함께 쓰는 normal 한 장, 색별 baseColor·ORM 두 장씩. LOD1은 LOD0과 같은 텍스처를 씁니다(dedup).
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

const CRT_SIZES = [25, 20, 14, 10, 6];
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

/** 크기 하나의 CRT: 원본 세 파일(검정 LOD0, 검정 LOD1, 은색 LOD0, 은색 LOD1)을 한 문서로 합칩니다. */
async function crtDocument(size) {
  const document = await io.read(join(SOURCE, `crt${size}_black.glb`));
  const parts = [
    [`crt${size}_black_lod1.glb`, "_lod1"],
    [`crt${size}_silver.glb`, "_silver"],
    [`crt${size}_silver_lod1.glb`, "_silver_lod1"],
  ];
  for (const [file, suffix] of parts) {
    const other = await io.read(join(SOURCE, file));
    rename(other, 0, suffix);
    mergeDocuments(document, other);
  }
  // 은색 노드는 검정의 지오메트리를 쓰고 재질만 은색으로 둡니다(정점 버퍼 하나를 두 재질이 함께 씀).
  for (const lod of ["", "_lod1"]) {
    const black = nodeByName(document, `Body${lod}`);
    const silver = nodeByName(document, `Body_silver${lod}`);
    const silverMaterial = silver.getMesh().listPrimitives()[0].getMaterial();
    const mesh = document.createMesh(`Body_silver${lod}`);
    for (const prim of black.getMesh().listPrimitives()) mesh.addPrimitive(prim.clone().setMaterial(silverMaterial));
    silver.getMesh().dispose();
    silver.setMesh(mesh);
    // 은색 파일의 Screen은 검정과 같으므로 버립니다.
    nodeByName(document, `Screen_silver${lod}`).dispose();
  }
  // 장면을 하나로: 둘째 이후 장면의 노드를 첫 장면으로 옮깁니다.
  const [main, ...rest] = document.getRoot().listScenes();
  for (const scene of rest) {
    for (const node of scene.listChildren()) main.addChild(node);
    scene.dispose();
  }
  return document;
}

/** 노드 하나와 그 아래 모든 노드의 이름에 접미사를 붙입니다. */
function renameTree(node, suffix) {
  node.setName(`${node.getName()}${suffix}`);
  for (const child of node.listChildren()) renameTree(child, suffix);
}

/**
 * 봇: LOD0(노드 열 개, 클립 Run·Tumble)과 LOD1(노드 이름에 _lod1)을 한 GLB로 합칩니다. 클립은 LOD0 노드만 가리키고(두 LOD의 관절 자리가 같음),
 * 앱은 LOD0으로 자세를 뽑아 같은 이름의 LOD1 부품에도 씁니다(components/canvas/botModel.ts). 텍스처는 LOD1이 LOD0 것을 함께 씁니다(dedup).
 */
async function botDocument() {
  const document = await io.read(join(SOURCE, `${BOT_SOURCE}.glb`));
  const lod1 = await io.read(join(SOURCE, `${BOT_SOURCE}_lod1.glb`));
  for (const animation of lod1.getRoot().listAnimations()) {
    for (const channel of animation.listChannels()) channel.dispose();
    for (const sampler of animation.listSamplers()) sampler.dispose();
    animation.dispose();
  }
  for (const node of lod1.getRoot().listScenes()[0].listChildren()) renameTree(node, "_lod1");
  mergeDocuments(document, lod1);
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

async function compressTextures(document, { normalSize } = {}) {
  const roles = textureRoles(document);
  const report = [];
  for (const texture of document.getRoot().listTextures()) {
    let image = texture.getImage();
    if (!image) continue;
    const role = roles.get(texture) ?? "color";
    // 봇의 노멀 맵은 512에서 256으로 줄입니다(키 0.62m의 봇이라 차이가 거의 안 보이고, UASTC 노멀이 GLB의 절반을 차지함)
    if (role === "normal" && normalSize) image = new Uint8Array(await sharp(image).resize(normalSize, normalSize).png().toBuffer());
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

async function finish(document, name, { quantizePositions = true, normalSize } = {}) {
  // keepAttributes: Screen 재질에는 텍스처가 없어 prune이 화면의 UV(TEXCOORD_0)를 지우는데, 앱이 그 UV로 채널을 그립니다.
  await document.transform(dedup(), prune({ keepLeaves: true, keepAttributes: true }));
  const report = await compressTextures(document, { normalSize });
  await document.transform(
    reorder({ encoder: MeshoptEncoder }),
    // 봇은 노드 계층(관절)을 앱이 그대로 쓰므로 위치를 양자화하지 않습니다(양자화의 배율·이동이 노드 변환에 들어가 관절 자리가 바뀜).
    quantizePositions ? quantize() : quantize({ pattern: /^(NORMAL|TANGENT|TEXCOORD_\d+)$/ }),
    unpartition(),
  );
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({
    method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
  });
  const file = join(OUT, `${name}.glb`);
  await io.write(file, document);
  const { size } = await stat(file);
  const nodes = document.getRoot().listNodes().map((n) => n.getName()).join(",");
  console.log(`[models] ${name}.glb ${size} bytes  nodes=${nodes}`);
  for (const line of report) console.log(`  ${line}`);
  return size;
}

await mkdir(OUT, { recursive: true });
let total = 0;
for (const size of CRT_SIZES) total += await finish(await crtDocument(size), `crt${size}`);
for (const size of LCD_SIZES) total += await finish(await io.read(join(SOURCE, `lcd${size}.glb`)), `lcd${size}`);
total += await finish(await botDocument(), "bot", { quantizePositions: false, normalSize: 256 });
console.log(`[models] 합계 ${total} bytes (${WEBP ? "WebP" : "KTX2"} + meshopt)`);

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
