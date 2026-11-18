# PRD: GRID SYSTEM — 3D 인터랙티브 개발자 포트폴리오 및 블로그

## 1. 개요 및 비주얼 방향
- **콘셉트**: Y2K/사이버네틱 감성의 3D 포트폴리오 및 기술 블로그입니다. 비스듬히 기울고 서로 겹치는 무광 검정 CRT 모니터 군집이 메탈릭 그레이 스튜디오 공간(방사형 그라데이션 배경)에 떠 있습니다.
- **핵심 경험**: 방문자는 모니터 군집을 탐색하며 YouTube 영상, 프로젝트 데모, 블로그 미리보기를 봅니다. 모니터를 누르면 기울어진 화면 면의 법선 방향으로 카메라가 부드럽게 확대 정렬되어 화면과 상호작용하거나, 관련 MDX 블로그/프로젝트 패널을 엽니다.

## 2. 핵심 기능 및 요구사항

### F1. 3D CRT 모니터 군집 장면
- **모니터 메시**: 두껍고 안쪽으로 들어간 화면을 가진 큐브형 무광 검정 섀시와 네 면의 돌출 베젤을 만듭니다. 금속성 재질로 처리합니다.
- **배치**: 모니터 4~6대를 비대칭 대각선 군집으로 배치합니다. 각 모니터의 위치, 회전, 크기를 다르게 하여 서로 겹치게 합니다.
- **조명 및 분위기**: 스튜디오 환경광, 검은 베젤 가장자리를 강조하는 방향성 키/림 라이트, 은은한 깊이 안개를 적용합니다.

### F2. YouTube 및 동적 화면 시스템
- **URL 파서(`lib/youtube.ts`)**: 표준 `youtube.com`, 단축 `youtu.be`, Shorts URL을 받아 11자리 영상 ID를 추출합니다.
- **실시간 URL 입력 및 설정**: 중앙 설정 파일(`config/monitors.ts`)의 기본 모니터 피드를 지원합니다. 방문자 또는 데모 모드 사용자가 YouTube URL을 붙여 넣고 선택한 모니터에 실시간 지정할 수 있는 은은한 플로팅 UI를 제공합니다.
- **각도 의존 렌더링**: 모니터의 법선과 카메라 방향 벡터 내적을 `useFrame`에서 계산합니다. 사용자가 군집을 회전할 때 화면 밝기와 대각선 유리 반사 오버레이 불투명도를 조절합니다.

### F3. 카메라 초점 및 인터랙션 상태
- **개요 모드(기본)**: 부드럽게 감쇠되는 OrbitControls를 사용하고 극각/방위각을 제한하여 군집 뒤의 빈 공간으로 카메라가 들어가지 않게 합니다. 모니터에 커서를 올리면 베젤 가장자리를 강조하거나 `MON_01 // PROJECT DEMO` 같은 최소 HUD 라벨을 보여줍니다.
- **초점 모드(모니터 선택)**: 모니터를 누르면 CameraControls 또는 GSAP으로 카메라를 해당 모니터 화면의 로컬 법선 방향 정면으로 부드럽게 이동합니다. 선택한 모니터의 YouTube `<iframe>` 또는 인터랙티브 위젯에서만 `pointer-events`를 켭니다.
- **초점 해제**: `ESC` 또는 “초점 해제 / 그리드로” 버튼을 누르면 카메라가 개요 프리셋으로 부드럽게 돌아옵니다.

### F4. MDX 블로그 및 프로젝트 패널
- **콘텐츠 출처**: frontmatter(`title`, `date`, `tags`, `summary`, `featuredMonitorId`)가 있는 로컬 `.mdx` 파일을 `content/posts/`에 둡니다.
- **UI 표시**: 블로그 모니터 또는 우측 상단 Y2K HUD 메뉴를 누르면 구문 강조와 읽기 쉬운 타이포그래피를 갖춘 고대비 2D 슬라이드 패널/모달을 엽니다.
- **직접 URL**: `/posts/[slug]` 경로로 글에 직접 접근할 수 있어야 하며, SEO를 위해 3D 장면 위에 글이 표시되어야 합니다.

### F5. Y2K HUD 및 타이포그래피 오버레이
- **우측 상단 제목**: `GRID SYSTEM` 디스플레이 타이포그래피, 부제 메타데이터, 초기 2000년대 리듬 게임/사이버 그래픽에서 영감을 받은 모노스페이스 상태 배지를 제공합니다.
- **2D 빠른 메뉴**: 모바일 사용자나 표준 목록 탐색을 선호하는 사용자를 위한 접근 가능한 토글 메뉴를 제공합니다.

## 3. 기술 아키텍처 및 디렉터리 구조

```text
├── app/
│   ├── layout.tsx          # 유지되는 3D Canvas와 HUD 셸
│   ├── page.tsx            # 메인 3D 그리드 개요
│   └── posts/[slug]/
│       └── page.tsx        # 유지되는 3D 장면 위 SEO 친화적 MDX 글
├── components/
│   ├── canvas/
│   │   ├── SceneRoot.tsx       # Canvas 설정, WebGPU/WebGL 렌더러, 조명
│   │   ├── CrtMonitor.tsx      # 3D 베젤, 안쪽 HTML 화면, 반사광
│   │   ├── MonitorCluster.tsx  # 비대칭 다중 모니터 배치
│   │   └── CameraRig.tsx       # 개요 및 모니터별 초점 카메라 전환
│   └── ui/
│       ├── HudOverlay.tsx      # Y2K 타이포그래피와 빠른 탐색 메뉴
│       ├── UrlInputModal.tsx   # 실시간 YouTube URL 변경 UI
│       └── PostDrawer.tsx      # 읽기 쉬운 2D MDX 뷰어
├── config/
│   └── monitors.ts         # 위치, 회전, 크기, 기본 미디어 설정
├── content/
│   └── posts/              # 샘플 MDX 블로그 글
└── lib/
    ├── youtube.ts          # YouTube URL을 영상 ID로 파싱
    └── mdx.ts              # MDX 파일 로더와 frontmatter 파서
```

## 4. 구현 마일스톤

- **Phase 1: 프로젝트 골격 및 3D 장면 코어**
  - Next.js(App Router, TypeScript, Tailwind)를 초기화하고 `three`, `@types/three`, `@react-three/fiber`, `@react-three/drei`, `gsap`을 설치합니다.
  - 기울고 겹친 검정 CRT 큐브 구성과 대각선 화면 반사광을 갖춘 `SceneRoot`, `CrtMonitor`, `MonitorCluster`를 만듭니다.
- **Phase 2: YouTube 통합 및 카메라 초점 장치**
  - `lib/youtube.ts`와 `<Html transform occlude="blending">` 영상 화면을 구현합니다.
  - 카메라가 모니터의 기울어진 정면을 향하도록 `CameraRig`를 만들고, iframe 상호작용, `ESC`/초기화 조작, 실시간 YouTube URL 변경 기능을 추가합니다.
- **Phase 3: MDX 블로그 통합 및 Y2K HUD**
  - Y2K 타이포그래피와 2D 빠른 메뉴를 갖춘 `HudOverlay`를 추가합니다.
  - `content/posts/*.mdx`를 연결하는 `PostDrawer`와 `/posts/[slug]` 경로를 구현합니다.
- **Phase 4: 최적화 및 검증**
  - 모바일 화면에 맞춰 카메라 거리를 조정하고, 겹치는 모니터에서 `occlude="blending"` 동작을 확인합니다.
  - TypeScript 타입 검사와 프로덕션 빌드를 실행합니다.
