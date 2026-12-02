// 얼굴(눈·입) 자리를 정하려고 세 모델의 머리 앞면을 머리 기준 좌표로 잽니다. 결과는 config/world.ts의 FACE에 옮겨 적습니다.
//   node assets-src/face-measure.mjs
// - 사람들(human_crowd): Head 노드 메시의 정점(노드 로컬 = 머리 기준)
// - 캐릭터·GUIDE(hero_skinned·guide_skinned): Head 뼈만 따라가는(가중치 1) 정점을 Head 뼈의 역 바인드 행렬로 뼈 기준 좌표로 옮김
// 높이(y)마다 가운데(x 0)와 눈 자리(x ±0.025)에서 가장 앞(z 최대)인 표면을 적고, 얼굴 높이에 섞인 가중치가 있는지도 셉니다
// (있으면 그 자리에 붙인 눈이 움직일 때 표면과 어긋날 수 있음).
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

const here = dirname(fileURLToPath(import.meta.url));
const MODELS = join(here, "..", "public", "models");
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

/** 4×4 열 우선 행렬 × 점 */
const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

async function headPoints(name) {
  const doc = await io.read(join(MODELS, `${name}.glb`));
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  if (!skin) {
    const head = root.listNodes().find((n) => n.getName() === "Head");
    const pos = head.getMesh().listPrimitives()[0].getAttribute("POSITION");
    const out = [];
    for (let i = 0; i < pos.getCount(); i++) out.push(pos.getElement(i, []));
    return { points: out, mixed: [] };
  }
  const joints = skin.listJoints();
  const head = joints.findIndex((j) => j.getName() === "Head");
  const inverse = skin.getInverseBindMatrices().getElement(head, []);
  const points = [];
  const mixed = [];
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute("POSITION");
      const J = prim.getAttribute("JOINTS_0");
      const W = prim.getAttribute("WEIGHTS_0");
      for (let i = 0; i < P.getCount(); i++) {
        const j = J.getElement(i, []);
        const w = W.getElement(i, []);
        let hw = 0;
        for (let k = 0; k < 4; k++) if (j[k] === head) hw += w[k];
        if (hw <= 0) continue;
        const local = apply(inverse, P.getElement(i, []));
        (hw > 0.999 ? points : mixed).push(local);
      }
    }
  }
  return { points, mixed };
}

function front(points, x, y, r = 0.012) {
  let best = -Infinity;
  for (const [px, py, pz] of points) if (Math.abs(px - x) < r && Math.abs(py - y) < r) best = Math.max(best, pz);
  return best;
}

for (const name of ["human_crowd", "hero_skinned", "guide_skinned"]) {
  const { points, mixed } = await headPoints(name);
  const min = [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k])));
  const max = [0, 1, 2].map((k) => Math.max(...points.map((p) => p[k])));
  console.log(`\n${name}: 머리 기준 범위 x ${min[0].toFixed(3)}~${max[0].toFixed(3)}, y ${min[1].toFixed(3)}~${max[1].toFixed(3)}, z ${min[2].toFixed(3)}~${max[2].toFixed(3)}`);
  if (mixed.length) console.log(`  섞인 가중치 정점 ${mixed.length}개, y ${Math.min(...mixed.map((p) => p[1])).toFixed(3)}~${Math.max(...mixed.map((p) => p[1])).toFixed(3)}`);
  for (let y = min[1]; y <= max[1] + 1e-9; y += (max[1] - min[1]) / 12) {
    console.log(`  y ${y.toFixed(3)}: 앞면 z 가운데 ${front(points, 0, y).toFixed(3)}, 눈 자리(±0.025) ${front(points, 0.025, y).toFixed(3)}`);
  }
}
