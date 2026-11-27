/** 필드 TV의 처음 화면 종류. gradient는 텍스처 화면, youtube는 썸네일(줌인하면 재생)입니다. */
export type MonitorScreenType = 'gradient' | 'youtube';

export interface MonitorConfig {
  id: string;
  codeName: string; // Y2K HUD 표시용 코드명 (예: FLD_01)
  label: string;    // 화면 제목
  screen: MonitorScreenType;
  /** screen이 'gradient'일 때 띄울 gradient(content/gradients의 파일 이름에서 gradient_를 뗀 값) */
  gradientId?: string;
  position: [number, number, number];
  rotation: [number, number, number]; // 라디안(Radian) 단위 [X, Y, Z]
  scale: number;
  defaultVideoId: string; // 영상 TV의 기본 유튜브 영상 ID(gradient TV는 Feed URL로 영상을 지정하기 전까지 쓰지 않음)
  accentColor: string;    // HUD 및 반사광 포인트 컬러
  focusDistance: number;  // 줌인할 때 카메라가 화면 정면에서 떨어지는 거리
  /** 이 TV가 속한 묶음(FIELD_CLUSTERS의 id, Phase 16b) */
  cluster?: string;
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

/**
 * 필드 TV의 낮은 받침(Phase 16b). 묶음의 TV마다 하나씩, 섀시 발자국보다 margin(m)씩 넓은 높이 height(m)의 판이고 TV는 그 위에 섭니다.
 * 받침은 TV의 충돌 상자 안쪽과 거의 같아 따로 충돌체를 두지 않습니다(TV 상자가 막음). 높이를 올려도 윗면은 더블점프(약 1.3m) 안입니다.
 */
export const FIELD_STAND = { height: 0.12, margin: 0.08 } as const;

/** 받침 위에 세운 TV의 중심 좌표. 원점이 섀시 중심이라 받침 높이 + 섀시 높이의 절반만큼 올립니다. */
function onStand(x: number, z: number, scale: number): [number, number, number] {
  return [x, FIELD_STAND.height + (CHASSIS_SIZE[1] * scale) / 2, z];
}

type ClusterMember = Pick<MonitorConfig, 'id' | 'codeName' | 'label' | 'screen' | 'gradientId' | 'scale' | 'defaultVideoId' | 'accentColor'> & {
  /** 묶음 안의 자리: 0이 가운데, -1·1이 양옆(묶음을 바라볼 때 왼쪽이 -1) */
  slot: -1 | 0 | 1;
};

export interface FieldClusterConfig {
  id: string;
  /** 타워 축에서 본 방위(라디안, atan2(x, z): 0이 +z, π/2가 +x) */
  azimuth: number;
  /** 축에서 가운데 TV까지의 거리(m) */
  radius: number;
  /** 축에서 이 묶음을 바라보는 자리(받침 둘레의 걷는 길 위)까지의 거리(m). 묶음의 TV는 모두 이 자리를 봅니다. */
  viewRadius: number;
  /** 바닥 빛 웅덩이(components/canvas/MonitorCluster): 반지름(m)과 밝기의 상한 */
  pool: { reach: number; peak: number };
  members: ClusterMember[];
}

/** 묶음 안의 배치: 양옆 TV의 가로 간격(m, 사이로 걸어 지날 수 있게)과 바깥쪽으로 물러난 거리(m, 얕은 호) */
export const FIELD_CLUSTER_LAYOUT = { spread: 2.3, setback: 0.4 } as const;

// 필드 TV(Phase 16b에 다시 묶음). 전에는 여섯 대가 시작 지점 앞과 반지름 약 20m 둘레에 한 대씩 흩어져 있어 눈에 띄지 않았습니다.
// 이제 세 대씩 묶음 셋이 받침(바깥 끝 약 12.4m) 둘레를 120°마다 둘러서고, 묶음의 화면은 받침 둘레의 걷는 길(반지름 12.8m, 받침 바로 밖)을 봅니다.
// 탑을 한 바퀴 돌면 묶음 셋을 차례로 지나고, 묶음 앞에 서면 가운데의 YouTube 화면과 양옆의 gradient 화면이 함께 보입니다.
// - 가운데 TV는 원작 홀 벽(16m) 밖에 서야 해서 radius는 18m입니다(홀 시기의 인트로 경로가 필드 TV를 지나지 않음, lib/intro.test).
// - 충돌 판정이 "세로 기둥"을 전제하므로 회전은 Y축(요)만 씁니다. 화면은 로컬 +Z를 향합니다.
// - scale은 1.2를 넘기지 않습니다(받침을 더한 윗면이 더블점프 높이 약 1.3m 안에 들어와야 합니다).
// - NPC가 평소 서는 자리(받침 위 -z, 방위 π)와 겹치지 않게 묶음의 방위는 π에서 0.6rad 넘게 떨어져 있습니다.
export const FIELD_CLUSTERS: FieldClusterConfig[] = [
  {
    id: 'north',
    azimuth: 0.45,
    radius: 18,
    viewRadius: 12.8,
    pool: { reach: 4.2, peak: 0.5 },
    members: [
      {
        slot: 0,
        id: 'mon-left',
        codeName: 'FLD_02 // NORTH',
        label: 'FIELD MONITOR 02',
        screen: 'youtube',
        scale: 1.2,
        // Blender 오픈 무비(Big Buck Bunny). 처음 값 'jfKfPfyJRdk'는 종료된 라이브 스트림이라 재생되지 않았습니다.
        defaultVideoId: 'aqz-KE-bpKQ',
        accentColor: '#ef4444',
      },
      {
        slot: -1,
        id: 'mon-front',
        codeName: 'FLD_01 // NORTH-W',
        label: 'FIELD MONITOR 01',
        screen: 'gradient',
        gradientId: 'halo',
        scale: 1.05,
        defaultVideoId: 'DWcJFNfaw9c',
        accentColor: '#2dd4bf',
      },
      {
        slot: 1,
        id: 'mon-right',
        codeName: 'FLD_03 // NORTH-E',
        label: 'FIELD MONITOR 03',
        screen: 'gradient',
        gradientId: 'rays',
        scale: 1.05,
        defaultVideoId: '5qap5aO4i9A',
        accentColor: '#e5e7eb',
      },
    ],
  },
  {
    id: 'east',
    azimuth: 0.45 + (2 * Math.PI) / 3,
    radius: 18,
    viewRadius: 12.8,
    pool: { reach: 4.2, peak: 0.5 },
    members: [
      {
        slot: 0,
        id: 'mon-back',
        codeName: 'FLD_06 // EAST',
        label: 'FIELD MONITOR 06',
        screen: 'youtube',
        scale: 1.2,
        defaultVideoId: 'eRsGyueVLvQ', // Sintel. 처음 값 '5qap5aO4i9A'는 종료된 라이브 스트림이라 화면이 검게만 나옴
        accentColor: '#38bdf8',
      },
      {
        slot: -1,
        id: 'mon-east',
        codeName: 'FLD_04 // EAST-N',
        label: 'FIELD MONITOR 04',
        screen: 'gradient',
        gradientId: 'plasma',
        scale: 1.05,
        defaultVideoId: 'WhWc3b3KhnY', // Spring. 처음 값 'rUxyKA_-grg'는 종료된 라이브 스트림
        accentColor: '#a3e635',
      },
      {
        slot: 1,
        id: 'mon-beam',
        codeName: 'FLD_07 // EAST-S',
        label: 'FIELD MONITOR 07',
        screen: 'gradient',
        gradientId: 'beam',
        scale: 1.05,
        defaultVideoId: 'WhWc3b3KhnY',
        accentColor: '#f59e0b',
      },
    ],
  },
  {
    id: 'west',
    azimuth: 0.45 - (2 * Math.PI) / 3,
    radius: 18,
    viewRadius: 12.8,
    pool: { reach: 4.2, peak: 0.5 },
    members: [
      {
        slot: 0,
        id: 'mon-west',
        codeName: 'FLD_05 // WEST',
        label: 'FIELD MONITOR 05',
        screen: 'youtube',
        scale: 1.2,
        defaultVideoId: 'R6MlUcmOul8', // Tears of Steel. 처음 값 'jfKfPfyJRdk'는 종료된 라이브 스트림
        accentColor: '#f43f5e',
      },
      {
        slot: -1,
        id: 'mon-cells',
        codeName: 'FLD_08 // WEST-S',
        label: 'FIELD MONITOR 08',
        screen: 'gradient',
        gradientId: 'cells',
        scale: 1.05,
        defaultVideoId: 'R6MlUcmOul8',
        accentColor: '#c084fc',
      },
      {
        slot: 1,
        id: 'mon-fluids',
        codeName: 'FLD_09 // WEST-N',
        label: 'FIELD MONITOR 09',
        screen: 'gradient',
        gradientId: 'fluids',
        scale: 1.05,
        defaultVideoId: 'DWcJFNfaw9c',
        accentColor: '#22d3ee',
      },
    ],
  },
];

/** 묶음을 바라보는 자리(바닥) */
export function clusterViewPoint(cluster: Pick<FieldClusterConfig, 'azimuth' | 'viewRadius'>): { x: number; z: number } {
  return { x: Math.sin(cluster.azimuth) * cluster.viewRadius, z: Math.cos(cluster.azimuth) * cluster.viewRadius };
}

/** 묶음 안 한 자리의 TV 배치: 가운데는 radius에, 양옆은 가로로 spread만큼 비켜 setback만큼 바깥에 서고, 모두 바라보는 자리를 봅니다. */
function placeMember(cluster: FieldClusterConfig, member: ClusterMember): MonitorConfig {
  const outX = Math.sin(cluster.azimuth);
  const outZ = Math.cos(cluster.azimuth);
  // 묶음을 바라볼 때(바깥을 볼 때) 왼쪽 = 바깥 방향을 시계 방향으로 90° 돌린 쪽
  const leftX = -outZ;
  const leftZ = outX;
  const back = member.slot === 0 ? 0 : FIELD_CLUSTER_LAYOUT.setback;
  const side = -member.slot * FIELD_CLUSTER_LAYOUT.spread;
  const x = outX * (cluster.radius + back) + leftX * side;
  const z = outZ * (cluster.radius + back) + leftZ * side;
  const view = clusterViewPoint(cluster);
  const { slot: _slot, ...rest } = member;
  void _slot;
  return {
    ...rest,
    cluster: cluster.id,
    position: onStand(x, z, member.scale),
    rotation: [0, Math.atan2(view.x - x, view.z - z), 0],
    focusDistance: Math.round(1.4 * member.scale * 100) / 100,
  };
}

// 캐릭터는 원작 홀 안에서 시작하고, 미래 세계에서는 받침 둘레를 걸어 묶음을 지납니다.
export const INITIAL_MONITORS: MonitorConfig[] = FIELD_CLUSTERS.flatMap((cluster) => cluster.members.map((member) => placeMember(cluster, member)));

// 화면에 들어가는 DOM의 CSS 픽셀 크기. 3D 화면 개구부와 같은 4:3 비율이어야 합니다.
export const SCREEN_PIXELS = { width: 640, height: 480 } as const;
