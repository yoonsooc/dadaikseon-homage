# 노이즈 장면·질문 장면·깨기와 탈출 결말

이 문서는 [AGENTS.md](../../AGENTS.md)의 영역별 규칙입니다. 늘 지킬 원칙과 검증·보안·문서 운영은 AGENTS.md에 있습니다.

## 봇 점령 잠금

- **봇 점령 잠금**(스토어 `occupied`)은 연출 잠금(`canControl`)과 따로입니다.
  - 이동·점프·깨기를 막는 쪽은 `canWalk`(둘 다)를 보고, 시점·C·스크롤은 막지 않습니다.
  - 잠금은 노이즈 장면 앞(< 0.70)으로 되감거나 2026 전환·탈출이 시작될 때만 풀립니다(`lib/escape`의 `stepOccupation`).

## 노이즈 장면과 질문 장면

- **노이즈 장면과 질문 장면**(`components/canvas/Noise.tsx` 등, 값 `config/noise.ts`): 상태는 진행률만의 함수(`lib/noise`의 `noiseAt`: 봇·블록·복제 수, 번진 거리, 깜빡임 몫, 구, Load 비율, 질문 장면의 멈춤)라 되감기·큰 점프·`?era=`에서 저절로 맞습니다.
  - 물리와 봇
    - 물리(Rapier)는 앞으로 작게 넘어 태어난 블록·넘친 TV(`smallForwardCrossing`)와 캐릭터 가까이의 봇 몇 마리에만 붙입니다(풀의 상한은 기기 등급별, 휴대폰은 `pointer: coarse`).
    - 봇은 스키닝·봇별 Object3D 없이 부품마다 InstancedMesh 하나이고, 무리의 번호(id)는 고정입니다.
    - 탈출 결말의 "봇이 하나씩 사라짐"은 `noiseSignals.crowd`에 `removeBot(crowd, id)`(되살림 `restoreBots`, 차례 `liveIds`)로 붙였습니다.
    - "점령하면 못 움직임"은 `occupancy(crowd, x, z, r)`와 `lib/escape`의 `stepOccupation`으로 붙였고 스토어 `occupied`는 Player가 `canControl`과 따로 읽습니다.
  - 깜빡임과 질문 장면
    - 깜빡임은 화면마다 3Hz 이하(`lib/noise`의 `flickerColor`, 테스트)이고, 동작 줄이기에서는 무리·비·낙하·깜빡임의 시간이 흐르지 않습니다(`noiseSignals.time`).
    - 질문 장면에서는 노이즈의 시계와 물리를 멈추고 탑·하늘·필드 TV의 화면을 덮어 끕니다.
    - 조명(`eraLight.factor`)·안개·배경(`<html data-noise="quiet">`)도 어둡게 합니다.
  - 드로 콜과 부하
    - 수가 0인 InstancedMesh는 숨깁니다(`setInstances`, WebGL2에서 드로 콜로 세어짐).
    - 부하 계기는 `lib/load`의 `noise` 신호로 넘치고, 노이즈만의 초과는 한도 아래로 내려오는 순간 풀립니다.
    - 질문 장면은 화면을 덮기만 하고 스토어의 `streamSince`를 건드리지 않습니다.
    - 그래서 부하·HUD Live·GUIDE는 스토어 대신 `liveStreamCount`(보이거나 재생되는 화면만)와 `loadMuted`(질문 장면과 탈출 중·뒤에는 강제 calm), `sentinelLoad`(스트림 사유가 있을 때만 파수꾼)를 씁니다.
    - 화면을 덮거나 우리 그림으로 바꾸는 새 구간을 더하면 이 셋이 그 구간을 0으로 보는지 먼저 봅니다.
- **노이즈 장면의 오류 화면과 화면에서 나오는 봇**: 노이즈 장면의 화면은 하나씩 우리 오류 그림(`errorScreens`, 캔버스 2D 네 장, 내장 `meshBasicMaterial`)으로 바뀝니다.
  - 바뀌는 차례
    - 바뀌는 차례는 진행률만의 함수(`lib/screenBots`의 `errorSchedule`·`errorLocal`)입니다.
    - 실제 화면을 넣은 표는 `errorPlan`입니다.
  - 탑 쪽과 하늘 쪽
    - 탑 쪽은 `TowerNoise`의 겹입니다(그림마다 InstancedMesh 하나).
    - 이 겹은 그림 판보다 위, 버블·깜빡임·금보다 아래에 놓입니다.
    - 하늘 쪽은 `Sky`의 `SkyErrors`이고 (모양, 그림)마다 하나씩 판 앞 0.3m에 둡니다.
  - YouTube 그림
    - 오류 그림은 노이즈 장면(≥ 0.70, `mayShowThumbnail`이 false)에만 나오므로 YouTube 그림 위에 얹히지 않습니다.
    - 오류 그림에 YouTube의 표지(빨간 둥근 네모의 재생 단추·로고·글꼴·배치·그쪽 오류 문구)를 쓰지 않습니다.
  - 봇이 나오는 곳과 길
    - 하늘의 나오는 곳과 길은 봇 번호만의 함수입니다(`botSource`·`skyPath`).
    - 탑의 나오는 곳은 태어날 때 캐릭터에게 가까운 오류 화면입니다(`botSourceNear`, `errorPlan`의 `planPath`가 태어날 때마다 다시 정함). 길은 `towerPath`입니다.
    - 탑의 길은 탑 단의 턱과 받침(`towerLedges`)에 부딪혀 튀는 포물선 조각들(`EmergePath.hops`)입니다. 태어날 때 한 번 계산하고, 자리는 조각 안의 시각만의 함수라 되감기·건너뛰기에서도 같습니다.
    - 클립 위상도 길의 함수입니다. 팔다리는 `EmergePose.phase`(1초 주기)이고, 탑의 몸통 공중제비는 `tumbleTurn`(`path.tumble` 바퀴/s로 정수 바퀴)입니다.
    - 하늘 봇은 Tumble 클립을 그대로 씁니다. 탑 봇은 `botModel`이 Tumble을 몸통 움직임(`turn`)과 팔다리(`flail`)로 나눈 것을 `turn[몸통] × flail[팔다리]`로 합쳐 그립니다. 공중제비를 느리게 돌려도 끊겨 보이지 않게 Tumble을 60장 뽑습니다.
    - 받침에 닿으면 그 높이(`floor`)에서 걷기 시작합니다. 걷는 봇은 `stepCrowd`의 `ground`(`errorPlan`의 `crowdGround`, 받침의 단 높이)를 딛습니다.
    - 기다림은 나오는 줄(`queueEmerge`, 1초에 기기별 `NOISE.emerge.rate`마리)이라 한꺼번에 태어나도 하나씩 나옵니다. 되감거나 크게 뛰면 줄을 비웁니다.
    - 봇 수는 l을 따라 한 마리씩 이어서 늘어납니다(`botCount`, 계단처럼 한 번에 두 배가 되지 않음).
    - 길 위의 자리는 나온 뒤의 시각 age만의 함수(`emergePose`)입니다.
    - 그래서 무리는 `BOT.falling` + `crowd.age`로 길을 따르다 땅에서 `walking`이 됩니다(`stepCrowd`의 `emerge`, 탈출 중에는 `stepEmerging`).
    - age < 0(기다림)인 봇은 그리지 않습니다.
    - 화면을 더하거나 탑 단을 바꾸면 `lib/screenBots.test.ts`가 턱을 뚫는 길을 먼저 봅니다.

## 깨기와 탈출 결말

- **깨기와 탈출 결말**(`components/canvas/Escape.tsx` 등, 값 `config/escape.ts`):
  - 깬 화면
    - 깬 화면은 `escapeSignals`의 `breakSignals.breaks`(깬 시각)입니다.
    - 금이 번진 화면은 `TowerNoise`가 0.1초마다 다시 구하고 스토어의 화면 상태는 건드리지 않습니다.
  - 깬 순간의 반응
    - 깬 뒤의 시각만의 함수(`lib/escape`의 `breakKick`, 값 `BREAK.kick`)입니다. 가장 최근에 깬 화면 하나에 `BreakFlash`가 번쩍임과 퍼지는 번짐을 얹고(번쩍이는 0.3초 동안만 드로 콜 +2), `CameraRig`가 흔들림·기울기·시야각 당김을 더합니다.
    - 줌인해 서 있는 동안은 카메라를 매 프레임 다시 쓰지 않으므로 지난 프레임에 더한 흔들림을 먼저 되돌립니다(`kickApplied`). 연출(2026 전환·되감기·탈출·인트로) 중에는 더하지 않습니다.
    - 캐릭터 동작은 넣지 않습니다(사용자 결정). 동작 줄이기에서는 번쩍이기만 합니다.
  - 탈출 연출
    - 탈출은 연출 시작부터의 시각 E만의 함수(`lib/escape`)입니다.
    - 2026 전환처럼 스토어 `escape`(`idle` → `running` → `done`)로 스크롤과 조작을 잠그고 `EraScroll`·`ShiftSkip`이 같은 레터박스·건너뛰기를 씁니다.
    - 끝나면 스크롤을 질문 장면(`ESCAPE.settle`)으로 옮깁니다.
    - 노이즈 장면 앞(< 0.70)으로 되감으면 `Escape`가 깬 화면과 무너진 더미, 사라진 봇(`restoreBots`), Rapier 몸을 모두 지웁니다.
    - 캐릭터는 암전 한가운데(`escapeCutAt`)에서만 옮깁니다.
    - Rapier는 땅의 자리 가까이 내려앉는 TV 풀(기기 등급별)에만 쓰고 쉬면 자세(mode 2)를 적습니다. 건너뛰거나 끝나면 떨어지던 몸은 계산식 자세로 돌아갑니다.
  - 무너지는 더미
    - 무너지는 더미의 조각은 탑에 그려진 몸 그대로입니다.
    - `lib/escape`의 `rubbleInput`·`rubbleBody`가 탑과 같은 `panelPick`으로 평면·곡면 패널과 밟는 상자의 상자를 정합니다.
    - 그리는 행렬은 T(자세) · R · T(−offset) · S(tv.scale)라서 무너지기 전 행렬이 탑의 TV 행렬과 같습니다.
    - 큰 TV의 `tv.scale`은 이미 칸 수만큼 커서 칸 수를 다시 곱하지 않습니다.
    - 화면은 탑의 금 간 덮개와 같은 그림·색 `CRACK_PATTERN`·`CRACK_COLOR`에서 `rubbleGlass(E)`로 섞입니다.
    - 더미의 몸·화면을 바꾸면 바뀌는 순간(`towerDownAt`)의 모습이 탑과 같은지 `lib/escape.test.ts`가 먼저 확인합니다.
  - 쓰러진 것의 충돌체
    - 쓰러진 것(넘친 TV, 무너진 TV·판)은 `fallenColliders`에 쌓습니다.
    - 그중 캐릭터 둘레 10m 안의 것만 `activeWorld`의 `refreshFallen`이 2026 세계의 충돌체에 붙입니다(Player가 매 프레임 부름).
    - 탑이 무너지면(`towerDown`) 탑의 원기둥·디딤돌 충돌체와 탑 TV의 C 대상을 빼고 받침의 단(디딤 턱)은 남깁니다(`collapsedColliders`).
  - 얹혀 쉬던 것
    - 노이즈 장면의 블록과 넘친 TV 가운데 탑의 단·턱에 얹혀 쉬던 것은 내려앉을 높이를 `lib/escape`의 `perchDrops`로 한 번 구합니다.
    - 기준은 탈출이 시작된 첫 프레임의 자세이고 내려앉는 곳은 바로 아래 주저앉은 판(같은 칸이면 앞의 것 위)입니다.
    - 그다음 `perchFall(E)`로 무너지는 순간부터 떨어집니다.
    - 블록의 고정 충돌체도 그 높이로 옮깁니다.
    - 탑에 무엇을 얹는 새 물체를 더하면 같은 길로 내려앉힙니다.
  - 결말의 새벽
    - 결말의 새벽은 `lib/escape`의 `escapeDawn(E)`입니다.
    - `Noise`가 이 값을 `eraLight.dawn`과 `<html>`의 `--dawn`에 씁니다.
    - `SceneRoot`가 조명과 환경맵 세기, 안개를 그 시각의 값에서 `ESCAPE.dawn`(절대값)으로 섞고 배경은 `SceneLoader`의 `.escape-dawn` 층입니다.
    - 그래서 끊은 뒤의 정적에는 질문 장면의 어두움(`NOISE.quiet.light`)을 곱하지 않습니다.
    - 조명을 바꾸는 새 연출도 물체마다 빛을 더하지 말고 이 길(`eraLight`)로 겁니다.
    - 질문 장면에서 꺼진 2026 하늘 스크린은 새벽이 `ESCAPE.dawn.skyHide`만큼 밝아지면 숨습니다(`skyScreensShown`).
    - 새벽의 해는 `components/canvas/Horizon`의 `DawnSun`입니다. 자리는 새벽 값과 캐릭터가 내려선 방위(`escapeSignals.azimuth`)만의 함수(`dawnSun`)라 무너진 탑 너머에서 떠오릅니다. 안개를 끈 가산 혼합 판 둘(원반·빛무리, 빛줄기)이고 새벽 전에는 숨깁니다.
    - 지평선의 먼 기둥(`Horizon`의 `Skyline`)은 새벽 0.04~0.7 사이에 기둥마다 다른 때에 땅속으로 내려가 해를 가리지 않습니다(`lib/sky`의 `skylineSink`, 새벽만의 함수). 다 묻힌 뒤에는 그리지 않습니다.
    - 하늘색은 CSS 층(`.escape-dawn`)이라 화면에 붙어 있고, 시점을 돌려도 해가 제자리에 있도록 해만 3D로 둡니다.
  - 탈출 시간표
    - 탈출 시간표는 물러나는 카메라를 위해 15.5초로 늘었습니다.
    - 카메라는 가장 빠를 때도 초속 12m 아래이고 테스트가 이를 지킵니다.
