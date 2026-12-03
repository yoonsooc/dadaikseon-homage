// 원작 탑의 CRT 모델(public/models/crt<크기>.glb)을 불러와 InstancedMesh에 쓸 지오메트리와 재질을 꺼냅니다.
// 모델은 assets-src/build-web.mjs가 만든 KTX2(Basis) 텍스처 + meshopt 지오메트리라, KTX2Loader(전사기는 public/basis/)와
// MeshoptDecoder를 붙인 GLTFLoader로 읽습니다. KTX2는 렌더러가 지원하는 압축 형식(BC7·ASTC·ETC2 …)으로 바뀌므로
// 렌더러를 넘겨 detectSupport를 먼저 부릅니다(WebGPURenderer와 WebGLRenderer 모두 지원).

import { BufferAttribute, BufferGeometry, Material, Mesh, MeshStandardMaterial, type AnimationClip, type Object3D, type Texture, type WebGLRenderer } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CRT_SIZES, LCD_SIZES, type CrtSize, type LcdSize } from "@/config/originalTower";
import { modelTier, tieredModelUrl } from "@/lib/modelTier";

/** 이 기기가 받는 모델 단계(lib/modelTier: 터치 기기 또는 ?lod=1이면 lite). 페이지가 열린 동안 바뀌지 않음 */
export const MODEL_TIER = typeof window === "undefined" ? "full" : modelTier(window.location.search, window.matchMedia("(pointer: coarse)").matches);
/** 모델 주소를 이 기기의 단계 파일로 */
const modelUrl = (url: string) => tieredModelUrl(url, MODEL_TIER);

export interface CrtModel {
  /** 본체 지오메트리(full 파일은 LOD0, lite 파일은 LOD1). 원점은 바닥 가운데, 정면 +Z입니다. 노드 변환(양자화의 배율)까지 구워 넣었습니다. */
  body: BufferGeometry;
  /** 화면 지오메트리. UV 0~1이 보이는 화면입니다. */
  screen: BufferGeometry;
  /** 본체 재질: 검정(1988), 은색(2003) */
  black: MeshStandardMaterial;
  silver: MeshStandardMaterial;
  /** 모델에 든 화면 유리 재질(거의 검은 유리). 꺼진 화면에 씁니다. */
  glass: MeshStandardMaterial;
}

export type CrtModels = Record<CrtSize, CrtModel>;

/** 복원(5c)에 위쪽 266대를 바꾼 LCD. LOD와 은색이 따로 없습니다(삼각형 178개). */
export interface LcdModel {
  body: BufferGeometry;
  /** 표시 영역(UV 0~1) */
  screen: BufferGeometry;
  material: MeshStandardMaterial;
  glass: MeshStandardMaterial;
}

export type LcdModels = Record<LcdSize, LcdModel>;

/** 양자화(정수)된 속성을 실수로 바꾸고 노드의 월드 행렬을 구워 넣은 지오메트리 */
function bake(mesh: Mesh): BufferGeometry {
  const source = mesh.geometry;
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { count, itemSize } = attribute;
    const array = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < itemSize; k++) array[i * itemSize + k] = attribute.getComponent(i, k);
    }
    geometry.setAttribute(name, new BufferAttribute(array, itemSize));
  }
  if (source.index) geometry.setIndex(new BufferAttribute(Uint32Array.from(source.index.array), 1));
  mesh.updateWorldMatrix(true, false);
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingSphere();
  return geometry;
}

function find(root: Object3D, name: string): Mesh {
  let found: Mesh | null = null;
  root.traverse((object) => {
    if (!found && object.name === name && (object as Mesh).isMesh) found = object as Mesh;
  });
  if (!found) throw new Error(`모델에 ${name} 노드가 없습니다`);
  return found;
}

function standard(material: Material | Material[]): MeshStandardMaterial {
  const first = Array.isArray(material) ? material[0] : material;
  if (!(first instanceof MeshStandardMaterial)) throw new Error("CRT 모델의 재질이 MeshStandardMaterial이 아닙니다");
  return first;
}

/**
 * 꺼진 화면의 유리. 모델의 값(러프니스 낮음)을 그대로 쓰면 환경맵이 거울처럼 비쳐 꺼진 화면이 은빛으로 떠 보이므로
 * (2018 소등에서 1,003대가 모두 그렇게 보임) 환경 반사를 줄이고 조금 거칠게 해 검은 유리로 둡니다.
 */
function darkGlass(material: MeshStandardMaterial): MeshStandardMaterial {
  material.envMapIntensity = 0.22;
  material.roughness = Math.max(material.roughness, 0.32);
  return material;
}

let pending: Promise<CrtModels> | null = null;
let pendingLcd: Promise<LcdModels> | null = null;
let ktx2: KTX2Loader | null = null;

/**
 * 모든 모델·표면 질감이 함께 쓰는 로더. KTX2 전사기는 한 번 만들어 페이지가 끝날 때까지 둡니다.
 * 예전에는 쓰는 쪽이 모두 끝나면 놓았는데, 불러오기 뒤에 늦게 읽는 모델(봇·사람·안테나)이 전사기(js + wasm 약 0.5MB)를
 * 다시 받고 다시 컴파일했습니다(휴대폰 에뮬레이션에서 불러오기 뒤 약 3초에 한 번 더). release는 부르는 쪽의 짝을 맞추려고 남깁니다.
 */
function sharedLoader(renderer: object): { loader: GLTFLoader; release: () => void } {
  if (!ktx2) {
    ktx2 = new KTX2Loader().setTranscoderPath("/basis/");
    // WebGPURenderer도 detectSupport를 받습니다(hasFeature로 압축 형식을 봄). 타입은 WebGLRenderer로 맞춥니다.
    ktx2.detectSupport(renderer as WebGLRenderer);
  }
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  return { loader, release: () => {} };
}

/** 따로 쓰는 KTX2 텍스처 하나(바닥·경사로·밟는 상자의 표면, components/canvas/surfaces). 모델과 같은 전사기를 함께 씁니다. */
export function loadKtx2Texture(renderer: object, url: string): Promise<Texture> {
  const { release } = sharedLoader(renderer);
  const loader = ktx2;
  if (!loader) return Promise.reject(new Error("KTX2 로더가 없습니다"));
  return loader.loadAsync(url).finally(release);
}

/**
 * LCD 두 크기(lcd10, lcd6)를 한 번만 불러옵니다. 재점등(6)과 미래 전환 연출의 첫 모습에도 쓰므로 CRT와 함께 불러오기 단계(models)에서 받습니다
 * (나중에 받으면 그 재질의 셰이더를 불러오는 동안 미리 만들지 못함). 두 파일 약 0.38MB.
 */
export function loadLcdModels(renderer: object): Promise<LcdModels> {
  if (pendingLcd) return pendingLcd;
  const { loader, release } = sharedLoader(renderer);
  pendingLcd = Promise.all(
    LCD_SIZES.map(async (size): Promise<[LcdSize, LcdModel]> => {
      const gltf = await loader.loadAsync(modelUrl(`/models/lcd${size}.glb`));
      const body = find(gltf.scene, "Body");
      const screen = find(gltf.scene, "Screen");
      return [size, { body: bake(body), screen: bake(screen), material: standard(body.material), glass: darkGlass(standard(screen.material)) }];
    }),
  )
    .then((entries) => Object.fromEntries(entries) as LcdModels)
    .finally(release);
  pendingLcd.catch(() => {
    pendingLcd = null;
  });
  return pendingLcd;
}

/** 다섯 크기의 CRT를 한 번만 불러옵니다(같은 렌더러로 다시 부르면 같은 약속). */
export function loadCrtModels(renderer: object): Promise<CrtModels> {
  if (pending) return pending;
  const { loader, release } = sharedLoader(renderer);
  pending = Promise.all(
    CRT_SIZES.map(async (size): Promise<[CrtSize, CrtModel]> => {
      const gltf = await loader.loadAsync(modelUrl(`/models/crt${size}.glb`));
      const root = gltf.scene;
      const body = find(root, "Body");
      const silverBody = find(root, "Body_silver");
      const screen = find(root, "Screen");
      return [
        size,
        {
          body: bake(body),
          screen: bake(screen),
          black: standard(body.material),
          silver: standard(silverBody.material),
          glass: darkGlass(standard(screen.material)),
        },
      ];
    }),
  )
    .then((entries) => Object.fromEntries(entries) as CrtModels)
    .finally(release);
  pending.catch(() => {
    pending = null;
  });
  return pending;
}

let pendingBot: Promise<{ scene: Object3D; animations: AnimationClip[] }> | null = null;

/**
 * 7b 노이즈의 봇 「방울」(public/models/bot.glb, 약 0.22MB). 첫 화면에 받지 않고 미래 전환 연출 전(진행률 0.56, 5d) 또는 미래 세계에
 * 들어설 때 받습니다(components/canvas/Noise). 노드 계층(관절)과 클립을 그대로 돌려주고, 부품·자세 뽑기는 botModel.ts가 합니다.
 */
export function loadBotModel(renderer: object): Promise<{ scene: Object3D; animations: AnimationClip[] }> {
  if (pendingBot) return pendingBot;
  const { loader, release } = sharedLoader(renderer);
  pendingBot = loader
    .loadAsync(modelUrl("/models/bot.glb"))
    .then((gltf) => ({ scene: gltf.scene, animations: gltf.animations }))
    .finally(release);
  pendingBot.catch(() => {
    pendingBot = null;
  });
  return pendingBot;
}

const pendingRigid = new Map<string, Promise<{ scene: Object3D; animations: AnimationClip[] }>>();

/**
 * 사람 모형 GLB 하나를 읽습니다. 단단한 노드 모형(peopleModel·rigidFigure)과 스키닝 모형(skinnedFigure: hero_skinned·guide_skinned)이 함께 씁니다.
 * 스키닝 모형은 한 곳에서만 쓰므로 복제하지 않고 그 장면을 그대로 씁니다(복제하면 SkeletonUtils가 필요함).
 * 같은 주소는 한 번만 받습니다. 실패하면 다음에 다시 받을 수 있게 지웁니다.
 */
export function loadRigidGlb(renderer: object, url: string): Promise<{ scene: Object3D; animations: AnimationClip[] }> {
  const cached = pendingRigid.get(url);
  if (cached) return cached;
  const { loader, release } = sharedLoader(renderer);
  // 받는 파일은 이 기기의 단계 파일(같은 주소 → 같은 파일이라 캐시 열쇠는 원래 주소)
  const pending = loader
    .loadAsync(modelUrl(url))
    .then((gltf) => ({ scene: gltf.scene, animations: gltf.animations }))
    .finally(release);
  pending.catch(() => pendingRigid.delete(url));
  pendingRigid.set(url, pending);
  return pending;
}

// ---------- 미래 탑의 2026 화면과 꼭대기 안테나(Fable의 screen2026·antenna2026) ----------

export interface PanelModels {
  /** 평면(flat32)·곡면(curved34) Body. 원점 바닥 가운데, 정면 +Z(assets-src/build/screen2026.json). 탄젠트는 뺐습니다(지오메트리를 합칠 때 속성을 맞춤). */
  flat: BufferGeometry;
  curved: BufferGeometry;
  /** 은색 트림 시트(baseColor·normal·ORM 512²) 재질. 흑연색은 인스턴스 색으로 곱합니다. */
  material: MeshStandardMaterial;
}

/** 탄젠트 없이 쓰면 GLTFLoader가 노멀 맵의 y를 뒤집어야 맞습니다(탄젠트가 있을 때 만든 재질이라 되돌림). */
function withoutTangents(geometry: BufferGeometry, material: MeshStandardMaterial): BufferGeometry {
  if (geometry.getAttribute("tangent")) {
    geometry.deleteAttribute("tangent");
    material.normalScale.y = -Math.abs(material.normalScale.y);
  }
  return geometry;
}

let pendingPanels: Promise<PanelModels> | null = null;

/** 2026 화면 두 가지(public/models/screen2026.glb, 약 0.07MB). 미래 탑·7b 복제·탈출의 더미가 함께 씁니다(components/canvas/panelBodies). */
export function loadPanelModels(renderer: object): Promise<PanelModels> {
  if (pendingPanels) return pendingPanels;
  const { loader, release } = sharedLoader(renderer);
  pendingPanels = loader
    .loadAsync(modelUrl("/models/screen2026.glb"))
    .then((gltf) => {
      const flat = find(gltf.scene, "Body_flat");
      const material = standard(flat.material);
      return {
        flat: withoutTangents(bake(flat), material),
        curved: withoutTangents(bake(find(gltf.scene, "Body_curved")), material),
        material,
      };
    })
    .finally(release);
  pendingPanels.catch(() => {
    pendingPanels = null;
  });
  return pendingPanels;
}

export interface AntennaModel {
  /** 움직이지 않는 Body 재질 노드를 모두 합친 것(밑판·마디·접시·패널·발판·케이블·차단기 상자). 모델 좌표(배율 전) */
  body: BufferGeometry;
  /** 레버: 축(leverPivot)이 원점인 지오메트리 */
  lever: BufferGeometry;
  leverPivot: [number, number, number];
  /** 신호등(초록 발광)과 비컨(빨간 발광) */
  signal: BufferGeometry;
  beacon: BufferGeometry;
  materials: { body: MeshStandardMaterial; signal: MeshStandardMaterial; beacon: MeshStandardMaterial };
}

let pendingAntenna: Promise<AntennaModel> | null = null;

/**
 * 꼭대기의 안테나(public/models/antenna2026.glb, 약 0.53MB, 4,292 삼각형). 노드 24개를 그대로 그리면 드로 콜이 24개라
 * 움직이지 않는 Body 노드를 하나로 합치고 레버·신호등·비컨만 따로 둡니다(드로 콜 넷).
 */
export function loadAntennaModel(renderer: object): Promise<AntennaModel> {
  if (pendingAntenna) return pendingAntenna;
  const { loader, release } = sharedLoader(renderer);
  pendingAntenna = loader
    .loadAsync(modelUrl("/models/antenna2026.glb"))
    .then((gltf) => {
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      const lever = find(root, "Lever");
      const signal = find(root, "Signal");
      const beacon = find(root, "Beacon");
      const statics: BufferGeometry[] = [];
      root.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh && mesh !== lever && mesh !== signal && mesh !== beacon) statics.push(bake(mesh));
      });
      const body = mergeGeometries(statics);
      if (!body) throw new Error("안테나의 Body 노드를 합치지 못했습니다");
      statics.forEach((geometry) => geometry.dispose());
      const leverGeometry = bake(lever);
      const pivot = lever.getWorldPosition(lever.position.clone());
      leverGeometry.translate(-pivot.x, -pivot.y, -pivot.z);
      return {
        body,
        lever: leverGeometry,
        leverPivot: [pivot.x, pivot.y, pivot.z] as [number, number, number],
        signal: bake(signal),
        beacon: bake(beacon),
        materials: { body: standard(lever.material), signal: standard(signal.material), beacon: standard(beacon.material) },
      };
    })
    .finally(release);
  pendingAntenna.catch(() => {
    pendingAntenna = null;
  });
  return pendingAntenna;
}
