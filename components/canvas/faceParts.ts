import { BoxGeometry, BufferGeometry, Euler, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FACE, type FaceLayout } from "@/config/face";
import { facePieces } from "@/lib/face";

// 사람 모형의 얼굴(선 눈·입) 지오메트리와 재질. 조각의 자리는 lib/face(값 config/face)이고, 여기서는 막대들을 지오메트리 하나로 합칩니다.
// 머리 기준 좌표라 캐릭터·GUIDE는 Head 뼈의 자식으로(skinnedFigure), 사람들은 머리 부품과 같은 인스턴스 행렬로(People) 그립니다.
// 그리기는 모형마다 1번(사람들은 모두 합쳐 1번). 재질은 내장 meshBasicMaterial 하나를 함께 씁니다.

const cache = new Map<FaceLayout, BufferGeometry>();

/** 얼굴 지오메트리(같은 배치면 한 번만 만듦) */
export function faceGeometry(layout: FaceLayout): BufferGeometry {
  const known = cache.get(layout);
  if (known) return known;
  const m = new Matrix4();
  const parts = facePieces(layout).map((piece) => {
    const box = new BoxGeometry(piece.width, piece.height, piece.depth);
    box.deleteAttribute("uv");
    box.applyMatrix4(m.compose(new Vector3(piece.x, piece.y, piece.z), new Quaternion().setFromEuler(new Euler(0, piece.yaw, piece.roll, "YXZ")), new Vector3(1, 1, 1)));
    return box;
  });
  const merged = mergeGeometries(parts) ?? new BufferGeometry();
  parts.forEach((part) => part.dispose());
  cache.set(layout, merged);
  return merged;
}

/** 얼굴 선의 재질(모두 함께 씀) */
export const FACE_MATERIAL = new MeshBasicMaterial({ color: FACE.color });
