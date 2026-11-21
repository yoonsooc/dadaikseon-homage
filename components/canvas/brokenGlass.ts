import { CanvasTexture, SRGBColorSpace } from "three";
import { BROKEN_PATTERNS } from "@/lib/screens";
import { seededRandom } from "@/lib/tower";

// 깨진 화면(고장 난 TV)의 그림. 사진을 쓰지 않고 2D 캔버스에 금 간 유리를 직접 그립니다.
// 정지 그림이라 한 번만 그려 텍스처로 올리고, 그 뒤로는 프레임마다 드는 비용이 없습니다.
// 난수는 무늬 번호로 시드를 고정해 언제 그려도 같은 그림이 나옵니다.

const WIDTH = 512;
const HEIGHT = 384;

type Random = () => number;
type Point = [number, number];
type Draw = (context: CanvasRenderingContext2D, random: Random) => void;

/** 어두운 유리 바탕. 꺼진 화면보다 조금 밝게 두어, 멀리서도 "켜지지 않는 화면"과 구별됩니다. */
function glass(context: CanvasRenderingContext2D): void {
  const base = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  base.addColorStop(0, "#15181e");
  base.addColorStop(0.55, "#0a0b0f");
  base.addColorStop(1, "#050506");
  context.fillStyle = base;
  context.fillRect(0, 0, WIDTH, HEIGHT);
}

/** 한 점에서 한 방향으로 뻗는 금 하나: 조금씩 꺾이며 나아가는 선분들 */
function crackPath(random: Random, from: Point, angle: number, length: number): Point[] {
  const points: Point[] = [from];
  let [x, y] = from;
  let heading = angle;
  for (let travelled = 0; travelled < length; ) {
    const step = 16 + random() * 30;
    heading += (random() - 0.5) * 0.5;
    x += Math.cos(heading) * step;
    y += Math.sin(heading) * step;
    points.push([x, y]);
    travelled += step;
  }
  return points;
}

/** 금 한 줄: 어두운 선을 조금 비켜 깔고 그 위에 밝은 선을 그어, 유리의 두께가 보이게 합니다. */
function stroke(context: CanvasRenderingContext2D, points: Point[], width: number, alpha: number): void {
  for (const [dx, color] of [
    [1.5, `rgba(0, 0, 0, ${alpha * 0.7})`],
    [0, `rgba(228, 236, 248, ${alpha})`],
  ] as const) {
    context.beginPath();
    points.forEach(([x, y], index) => (index === 0 ? context.moveTo(x + dx, y + dx) : context.lineTo(x + dx, y + dx)));
    context.lineWidth = width;
    context.lineJoin = "round";
    context.strokeStyle = color;
    context.stroke();
  }
}

/** 충격점에서 퍼지는 거미줄 금: 방사형 금, 가지, 이웃한 금을 잇는 고리 조각, 하얗게 부서진 가운데 */
function impact(context: CanvasRenderingContext2D, random: Random, cx: number, cy: number, spokes: number, reach: number): void {
  const rays: Point[][] = [];
  const offset = random() * Math.PI * 2;
  for (let index = 0; index < spokes; index++) {
    const angle = offset + (index / spokes) * Math.PI * 2 + (random() - 0.5) * 0.35;
    const ray = crackPath(random, [cx, cy], angle, reach * (0.5 + random() * 0.6));
    rays.push(ray);
    stroke(context, ray, 1.6 + random() * 1.8, 0.92);
    if (random() < 0.6 && ray.length > 3) {
      const from = ray[1 + Math.floor(random() * (ray.length - 2))];
      const side = random() < 0.5 ? 1 : -1;
      stroke(context, crackPath(random, from, angle + side * (0.5 + random() * 0.5), reach * 0.28), 1.3, 0.78);
    }
  }
  for (let ring = 1; ring <= 3; ring++) {
    for (let index = 0; index < rays.length; index++) {
      const from = rays[index][ring];
      const to = rays[(index + 1) % rays.length][ring];
      if (from && to && random() > 0.25) stroke(context, [from, to], 1.1 + random(), 0.72);
    }
  }
  const shatter = context.createRadialGradient(cx, cy, 0, cx, cy, reach * 0.24);
  shatter.addColorStop(0, "rgba(242, 247, 255, 0.8)");
  shatter.addColorStop(0.3, "rgba(200, 214, 236, 0.24)");
  shatter.addColorStop(1, "rgba(200, 214, 236, 0)");
  context.fillStyle = shatter;
  context.fillRect(0, 0, WIDTH, HEIGHT);
}

const BLEED = ["#ff2bd6", "#19e3ff", "#7dff5a", "#ffe94a", "#ffffff", "#3b5bff", "#ff4b3a"];

/** 색이 번진 줄무늬(패널이 죽은 자리). vertical이면 세로 줄, 아니면 가로 줄입니다. */
function bleed(context: CanvasRenderingContext2D, random: Random, from: number, to: number, vertical: boolean, thick: number): void {
  for (let at = from; at < to; ) {
    const size = 1.5 + random() * thick;
    context.globalAlpha = 0.5 + random() * 0.5;
    context.fillStyle = BLEED[Math.floor(random() * BLEED.length)];
    if (random() < 0.8) {
      if (vertical) context.fillRect(at, 0, size, HEIGHT);
      else context.fillRect(0, at, WIDTH, size);
    }
    at += size + random() * thick * 0.6;
  }
  context.globalAlpha = 1;
}

/** 검게 죽은 얼룩: 들쭉날쭉한 다각형 */
function blotch(context: CanvasRenderingContext2D, random: Random, cx: number, cy: number, radius: number): void {
  context.beginPath();
  for (let index = 0; index < 14; index++) {
    const angle = (index / 14) * Math.PI * 2;
    const reach = radius * (0.6 + random() * 0.6);
    const x = cx + Math.cos(angle) * reach;
    const y = cy + Math.sin(angle) * reach;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = "#020203";
  context.fill();
}

/** 꺼지지 못하고 희미하게 남은 불빛: 한쪽 면에 깔린 푸르스름한 빛과 가로줄 */
function afterglow(context: CanvasRenderingContext2D, x: number, width: number): void {
  const glow = context.createLinearGradient(x, 0, x + width, 0);
  glow.addColorStop(0, "rgba(120, 160, 210, 0.42)");
  glow.addColorStop(1, "rgba(120, 160, 210, 0)");
  context.fillStyle = glow;
  context.fillRect(x, 0, width, HEIGHT);
  context.fillStyle = "rgba(0, 0, 0, 0.35)";
  for (let y = 0; y < HEIGHT; y += 6) context.fillRect(x, y, width, 2);
}

const PATTERNS: Draw[] = [
  // 0: 왼쪽 위를 맞은 화면. 거미줄 금만 있습니다.
  (context, random) => {
    glass(context);
    impact(context, random, WIDTH * 0.3, HEIGHT * 0.36, 13, WIDTH * 0.8);
  },
  // 1: 오른쪽 아래를 맞아 세로로 색이 번진 화면
  (context, random) => {
    glass(context);
    bleed(context, random, WIDTH * 0.5, WIDTH * 0.97, true, 12);
    blotch(context, random, WIDTH * 0.8, HEIGHT * 0.72, 74);
    impact(context, random, WIDTH * 0.78, HEIGHT * 0.7, 11, WIDTH * 0.72);
  },
  // 2: 금 두 줄이 길게 가로지르고 한쪽에 불빛이 남은 화면
  (context, random) => {
    glass(context);
    afterglow(context, 0, WIDTH * 0.62);
    stroke(context, crackPath(random, [WIDTH * 0.08, -6], 0.95, HEIGHT * 1.5), 3, 0.95);
    stroke(context, crackPath(random, [WIDTH * 0.98, HEIGHT * 0.12], 2.6, WIDTH * 1.1), 2.4, 0.9);
    impact(context, random, WIDTH * 0.46, HEIGHT * 0.58, 7, WIDTH * 0.34);
  },
  // 3: 한가운데가 깨지고 가로로 색 줄이 남은 화면
  (context, random) => {
    glass(context);
    bleed(context, random, HEIGHT * 0.12, HEIGHT * 0.5, false, 7);
    blotch(context, random, WIDTH * 0.52, HEIGHT * 0.5, 88);
    impact(context, random, WIDTH * 0.5, HEIGHT * 0.5, 16, WIDTH * 0.7);
  },
];

/** 무늬마다 텍스처 하나(BROKEN_PATTERNS장). 쓰는 쪽에서 dispose합니다. */
export function createBrokenTextures(): CanvasTexture[] {
  return Array.from({ length: BROKEN_PATTERNS }, (_, pattern) => {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d");
    if (context) PATTERNS[pattern % PATTERNS.length](context, seededRandom(4201 + pattern * 97));
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  });
}
