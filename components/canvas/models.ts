// 원작 탑의 CRT 모델(public/models/crt<크기>.glb)을 불러와 InstancedMesh에 쓸 지오메트리와 재질을 꺼냅니다.
// 모델은 assets-src/build-web.mjs가 만든 KTX2(Basis) 텍스처 + meshopt 지오메트리라, KTX2Loader(전사기는 public/basis/)와
// MeshoptDecoder를 붙인 GLTFLoader로 읽습니다. KTX2는 렌더러가 지원하는 압축 형식(BC7·ASTC·ETC2 …)으로 바뀌므로
// 렌더러를 넘겨 detectSupport를 먼저 부릅니다(WebGPURenderer와 WebGLRenderer 모두 지원).

import { BufferAttribute, BufferGeometry, Material, Mesh, MeshStandardMaterial, type Object3D, type WebGLRenderer } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { CRT_SIZES, type CrtSize } from "@/config/originalTower";

export interface CrtModel {
  /** 본체 지오메트리(LOD0, LOD1). 원점은 바닥 가운데, 정면 +Z입니다. 노드 변환(양자화의 배율)까지 구워 넣었습니다. */
  body: [BufferGeometry, BufferGeometry];
  /** 화면 지오메트리(LOD0, LOD1). UV 0~1이 보이는 화면입니다. */
  screen: [BufferGeometry, BufferGeometry];
  /** 본체 재질: 검정(1988), 은색(2003) */
  black: MeshStandardMaterial;
  silver: MeshStandardMaterial;
  /** 모델에 든 화면 유리 재질(거의 검은 유리). 꺼진 화면에 씁니다. */
  glass: MeshStandardMaterial;
}

export type CrtModels = Record<CrtSize, CrtModel>;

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

/** 다섯 크기의 CRT를 한 번만 불러옵니다(같은 렌더러로 다시 부르면 같은 약속). */
export function loadCrtModels(renderer: object): Promise<CrtModels> {
  if (pending) return pending;
  const ktx2 = new KTX2Loader().setTranscoderPath("/basis/");
  // WebGPURenderer도 detectSupport를 받습니다(hasFeature로 압축 형식을 봄). 타입은 WebGLRenderer로 맞춥니다.
  ktx2.detectSupport(renderer as WebGLRenderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  pending = Promise.all(
    CRT_SIZES.map(async (size): Promise<[CrtSize, CrtModel]> => {
      const gltf = await loader.loadAsync(`/models/crt${size}.glb`);
      const root = gltf.scene;
      const body = find(root, "Body");
      const silverBody = find(root, "Body_silver");
      const screen = find(root, "Screen");
      return [
        size,
        {
          body: [bake(body), bake(find(root, "Body_lod1"))],
          screen: [bake(screen), bake(find(root, "Screen_lod1"))],
          black: standard(body.material),
          silver: standard(silverBody.material),
          glass: darkGlass(standard(screen.material)),
        },
      ];
    }),
  ).then((entries) => {
    ktx2.dispose();
    return Object.fromEntries(entries) as CrtModels;
  });
  pending.catch(() => {
    pending = null;
  });
  return pending;
}
