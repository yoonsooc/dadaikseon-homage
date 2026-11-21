import { CanvasTexture, SRGBColorSpace } from "three";
import type { SkyPalette } from "@/config/sky";

// 하늘의 사이버 무늬. 사진을 쓰지 않고 2D 캔버스에 동심원·톱니 바퀴·구슬 고리·굵은 호 네 가지를 직접 그립니다.
// 한 장(1024×1024)을 2×2로 나눠 무늬 하나씩 넣고, 판마다 자기 칸의 UV만 씁니다(텍스처 하나, 무늬마다 드로 콜 하나).
// 색은 그림에 구워 넣습니다. 낮·밤으로 색이 눈에 띄게 바뀔 때만 다시 그리므로 평소 프레임 비용은 없습니다.

const SIZE = 1024;
const CELL = SIZE / 2;
/** 칸 가운데에서 무늬 바깥까지. 빛 번짐(shadowBlur)이 이웃 칸으로 넘지 않게 칸 가장자리에서 띄웁니다. */
const REACH = 226;

type Colors = Pick<SkyPalette, "lineA" | "lineB" | "lineC" | "glow">;
type Draw = (context: CanvasRenderingContext2D, colors: Colors) => void;

function ink(context: CanvasRenderingContext2D, color: string, glow: number): void {
  context.strokeStyle = color;
  context.fillStyle = color;
  context.shadowColor = color;
  context.shadowBlur = glow * 16;
}

function circle(context: CanvasRenderingContext2D, radius: number, width: number, dash: number[] = []): void {
  context.lineWidth = width;
  context.setLineDash(dash);
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.stroke();
  context.setLineDash([]);
}

function arc(context: CanvasRenderingContext2D, radius: number, from: number, to: number, width: number): void {
  context.lineWidth = width;
  context.lineCap = "round";
  context.beginPath();
  context.arc(0, 0, radius, from, to);
  context.stroke();
}

/** 원 위에 같은 간격으로 구슬을 놓습니다. fill이 false면 테두리만 그립니다. */
function beads(context: CanvasRenderingContext2D, radius: number, count: number, size: number, fill = true, width = 2): void {
  for (let index = 0; index < count; index++) {
    const angle = (index / count) * Math.PI * 2;
    context.beginPath();
    context.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, size, 0, Math.PI * 2);
    if (fill) context.fill();
    else {
      context.lineWidth = width;
      context.stroke();
    }
  }
}

const MOTIFS: Draw[] = [
  // 0 동심원: 굵기와 색이 다른 원, 점선 원, 분홍 호 두 개, 한 원 위의 구슬
  (context, { lineA, lineB, lineC, glow }) => {
    [REACH, 204, 172, 146, 116, 88, 58, 30].forEach((radius, index) => {
      ink(context, index % 2 === 0 ? lineA : lineC, glow);
      circle(context, radius, index % 3 === 0 ? 6 : 2, index % 4 === 1 ? [12, 9] : []);
    });
    ink(context, lineB, glow);
    arc(context, 188, 0.2 * Math.PI, 1.05 * Math.PI, 10);
    arc(context, 102, 1.3 * Math.PI, 1.9 * Math.PI, 7);
    beads(context, 146, 14, 6);
  },
  // 1 톱니 바퀴: 바깥 톱니, 안쪽 원과 바퀴살, 가운데 구슬
  (context, { lineA, lineB, lineC, glow }) => {
    const teeth = 30;
    ink(context, lineB, glow);
    context.lineWidth = 4;
    context.lineJoin = "round";
    context.beginPath();
    for (let index = 0; index <= teeth * 4; index++) {
      const angle = (index / (teeth * 4)) * Math.PI * 2;
      const radius = index % 4 < 2 ? REACH : REACH - 22;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
    ink(context, lineC, glow);
    circle(context, 176, 2);
    circle(context, 60, 2);
    context.lineWidth = 3;
    for (let index = 0; index < 8; index++) {
      const angle = (index / 8) * Math.PI * 2;
      context.beginPath();
      context.moveTo(Math.cos(angle) * 60, Math.sin(angle) * 60);
      context.lineTo(Math.cos(angle) * 176, Math.sin(angle) * 176);
      context.stroke();
    }
    ink(context, lineA, glow);
    circle(context, 128, 9);
    beads(context, 30, 6, 8);
  },
  // 2 구슬 고리: 바깥 구슬 줄(청록·분홍 번갈아), 점선 원, 테두리만 있는 구슬, 큰 구슬
  (context, { lineA, lineB, lineC, glow }) => {
    ink(context, lineC, glow);
    circle(context, REACH - 4, 2);
    circle(context, 166, 2, [6, 8]);
    for (let index = 0; index < 36; index++) {
      const angle = (index / 36) * Math.PI * 2;
      ink(context, index % 2 === 0 ? lineA : lineB, glow);
      context.beginPath();
      context.arc(Math.cos(angle) * (REACH - 4), Math.sin(angle) * (REACH - 4), 8, 0, Math.PI * 2);
      context.fill();
    }
    ink(context, lineA, glow);
    beads(context, 166, 22, 11, false, 3);
    ink(context, lineB, glow);
    beads(context, 98, 10, 15);
    ink(context, lineA, glow);
    circle(context, 34, 5);
  },
  // 3 굵은 호: C자 모양의 굵은 청록 호와 그 끝의 분홍 구슬, 안쪽의 분홍 호, 가는 바깥 원, 작은 점 고리
  (context, { lineA, lineB, lineC, glow }) => {
    ink(context, lineC, glow);
    circle(context, REACH - 2, 2);
    ink(context, lineA, glow);
    const [from, to] = [0.35 * Math.PI, 1.85 * Math.PI];
    arc(context, 178, from, to, 26);
    ink(context, lineB, glow);
    for (const angle of [from, to]) {
      context.beginPath();
      context.arc(Math.cos(angle) * 178, Math.sin(angle) * 178, 17, 0, Math.PI * 2);
      context.fill();
    }
    arc(context, 118, 1.1 * Math.PI, 2.5 * Math.PI, 12);
    ink(context, lineA, glow);
    beads(context, 62, 10, 6);
  },
];

export const MOTIF_COUNT = MOTIFS.length;

/** 무늬 번호 → 그 칸의 UV 범위 [u0, v0, u1, v1]. 캔버스의 위쪽이 텍스처의 v = 1입니다(flipY). */
export function motifUv(motif: number): [number, number, number, number] {
  const column = motif % 2;
  const row = Math.floor(motif / 2);
  return [column / 2, 1 - (row + 1) / 2, (column + 1) / 2, 1 - row / 2];
}

export interface CyberArt {
  texture: CanvasTexture;
  /** 주어진 색으로 다시 그립니다. 색이 거의 같으면(채널 차이 6 미만) 건너뜁니다. */
  paint(colors: Colors): void;
  dispose(): void;
}

function sameColors(a: Colors | null, b: Colors): boolean {
  if (!a) return false;
  const near = (x: string, y: string) =>
    [16, 8, 0].every((shift) => Math.abs(((parseInt(x.slice(1), 16) >> shift) & 255) - ((parseInt(y.slice(1), 16) >> shift) & 255)) < 6);
  return near(a.lineA, b.lineA) && near(a.lineB, b.lineB) && near(a.lineC, b.lineC) && Math.abs(a.glow - b.glow) < 0.05;
}

export function createCyberArt(): CyberArt {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  let painted: Colors | null = null;

  return {
    texture,
    paint(colors) {
      if (!context || sameColors(painted, colors)) return;
      painted = { lineA: colors.lineA, lineB: colors.lineB, lineC: colors.lineC, glow: colors.glow };
      context.clearRect(0, 0, SIZE, SIZE);
      MOTIFS.forEach((draw, motif) => {
        context.save();
        context.translate((motif % 2) * CELL + CELL / 2, Math.floor(motif / 2) * CELL + CELL / 2);
        draw(context, colors);
        context.restore();
      });
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}
