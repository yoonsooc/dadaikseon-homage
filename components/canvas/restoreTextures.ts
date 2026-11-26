import { CanvasTexture, SRGBColorSpace } from "three";

// 복원(5c)의 그림 두 가지. 모두 캔버스에 한 번만 그리는 정지 그림이라 움직이지 않습니다(동작 줄이기와 상관없음).
// - 점검 화면: 수렴 점검용 격자와 가운데 원, 위쪽 색 막대(글자·로고 없음). 브라운관과 LCD가 같은 그림을 씁니다.
// - 번호표: TV마다 고유 번호(0001 ~ 1003)를 적은 작은 표. 한 장의 아틀라스(1024 × 1024, 칸 32 × 16)에 모두 그려 두고, 번호표 판마다
//   그 칸의 UV를 줍니다(번호표는 움직이지 않으므로 판을 합친 고정 지오메트리 하나).

export function createInspectTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#06080a";
  ctx.fillRect(0, 0, 256, 192);
  // 위쪽 색 막대
  const bars = ["#d8d8d8", "#d8d800", "#00d8d8", "#00d800", "#d800d8", "#d80000", "#0000d8"];
  bars.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect((i * 256) / bars.length, 0, 256 / bars.length + 1, 26);
  });
  // 격자
  ctx.strokeStyle = "#e8e8e8";
  ctx.lineWidth = 2;
  for (let x = 16; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 30);
    ctx.lineTo(x, 192);
    ctx.stroke();
  }
  for (let y = 46; y < 192; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  // 가운데 원과 십자
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 110, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(128, 60);
  ctx.lineTo(128, 160);
  ctx.moveTo(78, 110);
  ctx.lineTo(178, 110);
  ctx.stroke();
  // 아래쪽 회색 단계
  for (let i = 0; i < 8; i++) {
    const v = Math.round((i / 7) * 230);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(i * 32, 176, 32, 16);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** 번호표 아틀라스의 칸 수(가로 × 세로)와 칸 크기 */
export const TAG_GRID = { columns: 32, rows: 64, width: 32, height: 16 } as const;

/** 번호 n(0부터)의 칸 UV 사각형(u0, v0, u1, v1). v는 아래가 0 */
export function tagUv(n: number): [number, number, number, number] {
  const { columns, rows } = TAG_GRID;
  const cx = n % columns;
  const cy = Math.floor(n / columns);
  const pad = 0.5 / (columns * TAG_GRID.width);
  return [cx / columns + pad, 1 - (cy + 1) / rows + pad, (cx + 1) / columns - pad, 1 - cy / rows - pad];
}

export function createTagTexture(count: number): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const { columns, rows, width, height } = TAG_GRID;
  const canvas = document.createElement("canvas");
  canvas.width = columns * width;
  canvas.height = rows * height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 12px ui-monospace, Menlo, monospace";
  for (let n = 0; n < count; n++) {
    const x = (n % columns) * width;
    const y = Math.floor(n / columns) * height;
    ctx.fillStyle = "#efe6c4";
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = "#3b3324";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    ctx.fillStyle = "#1a1712";
    ctx.fillText(String(n + 1).padStart(4, "0"), x + width / 2, y + height / 2 + 0.5);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
