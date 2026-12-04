# 다다익선 오마주 — GRID SYSTEM

***패럴렉스 제1회 해커톤: 랜딩톤 출품작***

백남준의 〈다다익선〉(1988)을 모티프로 만든 인터랙티브 3D 웹 프로젝트입니다.

스크롤을 따라 1988년의 점등부터 노후와 복원, 2022년의 재점등을 지나 2026년으로 이동합니다. 방문자는 **사용자 캐릭터**가 되어 TV 타워 사이를 직접 탐험하고 화면에 다가가 영상을 재생하거나 2026 세계의 신호를 끊을 수도 있습니다.

> **작품의 질문** — “많을수록 좋다”는 다다익선에서 출발해, 정보와 자극이 끝없이 증식하는 시대의 “과유불급”을 묻습니다.
>
> 이 프로젝트는 비공식 오마주이며 국립현대미술관, 백남준 작가의 유족 또는 재단과 제휴·승인 관계가 없습니다.


![비계와 장막 속의 복원](https://dadaikseon-homage.pages.dev/press/02-restoration.jpg)

---

## 작품의 흐름

| 시기 | 장면 |
| --- | --- |
| **1988** | TV 1,003대로 이루어진 원작 타워가 켜집니다. |
| **노후와 소등** | 브라운관에 잡음이 생기고 화면과 홀의 불빛이 차례로 꺼집니다. |
| **복원** | 비계 설치, 장막, TV 수리와 교체, 시험 가동을 거쳐 타워가 되살아납니다. |
| **2022** | 브라운관과 LCD가 함께 있는 타워가 다시 점등됩니다. |
| **2026** | 타워는 901대의 TV로 이루어진 거대한 구조물로 변합니다. 화면은 복제와 노이즈로 넘쳐나고 이야기는 신호를 끊는 선택으로 이어집니다. |

2026 장면에서는 TV 타워를 오르고 화면을 직접 살펴볼 수 있습니다. 화면에는 직접 제작한 그래디언트와 노이즈, YouTube 영상 썸네일 등이 나타납니다. 하늘은 방문자의 현지 시각에 따라 낮과 밤으로 바뀝니다.

## 체험 방법

### 데스크톱

| 입력 | 동작 |
| --- | --- |
| 마우스 휠, `PageUp` / `PageDown` | 시대 전환 — 카메라 위치는 유지됩니다. |
| `W` `A` `S` `D` 또는 방향키 | 캐릭터 이동 |
| 마우스 드래그 | 시점 회전 |
| `Q` / `E`, `R` / `F` | 시점을 좌우 / 위아래로 회전 |
| `Shift` | 달리기 |
| `Space` | 점프. 공중에서 다시 누르면 더블 점프 |
| `C` | TV에 다가가 화면 확대 또는 GUIDE에게 말 걸기 |
| `M` | TV 빠른 목록 열기 / 닫기 |
| `I` / `K` | 상태 정보 / 조작 안내 표시 전환 |
| `X` 길게 누르기 | 2026 구간에서 화면 깨기. 타워 꼭대기 차단기 앞에서는 신호 끊기 |
| `Esc` | 열린 UI를 닫거나 전환·결말 연출 건너뛰기 |

### 터치 기기

- **왼쪽 아래 조이스틱**으로 이동하고 오른쪽 아래의 `Jump` 버튼으로 점프, 그 위의 버튼으로 상호작용을 합니다.
- 오른쪽 맨 아래의 **방향 패드**(▲▼◀▶)를 누르고 있는 동안 시점이 그쪽으로 돕니다. 좌우는 오래 누르면 조금 빨라집니다.
- 화면을 **세로로 밀면 시대가 바뀝니다.** 시점은 오른쪽 아래 방향 패드로만 돌립니다(가로로 밀어도 돌지 않음).
- 오른쪽 진행 표시 위의 **▲▼ 버튼**을 누르고 있는 동안 이전·다음 시대 쪽으로 스크롤되고(떼면 멈춤), 진행 표시의 연도를 누르면 그 시대로 바로 갑니다.
- `깨기` 또는 `끊기` 버튼은 동작이 끝날 때까지 길게 누릅니다.
- 처음 접속하면 걷기·둘러보기·시대 전환을 안내하는 손짓 가이드가 표시됩니다.

> `prefers-reduced-motion` 설정을 사용하는 환경에서는 전환 연출과 깜빡임을 줄이고 군중·봇의 움직임 및 일부 물리 효과를 정지합니다.

## 시작하기

### 요구 환경

- Node.js 및 npm
- WebGPU를 지원하는 브라우저 권장
- WebGPU를 사용할 수 없는 환경에서는 WebGL2 렌더러로 전환됩니다.

### 설치 및 실행

```bash
npm install
npm run dev
```

개발 서버는 기본적으로 `http://localhost:3000`에서 실행됩니다.

### 주요 명령어

```bash
npm run build       # 정적 사이트 빌드: out/ 생성
npm run preview     # 빌드 결과 미리보기
npm test            # 단위 테스트 및 스크립트 테스트
npm run typecheck   # TypeScript 타입 검사
npm run lint        # ESLint 검사
```

이 프로젝트는 Next.js의 정적 내보내기(`output: "export"`)를 사용하므로 `next start` 대신 `npm run preview`로 빌드 결과를 확인합니다.

## YouTube 영상 설정

YouTube Data API 키가 없어도 실행할 수 있습니다. 기본 설정에서는 Blender 오픈 무비 12편으로 구성된 대체 목록을 사용합니다.

실제 YouTube 검색 결과를 빌드에 포함하려면 아래 순서로 설정합니다.

1. `env.example`을 `.env.local`로 복사합니다.
2. `.env.local`에 `YOUTUBE_API_KEY`를 입력합니다.
3. `npm run build`를 실행합니다.

```bash
cp env.example .env.local
```

검색어는 `config/trends.ts`의 기본값을 사용하며 빌드 환경 변수 `VIDEO_QUERIES`로 바꿀 수 있습니다.

```bash
VIDEO_QUERIES="AI generated video|AI 영상|쇼츠 자동 생성" npm run build
```

최대 5개 검색어를 지정할 수 있습니다. API 키는 빌드 시점에만 사용되며 정적 산출물(`out/`)에 포함되지 않습니다. 키가 없거나 API 호출에 실패하면 대체 목록으로 빌드합니다.

사이트는 YouTube API Services를 사용합니다. 이용 전 사이트 내 개인정보처리방침과 [YouTube 서비스 약관](https://www.youtube.com/t/terms)을 확인해 주세요. 개인정보처리방침은 사이트의 `/#privacy`에서, 출처·크레딧·레퍼런스는 `/#references`에서 열 수 있습니다(HUD 오른쪽 위의 링크).

## 기술 구성

| 영역 | 기술 및 구현 |
| --- | --- |
| 3D 렌더링 | three.js r187, WebGPU 기본 렌더러, WebGL2 대체 경로 |
| React 연동 | Next.js 16.4, React, React Three Fiber, drei |
| 물리 | Rapier, `@react-three/rapier` — 충돌과 붕괴 등 필요한 장면에서 지연 로드 |
| 렌더링 최적화 | `InstancedMesh`, 모델 LOD, KTX2 텍스처, meshopt 압축 |
| 상태 및 애니메이션 | Zustand, GSAP |
| 3D 에셋 제작 | Blender 스크립트 |
| 영상 데이터 | YouTube Data API v3 — 빌드 시 검색 결과 수집 |
| 배포 | Next.js 정적 내보내기, Cloudflare Pages 등 정적 호스팅 |

### 렌더링과 성능

- TV 타워, 봇, 군중, 스팸 블록은 인스턴싱을 활용해 반복 오브젝트의 드로 콜을 줄입니다.
- Rapier 물리는 무너지는 벽, 떨어지는 TV처럼 실제 충돌이 필요한 연출에 한정해 사용합니다. 나머지 장면은 진행률 또는 연출 시각을 기준으로 계산해 스크롤을 되감을 때도 같은 상태를 재현합니다.
- 터치 기기에서는 해상도 배율, 모델 단계, 물리 객체 수, 군중 수와 텍스처 품질을 낮춰 동작합니다. 모델은 단계별 파일 중 가벼운 쪽(`<이름>.lite.glb`: LOD1 지오메트리, 텍스처 절반)만 받습니다(`?lod=0`·`?lod=1`로 바꿔 볼 수 있음).
- `?renderer=webgl`을 주소 뒤에 붙이면 WebGL2 렌더러를 강제로 사용할 수 있습니다.
- `?youtube=off`를 붙이면 YouTube 썸네일·플레이어·로고 대신 이 프로젝트의 그림만 보이는 캡처 모드가 됩니다(홍보 자료 `docs/press/`용).

## 프로젝트 구조

```text
app/                  Next.js 레이아웃과 페이지
components/
  canvas/             3D 장면, 캐릭터, 타워, 물리 연출
  ui/                 HUD, 스크롤 제어, 터치 컨트롤
config/               장면·캐릭터·렌더링 설정값
lib/                  장면 계산 로직과 단위 테스트
content/gradients/    TV 화면에 사용하는 그래디언트
assets-src/           Blender 모델 및 에셋 생성 스크립트
public/               모델, 텍스처, 정적 에셋
workers/video-check/  붙여 넣은 YouTube 주소 확인용 Worker
scripts/              빌드·미리보기·테스트 스크립트
docs/                 배포, 문제 해결, 작업 기록
```

## 문서

| 문서 | 설명 |
| --- | --- |
| [PRD.md](./PRD.md) | 프로젝트 요구사항과 장면 사양 |
| [AGENTS.md](./AGENTS.md) | 개발 규칙의 인덱스(원칙·검증·보안), 영역별 규칙은 [docs/agents/](./docs/agents/) |
| [docs/deploy.md](./docs/deploy.md) | 정적 배포, 환경 변수, 예약 빌드 설정 |
| [docs/report/](./docs/report/) | 작업 기록과 구현 과정 |
| [docs/troubleshoot/](./docs/troubleshoot/) | 알려진 문제와 해결 기록 |
| [assets-src/README.md](./assets-src/README.md) | 3D 모델 에셋 생성 방법 |
| [workers/video-check/README.md](./workers/video-check/README.md) | YouTube 주소 확인 Worker 안내 |

## 크레딧 및 권리 안내

- **직접 제작한 에셋**: CRT·LCD 모델, 봇 「방울」, 사용자 캐릭터, 군중과 GUIDE, 안테나, 그래디언트 및 각종 화면 그래픽.
- **텍스처**: Poly Haven의 `concrete_floor_worn_001`, `blue_metal_plate`를 사용했습니다(CC0). 일부 표면 패턴은 코드로 생성했습니다.
- **영상**: Blender Studio 오픈 무비 및 YouTube 검색 결과를 사용합니다. 영상과 썸네일의 저작권은 각 권리자에게 있습니다. YouTube 콘텐츠는 YouTube 임베드 방식으로 표시합니다.
- **YouTube 로고**: 공식 브랜딩 가이드에 따라 사용한 에셋으로, 프로젝트 자체 제작물이나 프로젝트 라이선스에 포함되지 않습니다. [YouTube 브랜딩 가이드](https://developers.google.com/youtube/terms/branding-guidelines)를 따릅니다.
- **역사적 사실 및 출처**: 성신여자대학교 논문, The Korea Times, 서울신문, 에스콰이어 코리아, 뉴시스 등의 자료를 참고했습니다. 세부 출처는 `config/era.ts`의 `ERA_CREDITS`에, 레퍼런스(「Grid System」 YouTube 영상, 백남준 〈다다익선〉, 디지몬 어드벤처 02: 디아블로몬의 역습)는 `config/references.ts`에 정리되어 있고 사이트의 출처 및 레퍼런스 판(`/#references`)에 보입니다. 〈다다익선〉 칸의 그림(`public/references/tower-1988.jpg`)은 이 사이트의 1988 장면을 찍은 렌더이고 원작 사진이 아닙니다.
- **라이브러리 및 글꼴**: three.js, React Three Fiber, drei, Rapier, Next.js, React, Zustand, GSAP, Basis Universal, meshoptimizer, Michroma, IBM Plex Mono.

원작의 영상·사진·로고를 프로젝트 에셋으로 재사용하지 않았습니다. 타워와 전시 공간은 공개된 자료를 참고해 별도로 재구성했습니다. 일부 치수는 추정값입니다. 각 제3자 콘텐츠와 라이브러리는 해당 권리자 및 라이선스 조건을 따릅니다.

## 라이선스

- **코드**: [MIT](./LICENSE)
- **이 프로젝트에서 만든 자산**(3D 모델, 표면 질감, 직접 렌더한 이미지, 홍보 자료): [CC BY-NC 4.0](./LICENSE-ASSETS.md)
- 외부 자료(Poly Haven CC0 텍스처, Basis Universal, 글꼴, npm 패키지, YouTube 로고와 영상)는 각자의 라이선스와 권리를 따릅니다. 자세한 목록은 [LICENSE-ASSETS.md](./LICENSE-ASSETS.md)에 있습니다.


## 스크린샷

| | |
| --- | --- |
| ![1988, 처음 켜진 탑](https://dadaikseon-homage.pages.dev/press/01-1988-hall.jpg) | ![비계와 장막 속의 복원](https://dadaikseon-homage.pages.dev/press/02-restoration.jpg) |
| ![홀이 무너지며 2026으로 넘어가는 순간](https://dadaikseon-homage.pages.dev/press/03-future-transition.jpg) | ![받침대 위에 선 2026의 탑](https://dadaikseon-homage.pages.dev/press/04-future-tower.jpg) |
| ![고장 난 화면과 봇, 꼭대기 차단기의 빛기둥](https://dadaikseon-homage.pages.dev/press/05-noise.jpg) | ![무너진 탑과 걸어 나오는 사람들, 새벽](https://dadaikseon-homage.pages.dev/press/06-escape-dawn.jpg) |
| ![모든 화면이 꺼진 뒤의 질문](https://dadaikseon-homage.pages.dev/press/07-question.jpg) |  |
