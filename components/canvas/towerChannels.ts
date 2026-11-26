// 원작 탑의 화면 채널 두 가지를 2D 캔버스에 그린 텍스처(셋째 채널은 gradient 아틀라스의 그림을 그대로 씁니다).
// 시나리오 7절: 백남준의 원본 영상은 쓰지 않고 직접 만든 채널을 씁니다. 글자·로고는 넣지 않습니다.
// - signal(시험 신호): 컬러 바, 아래 띠의 회색 단계, 위아래로 흐르는 흰 줄과 도는 원
// - shapes(빠른 컷의 추상 도형): 0.18~0.45초마다 배경색과 도형(원, 띠, 삼각형, 격자)이 통째로 바뀜
// 같은 채널의 TV는 모두 같은 그림을 틉니다(원작처럼). 동작 줄이기 설정에서는 한 번만 그리고 멈춥니다.

import { CanvasTexture, SRGBColorSpace } from "three";

const WIDTH = 192;
const HEIGHT = 144;
/** 다시 그리는 간격(ms). 시험 신호의 흐르는 줄이 부드러워 보이는 가장 느린 값입니다. */
const FRAME_MS = 1000 / 20;

const BARS = ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"];
const CUT_COLORS = ["#ff3b30", "#ffd60a", "#30d158", "#0a84ff", "#bf5af2", "#ff9f0a", "#f2f2f7", "#1c1c1e", "#64d2ff"];

function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function drawSignal(ctx: CanvasRenderingContext2D, t: number) {
  const barW = WIDTH / BARS.length;
  BARS.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(i * barW), 0, Math.ceil(barW), HEIGHT * 0.68);
  });
  // 아래 띠: 회색 단계
  for (let i = 0; i < 6; i++) {
    const v = Math.round((i / 5) * 235);
    ctx.fillStyle = `rgb(${v} ${v} ${v})`;
    ctx.fillRect(Math.floor((i * WIDTH) / 6), HEIGHT * 0.68, Math.ceil(WIDTH / 6), HEIGHT * 0.32);
  }
  // 흐르는 흰 줄과 도는 원
  const y = ((t * 0.35) % 1) * HEIGHT;
  ctx.fillStyle = "rgb(255 255 255 / 0.55)";
  ctx.fillRect(0, y, WIDTH, 3);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(WIDTH / 2, HEIGHT * 0.38, HEIGHT * 0.24, t * 2.4, t * 2.4 + Math.PI * 1.3);
  ctx.stroke();
}

function drawShapes(ctx: CanvasRenderingContext2D, cut: number) {
  const rand = seeded(cut * 7919 + 13);
  const pick = () => CUT_COLORS[Math.floor(rand() * CUT_COLORS.length)];
  ctx.fillStyle = pick();
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const kind = Math.floor(rand() * 4);
  ctx.fillStyle = pick();
  ctx.strokeStyle = pick();
  if (kind === 0) {
    ctx.beginPath();
    ctx.arc(WIDTH * (0.25 + rand() * 0.5), HEIGHT * (0.25 + rand() * 0.5), HEIGHT * (0.2 + rand() * 0.3), 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 1) {
    const n = 3 + Math.floor(rand() * 5);
    for (let i = 0; i < n; i += 2) ctx.fillRect(0, (i * HEIGHT) / n, WIDTH, HEIGHT / n);
  } else if (kind === 2) {
    ctx.beginPath();
    ctx.moveTo(WIDTH * rand(), 0);
    ctx.lineTo(WIDTH, HEIGHT * rand());
    ctx.lineTo(WIDTH * rand() * 0.5, HEIGHT);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.lineWidth = 4 + rand() * 6;
    const step = 18 + rand() * 20;
    for (let x = 0; x < WIDTH; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + WIDTH * 0.3, HEIGHT);
      ctx.stroke();
    }
  }
}

export interface TowerChannels {
  signal: CanvasTexture;
  shapes: CanvasTexture;
  /** 지금 시각(초)으로 두 그림을 다시 그립니다. 간격(FRAME_MS)보다 자주 불러도 그때만 그립니다. */
  update(nowMs: number): void;
  dispose(): void;
}

export function createTowerChannels(): TowerChannels {
  const make = () => {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return { ctx: canvas.getContext("2d"), texture };
  };
  const signal = make();
  const shapes = make();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let last = -Infinity;
  let cut = 0;
  let nextCut = 0;
  let drawnOnce = false;

  const update = (now: number) => {
    if (now - last < FRAME_MS) return;
    if (still.matches && drawnOnce) return;
    last = now;
    const t = now / 1000;
    if (signal.ctx) drawSignal(signal.ctx, still.matches ? 0 : t);
    if (!drawnOnce || (!still.matches && now >= nextCut)) {
      cut += 1;
      nextCut = now + 180 + seeded(cut)() * 270;
      if (shapes.ctx) drawShapes(shapes.ctx, cut);
      shapes.texture.needsUpdate = true;
    }
    signal.texture.needsUpdate = true;
    drawnOnce = true;
  };

  return {
    signal: signal.texture,
    shapes: shapes.texture,
    update,
    dispose() {
      signal.texture.dispose();
      shapes.texture.dispose();
    },
  };
}
