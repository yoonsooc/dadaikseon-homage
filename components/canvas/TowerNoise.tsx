import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, InstancedBufferAttribute, type InstancedMesh, type MeshBasicMaterial, type Texture } from "three";
import { NOISE } from "@/config/noise";
import { bubbleOrder, flickerColor, spreadCount } from "@/lib/noise";
import type { Vec3 } from "@/lib/quat";
import { useGridStore } from "@/lib/store";
import { TOWER_TVS } from "@/lib/tvs";
import { noiseSignals, setInstances } from "./noiseSignals";
import { playerBody } from "./playerBody";
import { SCREEN_GEOMETRY, SCREEN_POINTS, TV_MATRICES } from "./towerParts";

// 미래 탑 화면 위에 얹는 노이즈의 겹 그림(드로 콜 둘, 내장 재질). 탑의 화면 묶음(TvTower)은 그대로 두고 그 앞에 같은 모양의 화면 면을 더 그려
// 되감기는 이 겹을 지우기만 하면 됩니다.
// - ② 필터 버블(같은 그림): 캐릭터가 마지막으로 다가간(C 대상이 된) 또는 줌인한 탑 TV의 그림이 둘레 TV로 번집니다. 가까운 차례(bubbleOrder)의
//   앞쪽 spread(m) 안이 같은 그림입니다. 아직 다가간 TV가 없으면 ②가 시작될 때 캐릭터에게 가장 가까운 탑 TV입니다.
// - ② 먼 화면의 깜빡임 / 7c 꺼짐: 먼 차례부터 자극적인 원색 판을 얹고 화면마다 박자를 어긋나게 1초에 2.2번 이하로 바꿉니다(lib/noise의 flickerColor).
//   7c(질문)에는 같은 묶음이 901장을 모두 덮어 검은 화면(꺼짐)이 됩니다. 동작 줄이기에서는 색이 바뀌지 않습니다.

const COUNT = TOWER_TVS.length;
const POINTS: Vec3[] = SCREEN_POINTS.map((point) => [point.center.x, point.center.y, point.center.z]);
const PALETTE = NOISE.bubble.colors.map((hex) => new Color(hex));
const OFF = new Color("#030304");

interface TowerNoiseProps {
  /** TV 번호(TOWER_TVS의 인덱스)의 지금 그림(gradient 판, Trend 썸네일). 없으면(꺼짐·깨짐·지지직) null */
  pictureOf: (index: number) => Texture | null;
  /** 그림이 없는 TV가 근원일 때 쓰는 gradient 판 */
  fallback: Texture | null;
}

export function TowerNoise({ pictureOf, fallback }: TowerNoiseProps) {
  const same = useRef<InstancedMesh>(null);
  const flicker = useRef<InstancedMesh>(null);
  const sameMaterial = useRef<MeshBasicMaterial>(null);
  const memo = useRef({ source: -1, order: [] as number[], sorted: [] as number[], sameCount: -1, flickerCount: -1, quiet: false, steps: new Int16Array(COUNT).fill(-1) });

  // 처음부터 인스턴스 색이 있는 셰이더로 만들어지게 둡니다.
  const white = useMemo(() => new Float32Array(COUNT * 3).fill(1), []);
  useLayoutEffect(() => {
    const mesh = flicker.current;
    if (mesh && !mesh.instanceColor) mesh.instanceColor = new InstancedBufferAttribute(white.slice(), 3);
  }, [white]);

  useFrame(() => {
    const sameMesh = same.current;
    const flickerMesh = flicker.current;
    if (!sameMesh || !flickerMesh) return;
    const store = useGridStore.getState();
    // 불러오는 동안은 한 장씩 보이게 두어 셰이더를 불러오기 화면 뒤에서 만듦
    if (store.boot.marks.frame === undefined) {
      setInstances(sameMesh, 1);
      setInstances(flickerMesh, 1);
      return;
    }
    const state = noiseSignals.state;
    const own = memo.current;
    if (!state.active) {
      setInstances(sameMesh, 0);
      setInstances(flickerMesh, 0);
      own.sameCount = -1;
      own.flickerCount = -1;
      if (own.source !== -1) {
        own.source = -1;
        noiseSignals.picture = null;
        noiseSignals.source = null;
      }
      return;
    }

    // 근원: 캐릭터가 마지막으로 다가간(또는 줌인한) 탑 TV. 없으면 ②가 시작될 때 가장 가까운 TV
    const id = store.focusedId?.startsWith("tw-") ? store.focusedId : store.nearbyId?.startsWith("tw-") ? store.nearbyId : null;
    let source = own.source;
    if (id) {
      const index = TOWER_TVS.findIndex((tv) => tv.id === id);
      if (index >= 0) source = index;
    }
    if (source < 0 && state.spread > 0) {
      let best = Infinity;
      POINTS.forEach((p, i) => {
        const d = (p[0] - playerBody.x) ** 2 + (p[1] - playerBody.y - 1) ** 2 + (p[2] - playerBody.z) ** 2;
        if (d < best) {
          best = d;
          source = i;
        }
      });
    }
    if (source !== own.source && source >= 0) {
      own.source = source;
      const { order, distance } = bubbleOrder(POINTS[source], POINTS);
      own.order = order;
      own.sorted = order.map((i) => distance[i]);
      // 같은 그림: 가까운 차례대로, 깜빡임: 먼 차례대로 자리를 씀
      order.forEach((tv, slot) => {
        sameMesh.setMatrixAt(slot, TV_MATRICES[tv]);
        flickerMesh.setMatrixAt(slot, TV_MATRICES[order[COUNT - 1 - slot]]);
      });
      sameMesh.instanceMatrix.needsUpdate = true;
      flickerMesh.instanceMatrix.needsUpdate = true;
      own.sameCount = -1;
      own.flickerCount = -1;
      own.steps.fill(-1);
      noiseSignals.source = POINTS[source];
    }
    if (own.source >= 0) {
      const picture = pictureOf(own.source) ?? fallback;
      noiseSignals.picture = picture;
      const material = sameMaterial.current;
      if (material && picture && material.map !== picture) {
        material.map = picture;
        material.needsUpdate = true;
      }
    }

    const quiet = state.quiet;
    const sameCount = quiet || own.source < 0 ? 0 : spreadCount(own.sorted, state.spread);
    const flickerCount = quiet ? COUNT : own.source < 0 ? 0 : Math.round(state.flicker * (COUNT - sameCount));
    setInstances(sameMesh, sameCount);
    setInstances(flickerMesh, flickerCount);
    const colors = flickerMesh.instanceColor;
    if (!colors) return;
    let changed = quiet !== own.quiet || flickerCount !== own.flickerCount;
    if (quiet) {
      if (changed) for (let slot = 0; slot < COUNT; slot++) flickerMesh.setColorAt(slot, OFF);
      own.steps.fill(-1);
    } else {
      const time = noiseSignals.time;
      for (let slot = 0; slot < flickerCount; slot++) {
        const tv = own.order[COUNT - 1 - slot];
        const c = flickerColor(tv, time, PALETTE.length);
        if (own.steps[slot] === c) continue;
        own.steps[slot] = c;
        flickerMesh.setColorAt(slot, PALETTE[c]);
        changed = true;
      }
    }
    if (changed) colors.needsUpdate = true;
    own.quiet = quiet;
    own.sameCount = sameCount;
    own.flickerCount = flickerCount;
  });

  return (
    <>
      <instancedMesh ref={same} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial ref={sameMaterial} map={fallback} toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-8} />
      </instancedMesh>
      <instancedMesh ref={flicker} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-8} />
      </instancedMesh>
    </>
  );
}
