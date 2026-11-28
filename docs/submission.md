# 해커톤 제출 글

해커톤 제출 양식에 붙여 넣을 글입니다. 운영진과 심사위원이 읽는다고 보고 썼습니다. 여기 적은 사실은 저장소의 코드·설정·문서에서 확인한 것만 적었고, 확인하지 못한 것은 따로 표시했습니다(2026-11-28 기준).

## 작품 이름

**다다익선 오마주 — GRID SYSTEM**

(사이트 제목: 「다다익선 오마주 — 백남준 〈다다익선〉(1988) 비공식 3D 오마주」, `config/era.ts`의 `SITE`)

## 한 줄 소개

백남준 〈다다익선〉이 만들어지고, 꺼지고, 다시 켜진 과정을 스크롤로 따라가고, 2026년 AI Slop과 Clickbait의 노이즈로 끝나는 3D 랜딩 페이지입니다.

## 짧은 소개

백남준의 〈다다익선〉(1988)을 모티프로 만든 인터랙티브 3D 웹 프로젝트입니다. 스크롤을 따라 1988년의 점등부터 노후와 복원, 2022년의 재점등을 지나 미래로 이동합니다. 방문자는 사용자 캐릭터가 되어 TV 타워 사이를 직접 걷고, 화면에 다가가 영상을 재생하거나 미래 세계의 신호를 끊을 수 있습니다.

"많을수록 좋다"는 다다익선에서 출발해, 정보와 자극이 끝없이 늘어나는 시대의 "과유불급"을 묻습니다.

이 프로젝트는 비공식 오마주이며 국립현대미술관, 백남준 작가의 유족이나 재단과 제휴·승인 관계가 없습니다.

| 시기 | 장면 |
| --- | --- |
| 1988 | TV 1,003대로 이루어진 원작 타워가 켜집니다. |
| 노후와 소등 | 브라운관에 잡음이 생기고 화면과 홀의 불빛이 차례로 꺼집니다. |
| 복원 | 비계 설치, 장막, TV 수리와 교체, 시험 가동을 거쳐 타워가 되살아납니다. |
| 2022 | 브라운관과 LCD가 함께 있는 타워가 다시 켜집니다. |
| 미래(2026) | 타워는 901대의 TV로 이루어진 구조물로 바뀌고, 화면은 복제와 노이즈로 넘쳐납니다. 꼭대기에서 신호를 끊으면 탑이 무너지고 갇혀 있던 사람들이 새벽 속으로 나옵니다. |

## 주소

- 공개 주소: https://dadaikseon-homage.pages.dev
- 저장소: https://github.com/yoonsooc/dadaikseon-homage

## 체험 방법

- **스크롤**하면 시기가 바뀝니다(카메라는 움직이지 않음). 오른쪽의 시기 표시를 눌러 바로 옮겨 갈 수도 있습니다.
- **데스크톱**: `W` `A` `S` `D`나 방향키로 걷고, 마우스 드래그로 둘러봅니다. `Space` 점프(공중에서 한 번 더 누르면 더블 점프), `Shift` 달리기, `C` TV 화면 확대(미래 구간에서만, 확대하면 YouTube 영상 재생)와 GUIDE에게 말 걸기, `X` 길게 누르기로 미래 구간의 화면 깨기와 꼭대기 차단기에서 신호 끊기, `Esc` 닫기와 연출 건너뛰기.
- **휴대폰·태블릿**: 왼쪽 아래 조이스틱으로 걷고 오른쪽 버튼으로 점프·상호작용·깨기를 합니다. 세로로 밀면 시기가, 가로로 밀면 시점이 바뀝니다. 처음 접속하면 손짓 안내가 나옵니다.
- WebGPU를 쓰는 브라우저를 권장합니다. 쓸 수 없으면 WebGL2로 바뀝니다.
- 동작 줄이기(`prefers-reduced-motion`) 설정에서는 전환 연출과 깜빡임을 줄이고 움직임과 일부 물리를 멈춥니다.

## 기술 요약

- **Next.js 16 정적 내보내기 + React Three Fiber 9 + three.js**: 주소 하나(`/`)의 한 장짜리 페이지이고, 서버 없이 Cloudflare Pages에서 정적 파일로 제공합니다.
- **WebGPU와 WebGL2 두 렌더러**에서 같은 장면이 나오도록 내장 재질만 씁니다.
- **인스턴싱**: TV 타워, 봇, 군중, 스팸 블록을 InstancedMesh로 묶어 드로 콜을 줄였습니다.
- **Rapier 물리**는 무너지는 벽·떨어지는 TV처럼 실제 충돌이 필요한 연출에만 지연 로드해 씁니다. 나머지는 진행률만의 함수라 스크롤을 되감아도 같은 상태가 됩니다.
- **직접 만든 3D 모델**: CRT 다섯 크기, LCD, 봇 「방울」, 2026 화면과 안테나, 사용자 캐릭터(스키닝 모형), 군중, GUIDE를 Blender 스크립트로 만들고 KTX2 + meshopt로 압축했습니다.
- **휴대폰 등급**: 터치 기기에서는 해상도 배율, 모델 LOD, 물리 객체 수, 군중 수, 텍스처 품질을 낮춥니다.
- **YouTube API 정책 대응**: 영상 목록은 빌드 때 검색으로 만들고(검색어 'AI generated video' · 'AI 영상' · '쇼츠 자동 생성'), 썸네일과 플레이어는 고치지 않으며, 효과가 걸리는 동안에는 우리 그림으로 먼저 바꿉니다.
- **검증**: 판정 로직은 순수 함수로 두고 `node --test` 테스트 482개로 지킵니다.

## 외부 자료와 라이선스

| 구분 | 자료 | 라이선스·조건 | 확인 |
| --- | --- | --- | --- |
| 영상(고정 목록) | Blender Studio(Blender Foundation) 오픈 무비 12편: Big Buck Bunny, Spring, Tears of Steel, Sintel, Sprite Fright, Agent 327: Operation Barbershop, Cosmos Laundromat, Caminandes 3: Llamigos, Elephants Dream, Glass Half, Coffee Run, Charge(`config/trends.ts`의 `FALLBACK_TRENDS`) | 작품별 크리에이티브 커먼즈 저작자 표시(CC BY). YouTube 공식 플레이어로 임베드하며 영상 파일을 저장소에 두지 않음 | 12편 모두 Blender 공식 YouTube 채널(Blender, Blender Studio)이 올린 영상임을 확인(2026-11-28, YouTube oEmbed). Wikipedia 기준 Elephants Dream·Big Buck Bunny·Sintel·Tears of Steel·Cosmos Laundromat은 CC BY, Spring은 CC 라이선스(자산 CC BY 4.0). 나머지 편과 편별 버전은 Blender Studio 작품 페이지 기준이며 자동 확인은 막혀 있었음. 영상은 저장소에 없고 공식 채널의 영상을 YouTube 플레이어로 재생만 함 |
| 텍스처 | Poly Haven `concrete_floor_worn_001`, `blue_metal_plate`(https://polyhaven.com/a/concrete_floor_worn_001, https://polyhaven.com/a/blue_metal_plate) | CC0 | 저장소 기록(`assets-src/build-surfaces.mjs`) |
| 글꼴 | Michroma, IBM Plex Mono(Google Fonts, `next/font/google`) | SIL Open Font License 1.1 | google/fonts 저장소의 `ofl/michroma/OFL.txt`, `ofl/ibmplexmono/OFL.txt`에서 확인 |
| 라이브러리 | three.js 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9, Next.js 16.4.6, React·React DOM 19.3.0, Zustand 5.1.0, three-mesh-bvh 0.8.3, meshoptimizer 1.3.0, glTF Transform 4.5.1, Tailwind CSS 4.3.5, ktx2-encoder 0.6.0 | MIT | `node_modules/*/package.json`의 `license` |
| 라이브러리 | Rapier(@dimforge/rapier3d-compat 0.12.0), sharp 0.35.5, TypeScript 5.9.3 | Apache-2.0 | `node_modules/*/package.json`의 `license` |
| 라이브러리 | @react-three/rapier 2.2.0 | MIT | 저장소 LICENSE로 확인(github.com/pmndrs/react-three-rapier, Copyright (c) 2022 Poimandres). 엔진 @dimforge/rapier3d-compat는 Apache-2.0 |
| 라이브러리 | GSAP 3.15.1 | GSAP Standard "no charge" License(https://gsap.com/standard-license) | `package.json`의 `license` |
| 라이브러리 | Basis Universal 전사기(`public/basis/`, three.js가 배포하는 복사본) | Apache License 2.0 | three.js가 배포하는 사본과 바이트 단위로 같음을 확인했고, three.js `examples/jsm/libs/basis/README.md`가 Apache 2.0으로 밝힘 |
| YouTube | 탑·하늘·필드 TV의 썸네일과 줌인 재생, "developed with YouTube" 로고 | YouTube API Services와 공식 임베드 플레이어(youtube-nocookie.com)로 표시. 썸네일·플레이어를 고치거나 덮지 않음. 영상과 썸네일의 권리는 각 게시자에게 있음. 로고는 YouTube 브랜딩 안내의 공식 그림을 고치지 않고 씀 | 저장소의 정책 판정(`lib/youtubePolicy.ts`)과 규칙(`AGENTS.md`) |
| AI 도구 | 아래 목록 | 결과물은 사람이 고르고 고쳤으며, 자막의 사실은 출처와 다시 맞춰 봄 | `docs/model-use-cases.md` |

AI 모델 사용(사이트의 출처·레퍼런스 판 맨 아래와 같음):

- Claude Opus 5.5: 계획, 구현, 검증
- Claude Fable 5.2: 3D 어셋과 연출 품평
- Claude Sonnet 5.5: 사실 조사
- Claude Haiku 5.5: 웹 페이지 읽기
- Gemini Hydrogen: 자막, 메시지 환각 검토 및 수정
- OpenAI luna-6-high: 규칙, 문서 초안

이 프로젝트에서 직접 만든 것: 3D 모델 전부(위 기술 요약), gradient 화면, 시험 신호, 노이즈·오류 화면, 탑 전체 그림 세 장, 표면 무늬의 일부(줄눈·테라초·미장·미끄럼 방지 결). 원작의 영상·사진·로고, 국립현대미술관의 그림·로고, 디지몬의 공식 그림은 쓰지 않았습니다.

## 레퍼런스

- **Grid System**(Tsukasa · YouTube 영상): 걸어 다니는 3D 세계의 시각과 격자 구성에 영감을 준 영상입니다. YouTube의 영상 제목은 「[Electronic] Grid System - DJMAX OST」, 올린 채널은 DJMAX Music Cafe입니다(작곡가 이름은 영상의 공개 정보로는 확인하지 못함). https://www.youtube.com/watch?v=L0228qWCZ6g
- **백남준, 〈다다익선〉(1988)**(국립현대미술관 소장품): 이 사이트가 바치는 원작입니다. 탑과 홀은 공개 자료의 글을 읽고 다시 만든 것입니다. https://www.mmca.go.kr/collections/collectionsDetailPage.do?wrkinfoSeqno=3036
- **디지몬 어드벤처 02: 디아블로몬의 역습**(도에이 애니메이션 · 극장판, 2001년 3월 3일 개봉): 스스로 복제하는 프로그램이 네트워크를 뒤덮는다는 발상이 노이즈 장면의 봇 무리에, 그리고 미래(2026) 세계의 배경에도 영감을 주었습니다. 봇의 생김새·이름·색은 이 작품과 관계없이 새로 만들었고 이 작품의 그림은 쓰지 않았습니다. https://lineup.toei-anim.co.jp/ja/movie/digimon_diavolo/

자막에 쓴 역사적 사실의 출처(성신여자대학교 논문, 국립현대미술관 소장품 자료, The Korea Times, 서울신문, 에스콰이어 코리아, 뉴시스, Hilbert & López(Science, 2011), IDC Global DataSphere)는 사이트의 출처·레퍼런스 판(`/#references`)과 `config/era.ts`의 `ERA_CREDITS`에 있습니다.

## 홍보 자료 사용 부탁

운영진께서 이 작품을 홍보(웹, SNS, 블로그)에 쓰실 때는 **`docs/press/`의 스크린숏과 영상을 써 주시기를 부탁드립니다.**

실제 사이트의 미래 장면 화면에는 YouTube 검색 결과의 썸네일과 영상이 나오고, 그 권리는 각 게시자에게 있습니다. 사이트를 직접 찍으면 다른 사람의 썸네일이 YouTube 밖으로 옮겨질 수 있습니다. `docs/press/`의 자료는 YouTube 콘텐츠를 하나도 띄우지 않는 캡처 모드(주소 끝 `?youtube=off`)에서 찍은 이 프로젝트의 렌더뿐입니다. 새로 찍으셔야 하면 https://dadaikseon-homage.pages.dev/?youtube=off 로 열어 주세요(이 모드는 2026-11-28 이후 배포부터 들어 있습니다).
