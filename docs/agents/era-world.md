# 시기에 따른 세계와 2026 탑

이 문서는 [AGENTS.md](../../AGENTS.md)의 영역별 규칙입니다. 늘 지킬 원칙과 검증·보안·문서 운영은 AGENTS.md에 있습니다.

## 시기에 따른 세계

- **시기에 따른 세계**:
  - 묶음과 충돌
    - 원작 홀(진행률 0.62 미만)과 2026 세계, 2026 전환 장면용 묶음(`MorphTower`, `Collapse`)은 모두 늘 붙여 두고 `EraWorld`·각 묶음이 보이기만 바꿉니다. 다시 만들면 전환 때 멈춥니다.
    - 원작 홀의 천창 빛기둥과 먼지(`HallLight`)는 천창 유리 묶음 안에 붙어 유리와 함께 충돌(`BREAK_AT`)에 사라집니다. 세기는 홀 조명(`eraLight.factor`)을 따르고, 먼지 자리는 시각만의 함수(`lib/hall`의 `dustAt`)입니다. 홀이 숨은 동안에는 먼지 행렬을 다시 쓰지 않습니다.
    - 이동·충돌·C 대상·카메라 가림은 `activeWorld`의 값을 씁니다.
    - 탑이 무너진 뒤의 바탕은 `lib/tower`의 `collapsedColliders`(필드 TV + 받침)입니다.
    - C 대상은 `lib/interaction`의 `pickInteractable`이 고르고, `priority`가 붙은 GUIDE(`npcSpot`)는 범위 안이면 더 가까운 TV보다 먼저입니다(화면 낭독기용 이름표는 `lib/hint`의 `plateTarget`).
  - GUIDE와 화살표
    - GUIDE는 앞장서 걷지 않고(예전의 앞장서기 길 `leadRoute`를 뺌) 제자리에서 차단기를 가리킵니다.
    - 길은 차단기 위 빛기둥과 HUD 화면 끝 화살표가 알립니다.
    - 화살표는 `GuideMarker`가 `guideSignals`에 쓰고 `components/ui/GuideArrow`가 그리며 띄울지는 `lib/guide`의 `markerShown`이 정합니다.
  - 캐릭터의 그림자와 빛
    - 캐릭터 발밑 그림자는 매 프레임 `lib/shadow`의 `groundBelow`(캐릭터와 같은 충돌체·걷는 영역)에 붙입니다.
    - 어둠 속 캐릭터의 빛은 `eraLight.level`(SceneRoot가 씀) → `lib/glow`입니다.
    - 빛(`PointLight`)처럼 셰이더의 조명 수를 바꾸는 것은 늦게 붙이지 말고 처음부터 세기 0으로 붙여 둡니다. 늦게 붙이면 장면의 재질이 모두 다시 컴파일되어 멈춥니다.
  - 진행률만의 함수
    - 시기별 모습은 진행률만의 함수(`lib/eraTower.ts`)로, 2026 전환 장면은 그 진행 A(0~1)만의 함수(`lib/transition`·`morph`·`collapse`·`cinematic`)로 두어 되감기가 저절로 맞게 합니다.
    - 복원 네 단계도 진행률만의 함수(`lib/restoration.ts`)입니다.
  - 수리 구간의 물리
    - 물리는 수리 구간에서 떼어 낸 TV가 팰릿에 떨어지는 순간에만 씁니다.
    - 앞으로 작게 넘을 때만 몸을 만듭니다(`releaseCrossed`, 큰 점프·`?era=`·동작 줄이기는 계산식 자세).
    - 몸이 쉬면 그 자세를 쉬는 자세로 적으므로 다시 달기·되감기가 거기서 이어집니다.
    - 뒤로 가거나 수리 구간을 벗어나면 몸을 지우고 움직이던 중이었으면 계산식 자세로 짧게 섞습니다.
    - Rapier 묶음은 이 물리가 0.3에 먼저 받습니다.
  - 2026 전환 장면
    - 2026 전환 장면에서 물리(Rapier)는 앞으로 떨어지는 조각과 TV에만 씁니다.
    - 금·유리 파편·잔파편·먼지와 되감기·끝 상태는 물리 없이 A의 함수이고 끝나면 물리 몸을 모두 지웁니다.
    - 장면 중 세계를 통째로 바꾸는 일(진짜 2026 탑으로 교체, 조각 지우기, 하늘 스크린·필드 TV 등장)은 흰 번쩍임의 꼭대기(`SHIFT.swapAt`, 불투명 1)에 둡니다.
    - 장면은 `EraScroll`이 shown의 경계 넘기(`gateShown`)로 시작하고 `EraWorld`가 시간을 세므로, 새 사건을 경계에 걸 때도 같은 길로 겁니다.
    - 세계를 바꾸며 캐릭터를 옮겨야 하면 암전(`eraSignals`의 `eraOverlay`)으로 가린 동안에만 옮깁니다(자라는 탑의 밀어내기는 예외, 시나리오 3절).
  - 셰이더 미리 만들기
    - 새 재질을 더하면 불러오는 동안의 셰이더 미리 만들기(`compileAsync`)가 함께 덮도록 그 묶음을 `eraWarmup.done` 전에 보이게 둡니다.
    - 나중에 도착하는 텍스처는 홀 시기에 `EraWorld`가 하나씩 미리 올립니다(`initTexture`).
- **시기에 따라 생기는 얇은 물체**(비계 파이프·장막·팰릿·LCD 등)는 보이기만 하고 충돌체로 넣지 않습니다.
  - 설 수 있는 면(비계 발판)은 `hallWalkArea`의 `extra`로 경사로와 같은 규칙(처음부터 그 안이면 막지 않음)에 넣습니다.
  - 바닥에서 갇히는 곳이 없는지 테스트합니다(시나리오 3절).
  - 카메라 가림에 더할 때는 `restoreClearFraction`처럼 식으로 풀어 가볍게 둡니다.

## 2026 탑

- **2026 탑의 화면과 안테나**:
  - 그림 자리와 몸
    - 탑 TV의 그림 자리(0.96 × 0.72m)는 바꾸지 않습니다.
    - 화면 그림과 덮개, 번짐, DOM, 노이즈 장면의 겹, 2026 전환의 화면 판이 이 자리를 함께 쓰기 때문입니다.
    - 몸만 `panelBodies.ts`(평면·곡면·밟는 상자, 고르기는 `lib/panels`의 `panelPick`)로 바꿉니다.
    - 모델이 오기 전에는 옛 CRT 섀시를 그립니다.
  - 안테나
    - 꼭대기는 `Antenna.tsx`(8m, 차단기가 마지막 계단의 방위를 봄)입니다.
    - 충돌 원기둥과 `CINEMA.hero.spireTop`, 질문 장면의 전구 자리가 `TOWER.antenna`를 따릅니다.
  - 포인터 판정
    - 2026 패널의 몸은 그림 자리가 뚫린 테두리입니다.
    - 그래서 탑 TV의 포인터 판정은 몸 묶음의 `raycast`를 몸 + 그림 자리 상자(`lib/panels`의 `panelHitBox`, `panelBodies`의 `panelRaycast`)로 바꿔 합니다.
    - 화면 묶음에는 핸들러를 달지 않습니다.
  - 받침
    - 탑은 둥근 계단식 받침(`TOWER.plinth`, `Plinth.tsx`) 위에 섭니다.
    - 맨 아래 단 높이와 서는 자리, 주저앉은 판, 더미의 땅은 받침에서 셉니다(`lib/tower`의 `towerPlinth`·`plinthTop`·`plinthGround`, `lib/escape`의 `groundAt`).
    - 받침 높이를 바꾸면 `CINEMA.hero.spireTop`을 함께 고칩니다(`lib/cinematic.test.ts`가 먼저 압니다).
