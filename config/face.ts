// 사람 모형의 얼굴(선 눈·입). 머리 기준 좌표(m): 사람들은 Head 노드, 캐릭터·GUIDE는 Head 뼈. 얼굴 정점은 모두 머리만 따라가므로
// (가중치 1, assets-src/face-measure.mjs로 확인) 머리에 붙인 선이 움직여도 얼굴과 어긋나지 않습니다.
// 자리는 face-measure.mjs의 앞면 측정과 정면 사진(머리 기준 높이 비율)으로 정한 [추정]입니다. 모델을 다시 만들면 다시 잽니다.
// node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

export interface FaceLayout {
  /** 두 눈의 가운데에서 한쪽 눈까지(m) */
  eyeX: number;
  eyeY: number;
  /** 눈 자리의 앞면 z(m). 선은 이보다 FACE.lift만큼 앞에 섭니다 */
  eyeZ: number;
  /** 입의 높이. null이면 입이 없음(캐릭터는 마스크가 가림) */
  mouthY: number | null;
  mouthZ: number;
}

export const FACE = {
  /** 선의 색(내장 meshBasicMaterial, 빛을 받지 않아 밤에도 같은 짙은 색) */
  color: "#241d19",
  /** 선 눈: 가로로 긴 얇은 막대(폭·높이 m), 바깥 끝을 살짝 내림(rad) */
  eye: { width: 0.017, height: 0.0034, droop: 0.12 },
  /** 입: 가로 막대 */
  mouth: { width: 0.019, height: 0.0028 },
  /** 앞면에서 띄우는 거리와 막대 두께(m). 두께의 반은 표면 안으로 들어가 각도가 바뀌어도 뜨지 않음 */
  lift: 0.0012,
  depth: 0.006,
  /** 둥근 얼굴을 따라 눈을 바깥쪽으로 돌리는 각(rad) */
  turn: 0.3,
  /** 갇혀 있던 사람들(human_crowd). 텍스처에 그려졌던 점 눈은 지웠습니다(assets-src/build-web.mjs의 eraseCrowdEyes) */
  crowd: { eyeX: 0.029, eyeY: 0.074, eyeZ: 0.079, mouthY: 0.048, mouthZ: 0.085 },
  /** GUIDE(guide_skinned): 후드 안의 얼굴 */
  guide: { eyeX: 0.028, eyeY: 0.058, eyeZ: 0.083, mouthY: 0.032, mouthZ: 0.086 },
  /** 사용자 캐릭터(hero_skinned): 앞머리와 마스크 사이 좁은 띠에 눈만 */
  hero: { eyeX: 0.028, eyeY: 0.041, eyeZ: 0.086, mouthY: null, mouthZ: 0 },
} as const satisfies Record<string, unknown> & { crowd: FaceLayout; guide: FaceLayout; hero: FaceLayout };
