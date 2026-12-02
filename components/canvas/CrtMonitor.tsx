import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { MathUtils, Vector3, type Fog, type Group, type Mesh, type MeshBasicMaterial, type Texture } from "three";
import { CRT_DIMENSIONS as CRT, type MonitorConfig } from "@/config/monitors";
import { TOWER } from "@/config/tower";
import { fieldScreensDark } from "@/lib/escape";
import { fogFade, glassStrength } from "@/lib/light";
import { useGridStore } from "@/lib/store";
import type { TvUnit } from "@/lib/tvs";
import {
  BODY_FRONT_Z,
  CHASSIS,
  DARK_GLASS,
  FRAME_EXTRUDE,
  FRAME_SHAPE,
  FRONT_Z,
  OUTER_HEIGHT,
  OUTER_WIDTH,
  TRIM_SHAPE,
  createScreenGeometry,
} from "./crtGeometry";
import { CrtOverlayMaterial } from "./crtOverlay";
import type { GradientAtlas } from "./gradientAtlas";
import { noiseSignals } from "./noiseSignals";
import { TvScreen, type ScreenLook, type ScreenOsd } from "./TvScreen";
import { STATIC_TILE } from "@/lib/look";
import { substituteTile } from "@/lib/youtubePolicy";
import { madeForKidsOf, useFieldThumbnailsShown } from "./youtubeGate";

const CHIN_Y = -OUTER_HEIGHT / 2 + CRT.bezelChin / 2;
const SCREEN_GEOMETRY = createScreenGeometry();
// 유리 반사 세기를 구할 때 쓰는 임시 벡터(프레임 안에서만 씀)
const screenCenter = new Vector3();
const screenNormal = new Vector3();
const toEye = new Vector3();

interface CrtMonitorProps {
  tv: TvUnit & { monitor: MonitorConfig };
  /** 다른 TV의 초점 시야를 막고 있어 잠시 비켜 있어야 하는지 */
  ducked: boolean;
  atlas: GradientAtlas;
  /** gradient 텍스처 화면에 얹는 주사선·비네트 그림(타워와 같음). null이면 얹지 않습니다. */
  overlay: Texture | null;
  /** 유리 반사의 최대 세기(look.glass, 덮개가 없으면 0). 타워 TV와 같은 곡선으로 덮개의 재질 색에 넣습니다. */
  glass: number;
  onActivate: (tv: TvUnit) => void;
}

/** 필드에 세워 둔 CRT TV 한 대 */
export function CrtMonitor({ tv, ducked, atlas, overlay, glass, onActivate }: CrtMonitorProps) {
  const config = tv.monitor;
  const presence = useRef<Group>(null);
  const trim = useRef<Mesh>(null);
  const trimMaterial = useRef<MeshBasicMaterial>(null);
  const cover = useRef<Mesh>(null);
  /** 7c 질문·탈출 중에 화면을 끄는 어두운 유리(DOM 화면 앞에도 놓여 썸네일을 가림). 탈출이 끝나면 걷힘 */
  const off = useRef<Mesh>(null);

  const focused = useGridStore((state) => state.focusedId === tv.id);
  const hovered = useGridStore((state) => state.hoveredId === tv.id);
  const nearby = useGridStore((state) => state.nearbyId === tv.id);
  const screen = useGridStore((state) => state.screens[tv.id]);
  // 플레이어(iframe)는 방문자가 이 TV를 한 번 고르거나 영상을 지정한 뒤에만 띄웁니다. 그 전에는 포스터라서
  // 첫 화면에서 YouTube 플레이어 여러 개를 동시에 불러오지 않습니다.
  const streaming = useGridStore((state) => tv.id in state.streamSince);
  const setHovered = useGridStore((state) => state.setHovered);

  // 영상 썸네일(포스터)은 DOM이라 항상 붙여 두고, 꺼진 화면과 gradient는 줌인했을 때만 DOM으로 바꿉니다.
  const dom = screen !== undefined && (focused || screen.kind === "youtube");
  const osd = useMemo<ScreenOsd>(() => ({ codeName: config.codeName, label: config.label }), [config]);
  // 효과가 걸리는 동안(7c 꺼짐 등) YouTube 화면 대신 보여 줄 우리 gradient 판
  // 필드 TV는 탈출 결말이 끝난 뒤 다시 YouTube를 보여 줍니다(lib/youtubePolicy의 fieldMayShowThumbnail).
  const thumbnails = useFieldThumbnailsShown();
  const substitute = useMemo<ScreenLook | undefined>(() => {
    const tile = substituteTile(tv.id, atlas.tileIds.filter((id) => id !== STATIC_TILE));
    return tile ? { tile, flipX: false, flipY: false, tint: null } : undefined;
  }, [tv.id, atlas]);

  useFrame(({ camera, scene }, delta) => {
    if (off.current) off.current.visible = fieldScreensDark(noiseSignals.state.quiet, useGridStore.getState().escape);
    // 시야를 막는 TV는 제자리에서 줄어들어 사라졌다가, 초점이 풀리면 돌아옵니다.
    // 화면 DOM도 같은 행렬을 따르므로 함께 줄어듭니다.
    const body = presence.current;
    if (body) {
      body.scale.setScalar(MathUtils.damp(body.scale.x, ducked ? 0.001 : 1, 9, delta));
      body.visible = body.scale.x > 0.02;
    }

    // 베젤 가장자리 강조: 줌인한 TV는 은은하게, 커서가 올라갔거나 C로 고를 수 있는 TV는 또렷하게 켭니다.
    if (trim.current && trimMaterial.current) {
      const glow = focused ? 0.4 : hovered || nearby ? 1 : 0;
      trimMaterial.current.opacity = MathUtils.damp(trimMaterial.current.opacity, glow, 10, delta);
      trim.current.visible = trimMaterial.current.opacity > 0.01;
    }

    // 유리 반사: 화면의 법선과 화면에서 카메라로 가는 방향의 각으로 세기를 구해 덮개의 재질 색(회색 k)에 넣습니다.
    // 덮개 그림의 RGB에 구운 하이라이트가 그만큼 더해집니다(components/canvas/crtOverlay.tsx의 glass). 한 대에 메시 하나라
    // 인스턴스 색 대신 재질 색을 쓰고, 드로 콜은 늘지 않습니다. 6대뿐이라 매 프레임 구합니다.
    const mesh = cover.current;
    if (mesh && glass > 0) {
      mesh.getWorldPosition(screenCenter);
      screenNormal.set(0, 0, 1).transformDirection(mesh.matrixWorld);
      toEye.subVectors(camera.position, screenCenter);
      const distance = toEye.length() || 1;
      const fog = scene.fog as Fog | null;
      const k =
        glassStrength(toEye.dot(screenNormal) / distance, glass, TOWER.light.glassFace, TOWER.light.glassPower) *
        fogFade(distance, fog?.near ?? 0, fog?.far ?? 0);
      (mesh.material as MeshBasicMaterial).color.setScalar(k);
    }
  });

  return (
    <group
      position={tv.position}
      rotation={tv.rotation}
      scale={tv.scale}
      onPointerOver={(event) => {
        event.stopPropagation(); // 뒤에 겹친 TV까지 함께 강조되지 않게 합니다
        setHovered(tv.id);
      }}
      onPointerOut={() => {
        if (useGridStore.getState().hoveredId === tv.id) setHovered(null);
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.delta > 6) return; // 시점 드래그 끝의 pointerup은 클릭으로 치지 않습니다
        onActivate(tv);
      }}
    >
      <group ref={presence}>
        {/* 큐브형 본체 */}
        <RoundedBox
          args={[OUTER_WIDTH * 0.985, OUTER_HEIGHT * 0.985, CRT.bodyDepth]}
          radius={0.03}
          smoothness={4}
          position={[0, 0, BODY_FRONT_Z - CRT.bodyDepth / 2]}
        >
          <meshStandardMaterial {...CHASSIS} />
        </RoundedBox>

        {/* 돌출 베젤 프레임 */}
        <mesh position={[0, 0, BODY_FRONT_Z]}>
          <extrudeGeometry args={[FRAME_SHAPE, FRAME_EXTRUDE]} />
          <meshStandardMaterial {...CHASSIS} />
        </mesh>
        <mesh ref={trim} position={[0, 0, FRONT_Z + 0.001]} visible={false}>
          <shapeGeometry args={[TRIM_SHAPE]} />
          <meshBasicMaterial
            ref={trimMaterial}
            color={config.accentColor}
            transparent
            opacity={0}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>

        {/* 턱의 전원 LED와 조작 버튼. 꺼진 TV는 LED도 꺼집니다. */}
        <mesh position={[OUTER_WIDTH / 2 - 0.11, CHIN_Y, FRONT_Z]}>
          <boxGeometry args={[0.03, 0.012, 0.008]} />
          <meshBasicMaterial color={screen?.kind === "off" ? "#2a2b30" : config.accentColor} toneMapped={false} />
        </mesh>
        {[0, 1, 2].map((index) => (
          <mesh key={index} position={[-OUTER_WIDTH / 2 + 0.11 + index * 0.06, CHIN_Y, FRONT_Z]}>
            <boxGeometry args={[0.038, 0.016, 0.01]} />
            <meshStandardMaterial color="#0c0c0e" roughness={0.5} metalness={0.4} />
          </mesh>
        ))}

        <mesh ref={off} geometry={SCREEN_GEOMETRY} position={[0, 0, 0.012]} visible={false} dispose={null} raycast={() => null}>
          <meshStandardMaterial {...DARK_GLASS} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-8} />
        </mesh>
        {/* 프레임 안쪽으로 들어간 화면 */}
        {dom ? (
          <TvScreen
            screen={screen}
            streaming={streaming}
            interactive={focused}
            accent={config.accentColor}
            title={`${config.label} — YouTube 영상`}
            osd={osd}
            thumbnails={thumbnails}
            madeForKids={screen.kind === "youtube" ? madeForKidsOf(screen.videoId) : null}
            substitute={substitute}
          />
        ) : (
          // 지오메트리와 gradient 텍스처는 다른 화면과 함께 쓰므로 R3F의 자동 해제에서 뺍니다.
          <>
            <mesh geometry={SCREEN_GEOMETRY} dispose={null}>
              {screen?.kind === "gradient" ? (
                <meshBasicMaterial map={atlas.texture(screen.gradientId) ?? null} toneMapped={false} />
              ) : (
                <meshStandardMaterial {...DARK_GLASS} />
              )}
            </mesh>
            {/* 켜진 화면에만 주사선·비네트 덮개를 얹습니다(타워 화면과 같은 그림) */}
            {screen?.kind === "gradient" && overlay && (
              <mesh ref={cover} geometry={SCREEN_GEOMETRY} dispose={null}>
                <CrtOverlayMaterial map={overlay} glass={glass > 0} />
              </mesh>
            )}
          </>
        )}
      </group>
    </group>
  );
}
