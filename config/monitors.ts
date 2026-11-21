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
  focusDistance: number;  // 줌인할 때 카메라가 화면 정면에서 떨어지는 거리
}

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

/** 바닥(y = 0)에 세운 TV의 중심 좌표. 원점이 섀시 중심이라 높이의 절반만큼 올립니다. */
function onGround(x: number, z: number, scale: number): [number, number, number] {
  return [x, (CHASSIS_SIZE[1] * scale) / 2, z];
}

// 필드에 흩어 놓은 TV. 캐릭터는 (0, 36)에서 -Z(원점 쪽)를 보고 시작합니다.
// 앞의 세 대는 시작 지점 가까이에, 옆과 뒤의 세 대는 타워(밑반지름 8.6m)의 축에서 약 16m 떨어진 둘레에 있습니다.
// 충돌 판정이 "세로 기둥"을 전제하므로 회전은 Y축(요)만 씁니다. 화면은 로컬 +Z를 향합니다.
// scale은 1.2를 넘기지 않습니다(윗면이 더블점프 높이 약 1.3m 안에 들어와야 합니다).
export const INITIAL_MONITORS: MonitorConfig[] = [
  {
    // 시작 지점 정면에 서 있는 첫 화면
    id: 'mon-projects',
    codeName: 'SYS_03 // WORKS',
    label: 'PROJECT INDEX',
    actionType: 'projects',
    position: onGround(0, 30.4, 1.15),
    rotation: [0, 0, 0],
    scale: 1.15,
    defaultVideoId: 'DWcJFNfaw9c',
    accentColor: '#2dd4bf',
    focusDistance: 1.6,
  },
  {
    // 시작 지점에서 왼쪽 앞. 대표 프로젝트 데모 영상
    id: 'mon-main',
    codeName: 'SYS_01 // FEATURED',
    label: 'FEATURED SHOWCASE',
    actionType: 'youtube',
    position: onGround(-4.6, 28.6, 1.2),
    rotation: [0, 0.75, 0],
    scale: 1.2,
    // 원하는 대표 프로젝트 데모 유튜브 ID로 교체.
    // 처음 값 'jfKfPfyJRdk'는 종료된 라이브 스트림이라 재생되지 않아 Blender 오픈 무비(Big Buck Bunny)로 바꿨습니다.
    defaultVideoId: 'aqz-KE-bpKQ',
    accentColor: '#ef4444',
    focusDistance: 1.68,
  },
  {
    // 시작 지점에서 오른쪽 앞
    id: 'mon-blog',
    codeName: 'SYS_02 // ARCHIVE',
    label: 'TECH BLOG & LOGS',
    actionType: 'blog',
    position: onGround(4.2, 29.4, 1.05),
    rotation: [0, -0.6, 0],
    scale: 1.05,
    defaultVideoId: '5qap5aO4i9A',
    accentColor: '#e5e7eb',
    focusDistance: 1.47,
  },
  {
    // 오른쪽 측면
    id: 'mon-about',
    codeName: 'SYS_04 // PROFILE',
    label: 'ABOUT & STACK',
    actionType: 'about',
    position: onGround(16, -1.7, 1),
    rotation: [0, -1.0, 0],
    scale: 1,
    defaultVideoId: 'WhWc3b3KhnY', // Spring. 처음 값 'rUxyKA_-grg'는 종료된 라이브 스트림
    accentColor: '#a3e635',
    focusDistance: 1.4,
  },
  {
    // 왼쪽 측면
    id: 'mon-sub-left',
    codeName: 'SYS_05 // LABS',
    label: '3DGS & SHADER LAB',
    actionType: 'youtube',
    position: onGround(-15.6, -3.3, 1),
    rotation: [0, 1.1, 0],
    scale: 1,
    defaultVideoId: 'R6MlUcmOul8', // Tears of Steel. 처음 값 'jfKfPfyJRdk'는 종료된 라이브 스트림
    accentColor: '#f43f5e',
    focusDistance: 1.4,
  },
  {
    // 중앙 뒤편. 바깥(뒤쪽)을 보고 있어 한 바퀴 돌아가야 화면이 보입니다.
    id: 'mon-sub-right',
    codeName: 'SYS_06 // LINKS',
    label: 'GITHUB & CONTACT',
    actionType: 'youtube',
    position: onGround(3, -15.7, 1),
    rotation: [0, 2.95, 0],
    scale: 1,
    defaultVideoId: 'eRsGyueVLvQ', // Sintel. 처음 값 '5qap5aO4i9A'는 종료된 라이브 스트림이라 화면이 검게만 나옴
    accentColor: '#38bdf8',
    focusDistance: 1.4,
  },
];

// 화면에 들어가는 DOM의 CSS 픽셀 크기. 3D 화면 개구부와 같은 4:3 비율이어야 합니다.
export const SCREEN_PIXELS = { width: 640, height: 480 } as const;
