---
tags: [grid-system, report, 3d]
cssclasses: my_style_width_80
---

# Phase 2 보고서 — YouTube 통합 및 카메라 초점 장치

- 작성일: 2026-11-19
- 범위: [PRD](../../../PRD.md) 4장 Phase 2 (`lib/youtube.ts`, 영상 화면, `CameraRig`, iframe 상호작용, `ESC`/초기화, 실시간 URL 변경)
- 결과: 빌드·타입·린트·단위 테스트 통과. WebGPU와 WebGL2 양쪽에서 초점 전환과 영상 재생 확인

![개요 모드: 포스터가 걸린 모니터 군집](../assets/phase-2-overview.jpg)

## 1. 만든 것

| 파일 | 역할 |
| --- | --- |
| `lib/youtube.ts` | URL → 11자리 영상 ID 파서, 임베드 주소·썸네일 주소 생성 |
| `lib/youtube.test.ts` | 파서 단위 테스트 4건 (`npm test`, Node 내장 테스트 러너) |
| `lib/store.ts` | 호버·초점·활성화된 모니터·영상 지정 상태와 액션 추가 |
| `components/canvas/focus.ts` | 개요/초점 카메라 자세 계산, 초점 시야를 막는 모니터 판정 |
| `components/canvas/CameraRig.tsx` | 개요 모드 OrbitControls + GSAP 초점 전환 |
| `components/canvas/CrtMonitor.tsx` | 포스터/플레이어 화면, 포인터 이벤트 제어, 호버·클릭, 강조 테두리, 비켜나는 애니메이션 |
| `components/canvas/MonitorCluster.tsx` | 초점 모니터를 가리는 모니터 계산 후 각 모니터에 전달 |
| `components/ui/HudOverlay.tsx` | 대상 모니터 라벨, "초점 해제 / 그리드로" 버튼, `ESC` 처리 (Phase 3에서 확장) |
| `components/ui/UrlInputModal.tsx` | YouTube 주소를 붙여 넣어 선택한 모니터에 지정하는 플로팅 대화상자 |

## 2. 동작 요약

### 화면: 포스터 → 플레이어
- 처음에는 모든 모니터가 YouTube 썸네일(포스터)만 보여 줍니다. 첫 화면에서 플레이어 6개를 동시에 불러오지 않기 위해서입니다.
- `youtube` 유형 모니터에 초점을 맞추거나 어떤 모니터에든 영상을 지정하면 그때 iframe을 마운트합니다. 한 번 켜진 플레이어는 개요로 돌아가도 계속 재생됩니다.
- 임베드는 `youtube-nocookie.com`, 음소거 자동 재생(`autoplay=1&mute=1&playsinline=1`)입니다. 초점을 떠나면 `postMessage`로 음소거 명령을 보내, 방문자가 켠 소리가 조작할 수 없는 화면에서 계속 나지 않게 합니다.
- 화면은 4:3이고 16:9 영상은 YouTube 플레이어가 위아래를 검게 채웁니다. 썸네일도 4:3(`hqdefault.jpg`)을 씁니다. 썸네일이 없으면 Phase 1의 테스트 패턴이 대신 보입니다.

### 포인터 이벤트 (AGENTS.md 3장)
- 초점이 아닌 화면은 drei `<Html>`의 `pointerEvents="none"`, iframe의 `pointer-events: none`, 화면 루트의 `inert`가 모두 걸려 있습니다. `inert`는 키보드 탭 이동이 보이지 않는 iframe으로 들어가는 것도 막습니다.
- 초점 모니터만 세 가지가 풀립니다.

### 카메라
- **개요 모드**: OrbitControls(감쇠 0.07, 팬 비활성). 방위각 −0.85~0.95rad, 극각 1.05~2.0rad, 거리 2.6~6으로 제한해 군집 뒤로 넘어가지 않습니다.
- **초점 모드**: 화면 중심에서 법선 방향으로 `focusDistance`만큼 떨어진 곳에 카메라를 두고, 카메라 회전을 모니터 회전과 같게 맞춥니다. Z축 기울기까지 따라가므로 기울어진 화면이 뷰포트에 반듯하게 정렬됩니다.
- **전환**: GSAP(`power3.inOut`, 1.15초)은 진행률 숫자 하나만 움직이고, 실제 카메라 위치(lerp)·회전(slerp) 갱신은 `useFrame`에서 합니다. `prefers-reduced-motion`이면 즉시 이동합니다.
- **초점 해제**: `ESC` 또는 "초점 해제 / 그리드로" 버튼 → 개요 프리셋으로 돌아온 뒤 OrbitControls를 다시 켭니다. 도착 자세가 곧 컨트롤의 시작 자세라 튀지 않습니다.
- 클릭은 포인터 이동이 6px 이하일 때만 초점으로 처리합니다. 궤도 드래그 끝에 초점이 잡히지 않습니다.

### 실시간 URL 변경
- 우측 하단 `▶ Feed URL` 버튼 → 대상 모니터 선택 + 주소 입력. 표준(`watch?v=`), `youtu.be`, Shorts, embed, live 주소와 ID 자체를 받습니다.
- 인식하지 못하면 오류 문구를 보여 주고, 성공하면 즉시 그 모니터의 화면이 바뀝니다. "기본 피드로"는 지정을 지웁니다.
- iframe 주소는 항상 검증된 11자리 ID로만 조립하므로 임의의 URL이 삽입되지 않습니다.

## 3. PRD에 없던 결정 세 가지

### 3.1 초점 시야를 막는 모니터는 비켜난다
모니터가 겹쳐 배치되어 있어, 어떤 모니터의 법선 방향에는 다른 모니터가 끼어듭니다. 처음 구현에서 블로그 모니터에 초점을 맞추자 앞쪽의 메인 모니터가 화면 왼쪽 일부를 가렸습니다.

`focus.ts`의 `findBlockers`가 카메라에서 대상 모니터 앞면의 5×5 지점으로 가는 시선 위에 점을 찍고, 그 점이 섀시 상자 안에 들어오는 모니터를 찾습니다. 그 모니터만 제자리에서 줄어들어 사라졌다가 초점이 풀리면 돌아옵니다. 화면 DOM도 같은 행렬을 따르므로 함께 줄어듭니다. 배치(`config/monitors.ts`)를 바꿔도 다시 계산됩니다.

![뒤쪽 모니터 초점: 앞을 막던 메인 모니터가 비켜남 (WebGL2 경로)](../assets/phase-2-focus-rear-webgl2.jpg)

### 3.2 기본 영상 ID 4개를 교체
설정 파일의 기본 영상은 모두 Lofi Girl의 옛 라이브 스트림 ID였고, 그중 `youtube` 유형 모니터에서 실제로 재생해야 하는 것들이 재생되지 않았습니다.

| 모니터 | 처음 값 | 상태 | 바꾼 값 |
| --- | --- | --- | --- |
| `mon-main` | `jfKfPfyJRdk` | "실시간 스트림 녹화를 볼 수 없습니다" | `aqz-KE-bpKQ` (Big Buck Bunny) |
| `mon-about` | `rUxyKA_-grg` | 재생 불가 | `WhWc3b3KhnY` (Spring) |
| `mon-sub-left` | `jfKfPfyJRdk` | 재생 불가 | `R6MlUcmOul8` (Tears of Steel) |
| `mon-sub-right` | `5qap5aO4i9A` | 플레이어가 검게만 나옴 | `eRsGyueVLvQ` (Sintel) |

모두 Blender 공식 채널의 오픈 무비이고 임베드 가능 상태를 확인했습니다. `mon-blog`(`5qap5aO4i9A`)와 `mon-projects`(`DWcJFNfaw9c`)는 포스터로만 쓰이고 썸네일이 살아 있어 그대로 뒀습니다. 본인 영상으로 바꿀 때는 `config/monitors.ts`의 `defaultVideoId`만 고치면 됩니다.

### 3.3 호버 강조는 베젤 전체가 아닌 얇은 테두리
처음에는 베젤 재질의 발광색을 올렸는데, 모니터 전체가 강조색 플라스틱처럼 물들어 "무광 검정"이 깨졌습니다. 화면 개구부를 두르는 얇은 테두리 메시를 따로 두고 그 불투명도만 움직이도록 바꿨습니다(호버 1.0, 초점 0.4).

![초점 모드: 화면이 정면으로 정렬되고 플레이어가 재생됨](../assets/phase-2-focus-player.jpg)

## 4. 검증

| 항목 | 방법 | 결과 |
| --- | --- | --- |
| 프로덕션 빌드 | `npm run build` | 통과 |
| 타입 검사 | `npx tsc --noEmit` | 오류 0 |
| 린트 | `npx eslint` | 오류 0 |
| URL 파서 | `npm test` | 4건 통과 (표준·단축·Shorts, embed·live·ID, 거부 사례 11종, 임베드 주소) |
| 호버 | 메인 모니터에 커서 | HUD에 `SYS_01 // FEATURED`, 커서 `pointer`, 테두리 점등 |
| 드래그 vs 클릭 | 540px 드래그 후 놓기 | 초점 전환 없음, 시점만 회전 |
| 시야각 반사광 | 왼쪽으로 궤도 회전 | 반사광 0.07 → 최대 0.9, 밝기 감쇠 0 → 최대 0.59 (모니터마다 다름) |
| 초점 | 메인 모니터 클릭 | iframe 마운트, `pointer-events: auto`, 나머지 화면은 `inert` |
| iframe 상호작용 | 초점 상태에서 영상 중앙 클릭 | 재생 → 일시정지로 바뀜 |
| 초점 전환 | 초점 상태에서 다른 모니터 클릭 | 새 모니터로 이동, 이전 iframe은 `pointer-events: none` + `inert` |
| 초점 해제 | `ESC` | 개요 프리셋으로 복귀, 버튼 사라짐 |
| 모든 모니터 초점 | 6대를 차례로 클릭 | 모두 화면이 가려지지 않고 정렬됨 |
| URL 오류 | `https://vimeo.com/12345` 입력 | 오류 문구 표시, 변경 없음 |
| URL 지정 | 블로그 모니터에 `https://youtu.be/eRsGyueVLvQ?si=abc` | 개요 상태에서 그 모니터에 플레이어가 켜짐 |
| 개요 모드 드래그 안전성 | 재생 중인 iframe 위에서 드래그 | 시점이 회전함(iframe이 포인터를 삼키지 않음) |
| 기본 피드 복원 | "기본 피드로" | 플레이어가 포스터로 돌아감 |
| 대화상자 포커스 | `ESC`로 닫기 | 포커스가 `▶ Feed URL` 버튼으로 복귀 |
| WebGL2 대체 경로 | `?renderer=webgl` | 뒤쪽 모니터 초점, 영상 재생 모두 정상 |

클라이언트 JS 합계는 원본 약 2.37MB, gzip 약 0.66MB입니다.

![비스듬한 시점: 화면이 어두워지고 유리 반사 띠가 강해짐](../assets/phase-2-orbit-glare.jpg)

![URL 변경 대화상자의 오류 표시](../assets/phase-2-url-modal.jpg)

## 5. 진행 중 만난 문제

| 문제 | 원인 | 해결 |
| --- | --- | --- |
| 초점 화면에 "동영상을 재생할 수 없음" | 기본 영상 ID가 종료된 라이브 스트림 | 3.2 |
| 초점 화면 일부가 다른 모니터에 가려짐 | 겹친 배치 | 3.1 |
| 호버 시 모니터 전체가 붉게 물듦 | 베젤 발광 세기 | 3.3 |
| `ESC`로 돌아온 뒤에도 이전 모니터가 호버 상태로 남음 | R3F는 포인터가 움직일 때만 레이캐스트 | 카메라가 이동하는 동안 `events.update()`로 호버 판정을 다시 실행 |
| 궤도 시점에서 윗면이 과하게 밝음 | 림 라이트 세기 | 3.6/1.4 → 2.6/0.9 |
| "기본 피드로" 버튼을 누르면 포커스가 사라짐 | 버튼이 곧바로 비활성화됨 | 포커스를 주소 입력란으로 이동 |

## 6. 알려진 제한

- **iframe 안에 포커스가 있으면 `ESC`가 페이지로 오지 않습니다.** 다른 출처의 iframe은 키 입력을 부모 문서로 전달하지 않습니다. 이때는 "초점 해제 / 그리드로" 버튼을 쓰거나 iframe 바깥을 한 번 클릭한 뒤 `ESC`를 누릅니다.
- 음소거 해제는 YouTube 플레이어의 버튼으로 합니다(브라우저 자동 재생 정책상 소리와 함께 자동 재생할 수 없음).
- 3D 모니터 자체는 키보드로 선택할 수 없습니다. 키보드·스크린 리더용 2D 메뉴는 Phase 3의 HUD에서 제공합니다.
- 화면 크기에 따른 카메라 거리 조정은 아직 없습니다(Phase 4). 세로로 긴 화면에서는 초점 화면이 잘립니다.
- `npm test` 실행 시 Node가 `MODULE_TYPELESS_PACKAGE_JSON` 경고를 냅니다. 테스트 파일을 ES 모듈로 다시 해석한다는 안내이고 결과에는 영향이 없습니다.
- 개발 서버 콘솔 경고는 Phase 1 보고서 5장과 같습니다.

## 7. Knowledge 업데이트

> 아래 노트는 이 저장소에 포함되지 않은 별도의 학습 노트(Knowledge)에 있다.

- 새 문서: 「카메라 제어와 초점 전환」
- 보강: 「3D 장면 속 DOM 화면과 가림 처리」에 "포인터·키보드 이벤트와 iframe", "외부 영상 임베드" 절 추가
- 색인: 웹 3D 배경지식 갱신

## 8. 다음 단계 (Phase 3)

- Y2K 타이포그래피와 2D 빠른 메뉴를 갖춘 `HudOverlay`
- `content/posts/*.mdx`, `lib/mdx.ts`, `PostDrawer`, `/posts/[slug]`
- 블로그·프로젝트·소개 모니터에서 글 패널 열기
