// 봇 「방울」 모델을 인스턴싱용 부품으로 나눕니다. 스키닝 없는 단단한 노드 열 개(Root > Pelvis > Torso > Head·ArmL·ArmR, Pelvis > LegL > ShinL …)라
// 노드의 재질 묶음(Body, Glow)마다 InstancedMesh 하나로 그리고, 봇마다 "봇의 행렬 × 그 자세에서 부품의 행렬"을 인스턴스 행렬로 씁니다.
// 부품의 행렬은 불러올 때 클립(Run 0.6초, Tumble 1.0초)을 고르게 뽑아 둡니다(AnimationMixer를 한 번만 돌림). 그래서 봇마다 Object3D 그래프도,
// 스키닝도 없습니다. LOD1(노드 이름 끝 _lod1)은 같은 관절 자리라 LOD0으로 뽑은 자세를 그대로 씁니다.

import { AnimationMixer, Matrix4, Mesh, MeshStandardMaterial, type BufferGeometry, type Object3D } from "three";
import { loadBotModel } from "./models";

/** 클립마다 뽑는 장 수 */
const RUN_FRAMES = 24;
const TUMBLE_FRAMES = 60;

export interface BotPart {
  /** 부품이 붙은 노드(Pelvis, Torso …) */
  node: string;
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  glow: boolean;
}

export interface BotModel {
  parts: BotPart[];
  /** 자세마다 부품 수 × 16(열 우선, Root 기준). rest는 서 있는 자세 */
  rest: Float32Array;
  run: Float32Array[];
  tumble: Float32Array[];
  /**
   * Tumble을 몸통 돌기와 팔다리로 나눈 것(같은 장 수). turn[k]는 k장에서 Pelvis가 쉬는 자세로부터 움직인 행렬(16칸),
   * flail[k]는 k장의 부품 행렬에서 그 움직임을 뺀 것(몸통은 서 있고 팔다리만 버둥댐). turn[j] × flail[k]이면 몸통은 j장, 팔다리는 k장이고
   * j = k이면 tumble[k]와 같습니다. 탑에서 떨어지는 봇이 몸통은 천천히, 팔다리는 1초 주기로 움직이는 데 씁니다.
   */
  turn: Float32Array[];
  flail: Float32Array[];
  body: MeshStandardMaterial;
  glow: MeshStandardMaterial;
}

const base = (name: string) => name.replace(/_lod1$/, "");
/** 메시가 붙는 관절 노드(bot_human.json의 rig.nodes에서 Root를 뺀 것) */
const NODES = new Set(["Pelvis", "Torso", "Head", "ArmL", "ArmR", "LegL", "ShinL", "LegR", "ShinR"]);

function findNode(root: Object3D, name: string): Object3D | undefined {
  let found: Object3D | undefined;
  root.traverse((object) => {
    if (!found && object.name === name) found = object;
  });
  return found;
}

/** LOD(0, 1)의 부품과 클립별 자세를 만듭니다. */
export async function buildBotModel(renderer: object, lod: 0 | 1): Promise<BotModel> {
  const { scene, animations } = await loadBotModel(renderer);
  const root0 = findNode(scene, "Root");
  const rootL = findNode(scene, lod === 1 ? "Root_lod1" : "Root") ?? root0;
  if (!root0 || !rootL) throw new Error("봇 모델에 Root 노드가 없습니다");

  // 부품: 메시마다(여러 재질인 노드는 GLTFLoader가 메시 여러 개를 자식으로 둠). 그 메시가 붙은 노드의 LOD0 이름을 적어 둡니다.
  const meshes: Array<{ mesh: Mesh; owner: string }> = [];
  rootL.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    // 자기 자신부터 위로 올라가며 처음 만나는 관절 노드가 주인입니다.
    let owner: Object3D | null = mesh;
    while (owner && !NODES.has(base(owner.name))) owner = owner.parent;
    if (owner) meshes.push({ mesh, owner: base(owner.name) });
  });
  const materials = new Map<string, MeshStandardMaterial>();
  const materialOf = (mesh: Mesh) => {
    const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial;
    const key = base(source.name) || source.uuid;
    if (!materials.has(key)) materials.set(key, source);
    return materials.get(key)!;
  };
  const parts: BotPart[] = meshes.map(({ mesh, owner }) => {
    const material = materialOf(mesh);
    return { node: owner, geometry: mesh.geometry, material, glow: base(material.name) === "Glow" };
  });
  const body = parts.find((part) => !part.glow)?.material ?? new MeshStandardMaterial();
  const glow = parts.find((part) => part.glow)?.material ?? new MeshStandardMaterial({ emissive: "#4cdbff" });

  // 자세 뽑기: LOD0 노드에서 메시 부품의 Root 기준 행렬. LOD1 부품은 같은 이름의 LOD0 노드 행렬에 그 메시의 자기 행렬을 곱합니다.
  const rootInverse = new Matrix4();
  const local = new Matrix4();
  const sample = (): Float32Array => {
    scene.updateMatrixWorld(true);
    rootInverse.copy(root0.matrixWorld).invert();
    const out = new Float32Array(parts.length * 16);
    meshes.forEach(({ mesh, owner }, k) => {
      const node = findNode(root0, owner);
      if (!node) throw new Error(`봇 모델에 ${owner} 노드가 없습니다`);
      // 메시가 노드 자체면 자기 행렬 없음, 노드의 자식이면 그 자식의 행렬(보통 단위 행렬)
      const own = base(mesh.name) === owner ? local.identity() : local.copy(mesh.matrix);
      // (LOD1 메시의 자기 행렬도 LOD0과 같은 단위 행렬입니다. 관절 자리가 같아 노드 행렬만 LOD0에서 가져옵니다.)
      const m = new Matrix4().multiplyMatrices(rootInverse, node.matrixWorld).multiply(own);
      m.toArray(out, k * 16);
    });
    return out;
  };
  const rest = sample();
  const mixer = new AnimationMixer(scene);
  const clip = (name: string, frames: number): Float32Array[] => {
    const found = animations.find((animation) => animation.name === name);
    if (!found) return [rest];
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
  const run = clip("Run", RUN_FRAMES);
  const tumble = clip("Tumble", TUMBLE_FRAMES);
  mixer.stopAllAction();
  const { turn, flail } = splitTumble(tumble, rest, parts.findIndex((part) => part.node === "Pelvis"));
  return { parts, rest, run, tumble, turn, flail, body, glow };
}

/** Tumble의 장마다 Pelvis의 움직임(turn)과 그것을 뺀 부품 행렬(flail)로 나눔. Pelvis 부품이 없으면 몸통은 그대로 */
function splitTumble(tumble: Float32Array[], rest: Float32Array, pelvis: number): { turn: Float32Array[]; flail: Float32Array[] } {
  const identity = new Matrix4();
  if (pelvis < 0) return { turn: tumble.map(() => Float32Array.from(identity.elements)), flail: tumble };
  const restInverse = new Matrix4().fromArray(rest, pelvis * 16).invert();
  const move = new Matrix4();
  const back = new Matrix4();
  const part = new Matrix4();
  const turn: Float32Array[] = [];
  const flail: Float32Array[] = [];
  for (const frame of tumble) {
    move.fromArray(frame, pelvis * 16).multiply(restInverse);
    turn.push(Float32Array.from(move.elements));
    back.copy(move).invert();
    const out = new Float32Array(frame.length);
    for (let k = 0; k < frame.length; k += 16) part.fromArray(frame, k).premultiply(back).toArray(out, k);
    flail.push(out);
  }
  return { turn, flail };
}
