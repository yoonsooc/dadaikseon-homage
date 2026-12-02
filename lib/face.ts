// 얼굴(선 눈·입)의 조각: 머리 기준 좌표의 얇은 막대 목록. 그리는 쪽(components/canvas/faceParts)이 이 목록으로 지오메트리 하나를 만듭니다.
// node --test로 검증하므로 상대 경로 .ts만 import합니다.
import { FACE, type FaceLayout } from "../config/face.ts";

/** 막대 하나: 가운데 자리, 크기(폭·높이·두께), Y축 회전(얼굴을 따라 돎), Z축 회전(눈꼬리) */
export interface FacePiece {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  yaw: number;
  roll: number;
}

/** 눈 둘(왼쪽·오른쪽)과 입(있으면). 막대의 가운데는 앞면 + lift − 두께의 반 앞이라 반은 표면 안에 묻힘 */
export function facePieces(layout: FaceLayout, config = FACE): FacePiece[] {
  const z = (surface: number) => surface + config.lift;
  const eyes = [-1, 1].map((side) => ({
    x: side * layout.eyeX,
    y: layout.eyeY,
    z: z(layout.eyeZ),
    width: config.eye.width,
    height: config.eye.height,
    depth: config.depth,
    yaw: side * config.turn,
    roll: -side * config.eye.droop,
  }));
  if (layout.mouthY === null) return eyes;
  return [...eyes, { x: 0, y: layout.mouthY, z: z(layout.mouthZ), width: config.mouth.width, height: config.mouth.height, depth: config.depth, yaw: 0, roll: 0 }];
}
