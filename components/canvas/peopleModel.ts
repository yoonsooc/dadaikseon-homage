// 탈출 결말에서 탑 밑동의 더미에서 걸어 나오는 "갇혀 있던 사람들"의 모형(인스턴싱용 부품과 자세).
//
// 지금은 자리표시(placeholder)입니다: 캐릭터(Character.tsx)와 같은 비율(키 약 1m)의 기본 도형 여섯 부품(Torso, Head, ArmL, ArmR, LegL, LegR)을
// 코드로 만들고, 걷기·서기 자세를 부품 행렬로 뽑아 둡니다. 그리는 쪽(People.tsx)은 봇(botModel)과 같은 모양의 값(parts, rest, walk)만 씁니다.
//
// Fable의 사람 모형으로 바꾸는 법(사용자 검토 뒤): GLB를 assets-src/build-web.mjs로 KTX2 + meshopt로 압축해 public/models/human.glb에 두고
// 아래 PEOPLE_MODEL_URL을 "/models/human.glb"로 바꿉니다. 기대하는 GLB 구조는 봇 「방울」(bot_human.json)과 같은 단단한 노드 모형입니다:
// - 노드: Root > Pelvis > Torso > Head·ArmL·ArmR, Pelvis > LegL > ShinL, Pelvis > LegR > ShinR (스키닝 없음, 노드마다 메시)
// - LOD1: 같은 계층에 이름 끝 `_lod1`(Root_lod1 …). 휴대폰은 LOD1
// - 클립: `Idle`, `Walk`, `Run`(Walk가 없으면 Run, 둘 다 없으면 서 있는 자세)
// - 재질: 이름이 `Glow`인 재질은 빛 띠(인스턴스 색을 곱하지 않음), 나머지는 몸(인스턴스 색으로 옷 색을 나눔)
// 노드 이름이 다르면 PEOPLE_NODES를 그 이름으로 바꿉니다. 그 밖의 코드는 고치지 않아도 됩니다.

import { AnimationMixer, CapsuleGeometry, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, type BufferGeometry, type Object3D } from "three";
import { loadRigidGlb } from "./models";

/** Fable의 사람 모형 주소. null이면 자리표시 모형 */
export const PEOPLE_MODEL_URL: string | null = null;
/** 메시가 붙는 관절 노드(Root 제외) */
export const PEOPLE_NODES = ["Pelvis", "Torso", "Head", "ArmL", "ArmR", "LegL", "ShinL", "LegR", "ShinR"] as const;

const WALK_FRAMES = 24;

export interface FigurePart {
  node: string;
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  /** 빛 띠 재질(인스턴스 색을 곱하지 않음) */
  glow: boolean;
}

/** 봇 모형(BotModel)과 같은 모양: 자세마다 부품 수 × 16(열 우선, Root 기준) */
export interface FigureModel {
  parts: FigurePart[];
  rest: Float32Array;
  walk: Float32Array[];
  /** 자리표시 모형인지(보고·검증용) */
  placeholder: boolean;
}

// ---------- 자리표시 ----------

const SKIN = { roughness: 0.55, metalness: 0.1 } as const;

function placeholderModel(): FigureModel {
  const material = new MeshStandardMaterial({ color: "#ffffff", ...SKIN });
  // 부품의 축(관절)이 원점이 되게 옮긴 모양. 비율은 Character.tsx와 같음
  const torso = new CapsuleGeometry(0.15, 0.12, 4, 10);
  torso.scale(1, 1, 0.72);
  const head = new SphereGeometry(0.125, 14, 10);
  const arm = new CapsuleGeometry(0.05, 0.26, 3, 6).translate(0, -0.18, 0);
  const leg = new CapsuleGeometry(0.065, 0.31, 3, 6).translate(0, -0.22, 0);
  const parts: FigurePart[] = [
    { node: "Torso", geometry: torso, material, glow: false },
    { node: "Head", geometry: head, material, glow: false },
    { node: "ArmL", geometry: arm, material, glow: false },
    { node: "ArmR", geometry: arm, material, glow: false },
    { node: "LegL", geometry: leg, material, glow: false },
    { node: "LegR", geometry: leg, material, glow: false },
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
    put(2, -0.215, 0.77 + bob, 0, -swing * 0.8);
    put(3, 0.215, 0.77 + bob, 0, swing * 0.8);
    put(4, -0.085, 0.44, 0, swing);
    put(5, 0.085, 0.44, 0, -swing);
    return out;
  };
  const walk = Array.from({ length: WALK_FRAMES }, (_, k) => {
    const phase = (k / WALK_FRAMES) * Math.PI * 2;
    return pose(Math.sin(phase) * 0.6, Math.abs(Math.cos(phase)) * 0.018);
  });
  return { parts, rest: pose(0, 0), walk, placeholder: true };
}

// ---------- GLB(Fable 모형) ----------

const base = (name: string) => name.replace(/_lod1$/, "");

function findNode(root: Object3D, name: string): Object3D | undefined {
  let found: Object3D | undefined;
  root.traverse((object) => {
    if (!found && object.name === name) found = object;
  });
  return found;
}

/** 단단한 노드 GLB를 부품과 자세로 나눕니다(botModel.buildBotModel과 같은 방법: 클립을 고르게 뽑아 부품 행렬로) */
async function glbModel(renderer: object, url: string, lod: 0 | 1): Promise<FigureModel> {
  const { scene, animations } = await loadRigidGlb(renderer, url);
  const nodes = new Set<string>(PEOPLE_NODES);
  const root0 = findNode(scene, "Root");
  const rootL = findNode(scene, lod === 1 ? "Root_lod1" : "Root") ?? root0;
  if (!root0 || !rootL) throw new Error("사람 모형에 Root 노드가 없습니다");
  const meshes: Array<{ mesh: Mesh; owner: string }> = [];
  rootL.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    let owner: Object3D | null = mesh;
    while (owner && !nodes.has(base(owner.name))) owner = owner.parent;
    if (owner) meshes.push({ mesh, owner: base(owner.name) });
  });
  const parts: FigurePart[] = meshes.map(({ mesh, owner }) => {
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial;
    return { node: owner, geometry: mesh.geometry, material, glow: base(material.name) === "Glow" };
  });
  const rootInverse = new Matrix4();
  const local = new Matrix4();
  const sample = (): Float32Array => {
    scene.updateMatrixWorld(true);
    rootInverse.copy(root0.matrixWorld).invert();
    const out = new Float32Array(parts.length * 16);
    meshes.forEach(({ mesh, owner }, k) => {
      const node = findNode(root0, owner);
      if (!node) throw new Error(`사람 모형에 ${owner} 노드가 없습니다`);
      const own = base(mesh.name) === owner ? local.identity() : local.copy(mesh.matrix);
      new Matrix4().multiplyMatrices(rootInverse, node.matrixWorld).multiply(own).toArray(out, k * 16);
    });
    return out;
  };
  const mixer = new AnimationMixer(scene);
  const clipFrames = (name: string, frames: number): Float32Array[] | null => {
    const found = animations.find((animation) => animation.name === name);
    if (!found) return null;
    const action = mixer.clipAction(found);
    action.play();
    const out: Float32Array[] = [];
    for (let k = 0; k < frames; k++) {
      mixer.setTime((k / frames) * found.duration);
      out.push(sample());
    }
    action.stop();
    mixer.uncacheAction(found);
    return out;
  };
  const rest = clipFrames("Idle", 1)?.[0] ?? sample();
  const walk = clipFrames("Walk", WALK_FRAMES) ?? clipFrames("Run", WALK_FRAMES) ?? [rest];
  mixer.stopAllAction();
  return { parts, rest, walk, placeholder: false };
}

/** 사람 모형: PEOPLE_MODEL_URL이 있으면 그 GLB(실패하면 자리표시), 없으면 자리표시 */
export async function buildPeopleModel(renderer: object, lod: 0 | 1): Promise<FigureModel> {
  if (!PEOPLE_MODEL_URL) return placeholderModel();
  try {
    return await glbModel(renderer, PEOPLE_MODEL_URL, lod);
  } catch {
    return placeholderModel();
  }
}
