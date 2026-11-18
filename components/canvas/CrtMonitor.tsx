import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, RoundedBox } from "@react-three/drei";
import {
  MathUtils,
  NoBlending,
  Path,
  Quaternion,
  Shape,
  Vector3,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from "three";
import {
  CHASSIS_SIZE,
  CRT_DIMENSIONS as CRT,
  SCREEN_CENTER,
  SCREEN_PIXELS,
  type MonitorConfig,
} from "@/config/monitors";
import type { PostSummary } from "@/lib/mdx";
import { useGridStore } from "@/lib/store";
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl, youtubePosterUrl } from "@/lib/youtube";

const [OUTER_WIDTH, OUTER_HEIGHT] = CHASSIS_SIZE;
const BODY_FRONT_Z = SCREEN_CENTER[2];
const FRONT_Z = BODY_FRONT_Z + CRT.bezelDepth;
const CHIN_Y = -OUTER_HEIGHT / 2 + CRT.bezelChin / 2;
const BEVEL = 0.012;

// AGENTS.md 3장: 무광 검정 베젤(#111113~#18181b, 거칠기 0.3~0.35, 금속성 0.7)
const CHASSIS = { color: "#141416", roughness: 0.33, metalness: 0.7 } as const;

// drei <Html transform>은 distanceFactor 10일 때 400px을 10 월드 단위로 그립니다.
// 화면 DOM(640px)이 화면 개구부 폭과 정확히 겹치도록 환산합니다.
const SCREEN_DISTANCE_FACTOR = (400 * CRT.screenWidth) / SCREEN_PIXELS.width;

function roundedRect<T extends Path>(path: T, cx: number, cy: number, w: number, h: number, r: number): T {
  const x = cx - w / 2;
  const y = cy - h / 2;
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x + w, y + h - r);
  path.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  path.lineTo(x + r, y + h);
  path.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x, y + r);
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

// 네 면의 돌출 베젤: 화면 개구부를 뚫은 둥근 사각형을 앞으로 압출합니다.
// 모서리를 깎아(bevel) 림 라이트가 가장자리에 가는 하이라이트로 맺히게 합니다.
const FRAME_SHAPE = roundedRect(new Shape(), 0, 0, OUTER_WIDTH, OUTER_HEIGHT, 0.035);
FRAME_SHAPE.holes.push(
  roundedRect(new Path(), SCREEN_CENTER[0], SCREEN_CENTER[1], CRT.screenWidth, CRT.screenHeight, 0.012),
);
const FRAME_EXTRUDE = {
  depth: CRT.bezelDepth - BEVEL,
  bevelEnabled: true,
  bevelThickness: BEVEL,
  bevelSize: BEVEL,
  bevelOffset: -BEVEL, // 깎아 낸 뒤에도 바깥 치수와 개구부 치수가 그대로 유지됩니다
  bevelSegments: 3,
  curveSegments: 6,
};

// 화면 개구부를 두르는 얇은 강조 테두리. 커서가 올라가거나 초점을 받으면 강조색으로 켜집니다.
const TRIM_WIDTH = 0.008;
const TRIM_SHAPE = roundedRect(
  new Shape(),
  SCREEN_CENTER[0],
  SCREEN_CENTER[1],
  CRT.screenWidth + (BEVEL + TRIM_WIDTH) * 2,
  CRT.screenHeight + (BEVEL + TRIM_WIDTH) * 2,
  0.012 + BEVEL + TRIM_WIDTH,
);
TRIM_SHAPE.holes.push(
  roundedRect(
    new Path(),
    SCREEN_CENTER[0],
    SCREEN_CENTER[1],
    CRT.screenWidth + BEVEL * 2,
    CRT.screenHeight + BEVEL * 2,
    0.012 + BEVEL,
  ),
);

// occlude="blending"의 "구멍" 재질. 알파 0을 블렌딩 없이 써서 캔버스 뒤의 DOM 화면이 비치게 합니다.
// drei 기본값은 GLSL ShaderMaterial이라 WebGPURenderer에서 동작하지 않으므로 내장 재질로 바꿉니다.
// 안개·톤 매핑이 색을 조금이라도 더하면 화면 위에 뿌연 막이 생기므로 둘 다 끕니다.
const SCREEN_CUTOUT_MATERIAL = (
  <meshBasicMaterial color="#000000" opacity={0} blending={NoBlending} toneMapped={false} fog={false} />
);

/**
 * 화면 법선과 시선 방향의 내적 → 화면 밝기와 유리 반사광 세기.
 * 정면(1)은 선명하게, 비스듬할수록 반사광을 강하게, 뒤쪽(<= 0)은 화면을 끕니다.
 */
function screenOptics(dot: number): { brightness: number; glare: number } {
  if (dot <= 0) return { brightness: 0, glare: 0 };
  return {
    brightness: MathUtils.lerp(0.3, 1, MathUtils.smoothstep(dot, 0.12, 0.8)),
    glare: MathUtils.lerp(0.9, 0.07, MathUtils.smoothstep(dot, 0.3, 0.97)),
  };
}

/** 플레이어를 띄우기 전까지 보여 주는 썸네일. 불러오지 못하면 뒤의 테스트 패턴이 그대로 보입니다. */
function Poster({ videoId }: { videoId: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 외부 썸네일이라 next/image 최적화 대상이 아닙니다
    <img
      className="crt-poster"
      src={youtubePosterUrl(videoId)}
      alt=""
      draggable={false}
      onError={() => setFailed(true)}
      // 없는 영상이면 YouTube가 120×90 자리표시 이미지를 돌려주므로 크기로 걸러 냅니다.
      onLoad={(event) => {
        if (event.currentTarget.naturalWidth <= 120) setFailed(true);
      }}
    />
  );
}

interface PlayerProps {
  videoId: string;
  title: string;
  interactive: boolean;
}

function Player({ videoId, title, interactive }: PlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null);

  // 초점을 떠난 화면은 조작할 수 없으므로, 방문자가 켜 둔 소리가 남지 않게 음소거합니다.
  useEffect(() => {
    if (interactive) return;
    frame.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: "mute", args: [] }),
      YOUTUBE_EMBED_ORIGIN,
    );
  }, [interactive]);

  return (
    <iframe
      ref={frame}
      className="crt-player"
      src={youtubeEmbedUrl(videoId, window.location.origin)}
      title={title}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      referrerPolicy="strict-origin-when-cross-origin"
      tabIndex={interactive ? 0 : -1}
      // 개요 모드에서 iframe이 포인터를 삼키면 궤도 드래그가 막히므로 초점 모니터에서만 켭니다.
      style={{ pointerEvents: interactive ? "auto" : "none" }}
    />
  );
}

interface ScreenSurfaceProps {
  config: MonitorConfig;
  /** 이 모니터에 실린 글(최신순) */
  posts: PostSummary[];
  videoId: string;
  showPlayer: boolean;
  interactive: boolean;
  onOpenPost: (slug: string) => void;
  dimRef: RefObject<HTMLDivElement | null>;
  glareRef: RefObject<HTMLDivElement | null>;
}

/** 화면 안쪽의 DOM. drei <Html>이 별도 React 루트에서 렌더링합니다. */
function ScreenSurface({
  config,
  posts,
  videoId,
  showPlayer,
  interactive,
  onOpenPost,
  dimRef,
  glareRef,
}: ScreenSurfaceProps) {
  return (
    <div
      className="crt-screen"
      data-interactive={interactive}
      inert={!interactive}
      style={{ ...SCREEN_PIXELS, "--accent": config.accentColor } as CSSProperties}
    >
      <div className="crt-test-pattern" />
      {showPlayer ? (
        <Player key={videoId} videoId={videoId} title={`${config.label} — YouTube 영상`} interactive={interactive} />
      ) : (
        <Poster key={videoId} videoId={videoId} />
      )}
      <div className="crt-scanlines" />
      {!showPlayer && (
        <div className="crt-osd">
          <span className="text-[17px] tracking-[0.18em]">{config.codeName}</span>
          <div>
            <strong className="crt-osd-label">{config.label}</strong>
            {posts.length > 0 && (
              <ol className="crt-index">
                {posts.slice(0, 4).map((post) => (
                  <li key={post.slug}>
                    {/* 이 DOM은 별도 React 루트라 next/link를 쓸 수 없어, 실제 href를 두고 클릭만 가로챕니다. */}
                    <a
                      href={`/posts/${post.slug}`}
                      onClick={(event) => {
                        event.preventDefault();
                        onOpenPost(post.slug);
                      }}
                    >
                      <time dateTime={post.date}>{post.date.slice(5).replace("-", ".")}</time>
                      {post.title}
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
      <div ref={dimRef} className="crt-dim" />
      <div ref={glareRef} className="crt-glare" />
    </div>
  );
}

const worldPosition = new Vector3();
const worldNormal = new Vector3();
const toCamera = new Vector3();
const worldQuaternion = new Quaternion();

interface CrtMonitorProps {
  config: MonitorConfig;
  /** 이 모니터에 실린 글(최신순). 화면에 목록으로 보여 줍니다. */
  posts: PostSummary[];
  /** 다른 모니터의 초점 시야를 막고 있어 잠시 비켜 있어야 하는지 */
  ducked: boolean;
  onActivate: (monitor: MonitorConfig) => void;
  onOpenPost: (slug: string) => void;
}

export function CrtMonitor({ config, posts, ducked, onActivate, onOpenPost }: CrtMonitorProps) {
  const presence = useRef<Group>(null);
  const screenAnchor = useRef<Group>(null);
  const trim = useRef<Mesh>(null);
  const trimMaterial = useRef<MeshBasicMaterial>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  const applied = useRef({ brightness: -1, glare: -1, x: 0, y: 0 });

  const focused = useGridStore((state) => state.focusedId === config.id);
  const hovered = useGridStore((state) => state.hoveredId === config.id);
  const activated = useGridStore((state) => config.id in state.activatedIds);
  const override = useGridStore((state) => state.videoOverrides[config.id]);
  const setHovered = useGridStore((state) => state.setHovered);

  const videoId = override ?? config.defaultVideoId;
  // 플레이어(iframe)는 방문자가 이 모니터를 한 번 고른 뒤에만 띄웁니다. 그 전에는 포스터라서
  // 첫 화면에서 YouTube 플레이어 여러 개를 동시에 불러오지 않습니다.
  const showPlayer = activated && (config.actionType === "youtube" || override !== undefined);

  useFrame(({ camera }, delta) => {
    // 시야를 막는 모니터는 제자리에서 줄어들어 사라졌다가, 초점이 풀리면 돌아옵니다.
    // 화면 DOM도 같은 행렬을 따르므로 함께 줄어듭니다.
    const body = presence.current;
    if (body) {
      body.scale.setScalar(MathUtils.damp(body.scale.x, ducked ? 0.001 : 1, 9, delta));
      body.visible = body.scale.x > 0.02;
    }

    // 베젤 가장자리 강조: 초점 모니터는 은은하게, 커서가 올라간 모니터는 또렷하게 켭니다.
    if (trim.current && trimMaterial.current) {
      const glow = focused ? 0.4 : hovered ? 1 : 0;
      trimMaterial.current.opacity = MathUtils.damp(trimMaterial.current.opacity, glow, 10, delta);
      trim.current.visible = trimMaterial.current.opacity > 0.01;
    }

    const anchor = screenAnchor.current;
    const dim = dimRef.current;
    const glare = glareRef.current;
    if (!anchor || !dim || !glare) return;

    anchor.getWorldPosition(worldPosition);
    anchor.getWorldDirection(worldNormal); // 화면의 월드 전면(+Z) 벡터
    toCamera.copy(camera.position).sub(worldPosition).normalize();
    const optics = screenOptics(worldNormal.dot(toCamera));

    // 화면 기준 시선 방향으로 반사 띠의 위치를 옮겨, 돌려 볼 때 빛이 유리 위를 미끄러지게 합니다.
    toCamera.applyQuaternion(anchor.getWorldQuaternion(worldQuaternion).invert());
    const x = 50 - toCamera.x * 70;
    const y = 50 + toCamera.y * 70;

    // 값이 눈에 띄게 바뀐 프레임에만 스타일을 씁니다.
    const last = applied.current;
    if (Math.abs(last.brightness - optics.brightness) > 0.004) {
      dim.style.opacity = (1 - optics.brightness).toFixed(3);
      last.brightness = optics.brightness;
    }
    if (Math.abs(last.glare - optics.glare) > 0.004) {
      glare.style.opacity = optics.glare.toFixed(3);
      last.glare = optics.glare;
    }
    if (Math.abs(last.x - x) > 0.2 || Math.abs(last.y - y) > 0.2) {
      glare.style.backgroundPosition = `${x.toFixed(1)}% ${y.toFixed(1)}%`;
      last.x = x;
      last.y = y;
    }
  });

  return (
    <group
      position={config.position}
      rotation={config.rotation}
      scale={config.scale}
      onPointerOver={(event) => {
        event.stopPropagation(); // 뒤에 겹친 모니터까지 함께 강조되지 않게 합니다
        setHovered(config.id);
      }}
      onPointerOut={() => {
        if (useGridStore.getState().hoveredId === config.id) setHovered(null);
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.delta > 6) return; // 궤도 드래그 끝의 pointerup은 클릭으로 치지 않습니다
        onActivate(config);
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

        {/* 턱의 전원 LED와 조작 버튼 */}
        <mesh position={[OUTER_WIDTH / 2 - 0.11, CHIN_Y, FRONT_Z]}>
          <boxGeometry args={[0.03, 0.012, 0.008]} />
          <meshBasicMaterial color={config.accentColor} toneMapped={false} />
        </mesh>
        {[0, 1, 2].map((index) => (
          <mesh key={index} position={[-OUTER_WIDTH / 2 + 0.11 + index * 0.06, CHIN_Y, FRONT_Z]}>
            <boxGeometry args={[0.038, 0.016, 0.01]} />
            <meshStandardMaterial color="#0c0c0e" roughness={0.5} metalness={0.4} />
          </mesh>
        ))}

        {/* 프레임 안쪽으로 들어간 화면 */}
        <group ref={screenAnchor} position={SCREEN_CENTER}>
          <Html
            transform
            occlude="blending"
            position={[0, 0, 0.004]}
            distanceFactor={SCREEN_DISTANCE_FACTOR}
            pointerEvents={focused ? "auto" : "none"}
            material={SCREEN_CUTOUT_MATERIAL}
          >
            <ScreenSurface
              config={config}
              posts={posts}
              videoId={videoId}
              showPlayer={showPlayer}
              interactive={focused}
              onOpenPost={onOpenPost}
              dimRef={dimRef}
              glareRef={glareRef}
            />
          </Html>
        </group>
      </group>
    </group>
  );
}
