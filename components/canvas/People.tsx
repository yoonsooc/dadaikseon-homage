"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Color, InstancedBufferAttribute, type InstancedMesh } from "three";
import { BUMP, PEOPLE } from "@/config/escape";
import { sidestep } from "@/lib/bump";
import { peoplePlans, personPose, type RubblePlan } from "@/lib/escape";
import { personLook } from "@/lib/people";
import { hash01 } from "@/lib/quat";
import { useGridStore } from "@/lib/store";
import { TOWER_TIERS } from "@/lib/tvs";
import { escapeSignals, moverSignals } from "./escapeSignals";
import { playerBody } from "./playerBody";
import { NOISE_LEVEL, setInstances } from "./noiseSignals";
import { accumulatePose, buildPeopleModel, TINT_SLOT, type FigureModel } from "./peopleModel";
import { FACE_MATERIAL, faceGeometry } from "./faceParts";
import { FACE } from "@/config/face";

// 탈출 결말의 "갇혀 있던 사람들": Fable의 군중 모형(peopleModel)을 부품마다 InstancedMesh 하나로 그립니다(스키닝·사람별 Object3D 없음).
// 자리·클립·클립 시각은 E만의 함수(lib/escape의 peoplePlans·personPose, 더미를 피하는 길은 lib/people)이고, 여기서는 그 값으로 부품 행렬을 씁니다.
// 머리 장식은 그 변형의 사람만 슬롯을 갖습니다(장식마다 인스턴스 수가 다름). 색은 처음에 한 번(슬롯마다 인스턴스 색), 행렬은 매 프레임.

const COUNT = PEOPLE.count[NOISE_LEVEL];
/** 사람마다 그리는 자리의 옆걸음(x, z). 계획과 따로 부드럽게 따라가는 그리기만의 값 */
const OFFSETS = new Float32Array(COUNT * 2);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const LOOKS = Array.from({ length: COUNT }, (_, j) => personLook(j, PEOPLE.look.variants, PEOPLE.look.palette, hash01));

/** 사람 행렬(이동 · Y 회전 · 배율) × 부품 행렬(열 우선)을 out의 at 자리에 씀 */
function writePart(out: Float32Array, at: number, x: number, y: number, z: number, heading: number, s: number, p: Float32Array, po: number) {
  const c = Math.cos(heading) * s;
  const n = Math.sin(heading) * s;
  for (let j = 0; j < 4; j++) {
    const a = p[po + j * 4];
    const b = p[po + j * 4 + 1];
    const e = p[po + j * 4 + 2];
    const d = p[po + j * 4 + 3];
    out[at + j * 4] = c * a + n * e + x * d;
    out[at + j * 4 + 1] = s * b + y * d;
    out[at + j * 4 + 2] = -n * a + c * e + z * d;
    out[at + j * 4 + 3] = d;
  }
}

export function People({ rubble }: { rubble: readonly RubblePlan[] }) {
  const gl = useThree((state) => state.gl);
  const [model, setModel] = useState<FigureModel | null>(null);
  const meshes = useRef<Array<InstancedMesh | null>>([]);
  /** 얼굴(선 눈·입): 머리 부품과 같은 인스턴스 행렬을 그대로 씀(사람 번호 = 인스턴스 자리) */
  const face = useRef<InstancedMesh | null>(null);
  const headPart = useMemo(() => model?.parts.findIndex((part) => part.node === "Head") ?? -1, [model]);
  /** 더미를 피하는 길까지 한 번만(데스크톱 40명 약 15ms) */
  const plans = useMemo(() => peoplePlans(COUNT, rubble, TOWER_TIERS), [rubble]);
  /** 부품마다 그 부품을 가진 사람의 번호(몸 부품은 모두, 머리 장식은 그 변형만) */
  const owners = useMemo(
    () => model?.parts.map((part) => (part.gear ? LOOKS.flatMap((look, j) => (look.gear.includes(part.node) ? [j] : [])) : LOOKS.map((_, j) => j))) ?? [],
    [model],
  );
  /** 부품마다 사람 번호 → 그 부품의 인스턴스 자리 */
  const ranks = useMemo(() => owners.map((who) => new Map(who.map((j, at) => [j, at]))), [owners]);
  const pose = useMemo(() => (model ? new Float32Array(model.parts.length * 16) : null), [model]);

  useEffect(() => {
    let alive = true;
    buildPeopleModel(gl, NOISE_LEVEL === "phone" ? 1 : 0)
      .then((built) => alive && setModel(built))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gl]);

  useFrame((_, delta) => {
    if (moverSignals.people.length !== COUNT * 4) moverSignals.people = new Float32Array(COUNT * 4);
    if (!model || !pose) return;
    const list = meshes.current;
    const store = useGridStore.getState();
    if (store.escape === "idle") {
      OFFSETS.fill(0);
      moverSignals.people.fill(0);
      // 불러오는 동안(첫 프레임 전)에는 셰이더를 미리 만들게 하나씩 둠(행렬이 0이라 보이지 않음)
      list.forEach((mesh) => setInstances(mesh, store.boot.marks.frame === undefined ? 1 : 0));
      setInstances(face.current, store.boot.marks.frame === undefined ? 1 : 0);
      return;
    }
    const e = escapeSignals.elapsed;
    const follow = reducedMotion() ? 1 : 1 - Math.exp(-BUMP.sidestep.rate * Math.min(delta, 0.1));
    const near = BUMP.near + BUMP.sidestep.ahead;
    // 사람마다 자세를 한 번 구해 그 사람의 부품 슬롯에 씀
    plans.forEach((plan, j) => {
      const p = personPose(plan, e);
      // 옆걸음: 걷는 길이 캐릭터 곁을 지나면 그리는 자리만 옆으로(계획·클립 시각은 그대로)
      const close = p.walking && Math.abs(p.x - playerBody.x) < near && Math.abs(p.z - playerBody.z) < near;
      const aim = close ? sidestep(p, playerBody, { x: Math.sin(p.heading), z: Math.cos(p.heading) }) : { dx: 0, dz: 0 };
      OFFSETS[j * 2] += (aim.dx - OFFSETS[j * 2]) * follow;
      OFFSETS[j * 2 + 1] += (aim.dz - OFFSETS[j * 2 + 1]) * follow;
      p.x += OFFSETS[j * 2];
      p.z += OFFSETS[j * 2 + 1];
      moverSignals.people.set([p.x, p.y, p.z, p.visible ? plan.scale : 0], j * 4);
      if (p.visible) {
        accumulatePose(pose, model, p.clip, p.time, p.mix, false);
        if (p.mix < 1) accumulatePose(pose, model, p.prev, p.prevTime, 1 - p.mix, true);
      }
      model.parts.forEach((_, k) => {
        const mesh = list[k];
        const at = ranks[k].get(j);
        if (!mesh || at === undefined) return;
        const out = mesh.instanceMatrix.array as Float32Array;
        if (p.visible) writePart(out, at * 16, p.x, p.y, p.z, p.heading, plan.scale, pose, k * 16);
        else out.fill(0, at * 16, at * 16 + 16);
      });
    });
    const head = list[headPart];
    if (face.current && head) {
      (face.current.instanceMatrix.array as Float32Array).set(head.instanceMatrix.array as Float32Array);
      setInstances(face.current, owners[headPart]?.length ?? 0);
      face.current.instanceMatrix.needsUpdate = true;
    }
    list.forEach((mesh, k) => {
      if (!mesh) return;
      setInstances(mesh, owners[k]?.length ?? 0);
      mesh.instanceMatrix.needsUpdate = true;
    });
  });

  if (!model) return null;
  return (
    <group>
      {model.parts.map((part, k) => {
        const who = owners[k] ?? [];
        if (who.length === 0) return null;
        return (
          <instancedMesh
            key={k}
            name={`people-${part.node}`}
            ref={(mesh) => {
              meshes.current[k] = mesh;
              if (mesh && !mesh.instanceColor) {
                const slot = TINT_SLOT[part.node] ?? "top";
                const color = new Color();
                mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(who.length * 3).fill(1), 3);
                who.forEach((j, at) => mesh.setColorAt(at, color.set(LOOKS[j].colors[slot] ?? "#ffffff")));
                mesh.instanceColor.needsUpdate = true;
                mesh.instanceMatrix.array.fill(0);
              }
            }}
            args={[part.geometry, part.material, who.length]}
            frustumCulled={false}
            raycast={() => null}
            dispose={null}
          />
        );
      })}
      {headPart >= 0 && (
        <instancedMesh
          ref={(mesh) => {
            face.current = mesh;
            if (mesh) mesh.instanceMatrix.array.fill(0);
          }}
          name="people-Face"
          args={[faceGeometry(FACE.crowd), FACE_MATERIAL, COUNT]}
          frustumCulled={false}
          raycast={() => null}
          dispose={null}
        />
      )}
    </group>
  );
}
