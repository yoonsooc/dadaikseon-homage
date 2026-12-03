# 아키텍처와 폴더 책임

이 문서는 [AGENTS.md](../../AGENTS.md)의 영역별 규칙입니다. 늘 지킬 원칙과 검증·보안·문서 운영은 AGENTS.md에 있습니다.

사이트는 **한 장짜리 페이지**(`/`)입니다.

- 해커톤 규칙상 주소가 하나 늘 때마다 감점됩니다.
- 루트 레이아웃(`app/layout.tsx`)에는 3D 캔버스와 HUD가 화면에 고정되어 놓입니다. 그 위로 시기(era)마다 구획 하나를 쌓은 긴 문서(`app/page.tsx`)가 스크롤됩니다.
- 스크롤은 시기만 바꾸고 카메라는 움직이지 않습니다.
- 구간 경계와 자막 글은 `config/era.ts`에, 진행률 계산은 `lib/era.ts`에 있습니다. 스크롤을 읽어 스토어(`era`)에 쓰는 쪽은 `components/ui/EraScroll.tsx`입니다.
- gradient 10종과 Trend 목록은 빌드 때 읽어 props로 내려줍니다.
- 새 페이지·주소를 더하지 않습니다(없는 주소는 `404.html`).

| 폴더 | 책임 |
| --- | --- |
| `app/` | 레이아웃(캔버스 + HUD + 시기 스크롤 + 하늘 부트 스크립트), 메인(시기 구획과 자막), `not-found`, `globals.css` |
| `components/canvas/` | 3D 장면: 렌더러·조명(`SceneRoot`), 시기에 따른 세계 바꾸기(`EraWorld`, `activeWorld`, `eraSignals`), 원작 홀(`Hall`, 천창의 빛기둥과 먼지 `HallLight`)과 나선 경사로(`Ramp`, 번쩍임에서 사라짐), 2022 → 2026 전환 장면의 변하는 탑(`MorphTower`)·무너지는 벽과 천장(`Collapse`, Rapier 물리 `CollapsePhysics`는 지연 로드)·계획(`shiftPlan`), 원작 탑(`OriginalTower`, 모델 읽기 `models.ts`, 채널 그림 `towerChannels.ts`), 복원의 비계·장막·팰릿·번호표(`Restoration`, 계획 `restorePlan`, 그림 `restoreTextures`)와 떼어 낸 TV의 물리(`RestorePhysics`, 지연 로드), 바닥(`World`), 탑 받침으로 모이는 케이블(`Cables`, 배치 `lib/cables`), 표면 질감(`surfaces`, 홀 쪽 캔버스 그림 `surfaceCanvas`·`hallSurface`), 필드 TV(`CrtMonitor`, `MonitorCluster`), 2026 타워(`TvTower`), DOM 화면(`TvScreen`), 하늘(`Sky`, `cyberPattern`)과 지평선(`Horizon`: 안개 띠·먼 기둥·새벽 해), 노이즈 장면과 질문 장면(`Noise`: 오류 화면에서 나오는 봇 무리·스팸 블록·버블의 구·복제와 넘친 TV·빨간 전구, 탑 화면의 겹 `TowerNoise`, Rapier `NoisePhysics`는 지연 로드, 봇 부품·자세 `botModel`, 복제 계획 `noisePlan`, 프레임 값 `noiseSignals`, 탑 TV 모양·자리 `towerParts`, 오류 화면의 그림 `errorScreens`·차례와 봇의 길 `errorPlan`), 탈출 결말(`Escape`: 시간을 세는 쪽·무너진 탑 더미·갇혀 있던 사람들, 프레임 값, 깨기·점령, 쓰러진 것의 충돌체 `escapeSignals`, 깬 화면의 번쩍임 `BreakFlash`, 사람 모형 `peopleModel`과 그리기 `People`, NPC 모습 `npcModel`), 사용자 캐릭터의 모습 `playerModel`과 캐릭터·NPC가 함께 쓰는 스키닝 모형 `skinnedFigure`·대신 모형인 단단한 노드 모형 `rigidFigure`, 환경맵 반사(`envLight`), 캐릭터·NPC, 카메라(`CameraRig`), gradient 그리는 `gradientAtlas`, 후처리 없이 흉내 낸 빛(반사·번짐·바닥 웅덩이, `screenLight`) |
| `components/ui/` | 불러오기 화면과 인트로 건너뛰기(`BootScreen`), HUD(`HudOverlay`, 상태 정보·키 안내 켜고 끄기 `I`·`K`와 키보드 전용 TV 빠른 목록 `M`은 `lib/hudPrefs`, 한 줄 안내·길게 누르기 게이지·점령 알림·손짓 안내 `HudHelp`), 시기 스크롤·따라가기·자막 고르기와 진행 표시, 2026 전환 장면의 시작(`EraScroll`), 장면의 레터박스와 건너뛰기(`ShiftSkip`), 터치 조작, 부하 수집(`LoadMonitor`), 낮·밤 시계, 주소 입력 대화상자, 출처 및 레퍼런스 판(`ReferencesPanel`)과 개인정보처리방침 판(`YouTubeLegal`)의 Esc·바깥 누르기 닫기(`panelDismiss`), 질문 판의 최소화·되살리기(`EraFinalToggle`) |
| `lib/` | **순수 계산**(이동·충돌, 카메라, 타워 배치·계단, 부하 판정, NPC 행동, 하늘 색, TV별 모습, 입력 상태, 불러오기 판정 `boot.ts`, 인트로 경로·입력 문지기 `intro.ts`, 스크롤 진행률과 시기 구간 `era.ts`, 빛 계산 `light.ts`, 어둠 속 캐릭터의 빛 `glow.ts`, 발밑 그림자의 땅 높이·크기·짙기 `shadow.ts`, 원작 탑 배치 `originalTower.ts`, 홀·나선 경사로의 바닥·막는 면·카메라 가림 `hall.ts`, 탑으로 모이는 케이블의 배치·빛 `cables.ts`, 시기별 탑·홀 모습 `eraTower.ts`, 복원의 비계·장막·LCD 교체·떼어 낸 TV·발판 충돌·카메라 가림 `restoration.ts`, 2026 전환 장면의 상태 기계 `transition.ts`·탑 짝짓기와 자세 `morph.ts`·조각과 무너지는 차례 `collapse.ts`·카메라 경로 `cinematic.ts`, 노이즈 장면·질문 장면의 진행률 함수와 복제·낙하·블록 쌓기 `noise.ts`, 봇 무리(번호로 하나씩 없애기, 점령 측정, 카메라 쪽 부채꼴) `crowd.ts`, 노이즈 장면 오류 화면의 차례·봇이 나오는 곳과 길 `screenBots.ts`, 깨기·점령 잠금·탈출 결말의 시간표와 무너진 더미·사람들·카메라·쓰러진 상자의 충돌체 어림·NPC 안내 `escape.ts`, 사람들이 더미를 피해 가는 길(높이 마당·최단 경로)과 차림 `people.ts`, 사람·NPC·봇과 캐릭터의 부딪힘(움직이는 원기둥)과 걷는 사람의 옆걸음 `bump.ts`, 한 줄 안내 `hint.ts`, 스키닝 캐릭터의 걸음 섞기·위상·한 번 클립·기울기 `locomotion.ts`, GUIDE의 대사 묶음·줄 넘기기·차단기 표시(띄울지·빛기둥 밝기·화면 끝 화살표) `guide.ts`, 작은 벡터·사원수 `quat.ts`, 표면 질감의 등급·파일·마름모 칸·상자 uv1·이음매 없는 잡음 `surface.ts`, 모델 파일의 정밀도 단계(full·lite)와 그 주소 `modelTier.ts`, 판을 바깥 누르기로 닫을지(끌기·길게 누르기 빼기) `dismiss.ts`). 같은 폴더의 `*.test.ts`를 `node --test`로 돌립니다. 그래서 테스트하는 모듈은 React·three에 의존하지 않고 상대 경로에 `.ts` 확장자를 붙여 가져옵니다(`@/` 별칭을 쓰는 `trends.ts`, `tvs.ts`, `useGridNavigation.ts` 같은 모듈은 테스트하는 모듈에서 가져오지 않습니다). 브라우저·React에 묶인 것(`store.ts`, `useGridNavigation.ts`, `useSky.ts`)도 있으나 판정 로직은 순수 함수로 따로 뺍니다 |
| `config/` | 값만 있는 설정(세계·캐릭터·카메라, 타워, 필드 TV, 하늘, 부하, NPC, Trend, **시기 구간·자막·사이트 이름 `era.ts`**, 원작 홀·경사로 `hall.ts`, 원작 탑 `originalTower.ts`, 복원 `restoration.ts`, 2026 전환 장면 `transition.ts`, 노이즈 장면·질문 장면 `noise.ts`, 깨기·점령·탈출 결말·사람들·NPC 안내 `escape.ts`, GUIDE의 대사·손짓·가리키는 줄·차단기 표시·말풍선 `guide.ts`, 환경맵 반사 `hall.ts`의 `HALL_REFLECT`, 표면 질감의 주기·파일 `surface.ts`). 코드에 숫자를 박지 말고 여기에 둡니다 |
| `content/` | `gradients/gradient_<이름>.html` |
| `scripts/` | 미리보기 서버 `preview.mjs`와 테스트(Node 내장 모듈만) |
| `assets-src/` | 원작 탑·봇·2026 탑 모델의 Blender 스크립트(`crt_family.py`, `lcd.py`, `bot_human.py`, `screen2026.py`, `antenna2026.py`, `assetlib.py`, `manifest.py`)와 앱용 압축(`build-web.mjs`), 다시 만들기 `build.sh`. 원본 GLB는 `assets-src/build/`(git 무시). 표면 질감 텍스처는 `build-surfaces.mjs`(원본 `textures/polyhaven/`, CC0) |
| `public/` | `models/`(CRT·LCD·봇·2026 화면·안테나·군중·사용자 캐릭터, KTX2 + meshopt, `assets-src`가 만듦. 손으로 고치지 않음), `textures/`(표면 질감 KTX2, `assets-src/build-surfaces.mjs`가 만듦), `basis/`(three.js의 KTX2 전사기 복사본, 린트 제외) |
| `docs/` | 배포(`deploy.md`), 작업 보고서(`report/`), 문제 기록(`troubleshoot/`) |
