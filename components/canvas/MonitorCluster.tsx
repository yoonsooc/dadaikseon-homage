import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { AdditiveBlending, CanvasTexture, Color, Group, InstancedMesh, Matrix4, Quaternion, SRGBColorSpace, Vector3, type Texture } from "three";
import { CHASSIS_SIZE, FIELD_CLUSTERS, FIELD_STAND, INITIAL_MONITORS, type MonitorConfig } from "@/config/monitors";
import type { SkyPalette } from "@/config/sky";
import { fieldScreensDark } from "@/lib/escape";
import { poolPixels } from "@/lib/light";
import { NO_RAYCAST } from "./screenLight";
import { noiseSignals } from "./noiseSignals";
import { useGridStore } from "@/lib/store";
import { FIELD_TVS, findTv, type TvUnit } from "@/lib/tvs";
import { CrtMonitor } from "./CrtMonitor";
import { findBlockers, focusPose, focusView } from "./focus";
import type { GradientAtlas } from "./gradientAtlas";

interface MonitorClusterProps {
  atlas: GradientAtlas;
  /** gradient 텍스처 화면에 얹는 주사선·비네트 그림 */
  overlay: Texture | null;
  /** 유리 반사의 최대 세기(look.glass). 덮개가 없으면 0 */
  glass: number;
  onActivate: (tv: TvUnit) => void;
  /** 시각에 따른 바닥 빛 세기(palette.floorPool, 타워의 웅덩이와 같은 값) */
  palette: SkyPalette;
}

/** 바닥 웅덩이 원판을 바닥에서 띄우는 거리(m). 타워의 웅덩이(1.5cm)보다 조금 높아 겹쳐도 깜빡이지 않습니다. */
const POOL_LIFT = 0.02;
/** 묶음 웅덩이의 가운데 반지름(m): 이 안은 가장 밝습니다. */
const POOL_INNER = 0.9;
/** 웅덩이의 최소 세기. 낮에도(palette.floorPool 약 0.1) 묶음 자리가 바닥에 보이게 합니다. */
const POOL_FLOOR = 0.3;

/** 묶음마다: 가운데(TV 자리의 평균, 바닥)와 웅덩이 색(가운데 TV의 강조색). YouTube 그림의 색은 쓰지 않습니다(그림에 효과를 걸지 않음). */
const CLUSTER_POOLS = FIELD_CLUSTERS.map((cluster) => {
  const members = INITIAL_MONITORS.filter((monitor) => monitor.cluster === cluster.id);
  const x = members.reduce((sum, monitor) => sum + monitor.position[0], 0) / members.length;
  const z = members.reduce((sum, monitor) => sum + monitor.position[2], 0) / members.length;
  const accent = members.find((monitor) => monitor.screen === "youtube")?.accentColor ?? members[0].accentColor;
  return { id: cluster.id, x, z, reach: cluster.pool.reach, peak: cluster.pool.peak, color: accent };
});

/** 흰 웅덩이 그림 한 장(묶음마다 재질 색으로 물들임). 가장 큰 묶음의 반지름에 맞춰 그리고, 원판 크기로 늘립니다. */
function createPoolTexture(reach: number, peak: number): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const pixels = poolPixels({ inner: POOL_INNER, reach, peak }, [[1, 1, 1]], size);
  canvas.getContext("2d")?.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** 묶음 바닥의 빛 웅덩이(타워의 FloorPool과 같은 방식: 더하기 섞기의 원판 하나, 묶음마다 드로 콜 하나) */
function ClusterPools({ strength }: { strength: number }) {
  const shape = CLUSTER_POOLS[0];
  const texture = useMemo(() => createPoolTexture(shape.reach, shape.peak), [shape.reach, shape.peak]);
  useEffect(() => () => texture.dispose(), [texture]);
  const colors = useMemo(() => CLUSTER_POOLS.map((pool) => new Color(pool.color)), []);
  const opacity = POOL_FLOOR + (1 - POOL_FLOOR) * strength;
  // 7c 질문·탈출 중에 필드 화면이 꺼지면(lib/escape의 fieldScreensDark) 화면 빛인 웅덩이도 끕니다. 탈출이 끝나면 다시 켬
  const group = useRef<Group>(null);
  useFrame(() => {
    if (group.current) group.current.visible = !fieldScreensDark(noiseSignals.state.quiet, useGridStore.getState().escape);
  });
  return (
    <group ref={group}>
      {CLUSTER_POOLS.map((pool, index) => (
        <mesh key={pool.id} rotation-x={-Math.PI / 2} position={[pool.x, POOL_LIFT, pool.z]} raycast={NO_RAYCAST}>
          <circleGeometry args={[POOL_INNER + pool.reach, 48]} />
          <meshBasicMaterial
            map={texture}
            color={colors[index]}
            transparent
            opacity={opacity}
            blending={AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
            fog={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** TV마다 낮은 받침(config/monitors의 FIELD_STAND). 같은 모양이라 InstancedMesh 하나(드로 콜 하나)입니다. */
function Stands() {
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const target = mesh.current;
    if (!target) return;
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const up = new Vector3(0, 1, 0);
    INITIAL_MONITORS.forEach((monitor, index) => {
      rotation.setFromAxisAngle(up, monitor.rotation[1]);
      matrix.compose(
        new Vector3(monitor.position[0], FIELD_STAND.height / 2, monitor.position[2]),
        rotation,
        new Vector3(CHASSIS_SIZE[0] * monitor.scale + FIELD_STAND.margin * 2, FIELD_STAND.height, CHASSIS_SIZE[2] * monitor.scale + FIELD_STAND.margin * 2),
      );
      target.setMatrixAt(index, matrix);
    });
    target.instanceMatrix.needsUpdate = true;
    target.computeBoundingSphere();
  }, []);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, INITIAL_MONITORS.length]} raycast={NO_RAYCAST}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#1b1c21" roughness={0.82} metalness={0.15} />
    </instancedMesh>
  );
}

/** config/monitors.ts의 필드 배치(묶음 셋)를 그대로 장면에 올립니다. */
export function MonitorCluster({ atlas, overlay, glass, onActivate, palette }: MonitorClusterProps) {
  const size = useThree((state) => state.size);
  const focusedId = useGridStore((state) => state.focusedId);

  // 초점 TV(필드든 타워든)의 정면 시야를 막는 필드 TV는 초점이 유지되는 동안 비켜 둡니다.
  const blockers = useMemo(() => {
    const focused = findTv(focusedId);
    return focused ? findBlockers(focused, focusPose(focused, focusView(size))) : [];
  }, [focusedId, size]);

  return (
    <group>
      {/* 묶음 바닥의 빛 웅덩이와 TV의 낮은 받침 */}
      <ClusterPools strength={palette.floorPool} />
      <Stands />
      {FIELD_TVS.map((tv) => (
        <CrtMonitor
          key={tv.id}
          tv={tv as TvUnit & { monitor: MonitorConfig }}
          ducked={blockers.includes(tv.id)}
          atlas={atlas}
          overlay={overlay}
          glass={glass}
          onActivate={onActivate}
        />
      ))}
    </group>
  );
}
