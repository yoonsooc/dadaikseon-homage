// 바닥·경사로·밟는 TV 상자의 표면 질감(Phase 14b). 텍스처는 assets-src/build-surfaces.mjs가 만들어 public/textures/에 두고
// (KTX2, 원본은 assets-src/textures/의 Poly Haven CC0 사진 텍스처와 코드로 만든 무늬), 앱은 components/canvas/surfaces.ts가 읽습니다.
// 반복 주기는 모두 미터입니다. 같은 텍스처를 여러 주기로 겹쳐(알베도 8m, 노멀 2m, 거칠기 5.7m, 큰 얼룩 47m) 반복이 눈에 띄지 않게 합니다.
// 이 파일은 빌드 스크립트(Node의 타입 지우기)도 읽으므로 다른 모듈을 가져오지 않습니다.

export const SURFACE = {
  /** 미래 세계의 광장 바닥: 연마한 콘크리트 판석(한 장 = 격자 한 칸)과 밝은 줄눈 */
  field: {
    /** 판석 한 장(m). 이전 격자 한 칸과 같아 속도·방향을 읽는 격자가 그대로 남습니다. */
    cell: 2,
    /** 알베도: 4 × 4장(8m)을 한 장에. 판석마다 원본의 다른 자리·방향·밝기를 씁니다. 휴대폰은 512 */
    albedo: { period: 8, size: 1024, liteSize: 512 },
    /** 노멀: 판석 한 장(2m). 가장자리의 줄눈 홈과 모서리 경사를 함께 굽습니다(휴대폰은 뺌). */
    normal: { period: 2, size: 512, scale: 0.85 },
    /** 거칠기(G): 판석과 어긋나는 주기라 반사가 판마다 같은 모양으로 반복되지 않습니다. */
    rough: { period: 5.7, size: 512 },
    /** 큰 얼룩(aoMap, R): 간접광과 환경 반사를 넓게 얼룩지게 합니다. 30~60m 거리의 반복을 깹니다. */
    macro: { period: 47, size: 256, intensity: 1 },
    /** 텍스처가 있을 때의 재질 값(거칠기는 맵 × 이 값). 텍스처가 없으면 config/hall의 HALL_REFLECT.future를 씁니다. */
    roughness: 1,
    metalness: 0.06,
    /** 알베도의 평균 색(sRGB). 이전 격자 텍스처의 바탕(#9ea4ad)과 같아 시각에 따른 색 곱하기(palette.ground)가 그대로 맞습니다. */
    base: [158, 164, 173],
  },
  /** 원작 홀의 갈색 마름모 타일: 테라초(박힌 돌 조각) 그림은 캔버스로, 미세한 굴곡은 공용 테라초 노멀로 */
  hall: {
    /** 캔버스 한 장에 담는 타일(가로·세로 2장씩) */
    tilesPerCanvas: 2,
    normal: { period: 0.9, scale: 0.55 },
    /** 거칠기 맵은 미래 바닥의 것을 다른 주기로 같이 씁니다(맵 × roughness ≈ 이전 0.24). */
    rough: { period: 3.1 },
    roughness: 0.42,
  },
  /** 나선 경사로의 걷는 면: 홀 바닥과 같은 테라초 집안(밝은 베이지) */
  ramp: {
    /** 캔버스 한 장이 덮는 길이(m) */
    period: 2.4,
    normal: { period: 0.9, scale: 0.45 },
    rough: { period: 3.7 },
    roughness: 1.35,
  },
  /** 공용 테라초 노멀(이음매 없이 반복) */
  terrazzo: { size: 512 },
  /**
   * 원작 홀의 거친 연베이지 벽과 천장: 뿜칠 미장. 그림은 캔버스(넓은 얼룩 + 알갱이), 굴곡은 공용 미장 노멀, 거칠기는 바닥의 맵을 함께 씁니다.
   * 미래 전환에 무너지는 조각(Collapse)도 같은 그림·노멀이라 깨지는 순간 재질이 바뀌지 않습니다.
   */
  plaster: {
    size: 512,
    /** 벽 그림 한 장이 덮는 길이(m)와 노멀 주기 */
    period: 4,
    normal: { period: 1.6, scale: 0.9 },
    rough: { period: 4.7 },
    /** 맵(0.22~0.92) × 이 값 → 대부분 0.6~1 */
    roughness: 1.5,
    /** 큰 얼룩(바닥의 field_macro를 짧은 주기로, 세기는 약하게) */
    macro: { period: 21, intensity: 0.6 },
    /** 천장 그림 한 장이 덮는 길이(m)와 그 안의 판 줄 간격(거푸집 판처럼 보이는 아주 가는 줄) */
    ceilingPeriod: 6,
    ceilingPanel: 3,
  },
  /**
   * 밟는 TV 상자(디딤돌·7b 복제·탈출 더미)의 몸: 768 × 256 아틀라스를 세 칸으로 나눠 uv1로 씁니다.
   * A(0~256) 옆면의 도장 금속, B(256~512) 윗면의 미끄럼 방지 결과 가운데 닳은 자리, C(512~768) 평평한 칸(앞 패널이 한 점을 씀).
   * casing_rough는 R = AO, G = 거칠기라 aoMap과 roughnessMap이 같은 텍스처입니다.
   */
  casing: { width: 768, height: 256, region: 256, normalScale: 1.3, panelRoughness: 0.42 },
} as const;

/** 표면 텍스처의 파일(public/ 아래). 이름은 assets-src/build-surfaces.mjs와 같아야 합니다. */
export const SURFACE_FILES = {
  fieldAlbedo: "/textures/field_albedo.ktx2",
  fieldAlbedoLite: "/textures/field_albedo_512.ktx2",
  fieldNormal: "/textures/field_normal.ktx2",
  fieldRough: "/textures/field_rough.ktx2",
  fieldMacro: "/textures/field_macro.ktx2",
  terrazzoNormal: "/textures/terrazzo_normal.ktx2",
  plasterNormal: "/textures/plaster_normal.ktx2",
  casingNormal: "/textures/casing_normal.ktx2",
  casingRough: "/textures/casing_rough.ktx2",
} as const;
