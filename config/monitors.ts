export type MonitorActionType = 'youtube' | 'blog' | 'projects' | 'about';

export interface MonitorConfig {
  id: string;
  codeName: string; // Y2K HUD 표시용 코드명 (예: MON_01)
  label: string;    // 화면 제목
  actionType: MonitorActionType;
  position: [number, number, number];
  rotation: [number, number, number]; // 라디안(Radian) 단위 [X, Y, Z]
  scale: number;
  defaultVideoId: string; // 기본 재생할 유튜브 영상 ID
  accentColor: string;    // HUD 및 반사광 포인트 컬러
  focusDistance: number;  // 클릭 시 카메라가 정면으로 다가갈 거리
}

export const INITIAL_MONITORS: MonitorConfig[] = [
  {
    // 1. 전경 메인 모니터 (이미지 좌측 하단~중앙의 가장 크고 붉은 화면)
    id: 'mon-main',
    codeName: 'SYS_01 // FEATURED',
    label: 'FEATURED SHOWCASE',
    actionType: 'youtube',
    position: [-0.38, -0.35, 0.65],
    rotation: [-0.18, 0.42, 0.14],
    scale: 1.18,
    // 원하는 대표 프로젝트 데모 유튜브 ID로 교체.
    // 처음 값 'jfKfPfyJRdk'는 종료된 라이브 스트림이라 재생되지 않아 Blender 오픈 무비(Big Buck Bunny)로 바꿨습니다.
    defaultVideoId: 'aqz-KE-bpKQ',
    accentColor: '#ef4444',
    focusDistance: 1.65,
  },
  {
    // 2. 우측 하단 전경 모니터 (이미지 우측 아래의 흑백 기하학 화면)
    id: 'mon-blog',
    codeName: 'SYS_02 // ARCHIVE',
    label: 'TECH BLOG & LOGS',
    actionType: 'blog',
    position: [0.98, -0.68, 0.15],
    rotation: [-0.12, -0.36, -0.16],
    scale: 0.96,
    defaultVideoId: '5qap5aO4i9A',
    accentColor: '#e5e7eb',
    focusDistance: 1.5,
  },
  {
    // 3. 우측 중단 후면 모니터 (메인 모니터 뒤로 살짝 겹쳐 보이는 청록색 화면)
    id: 'mon-projects',
    codeName: 'SYS_03 // WORKS',
    label: 'PROJECT INDEX',
    actionType: 'projects',
    position: [0.68, 0.42, -0.55],
    rotation: [0.14, -0.28, -0.09],
    scale: 1.02,
    defaultVideoId: 'DWcJFNfaw9c',
    accentColor: '#2dd4bf',
    focusDistance: 1.55,
  },
  {
    // 4. 상단 후면 모니터 (메인 모니터 위쪽으로 삐져나온 화면)
    id: 'mon-about',
    codeName: 'SYS_04 // PROFILE',
    label: 'ABOUT & STACK',
    actionType: 'about',
    position: [-0.42, 0.88, -0.85],
    rotation: [0.24, 0.31, 0.19],
    scale: 0.86,
    defaultVideoId: 'WhWc3b3KhnY', // Spring. 처음 값 'rUxyKA_-grg'는 종료된 라이브 스트림
    accentColor: '#a3e635',
    focusDistance: 1.45,
  },
  {
    // 5. 좌측 외곽 하단 모니터 (이미지 맨 왼쪽 가장자리에 잘려 보이는 화면)
    id: 'mon-sub-left',
    codeName: 'SYS_05 // LABS',
    label: '3DGS & SHADER LAB',
    actionType: 'youtube',
    position: [-1.65, -0.82, -0.25],
    rotation: [-0.15, 0.55, 0.22],
    scale: 0.82,
    defaultVideoId: 'R6MlUcmOul8', // Tears of Steel. 처음 값 'jfKfPfyJRdk'는 종료된 라이브 스트림
    accentColor: '#f43f5e',
    focusDistance: 1.4,
  },
  {
    // 6. 우측 외곽 구석 모니터 (이미지 맨 오른쪽 아래에 살짝 걸친 파란 화면)
    id: 'mon-sub-right',
    codeName: 'SYS_06 // LINKS',
    label: 'GITHUB & CONTACT',
    actionType: 'youtube',
    position: [1.85, -0.95, -0.45],
    rotation: [-0.08, -0.48, -0.21],
    scale: 0.72,
    defaultVideoId: 'eRsGyueVLvQ', // Sintel. 처음 값 '5qap5aO4i9A'는 종료된 라이브 스트림이라 화면이 검게만 나옴
    accentColor: '#38bdf8',
    focusDistance: 1.35,
  },
];

// 초기 Overview 카메라 세팅 (레퍼런스 이미지와 동일한 화각 및 시점)
export const OVERVIEW_CAMERA = {
  position: [0.35, -0.25, 3.65] as [number, number, number],
  target: [0.05, -0.1, 0.0] as [number, number, number],
  fov: 42,
};

// CRT 섀시의 기준 치수(월드 단위, scale = 1 기준). 모든 모니터가 같은 형상을 공유하고
// 개별 크기는 MonitorConfig.scale로만 달라집니다.
export const CRT_DIMENSIONS = {
  screenWidth: 0.96,  // 4:3 화면 개구부
  screenHeight: 0.72,
  bezelSide: 0.07,    // 좌·우·상단 베젤 두께
  bezelChin: 0.13,    // 하단 베젤(전원 LED와 버튼이 놓이는 턱)
  bezelDepth: 0.07,   // 베젤 돌출 깊이 = 화면이 프레임 안쪽으로 들어간 깊이
  bodyDepth: 0.86,
} as const;

// 섀시 바깥 치수 [폭, 높이, 깊이]. 모니터 로컬 좌표의 원점이 이 상자의 중심입니다.
export const CHASSIS_SIZE: [number, number, number] = [
  CRT_DIMENSIONS.screenWidth + CRT_DIMENSIONS.bezelSide * 2,
  CRT_DIMENSIONS.screenHeight + CRT_DIMENSIONS.bezelSide + CRT_DIMENSIONS.bezelChin,
  CRT_DIMENSIONS.bodyDepth + CRT_DIMENSIONS.bezelDepth,
];

// 모니터 로컬 좌표에서 화면 개구부의 중심. 원점은 섀시 중심이고 +Z가 화면 정면입니다.
// 턱(bezelChin)이 두꺼운 만큼 화면이 위로 치우치고, 베젤 깊이만큼 안쪽으로 들어갑니다.
export const SCREEN_CENTER: [number, number, number] = [
  0,
  (CRT_DIMENSIONS.bezelChin - CRT_DIMENSIONS.bezelSide) / 2,
  (CRT_DIMENSIONS.bodyDepth - CRT_DIMENSIONS.bezelDepth) / 2,
];

// 화면에 들어가는 DOM의 CSS 픽셀 크기. 3D 화면 개구부와 같은 4:3 비율이어야 합니다.
export const SCREEN_PIXELS = { width: 640, height: 480 } as const;
