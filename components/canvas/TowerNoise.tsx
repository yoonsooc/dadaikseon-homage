import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, InstancedBufferAttribute, type InstancedMesh, type MeshBasicMaterial, type Texture } from "three";
import { NOISE } from "@/config/noise";
import { crackRadius, shatterAt } from "@/lib/escape";
import { bubbleOrder, flickerColor, spreadCount } from "@/lib/noise";
import type { Vec3 } from "@/lib/quat";
import { useGridStore } from "@/lib/store";
import { TOWER_TIERS, TOWER_TVS } from "@/lib/tvs";
import { BreakFlash } from "./BreakFlash";
import { createBrokenTextures } from "./brokenGlass";
import { breakSignals, escapeSignals } from "./escapeSignals";
import { noiseSignals, setInstances } from "./noiseSignals";
import { playerBody } from "./playerBody";
import { SCREEN_GEOMETRY, SCREEN_POINTS, TV_MATRICES } from "./towerParts";
import { countUpTo, errorLocal } from "@/lib/screenBots";
import { TOWER_ERRORS, TOWER_VARIANT, variantGroups } from "./errorPlan";
import { errorTextures } from "./errorScreens";

// 미래 탑 화면 위에 얹는 노이즈의 겹 그림(드로 콜 둘, 내장 재질). 탑의 화면 묶음(TvTower)은 그대로 두고 그 앞에 같은 모양의 화면 면을 더 그려
// 되감기는 이 겹을 지우기만 하면 됩니다.
// - ② 필터 버블(같은 그림): 캐릭터가 마지막으로 다가간(C 대상이 된) 또는 줌인한 탑 TV의 그림이 둘레 TV로 번집니다. 가까운 차례(bubbleOrder)의
//   앞쪽 spread(m) 안이 같은 그림입니다. 아직 다가간 TV가 없으면 ②가 시작될 때 캐릭터에게 가장 가까운 탑 TV입니다.
// - ② 먼 화면의 깜빡임 / 7c 꺼짐: 먼 차례부터 자극적인 원색 판을 얹고 화면마다 박자를 어긋나게 1초에 2.2번 이하로 바꿉니다(lib/noise의 flickerColor).
//   7c(질문)에는 같은 묶음이 901장을 모두 덮어 검은 화면(꺼짐)이 됩니다. 동작 줄이기에서는 색이 바뀌지 않습니다.
// - 깨기(드로 콜 하나 더): X로 깬 화면에서 금이 이웃 화면으로 번지고(lib/escape의 crackRadius, 버블의 근원이면 더 멀리), 탈출의
//   "신호 끊기"에서는 위에서부터 모든 화면이 깨집니다(shatterAt).
// - 오류 화면(드로 콜 넷 이하): 7b가 시작하면 화면이 하나씩 우리 오류 그림으로 바뀝니다(lib/screenBots, 차례는 errorPlan). 그림마다
//   InstancedMesh 하나에 바뀌는 차례로 행렬을 넣어 두고 앞에서부터 count만 그립니다. 바탕 그림(gradient) 위, 버블·깜빡임·금 아래에 놓여
//   그 효과들이 오류 화면 위에도 걸립니다. 썸네일은 0.70에 이미 gradient로 바뀌어 있어 YouTube 그림 위에는 얹히지 않습니다. 금 간 화면은 깨진 유리 그림 한 장으로 덮고 C의 대상에서 빠집니다.

const COUNT = TOWER_TVS.length;
const POINTS: Vec3[] = SCREEN_POINTS.map((point) => [point.center.x, point.center.y, point.center.z]);
const PALETTE = NOISE.bubble.colors.map((hex) => new Color(hex));
const OFF = new Color("#030304");
const TOP = TOWER_TIERS.at(-1)?.yMax ?? 1;
/** 금이 간 화면을 다시 구하는 간격(s) */
const CRACK_EVERY = 0.1;

interface TowerNoiseProps {
  /** TV 번호(TOWER_TVS의 인덱스)의 지금 그림(gradient 판, Trend 썸네일). 없으면(꺼짐·깨짐·지지직) null */
  pictureOf: (index: number) => Texture | null;
  /** 그림이 없는 TV가 근원일 때 쓰는 gradient 판 */
  fallback: Texture | null;
}

/** 탑의 금 간 화면의 그림 번호와 색. 무너진 더미(Escape)의 화면이 바뀌는 순간 같은 모습에서 시작하도록 함께 씀 */
export const CRACK_PATTERN = 2;
export const CRACK_COLOR = "#8a8f99";

/** 깨진 유리 그림 하나(나머지는 바로 해제) */
export function pickBrokenTexture(pattern: number) {
  const all = createBrokenTextures();
  all.forEach((texture, k) => k !== pattern && texture.dispose());
  return all[pattern] ?? null;
}

/**
 * 금이 간 화면(깬 화면에서 번진 것과 탈출의 깨짐)을 CRACK_EVERY초마다 다시 구해 겹 묶음에 씁니다. 바뀐 것만 C 대상의 목록(breakSignals.cracked)에 반영합니다.
 */
function paintCracks(mesh: InstancedMesh | null, memo: { at: number; flags: Uint8Array; count: number }, escaping: boolean): void {
  if (!mesh) return;
  const now = performance.now() / 1000;
  const breaks = breakSignals.breaks;
  if (!escaping && breaks.length === 0) {
    if (memo.count > 0 || breakSignals.cracked.size > 0) {
      memo.flags.fill(0);
      memo.count = 0;
      breakSignals.cracked.clear();
    }
    setInstances(mesh, 0);
    return;
  }
  if (now - memo.at < CRACK_EVERY) return;
  memo.at = now;
  const e = escapeSignals.elapsed;
  const radii = breaks.map((b) => crackRadius(now - b.at, b.source));
  let count = 0;
  let changed = false;
  for (let i = 0; i < COUNT; i++) {
    const p = POINTS[i];
    let hit = escaping && e >= shatterAt(p[1], TOP);
    for (let k = 0; !hit && k < breaks.length; k++) {
      const q = POINTS[breaks[k].index];
      hit = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= radii[k];
    }
    const flag = hit ? 1 : 0;
    if (flag !== memo.flags[i]) {
      memo.flags[i] = flag;
      changed = true;
      if (hit) breakSignals.cracked.add(TOWER_TVS[i].id);
      else breakSignals.cracked.delete(TOWER_TVS[i].id);
    }
    if (hit) count++;
  }
  if (changed) {
    let slot = 0;
    for (let i = 0; i < COUNT; i++) if (memo.flags[i]) mesh.setMatrixAt(slot++, TV_MATRICES[i]);
    mesh.instanceMatrix.needsUpdate = true;
  }
  memo.count = count;
  setInstances(mesh, count);
}

const ERROR_GROUPS = variantGroups(TOWER_ERRORS, TOWER_VARIANT);

/** 탑 TV index가 지금(진행률) 오류 화면인지 */
export function towerErrorShown(index: number, progress: number): boolean {
  const l = errorLocal(progress);
  return l >= 0 && TOWER_ERRORS.at[index] <= l;
}

/** 탑의 오류 화면 겹(그림마다 InstancedMesh 하나) */
function ErrorLayer() {
  const textures = useMemo(() => errorTextures(), []);
  const meshes = useRef<Array<InstancedMesh | null>>([]);
  const shown = useRef<number[]>([]);
  useLayoutEffect(() => {
    ERROR_GROUPS.forEach((group, v) => {
      const mesh = meshes.current[v];
      if (!mesh) return;
      group.screens.forEach((tv, slot) => mesh.setMatrixAt(slot, TV_MATRICES[tv]));
      mesh.instanceMatrix.needsUpdate = true;
      setInstances(mesh, 0);
    });
  }, []);
  useFrame(() => {
    const store = useGridStore.getState();
    const booting = store.boot.marks.frame === undefined;
    // 7c에는 깜빡임 묶음이 모두 검게 덮으므로 그리지 않음
    const l = noiseSignals.state.quiet ? -1 : errorLocal(store.era.progress);
    ERROR_GROUPS.forEach((group, v) => {
      const count = booting ? 1 : l < 0 ? 0 : countUpTo(group.at, l);
      if (shown.current[v] === count) return;
      shown.current[v] = count;
      setInstances(meshes.current[v], count);
    });
  });
  return (
    <>
      {ERROR_GROUPS.map((group, v) => (
        <instancedMesh
          key={v}
          ref={(mesh) => {
            meshes.current[v] = mesh;
          }}
          args={[SCREEN_GEOMETRY, undefined, Math.max(1, group.screens.length)]}
          frustumCulled={false}
          raycast={() => null}
          dispose={null}
        >
          <meshBasicMaterial map={textures[v] ?? null} toneMapped={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-6} />
        </instancedMesh>
      ))}
    </>
  );
}

export function TowerNoise({ pictureOf, fallback }: TowerNoiseProps) {
  const same = useRef<InstancedMesh>(null);
  const flicker = useRef<InstancedMesh>(null);
  const sameMaterial = useRef<MeshBasicMaterial>(null);
  const cracks = useRef<InstancedMesh>(null);
  const crackTexture = useMemo(() => pickBrokenTexture(CRACK_PATTERN), []);
  useEffect(() => () => void crackTexture?.dispose(), [crackTexture]);
  const crackMemo = useRef({ at: -1, flags: new Uint8Array(COUNT), count: 0 });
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
    paintCracks(cracks.current, crackMemo.current, store.escape !== "idle");
    if (!state.active) {
      setInstances(sameMesh, 0);
      setInstances(flickerMesh, 0);
      own.sameCount = -1;
      own.flickerCount = -1;
      if (own.source !== -1) {
        own.source = -1;
        noiseSignals.picture = null;
        noiseSignals.source = null;
        noiseSignals.sourceIndex = -1;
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
      noiseSignals.sourceIndex = source;
    }
    if (own.source >= 0) {
      // 근원이 오류 화면이면 버블도 그 오류 그림으로 번짐(우리 그림)
      const picture = towerErrorShown(own.source, store.era.progress) ? (errorTextures()[TOWER_VARIANT[own.source]] ?? fallback) : (pictureOf(own.source) ?? fallback);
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
      <ErrorLayer />
      <BreakFlash />
      <instancedMesh ref={cracks} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null} renderOrder={1}>
        <meshBasicMaterial map={crackTexture} color={CRACK_COLOR} toneMapped={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-16} />
      </instancedMesh>
      <instancedMesh ref={same} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial ref={sameMaterial} map={fallback} toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-8} />
      </instancedMesh>
      <instancedMesh ref={flicker} args={[SCREEN_GEOMETRY, undefined, COUNT]} frustumCulled={false} raycast={() => null} dispose={null}>
        <meshBasicMaterial toneMapped={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-8} />
      </instancedMesh>
    </>
  );
}
