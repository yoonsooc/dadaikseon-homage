// 탈출 결말에서 무너진 더미에서 나오는 "갇혀 있던 사람들"의 모형(인스턴싱용 부품과 클립별 자세). Fable의 군중 모형으로 바꿨습니다.
//
// GLB(public/models/human_crowd.glb, assets-src/build-web.mjs가 KTX2 + meshopt로 압축)는 스키닝 없는 단단한 노드 모형입니다(human.json):
// - 관절 노드 16개: Root > Pelvis > Torso > Head, Torso > UpperArm{L,R} > Forearm{L,R} > Hand{L,R}, Pelvis > Thigh{L,R} > Shin{L,R} > Foot{L,R}.
//   Head 아래에 머리 장식 메시 여섯(Hair_Crop, Hair_Long, Hair_Bun, Hair_Pony, Cap, Hood). 변형마다 그 가운데 하나(모자는 짧은 머리와 둘)만 보입니다.
// - 터치 기기는 LOD1 지오메트리·절반 텍스처의 lite 파일을 받습니다(같은 노드 이름·같은 클립, models.ts의 MODEL_TIER)
// - 클립: Idle 6s, Walk 0.8s(1.0m/s), Run 0.52s(3.2m/s), Stumble 2.4s(한 번), Stretch 2.8s(기지개, 한 번), LookUp 4s(하늘 올려다보기, 되풀이).
//   모두 제자리 클립이라 자리는 앱이 옮깁니다(lib/escape의 personPose)
// - 재질: Body 하나(색 없는 흰 천·살·머리카락에 음영만 그린 텍스처). 최종 색 = 텍스처 × 인스턴스 색(부품마다 틴트 슬롯 하나, TINT_SLOT)
// 그리는 쪽(People.tsx)은 부품마다 InstancedMesh 하나를 쓰고, 클립을 미리 고르게 뽑아 둔 부품 행렬(Root 기준)을 읽습니다.

import { AnimationMixer, CapsuleGeometry, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, type BufferGeometry, type Object3D } from "three";
import type { PersonClip } from "@/lib/escape";
import { loadRigidGlb } from "./models";

/** 군중 모형 주소. null이면 자리표시 모형 */
export const PEOPLE_MODEL_URL: string | null = "/models/human_crowd.glb";
/** 메시가 붙는 관절 노드(Root 제외) */
export const PEOPLE_NODES = [
  "Pelvis",
  "Torso",
  "Head",
  "UpperArmL",
  "ForearmL",
  "HandL",
  "UpperArmR",
  "ForearmR",
  "HandR",
  "ThighL",
  "ShinL",
  "FootL",
  "ThighR",
  "ShinR",
  "FootR",
] as const;
/** Head 아래의 머리 장식 메시 노드 */
export const PEOPLE_GEAR = ["Hair_Crop", "Hair_Long", "Hair_Bun", "Hair_Pony", "Cap", "Hood"] as const;
/** 부품마다 틴트 슬롯(human.json의 crowd.tint_slots) */
export const TINT_SLOT: Record<string, string> = {
  Pelvis: "bottom",
  Torso: "top",
  Head: "skin",
  UpperArmL: "sleeve",
  ForearmL: "forearm",
  HandL: "skin",
  UpperArmR: "sleeve",
  ForearmR: "forearm",
  HandR: "skin",
  ThighL: "bottom",
  ShinL: "shin",
  FootL: "shoe",
  ThighR: "bottom",
  ShinR: "shin",
  FootR: "shoe",
  Hair_Crop: "hair",
  Hair_Long: "hair",
  Hair_Bun: "hair",
  Hair_Pony: "hair",
  Cap: "gear",
  Hood: "gear",
};

/** 한 번만 하는 클립(끝 장까지 뽑아 다음 클립으로 이어짐). 나머지는 되풀이 */
const ONE_SHOT: ReadonlySet<PersonClip> = new Set(["Stumble", "Stretch"]);

/** 클립마다 뽑는 초당 장 수(Idle·LookUp은 느려서 적게) */
const FPS: Record<PersonClip, number> = { Idle: 8, Walk: 30, Run: 30, Stumble: 30, Stretch: 30, LookUp: 15 };

export interface FigurePart {
  node: string;
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  /** 머리 장식(변형에 따라 일부 사람만) */
  gear: boolean;
}

export interface FigureClip {
  duration: number;
  /** 고르게 뽑은 자세. 장마다 부품 수 × 16(열 우선, Root 기준) */
  frames: Float32Array[];
  loop: boolean;
}

export interface FigureModel {
  parts: FigurePart[];
  clips: Record<PersonClip, FigureClip>;
  /** 자리표시 모형인지(보고·검증용) */
  placeholder: boolean;
}

// ---------- 자리표시(GLB를 못 읽었을 때) ----------

function placeholderModel(): FigureModel {
  const material = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.55, metalness: 0.1 });
  const torso = new CapsuleGeometry(0.15, 0.12, 4, 10);
  torso.scale(1, 1, 0.72);
  const head = new SphereGeometry(0.125, 14, 10);
  const arm = new CapsuleGeometry(0.05, 0.26, 3, 6).translate(0, -0.18, 0);
  const leg = new CapsuleGeometry(0.065, 0.31, 3, 6).translate(0, -0.22, 0);
  const parts: FigurePart[] = [
    { node: "Torso", geometry: torso, material, gear: false },
    { node: "Head", geometry: head, material, gear: false },
    { node: "UpperArmL", geometry: arm, material, gear: false },
    { node: "UpperArmR", geometry: arm, material, gear: false },
    { node: "ThighL", geometry: leg, material, gear: false },
    { node: "ThighR", geometry: leg, material, gear: false },
  ];
  const m = new Matrix4();
  const r = new Matrix4();
  const pose = (swing: number, bob: number): Float32Array => {
    const out = new Float32Array(parts.length * 16);
    const put = (k: number, x: number, y: number, z: number, angle: number) => {
      m.makeTranslation(x, y, z).multiply(r.makeRotationX(angle));
      m.toArray(out, k * 16);
    };
    put(0, 0, 0.62 + bob, 0, 0);
    put(1, 0, 0.9 + bob, 0, 0);
    put(2, 0.215, 0.77 + bob, 0, -swing * 0.8);
    put(3, -0.215, 0.77 + bob, 0, swing * 0.8);
    put(4, 0.085, 0.44, 0, swing);
    put(5, -0.085, 0.44, 0, -swing);
    return out;
  };
  const cycle = (n: number) =>
    Array.from({ length: n }, (_, k) => {
      const phase = (k / n) * Math.PI * 2;
      return pose(Math.sin(phase) * 0.6, Math.abs(Math.cos(phase)) * 0.018);
    });
  const rest = [pose(0, 0)];
  return {
    parts,
    clips: {
      Idle: { duration: 6, frames: rest, loop: true },
      Walk: { duration: 0.8, frames: cycle(24), loop: true },
      Run: { duration: 0.52, frames: cycle(16), loop: true },
      Stumble: { duration: 2.4, frames: cycle(24), loop: false },
      Stretch: { duration: 2.8, frames: [rest[0], rest[0]], loop: false },
      LookUp: { duration: 4, frames: rest, loop: true },
    },
    placeholder: true,
  };
}

// ---------- GLB(Fable의 군중 모형) ----------

const MESH_NODES = new Set<string>([...PEOPLE_NODES, ...PEOPLE_GEAR]);

function findNode(root: Object3D, name: string): Object3D | undefined {
  let found: Object3D | undefined;
  root.traverse((object) => {
    if (!found && object.name === name) found = object;
  });
  return found;
}

/** 단단한 노드 GLB를 부품과 클립별 자세로 나눕니다(botModel.buildBotModel과 같은 방법) */
async function glbModel(renderer: object, url: string): Promise<FigureModel> {
  const { scene, animations } = await loadRigidGlb(renderer, url);
  const root = findNode(scene, "Root");
  if (!root) throw new Error("사람 모형에 Root 노드가 없습니다");
  const meshes: Array<{ mesh: Mesh; owner: string }> = [];
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    let owner: Object3D | null = mesh;
    while (owner && !MESH_NODES.has(owner.name)) owner = owner.parent;
    if (owner) meshes.push({ mesh, owner: owner.name });
  });
  const gear = new Set<string>(PEOPLE_GEAR);
  const parts: FigurePart[] = meshes.map(({ mesh, owner }) => ({
    node: owner,
    geometry: mesh.geometry,
    material: (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial,
    gear: gear.has(owner),
  }));
  const nodes = meshes.map(({ owner }) => findNode(root, owner));
  const rootInverse = new Matrix4();
  const local = new Matrix4();
  const m = new Matrix4();
  const sample = (): Float32Array => {
    scene.updateMatrixWorld(true);
    rootInverse.copy(root.matrixWorld).invert();
    const out = new Float32Array(parts.length * 16);
    meshes.forEach(({ mesh, owner }, k) => {
      const node = nodes[k];
      if (!node) throw new Error(`사람 모형에 ${owner} 노드가 없습니다`);
      const own = mesh.name === owner ? local.identity() : local.copy(mesh.matrix);
      m.multiplyMatrices(rootInverse, node.matrixWorld).multiply(own).toArray(out, k * 16);
    });
    return out;
  };
  const rest = sample();
  const mixer = new AnimationMixer(scene);
  const clip = (name: PersonClip): FigureClip => {
    const found = animations.find((animation) => animation.name === name);
    if (!found) return { duration: 1, frames: [rest], loop: true };
    const loop = !ONE_SHOT.has(name);
    // 한 번 도는 클립은 끝 장까지(다음 클립으로 이어지는 자세), 도는 클립은 끝 장을 빼고(처음과 같음)
    const count = Math.max(2, Math.round(found.duration * FPS[name]));
    const action = mixer.clipAction(found);
    action.play();
    const frames: Float32Array[] = [];
    for (let k = 0; k < count + (loop ? 0 : 1); k++) {
      mixer.setTime((k / count) * found.duration);
      frames.push(sample());
    }
    action.stop();
    mixer.uncacheAction(found);
    return { duration: found.duration, frames, loop };
  };
  const clips = {
    Idle: clip("Idle"),
    Walk: clip("Walk"),
    Run: clip("Run"),
    Stumble: clip("Stumble"),
    Stretch: clip("Stretch"),
    LookUp: clip("LookUp"),
  };
  mixer.stopAllAction();
  return { parts, clips, placeholder: false };
}

/** 사람 모형: PEOPLE_MODEL_URL이 있으면 그 GLB(실패하면 자리표시), 없으면 자리표시 */
export async function buildPeopleModel(renderer: object): Promise<FigureModel> {
  if (!PEOPLE_MODEL_URL) return placeholderModel();
  try {
    return await glbModel(renderer, PEOPLE_MODEL_URL);
  } catch {
    return placeholderModel();
  }
}

/**
 * 클립 clip의 time(s) 자세를 out에 weight만큼 더합니다(add가 false면 덮어씀). 이웃한 두 장을 선형으로 섞습니다.
 * 회전 행렬을 성분끼리 섞으면 짧은 사이(1/30s, 섞는 0.25s)에는 크기 변화가 눈에 띄지 않습니다.
 */
export function accumulatePose(out: Float32Array, model: FigureModel, clip: PersonClip, time: number, weight: number, add: boolean): void {
  const { frames, duration, loop } = model.clips[clip];
  const count = loop ? frames.length : frames.length - 1;
  const f = Math.max(0, (time / duration) * count);
  let a = Math.floor(f);
  const k = f - a;
  let b = a + 1;
  if (loop) {
    a %= frames.length;
    b %= frames.length;
  } else {
    a = Math.min(a, frames.length - 1);
    b = Math.min(b, frames.length - 1);
  }
  const fa = frames[a];
  const fb = frames[b];
  const wa = weight * (1 - k);
  const wb = weight * k;
  if (add) for (let i = 0; i < out.length; i++) out[i] += fa[i] * wa + fb[i] * wb;
  else for (let i = 0; i < out.length; i++) out[i] = fa[i] * wa + fb[i] * wb;
}
