import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { MathUtils, NoBlending, Quaternion, Vector3, type Group, type PerspectiveCamera } from "three";
import { CRT_DIMENSIONS as CRT, SCREEN_CENTER, SCREEN_PIXELS } from "@/config/monitors";
import { STATIC_TILE } from "@/lib/look";
import { playbackAllowed, playerFits, renderedScreenSize } from "@/lib/youtubePolicy";
import type { ScreenState } from "@/lib/screens";
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedUrl, youtubePosterUrl } from "@/lib/youtube";
import { SCREEN_LIFT } from "./crtGeometry";
import { usePlayerCovered } from "./youtubeGate";
import { attachGradientSurface } from "./gradientAtlas";

// TV 화면의 DOM 버전. 필드 TV와 타워 TV가 함께 씁니다.
// DOM 화면은 비싸므로(변환된 DOM + 구멍 면 + iframe) 줌인한 TV, 스트리밍 중인 TV, 영상 썸네일을 보여 주는
// 필드 TV에만 붙이고, 나머지 화면은 텍스처로 그립니다.
//
// YouTube 화면(Phase 14e, 정책): 썸네일과 플레이어 위에는 아무것도 얹지 않습니다(주사선·비네트·시야각 어둡게·유리 반사·안내 글자·
// 색 필터·둥근 모서리 없음). 플레이어는 lib/youtubePolicy의 playbackAllowed가 허락할 때만 띄웁니다(줌인한 TV 하나, 아동용 여부 조회됨,
// 화면에 200×200px 이상). 효과가 걸리는 동안(thumbnails false)은 YouTube 화면 대신 우리 gradient(substitute)를 보여 줍니다.

// drei <Html transform>은 distanceFactor 10일 때 400px을 10 월드 단위로 그립니다.
// 화면 DOM(640px)이 화면 개구부 폭과 정확히 겹치도록 환산합니다.
const SCREEN_DISTANCE_FACTOR = (400 * CRT.screenWidth) / SCREEN_PIXELS.width;

// occlude="blending"의 "구멍" 재질. 알파 0을 블렌딩 없이 써서 캔버스 뒤의 DOM 화면이 비치게 합니다.
// drei 기본값은 GLSL ShaderMaterial이라 WebGPURenderer에서 동작하지 않으므로 내장 재질로 바꿉니다.
// 안개·톤 매핑이 색을 조금이라도 더하면 화면 위에 뿌연 막이 생기므로 둘 다 끕니다.
const SCREEN_CUTOUT_MATERIAL = (
  <meshBasicMaterial color="#000000" opacity={0} blending={NoBlending} toneMapped={false} fog={false} />
);

/**
 * 주사선(3 DOM px 간격)이 옅어지는 구간: 화면 DOM 1px이 기기 화소 몇 개로 그려지는지의 배율.
 * 0.35배 이하(간격 약 1화소)면 지우고 0.8배 이상(간격 2.4화소 이상)이면 그대로 둡니다. 그 사이는 부드럽게 옅게 합니다.
 */
const SCAN_FADE = [0.35, 0.8] as const;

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

/** 플레이어를 띄우기 전까지 보여 주는 썸네일(고치지 않은 원본). 불러오지 못하면 뒤의 테스트 패턴이 그대로 보입니다. */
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

/** 플레이어 앞에 올 수 있는 HUD 묶음. 플레이어 사각형과 겹치면 플레이어가 떠 있는 동안 숨깁니다(RMF: 플레이어 앞에 아무것도 두지 않음). */
const PLAYER_GUARD = ".hud-hint, .yt-notice, .era-progress, .hud-target, .hud-legal, .hud-status, .hud-alert, .hud-keys, .guide-bubble";
const GUARD_EVERY_MS = 250;

/**
 * 줌인한 플레이어가 떠 있는 동안: <html data-yt-player="on">(globals.css가 한 줄 안내·고지·시기 표시를 숨김)과,
 * 그래도 플레이어와 겹치는 HUD 묶음을 숨기는 감시. 플레이어가 내려가면 모두 되돌립니다.
 */
function usePlayerClearance(frame: RefObject<HTMLIFrameElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.dataset.ytPlayer = "on";
    const hidden = new Set<HTMLElement>();
    const guard = () => {
      const r = frame.current?.getBoundingClientRect();
      if (!r) return;
      document.querySelectorAll<HTMLElement>(PLAYER_GUARD).forEach((element) => {
        // 숨긴 것도 자리는 그대로라 같은 사각형으로 다시 잽니다.
        const b = element.getBoundingClientRect();
        const overlaps = b.width > 0 && b.height > 0 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
        if (overlaps && !hidden.has(element)) {
          element.dataset.ytClear = "";
          hidden.add(element);
        } else if (!overlaps && hidden.has(element)) {
          delete element.dataset.ytClear;
          hidden.delete(element);
        }
      });
    };
    guard();
    const timer = window.setInterval(guard, GUARD_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      hidden.forEach((element) => delete element.dataset.ytClear);
      delete root.dataset.ytPlayer;
    };
  }, [frame, active]);
}

function Player({ videoId, title, interactive }: PlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  usePlayerClearance(frame, interactive);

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
      // 걷는 동안 iframe이 포인터를 삼키면 시점 드래그가 막히므로 줌인한 TV에서만 켭니다.
      style={{ pointerEvents: interactive ? "auto" : "none" }}
    />
  );
}

/**
 * 타워 TV마다 다른 모습(lib/look.ts). 걷는 동안의 텍스처 화면과 줌인한 DOM 화면이 같은 값을 써서,
 * 줌인하거나 풀 때 그림이 바뀌어 보이지 않습니다.
 */
export interface ScreenLook {
  /** 아틀라스의 그림 id(gradient의 판, 지지직 화면) */
  tile: string;
  flipX: boolean;
  flipY: boolean;
  /** 화면에 곱하는 색(CSS 색). null이면 곱하지 않습니다. */
  tint: string | null;
}

/**
 * 줌인·Full 화면의 gradient와 지지직 화면. 타워 텍스처와 같은 렌더러가 이 캔버스의 크기에 맞춰 더 크게 그립니다.
 * 반전은 캔버스를 CSS로 뒤집고, 색조·밝기는 같은 색을 곱하기(multiply)로 덮어 텍스처 화면의 인스턴스 색과 맞춥니다.
 */
function GradientSurface({ tile, look }: { tile: string; look?: ScreenLook }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) return attachGradientSurface(tile, canvas.current);
  }, [tile]);
  const flip = look && (look.flipX || look.flipY) ? `scale(${look.flipX ? -1 : 1}, ${look.flipY ? -1 : 1})` : undefined;
  return (
    <>
      <canvas ref={canvas} className="crt-gradient" style={flip ? { transform: flip } : undefined} />
      {look?.tint && <div className="crt-tint" style={{ backgroundColor: look.tint }} />}
    </>
  );
}

/** 플레이어가 없을 때 화면에 얹는 안내 글자 */
export interface ScreenOsd {
  codeName: string;
  label: string;
}

interface ScreenSurfaceProps {
  screen: ScreenState;
  /** 플레이어를 띄울지(lib/youtubePolicy의 playbackAllowed) */
  playing: boolean;
  /** 효과가 걸리는 동안이라 YouTube 화면을 보여 주지 않는지. 그동안은 substitute(없으면 꺼진 화면)를 그립니다. */
  hideYoutube: boolean;
  /** YouTube 화면 대신 보여 줄 우리 그림 */
  substitute?: ScreenLook;
  interactive: boolean;
  accent: string;
  /** iframe의 접근성 제목 */
  title: string;
  osd: ScreenOsd;
  look?: ScreenLook;
  dimRef: RefObject<HTMLDivElement | null>;
  glareRef: RefObject<HTMLDivElement | null>;
  scanRef: RefObject<HTMLDivElement | null>;
}

/** 화면 안쪽의 DOM. drei <Html>이 별도 React 루트에서 렌더링합니다. */
function ScreenSurface({ screen: own, playing: allowed, hideYoutube, substitute, interactive, accent, title, osd, look: ownLook, dimRef, glareRef, scanRef }: ScreenSurfaceProps) {
  const root = useRef<HTMLDivElement>(null);
  // 효과가 걸리는 동안의 YouTube 화면은 우리 gradient로 그립니다(그 그림에는 주사선 등 화면 장식이 그대로 붙음).
  const swapped = own.kind === "youtube" && hideYoutube;
  const screen: ScreenState = !swapped ? own : substitute ? { kind: "gradient", gradientId: substitute.tile } : { kind: "off" };
  const look = swapped ? substitute : ownLook;
  const youtube = screen.kind === "youtube";
  const playing = youtube && allowed;

  // Full 모드(Fullscreen API)에서는 이 요소가 뷰포트 크기로 늘어납니다. 640×480 기준으로 잡은 안내 글자가
  // 같은 비율로 커지도록 배율을 CSS 변수로 넘깁니다.
  useEffect(() => {
    if (!interactive) return;
    function fit() {
      const element = root.current;
      if (!element) return;
      const zoom =
        document.fullscreenElement === element
          ? Math.min(window.innerWidth / SCREEN_PIXELS.width, window.innerHeight / SCREEN_PIXELS.height)
          : 1;
      element.style.setProperty("--full-zoom", zoom.toFixed(3));
    }
    document.addEventListener("fullscreenchange", fit);
    window.addEventListener("resize", fit);
    return () => {
      document.removeEventListener("fullscreenchange", fit);
      window.removeEventListener("resize", fit);
    };
  }, [interactive]);

  return (
    <div
      ref={root}
      className="crt-screen"
      data-interactive={interactive}
      data-kind={screen.kind}
      data-streaming={playing}
      inert={!interactive}
      style={{ ...SCREEN_PIXELS, "--accent": accent } as CSSProperties}
    >
      {screen.kind === "gradient" && <GradientSurface tile={look?.tile ?? screen.gradientId} look={look} />}
      {/* 지지직 화면은 안내 글자 없이 노이즈만 둡니다(걷는 동안의 텍스처 화면과 같은 모습). */}
      {screen.kind === "static" && <GradientSurface tile={STATIC_TILE} look={look} />}
      {screen.kind === "youtube" && (
        <>
          <div className="crt-test-pattern" />
          {playing ? (
            <Player key={screen.videoId} videoId={screen.videoId} title={title} interactive={interactive} />
          ) : (
            <Poster key={screen.videoId} videoId={screen.videoId} />
          )}
        </>
      )}
      {/* 화면 장식(주사선·시야각 어둡게·유리 반사)은 우리 그림에만. YouTube 썸네일·플레이어 위에는 얹지 않습니다(정책). */}
      {!youtube && <div ref={scanRef} className="crt-scanlines" />}
      {screen.kind === "off" && (
        <div className="crt-osd crt-standby">
          <span className="text-[17px] tracking-[0.18em]">{osd.codeName}</span>
          <div>
            <strong className="crt-osd-label">STANDBY</strong>
            <p className="mt-2 text-[17px] tracking-[0.12em]">NO SIGNAL — POWER OFF</p>
          </div>
        </div>
      )}
      {!youtube && <div ref={dimRef} className="crt-dim" />}
      {!youtube && <div ref={glareRef} className="crt-glare" />}
      {/* Full 모드에서만 보입니다. iframe에 포커스가 있거나 키보드가 없는 기기에서도 나갈 수 있게 합니다. */}
      <button type="button" className="crt-exit-full" onClick={() => void document.exitFullscreen?.()}>
        × Exit full
      </button>
    </div>
  );
}

const worldPosition = new Vector3();
const worldNormal = new Vector3();
const toCamera = new Vector3();
const worldQuaternion = new Quaternion();
const worldScale = new Vector3();

interface TvScreenProps {
  screen: ScreenState;
  streaming: boolean;
  /** 줌인한 화면인지. 그때만 포인터와 키보드 포커스를 받습니다. */
  interactive: boolean;
  accent: string;
  title: string;
  osd: ScreenOsd;
  /** 타워 TV의 모습. 필드 TV는 주지 않습니다(원본 그림 그대로). */
  look?: ScreenLook;
  /** 지금 YouTube 썸네일·플레이어를 그대로 보여도 되는지(youtubeGate의 useThumbnailsShown) */
  thumbnails: boolean;
  /** 영상의 아동용 여부(모르면 null). 조회된 영상(true·false)만 플레이어를 띄웁니다(Phase 17c). */
  madeForKids: boolean | null;
  /** 효과가 걸리는 동안 YouTube 화면 대신 보여 줄 우리 그림 */
  substitute?: ScreenLook;
}

/**
 * 프레임 안쪽으로 들어간 화면에 DOM을 붙입니다. TV의 로컬 좌표(원점 = 섀시 중심) 안에 두면 됩니다.
 * 앞에 있는 물체가 이 화면을 가리도록 occlude="blending"을 씁니다.
 */
export function TvScreen({ screen, streaming, interactive, accent, title, osd, look, thumbnails, madeForKids, substitute }: TvScreenProps) {
  // 화면에 그려지는 크기가 플레이어 최소 크기(200×200px)를 넘는지. 프레임마다 어림하고, 바뀔 때만 다시 그립니다.
  const [fits, setFits] = useState(false);
  const fitsRef = useRef(false);
  const youtube = screen.kind === "youtube";
  // 개인정보처리방침·Feed URL·메뉴 판이 열리면 플레이어를 내립니다(판이 플레이어 앞에 오지 않게).
  const covered = usePlayerCovered();
  const playing = youtube && !covered && playbackAllowed({ focused: interactive, streaming, thumbnails, madeForKids, fits });
  const anchor = useRef<Group>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const applied = useRef({ brightness: -1, glare: -1, x: 0, y: 0, scan: -1 });

  useFrame(({ camera, size, viewport }) => {
    const group = anchor.current;
    if (!group) return;

    group.getWorldPosition(worldPosition);
    group.getWorldDirection(worldNormal); // 화면의 월드 전면(+Z) 벡터
    toCamera.copy(camera.position).sub(worldPosition).normalize();
    const optics = screenOptics(worldNormal.dot(toCamera));

    // 화면이 그려지는 크기: 화면 폭이 기기 화소로 몇 개인지 ÷ DOM 폭(640px). 거리와 세로 시야각에서 어림합니다.
    const distance = camera.position.distanceTo(worldPosition);
    const fov = MathUtils.degToRad((camera as PerspectiveCamera).fov ?? 42);
    const pixels = (CRT.screenWidth * group.getWorldScale(worldScale).x * size.height * viewport.dpr) / (2 * distance * Math.tan(fov / 2));
    const scan = MathUtils.smoothstep(pixels / SCREEN_PIXELS.width, SCAN_FADE[0], SCAN_FADE[1]);

    // 플레이어의 화면 크기(CSS px). 정면에서 본 크기라 비스듬하면 실제보다 큽니다(줌인은 정면이라 거의 같음).
    if (youtube && interactive) {
      const shown = renderedScreenSize(pixels, viewport.dpr);
      const next = playerFits(shown.width, shown.height, fitsRef.current);
      if (next !== fitsRef.current) {
        fitsRef.current = next;
        setFits(next);
      }
    }

    const dim = dimRef.current;
    const glare = glareRef.current;
    if (!dim || !glare) return;
    // 화면 기준 시선 방향으로 반사 띠의 위치를 옮겨, 돌려 볼 때 빛이 유리 위를 미끄러지게 합니다.
    toCamera.applyQuaternion(group.getWorldQuaternion(worldQuaternion).invert());
    const x = 50 - toCamera.x * 70;
    const y = 50 + toCamera.y * 70;

    // 값이 눈에 띄게 바뀐 프레임에만 스타일을 씁니다.
    const last = applied.current;
    const scanlines = scanRef.current;
    if (scanlines && Math.abs(last.scan - scan) > 0.03) {
      scanlines.style.setProperty("--scan-fade", scan.toFixed(2));
      last.scan = scan;
    }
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
    <group ref={anchor} position={SCREEN_CENTER}>
      <Html
        transform
        occlude="blending"
        position={[0, 0, SCREEN_LIFT]}
        distanceFactor={SCREEN_DISTANCE_FACTOR}
        pointerEvents={interactive ? "auto" : "none"}
        material={SCREEN_CUTOUT_MATERIAL}
      >
        <ScreenSurface
          screen={screen}
          playing={playing}
          hideYoutube={youtube && !thumbnails}
          substitute={substitute}
          interactive={interactive}
          accent={accent}
          title={title}
          osd={osd}
          look={look}
          dimRef={dimRef}
          glareRef={glareRef}
          scanRef={scanRef}
        />
      </Html>
    </group>
  );
}
