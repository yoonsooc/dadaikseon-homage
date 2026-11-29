# 입력·스크롤·불러오기·HUD

이 문서는 [AGENTS.md](../../AGENTS.md)의 영역별 규칙입니다. 늘 지킬 원칙과 검증·보안·문서 운영은 AGENTS.md에 있습니다.

## 키와 입력

- 키 배치는 `lib/input.ts`(`event.code` 기준)에, 이동·점프 상수는 `config/world.ts`에 있습니다.
  - HUD 단축키(`I`·`K`)는 `lib/hudPrefs.ts`의 `HUD_TOGGLE_KEYS`이고 TV 빠른 목록은 `HUD_MENU_KEY`(`M`)입니다.
  - 새 키를 더할 때는 이 둘과 `HudOverlay`의 `Escape`·`F`와 겹치지 않는지 봅니다(`lib/hudPrefs.test.ts`가 검사).
  - 길게 누르기
    - 누르고 있는 동안 이어지는 동작 키(깨기 `X`)는 `HOLD_KEYS`(역할 `break`)에 있고 터치의 같은 버튼은 `setTouchBreak`입니다.
    - 길게 누르기 판정은 `lib/escape`의 `stepHold`가 합니다.
    - 누르는 시간은 대상마다 `holdSecondsFor`(깨기 0.9초, 끊기 1.5초, `BREAK.holdSeconds`)가 정하고 게이지와 터치 버튼의 놓기 타이머, 안내 줄이 모두 이 값을 씁니다.
  - 방문자별 설정은 localStorage를 try/catch로 감싸 쓰고, 막혀 있어도 기본값으로 동작해야 합니다.
- **스크롤과 입력**: 스크롤은 시기만 바꾸고 카메라를 움직이지 않습니다.
  - 데스크톱
    - 데스크톱은 휠·PageUp/PageDown·Home/End가 페이지 스크롤, 드래그가 시점, 키가 걷기입니다.
    - 걷는 동안 방향키·스페이스의 기본 스크롤만 막습니다(`lib/input.ts`, 입력 칸에 포커스가 있으면 막지 않음).
  - 터치
    - 터치에서는 캔버스 자리가 `touch-action: pan-y`입니다.
    - 그래서 세로 밀기는 브라우저의 페이지 스크롤이고 가로 밀기는 시점 좌우(`CameraRig`가 터치의 세로 이동을 버림)이며 위아래 시점은 `TouchControls`의 버튼이 맡습니다.
    - 조이스틱과 버튼은 `touch-action: none`입니다.
  - 스크롤 잠금
    - 불러오는 동안과 인트로 중, 줌인·Full인 동안, 미래 장면 중(스토어 `shift`)에는 `<html data-scroll="locked">`로 스크롤을 잠급니다.
  - 시기 값
    - 장면 쪽에서 시기를 쓸 때는 `useFrame` 안에서 `useGridStore.getState().era`를 읽어 React를 다시 그리지 않게 합니다.
    - 휠은 가로채지 않습니다.
    - `era.target`은 스크롤 위치 그대로이고 `era.progress`(shown)는 그 값을 속도 제한 안에서 따라갑니다(`lib/era`의 `followProgress`, 값은 `ERA_FOLLOW`).
    - 장면·자막·사건은 `progress`를 씁니다.
    - 사건(물리 등)은 이전 값과 지금 값 사이의 `eraCrossings`로 경계를 차례로 받아 겁니다.
- 동작 줄이기(`prefers-reduced-motion`)를 지킵니다. 움직이는 것을 더하면 그 설정에서 멈추거나 즉시 전환되게 합니다.
- **조작 단계**: 스토어의 `stage`가 `boot`(불러오는 중) → `intro`(시작 연출) → `ready`로 갑니다.
  - 새 조작(키·클릭·터치·메뉴)을 더하면 `ready`가 아닐 때와 미래 장면 중(`shift`가 `idle`이 아님), 탈출 결말 중(`escape`가 `running`)에는 받지 않게 합니다(`lib/store`의 `canControl`).
  - 인트로 중 입력은 `components/ui/BootScreen`의 캡처 단계 문지기(`lib/intro`의 `IntroInputGate`)가 먼저 받는다는 점도 지킵니다.

## 불러오기

- 불러오기 단계를 더하거나 빼면 `lib/boot.ts`의 `BOOT_STEPS`와 장면 쪽의 `markBoot` 호출을 함께 고칩니다.
- **불러오는 동안 새 묶음 보이기**: 처음 몇 시기에는 쓰지 않는 묶음(점검 화면, LCD, 비계·장막)은 불러오기의 첫 프레임 단계(`boot.marks.frame`) 전까지 한 대씩 보이게 둡니다. 그래야 셰이더가 불러오기 화면 뒤에서 만들어집니다(`OriginalTower`, `Restoration`).

## 진행 표시·출처 판·HUD

- **시기 진행 표시·스크롤 안내·출처 판**:
  - 진행 표시와 스크롤 안내
    - 진행 표시의 지금 자리 표식과 지나온 눈금은 `lib/eraRail`의 `railState`가 정합니다.
    - 스크롤 안내를 띄울지는 `stepScrollHint`가 정합니다(값 `SCROLL_HINT`, 기억은 `readScrollLearned`·`writeScrollLearned`).
    - 안내는 `.era-progress` 안에 있어서 `PLAYER_GUARD`가 함께 숨깁니다.
    - 다만 보일 때는 `visibility: visible`이라 부모 숨김을 물려받지 않으므로 `globals.css`가 `.era-hint`를 따로 숨깁니다.
    - 진행 표시 둘레에 새 요소를 넣을 때도 같습니다.
  - 출처 판
    - 출처·크레딧·레퍼런스는 질문 장면의 판이 아니라 `#references` 판(`components/ui/ReferencesPanel`, 글은 `app/page.tsx`의 정적 HTML, 레퍼런스 값은 `config/references.ts`)입니다.
    - 판의 글은 방문자용이라 내부 이름(구간 번호·개발 단계 표기)을 쓰지 않고 "노이즈 장면", "미래(2026) 세계"처럼 적습니다.
    - 판 맨 아래의 "AI 모델 사용"은 `config/references.ts`의 `AI_MODELS`(`docs/model-use-cases.md`를 한 줄씩, 사용량 숫자 없음)입니다.
    - 이 해시와 같은 id의 요소를 두지 않습니다(브라우저가 그 자리로 스크롤하면 시기가 바뀜).
    - 레퍼런스의 YouTube 썸네일은 고치지 않고 i.ytimg.com에서 받아 영상 링크로만 쓰고, MMCA의 그림·로고, 원작 사진, 백남준의 영상, 디지몬의 공식 그림은 쓰지 않습니다.
    - 〈다다익선〉 칸의 그림은 이 사이트의 1988 장면 렌더(`public/references/tower-1988.jpg`, 120KB 아래)입니다.
  - 질문 장면의 판 접기
    - 질문 장면의 판은 판 안 오른쪽 위의 최소화 버튼으로 접습니다.
    - 펼칠 때는 "질문 보기 ▲" 알약을 씁니다. 이 알약은 접은 동안만 보입니다(`components/ui/EraFinalToggle`).
    - 움직임은 `lib/eraFinal`의 `minimizeMotion`과 `ERA_FINAL_MOTION`입니다.
    - 동작 줄이기에서는 바로 숨기고 알약을 잠깐 밝힙니다.
    - 알약은 캐릭터(추적 카메라에서 늘 가로 가운데)를 피해 데스크톱은 오른쪽 아래, 터치는 왼쪽 조이스틱 바로 위입니다.
    - 조이스틱 크기·자리를 바꾸면 버튼 자리 식도 고칩니다.
- **질문 장면의 판과 HUD**: 판(`#era-final`)은 HUD 머리말과 아래 묶음의 높이(`--hud-top`·`--hud-bottom`, `HudOverlay`가 잼) 사이에 서므로 데스크톱 HUD와 겹치지 않습니다.
  - 터치 기기에서는 판의 아래 끝이 가장 높은 터치 버튼(노이즈 장면·질문 장면의 깨기 버튼) 위에 옵니다. 그래서 `globals.css`의 터치용 `--final-bottom`이 그 높이를 식으로 적고 있습니다.
  - 터치 버튼의 자리·크기를 바꾸거나 더 높은 버튼을 더하면 이 값을 함께 고칩니다.
  - 판이 떠 있는 동안 터치의 한 줄 안내(`.hud-hint`)는 숨깁니다.
- **터치 기기의 HUD**:
  - HUD 항목의 자리
    - HUD 항목의 자리(화면 띠 `bar`·키로만 `keyboard`·없음 `hidden`)는 `lib/touchHud`의 `hudPlacement`가 정합니다.
    - `HudOverlay`는 데스크톱과 터치의 두 자리를 미리 구해 `hud-fine-only`·`hud-coarse-only` class로 옮깁니다.
    - 기기는 CSS `pointer: coarse`가 고르므로 정적 HTML부터 자리가 맞습니다.
    - 새 HUD 항목을 더하면 여기에 자리를 정하고 테스트를 고칩니다.
  - **보이는 메뉴 버튼은 없습니다**: 상태 정보는 `I`로만 엽니다.
    - TV 빠른 목록은 `M`과 건너뛰기 버튼(`hud-skip`)으로만 엽니다. 이 버튼은 키보드 포커스에서만 보입니다.
    - 목록(`nav`)은 3D 없이 TV에 닿는 길이라 늘 DOM에 둡니다.
  - 화면 띠
    - YouTube 로고와 개인정보처리방침·YouTube 약관 링크는 어느 기기에서도 화면 띠에 늘 보입니다(`youtubeMark: "bar"`, `legal: "bar"`, 정책).
    - 터치의 손짓 안내 다시 보기는 링크 줄 끝의 `?`입니다.
  - 질문 장면 판
    - 질문 장면 판(`#era-final`)의 크기는 `--hud-top`·`--hud-bottom`·`--final-bottom`(터치 버튼 위 끝 재측정값)이 정합니다.
    - 그래서 HUD나 터치 버튼 크기를 바꾸면 판과의 겹침을 다시 잽니다.
  - 조작 버튼과 장면 탭
    - 조작 버튼의 흐려짐·안내 숨김·세로 시야각 값은 `config/world.ts`의 `TOUCH_HUD`입니다.
    - 터치의 장면 탭도 마우스와 같이 각 TV의 R3F `onClick`이 받습니다(따로 광선을 쏘는 길을 두지 않음).
    - 이 머신의 ego-browser 프로필은 휴대폰 흉내에서 CDP 입력 좌표(터치·마우스 모두)를 0.8배로 넣습니다.
    - 그래서 검증 스크립트는 보낸 좌표와 페이지가 받은 `clientX`를 먼저 맞춰 봅니다(이 차이 때문에 탭·클릭 판정을 고친 적이 있음).
  - 켜고 끄는 기능
    - 켜고 끄는 기능은 `config/features.ts`(`FEATURES.pasteUrl`: Feed URL)입니다.
    - `pasteUrl`은 값이 아니라 빌드 설정 `NEXT_PUBLIC_VIDEO_CHECK_URL`(영상 확인 Worker 주소, `lib/videoCheck`의 `normalizeCheckUrl`)이 있는지로 정해집니다.
    - 버튼(`▶ 영상 주소로 화면 바꾸기`)은 줌인한 TV의 조작 띠에만 있습니다.
