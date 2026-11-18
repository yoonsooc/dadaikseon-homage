# GRID SYSTEM

비스듬히 쌓인 CRT 모니터 군집을 탐색하는 3D 인터랙티브 포트폴리오·블로그 샘플입니다. 요구사항은 [PRD.md](PRD.md), 코딩 규칙은 [AGENTS.md](AGENTS.md), 단계별 구현 기록은 [docs/report/](docs/report/)에 있습니다.

## 실행

```bash
npm install
npm run dev        # 개발 서버 (http://localhost:3000)
npm run build      # 프로덕션 빌드
npm run start      # 빌드 결과 실행
npx tsc --noEmit   # 타입 검사 (처음이라면 npm run typecheck)
npm run lint
npm test           # lib/youtube.ts 단위 테스트
```

주소 뒤에 `?renderer=webgl`을 붙이면 WebGPU를 쓸 수 있는 브라우저에서도 WebGL2 대체 경로로 렌더링합니다.

## 조작

- 드래그: 군집 회전 / 휠·핀치: 확대
- 모니터 클릭 또는 우측 상단 `≡ Menu`: 초점 이동. 블로그·프로젝트·소개 모니터는 글 패널도 열립니다.
- `ESC`: 열린 것부터 한 단계씩 닫기(대화상자 → 메뉴 → 글 패널 → 초점)
- 좌측 하단 `▶ Feed URL`: 선택한 모니터에 YouTube 영상 지정

## 내용 바꾸기

| 바꾸고 싶은 것 | 고칠 곳 |
| --- | --- |
| 모니터 위치·회전·크기, 기본 영상, 강조색 | `config/monitors.ts` |
| 글 추가·수정 | `content/posts/*.mdx` (frontmatter의 `featuredMonitorId`로 모니터에 연결) |
| 개요 카메라 시점 | `config/monitors.ts`의 `OVERVIEW_CAMERA` |
| 글 패널 폭 | `config/layout.ts` |
| HUD 문구·배지 | `components/ui/HudOverlay.tsx` |

## 구조

```text
app/                    레이아웃(유지되는 캔버스 + HUD), 메인, /posts/[slug]
components/canvas/      3D 장면: 렌더러·조명, CRT 모니터, 카메라, 초점 계산
components/ui/          2D: HUD, 글 패널, 영상 주소 대화상자
config/                 모니터 배치와 화면 배치 상수
content/posts/          MDX 글
lib/                    YouTube 주소 파서, MDX 로더, 상태 스토어, 내비게이션 훅
docs/report/            Phase 1~4 보고서
```
