import { CanvasTexture, SRGBColorSpace } from "three";
import { NOISE } from "@/config/noise";

// 7b의 오류 화면(Phase 16c): 우리가 그린 그림 네 가지. 캔버스 2D로 한 번 그려 CanvasTexture 넷으로 씁니다(내장 meshBasicMaterial의 map).
// 같은 말씨: 검은 잉크 바탕(--color-ink) 위의 옅은 격자, 안쪽 얇은 테두리, 왼쪽 위 사이트 표시, 오른쪽 아래 화면 번호 띠, 청록 빛 한 가지와
// 스튜디오 회색. YouTube의 표지(빨간 둥근 네모의 재생 단추, 로고, 글꼴·배치, 그쪽 오류 문구)는 쓰지 않습니다. 재생 표시는 빈 세모를 갈라 놓은
// 선 그림뿐이고, 빨강(--color-signal)은 작은 글자 띠에만 씁니다.

/** 그림의 이름(보고서·검증용) */
export const ERROR_DESIGNS = ["broken-play", "no-signal", "frozen-ring", "err-glitch"] as const;

const W = 320;
const H = 240;
const INK = "#0b0b0d";
const GRID = "rgba(164, 168, 176, 0.08)";
const FRAME = "#3b3d44";
const TEXT = "#d6d9de";
const DIM = "#6b6f78";
const CYAN = "#4cdbff";
const SIGNAL = "#ef4444";

function fontVar(name: string, fallback: string): string {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value ? `${value}, ${fallback}` : fallback;
  } catch {
    return fallback;
  }
}

/** 고정 난수(그릴 때마다 같은 잡음) */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function base(g: CanvasRenderingContext2D, code: string, mono: string) {
  g.fillStyle = INK;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = GRID;
  g.lineWidth = 1;
  for (let x = 0; x <= W; x += 20) {
    g.beginPath();
    g.moveTo(x + 0.5, 0);
    g.lineTo(x + 0.5, H);
    g.stroke();
  }
  for (let y = 0; y <= H; y += 20) {
    g.beginPath();
    g.moveTo(0, y + 0.5);
    g.lineTo(W, y + 0.5);
    g.stroke();
  }
  g.strokeStyle = FRAME;
  g.lineWidth = 2;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.fillStyle = DIM;
  g.font = `500 11px ${mono}`;
  g.textBaseline = "top";
  g.textAlign = "left";
  g.fillText("GRID SYSTEM", 18, 17);
  g.textAlign = "right";
  g.fillText(code, W - 18, H - 28);
}

function label(g: CanvasRenderingContext2D, text: string, y: number, sans: string, color = TEXT, size = 15) {
  g.fillStyle = color;
  g.font = `600 ${size}px ${sans}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, W / 2, y);
}

/** 0 끊긴 재생: 빈 세모(선)를 사선으로 갈라 두 쪽을 어긋나게 둠 */
function brokenPlay(g: CanvasRenderingContext2D, fonts: Fonts) {
  base(g, "7B · 0x01", fonts.mono);
  const cx = W / 2;
  const cy = 98;
  g.lineWidth = 4;
  g.lineJoin = "miter";
  g.strokeStyle = CYAN;
  // 위쪽 조각
  g.beginPath();
  g.moveTo(cx - 30, cy - 40);
  g.lineTo(cx + 18, cy - 12);
  g.lineTo(cx - 6, cy - 2);
  g.lineTo(cx - 30, cy + 6);
  g.closePath();
  g.stroke();
  // 아래쪽 조각(어긋남)
  g.strokeStyle = TEXT;
  g.beginPath();
  g.moveTo(cx - 24, cy + 18);
  g.lineTo(cx + 2, cy + 8);
  g.lineTo(cx + 44, cy - 4);
  g.lineTo(cx - 24, cy + 46);
  g.closePath();
  g.stroke();
  // 가르는 사선
  g.strokeStyle = DIM;
  g.lineWidth = 2;
  g.setLineDash([6, 5]);
  g.beginPath();
  g.moveTo(cx - 70, cy + 22);
  g.lineTo(cx + 70, cy - 18);
  g.stroke();
  g.setLineDash([]);
  label(g, "재생할 수 없습니다", 172, fonts.sans);
  label(g, "PLAYBACK HALTED", 196, fonts.mono, DIM, 11);
}

/** 1 신호 없음: 위아래의 지지직 띠와 가운데 큰 글자 */
function noSignal(g: CanvasRenderingContext2D, fonts: Fonts) {
  base(g, "7B · 0x02", fonts.mono);
  const random = rng(7);
  for (const [y0, h] of [
    [40, 34],
    [168, 30],
  ]) {
    for (let y = y0; y < y0 + h; y += 3) {
      for (let x = 14; x < W - 14; x += 4) {
        const v = random();
        if (v < 0.45) continue;
        g.fillStyle = v > 0.92 ? CYAN : `rgba(214, 217, 222, ${(v - 0.45) * 0.7})`;
        g.fillRect(x, y, 3, 2);
      }
    }
  }
  g.fillStyle = TEXT;
  g.font = `400 30px ${fonts.display}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("NO SIGNAL", W / 2, 110);
  label(g, "신호 없음", 142, fonts.sans, CYAN, 16);
}

/** 2 멈춘 불러오기: 열두 마디 고리에서 한 마디만 밝고 멈춰 있음, 가운데 99% */
function frozenRing(g: CanvasRenderingContext2D, fonts: Fonts) {
  base(g, "7B · 0x03", fonts.mono);
  const cx = W / 2;
  const cy = 98;
  g.lineWidth = 7;
  g.lineCap = "butt";
  for (let k = 0; k < 12; k++) {
    const a0 = -Math.PI / 2 + (k / 12) * Math.PI * 2 + 0.06;
    const a1 = a0 + (Math.PI * 2) / 12 - 0.12;
    g.strokeStyle = k === 11 ? CYAN : k >= 8 ? "#a4a8b0" : FRAME;
    g.beginPath();
    g.arc(cx, cy, 46, a0, a1);
    g.stroke();
  }
  g.fillStyle = TEXT;
  g.font = `500 20px ${fonts.mono}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("99%", cx, cy);
  label(g, "불러오기가 멈췄습니다", 176, fonts.sans);
  label(g, "BUFFER FROZEN", 198, fonts.mono, DIM, 11);
}

/** 3 ERR: 가로로 밀린 픽셀 띠와 청록·빨강으로 갈라진 큰 글자 */
function errGlitch(g: CanvasRenderingContext2D, fonts: Fonts) {
  base(g, "7B · 0x04", fonts.mono);
  g.font = `400 64px ${fonts.display}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "rgba(76, 219, 255, 0.85)";
  g.fillText("ERR", W / 2 - 4, 104);
  g.fillStyle = "rgba(239, 68, 68, 0.75)";
  g.fillText("ERR", W / 2 + 4, 106);
  g.fillStyle = TEXT;
  g.fillText("ERR", W / 2, 105);
  // 글자 위를 가로로 밀어 낸 띠(같은 캔버스의 조각을 옮겨 그림)
  const random = rng(31);
  for (let k = 0; k < 7; k++) {
    const y = 64 + Math.floor(random() * 84);
    const h = 3 + Math.floor(random() * 7);
    const shift = Math.floor((random() - 0.5) * 46);
    g.drawImage(g.canvas, 14, y, W - 28, h, 14 + shift, y, W - 28, h);
  }
  for (let k = 0; k < 40; k++) {
    g.fillStyle = random() > 0.5 ? CYAN : DIM;
    g.fillRect(14 + Math.floor(random() * (W - 40)), 150 + Math.floor(random() * 14), 4 + Math.floor(random() * 10), 3);
  }
  label(g, "화면 오류", 184, fonts.sans);
  g.fillStyle = SIGNAL;
  g.font = `500 11px ${fonts.mono}`;
  g.textAlign = "center";
  g.fillText("E-7B / SIGNAL LOST", W / 2, 206);
}

interface Fonts {
  mono: string;
  sans: string;
  display: string;
}

const DRAW = [brokenPlay, noSignal, frozenRing, errGlitch];

let cache: CanvasTexture[] | null = null;

/** 오류 그림 네 장(장면에 하나, 해제하지 않음). 서버·노드에서는 빈 배열 */
export function errorTextures(): CanvasTexture[] {
  if (cache) return cache;
  if (typeof document === "undefined") return [];
  const fonts = (): Fonts => ({
    mono: fontVar("--font-plex-mono", "ui-monospace, Menlo, monospace"),
    sans: '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif',
    display: fontVar("--font-michroma", '"Arial Black", sans-serif'),
  });
  const draws = DRAW.slice(0, NOISE.errors.variants);
  const textures = draws.map((draw) => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext("2d");
    if (g) draw(g, fonts());
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  });
  // 사이트 글꼴(next/font)이 늦게 오면 한 번 다시 그림
  document.fonts?.ready
    .then(() => {
      textures.forEach((texture, k) => {
        const g = (texture.image as HTMLCanvasElement).getContext("2d");
        if (!g) return;
        draws[k](g, fonts());
        texture.needsUpdate = true;
      });
    })
    .catch(() => undefined);
  cache = textures;
  return cache;
}
