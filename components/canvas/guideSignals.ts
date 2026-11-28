// 차단기 표시(Phase 17f)의 프레임 값. GuideMarker(캔버스)가 매 프레임 쓰고 HUD의 화면 끝 화살표(components/ui/GuideArrow)가 읽습니다.
// HUD에서도 가져오므로 다른 장면 모듈을 import하지 않습니다.

export const guideSignals = {
  /** 빛기둥·화살표를 띄우는 중인지(lib/guide의 markerShown, 줌인 중에는 false) */
  shown: false,
  /** 차단기가 화면 안이면 true(화살표를 띄우지 않음) */
  onScreen: true,
  /** 화살표의 화면 자리(px)와 각(라디안, lib/guide의 edgeArrow) */
  x: 0,
  y: 0,
  angle: 0,
  /** 캐릭터에서 차단기까지의 거리(m) */
  distance: 0,
};
