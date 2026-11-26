"use client";

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Group,
  type InstancedMesh,
} from "three";
import { HALL_LOOK } from "@/config/hall";
import { COLLAPSE, SHIFT } from "@/config/transition";
import { ballisticPose, crackAmount, restingQuat, rewindPose, sinkOffset } from "@/lib/collapse";
import { useGridStore } from "@/lib/store";
import { eraShift, eraWarmup } from "./eraSignals";
import { noiseTexture } from "./Hall";
import { CHUNKS, SHELL_HANDOVER, chunkReleases, shiftPhysics } from "./shiftPlan";

// 무너지는 홀 벽·천장(미리 쪼갠 조각, lib/collapse)과 먼지. 연출의 A가 첫 금(SHELL_HANDOVER)을 넘으면 매끈한 벽(Hall) 대신 이 조각이 섭니다.
// 조각은 InstancedMesh 하나(상자 하나를 조각마다 늘림, 인스턴스 색으로 천장·천창 유리를 구분), 먼지는 판 하나를 카메라 쪽으로 돌린 InstancedMesh 하나입니다.
// 떨어진 조각의 자세는 물리(CollapsePhysics, Rapier, 지연 로드)가 쓰고, 물리가 아직 없거나 쓸 수 없으면 탄도(lib/collapse)로 셉니다.
// 되감기는 물리 없이 A만의 함수(rewindPose)로 쌓인 자리에서 날아 돌아옵니다.

/** Rapier가 든 물리 묶음은 5c 무렵(SHIFT.preloadAt) 또는 연출이 시작될 때 처음 받습니다. */
const CollapsePhysics = lazy(() => import("./CollapsePhysics"));

const BOX = new BoxGeometry(1, 1, 1);
const PUFF = new PlaneGeometry(1, 1);

/** 가장자리가 흐린 둥근 먼지 그림 */
function puffTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgb(255 255 255 / 1)");
    g.addColorStop(0.5, "rgb(255 255 255 / 0.45)");
    g.addColorStop(1, "rgb(255 255 255 / 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const KIND_COLOR = { wall: new Color("#ffffff"), ceiling: new Color("#f3eee2"), glass: new Color(HALL_LOOK.skylight).multiplyScalar(1.1) };
const DUST_CHUNKS = CHUNKS.flatMap((chunk, i) => (chunk.kind !== "glass" && i % COLLAPSE.dustEvery === 0 ? [i] : []));

const position = new Vector3();
const quaternion = new Quaternion();
const scale = new Vector3();
const matrix = new Matrix4();
const tint = new Color();

export function Collapse() {
  const group = useRef<Group>(null);
  const chunks = useRef<InstancedMesh>(null);
  const dust = useRef<InstancedMesh>(null);
  const wallMap = useMemo(() => noiseTexture(HALL_LOOK.wall, 128, 0.22, 11), []);
  const puffMap = useMemo(() => puffTexture(), []);
  const chunkMaterial = useMemo(() => new MeshStandardMaterial({ map: wallMap, roughness: 0.95, metalness: 0 }), [wallMap]);
  const dustMaterial = useMemo(
    () =>
      new MeshBasicMaterial({ map: puffMap, color: "#d8cfbd", transparent: true, opacity: COLLAPSE.dustOpacity, depthWrite: false, toneMapped: false }),
    [puffMap],
  );
  useEffect(
    () => () => {
      [wallMap, puffMap].forEach((t) => t.dispose());
      [chunkMaterial, dustMaterial].forEach((m) => m.dispose());
    },
    [wallMap, puffMap, chunkMaterial, dustMaterial],
  );
  useEffect(() => {
    const mesh = chunks.current;
    if (!mesh) return;
    // 첫 프레임 전에 인스턴스 색을 만들어 처음부터 그 셰이더로 컴파일되게 합니다.
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(CHUNKS.length * 3).fill(1), 3);
  }, []);

  // 물리 묶음: 5c 무렵부터 붙여 둡니다(WASM 준비를 연출 전에 끝냄). 동작 줄이기 설정에서는 연출이 없어 받지 않습니다.
  const [physics, setPhysics] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const check = (state: ReturnType<typeof useGridStore.getState>) => {
      if (state.era.progress >= SHIFT.preloadAt || state.shift === "forward") setPhysics(true);
    };
    check(useGridStore.getState());
    return useGridStore.subscribe(check);
  }, []);

  useFrame(({ camera }) => {
    const { phase } = eraShift.state;
    const a = eraShift.amount;
    const running = (phase === "forward" || phase === "reverse") && a >= SHELL_HANDOVER;
    const root = group.current;
    if (root) root.visible = !eraWarmup.done || running;
    const mesh = chunks.current;
    if (!running || !mesh) return;
    const forward = phase === "forward";
    const releases = chunkReleases(eraShift.run, eraShift.azimuth);
    const live = shiftPhysics.ready && shiftPhysics.run === eraShift.run;
    let count = 0;
    CHUNKS.forEach((chunk, i) => {
      const release = releases[i];
      let crack = 0;
      let shrink = 1;
      if (!forward) {
        const back = rewindPose(chunk, release, a);
        if (!back.visible) return;
        position.set(...back.center);
        quaternion.set(...back.quat);
      } else if (a < release) {
        // 금: 떨어지기 전 조금씩 벌어지고(바깥·아래로 몇 cm, 조금 기울어짐) 어두워짐
        crack = crackAmount(release, a);
        const out = 0.05 * crack;
        position.set(chunk.center[0] + Math.sin(chunk.yaw) * out, chunk.center[1] - 0.03 * crack, chunk.center[2] + Math.cos(chunk.yaw) * out);
        const q = restingQuat(chunk);
        quaternion.set(...q);
      } else {
        if (live && shiftPhysics.chunkLive[i]) {
          const p = shiftPhysics.chunk;
          position.set(p[i * 7], p[i * 7 + 1], p[i * 7 + 2]);
          quaternion.set(p[i * 7 + 3], p[i * 7 + 4], p[i * 7 + 5], p[i * 7 + 6]);
        } else {
          const fall = ballisticPose(chunk, (a - release) * SHIFT.forwardSeconds);
          position.set(...fall.center);
          quaternion.set(...fall.quat);
        }
        const sink = sinkOffset(chunk.size, a);
        position.y += sink.drop;
        shrink = sink.scale;
        if (shrink <= 0.001) return;
      }
      // 카메라 바로 앞(조각의 반 크기 + 1.2m 안)에 온 조각은 그리지 않습니다. 연출 카메라가 떨어지는 조각 사이를 지날 때 화면 전체가
      // 조각 한 장으로 가려지지 않게 하는 영화의 관례입니다(되감기도 같음).
      if (position.distanceTo(camera.position) < Math.max(...chunk.size) * 0.5 + 1.2) return;
      scale.set(chunk.size[0] * shrink, chunk.size[1] * shrink, chunk.size[2] * shrink);
      mesh.setMatrixAt(count, matrix.compose(position, quaternion, scale));
      tint.copy(KIND_COLOR[chunk.kind]).multiplyScalar(1 - 0.35 * crack);
      mesh.setColorAt(count, tint);
      count++;
    });
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    // 먼지: 떨어지는 조각에서 피어올라 커졌다 작아짐(앞으로 갈 때만). 판은 늘 카메라를 봄
    const puffs = dust.current;
    if (!puffs) return;
    let n = 0;
    if (forward) {
      for (const i of DUST_CHUNKS) {
        const age = a - releases[i];
        if (age <= 0 || age >= COLLAPSE.dustLife) continue;
        const chunk = CHUNKS[i];
        const k = age / COLLAPSE.dustLife;
        const out = chunk.kind === "wall" ? 2.5 * k : 1.2 * k;
        position.set(chunk.center[0] + Math.sin(chunk.yaw) * out, chunk.center[1] - 3 * k, chunk.center[2] + Math.cos(chunk.yaw) * out);
        const size = COLLAPSE.dustSize * (0.4 + 0.8 * k) * Math.sin(Math.PI * Math.min(1, k * 1.15));
        scale.set(size, size, 1);
        puffs.setMatrixAt(n++, matrix.compose(position, camera.quaternion, scale));
      }
    }
    puffs.count = n;
    puffs.visible = n > 0 || !eraWarmup.done;
    puffs.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <group ref={group} visible={false}>
        <instancedMesh ref={chunks} args={[BOX, chunkMaterial, CHUNKS.length]} frustumCulled={false} />
        <instancedMesh ref={dust} args={[PUFF, dustMaterial, DUST_CHUNKS.length]} frustumCulled={false} renderOrder={2} />
      </group>
      {physics && (
        <Suspense fallback={null}>
          <CollapsePhysics />
        </Suspense>
      )}
    </>
  );
}
