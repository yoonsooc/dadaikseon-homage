// TV 화면이 보여 주는 내용. 필드 TV와 타워 TV가 같은 모델을 씁니다.
// node --test에서도 불러오므로 다른 모듈을 import하지 않습니다.

export type ScreenState =
  /** 꺼진 화면 */
  | { kind: "off" }
  /** content/gradients의 gradient 하나(id = 파일 이름에서 gradient_ 를 뗀 값) */
  | { kind: "gradient"; gradientId: string }
  /** YouTube 영상. 스트리밍(플레이어)을 시작하기 전에는 썸네일만 보입니다. */
  | { kind: "youtube"; videoId: string }
  /** 필드 TV 전용: 썸네일 위에 제목과 글 목록을 얹은 안내 화면. 스트리밍하지 않습니다. */
  | { kind: "panel"; videoId: string }
  /** 지지직거리는 화면(신호 없음). 동작하는 TV라서 줌인·전원·영상 지정이 됩니다. */
  | { kind: "static" }
  /** 깨진 화면. 고장 난 TV라서 어떤 조작도 받지 않습니다. pattern은 금 간 유리 그림의 번호(0부터)입니다. */
  | { kind: "broken"; pattern: number };

export const SCREEN_OFF: ScreenState = { kind: "off" };

/** 금 간 유리 그림의 가짓수(components/canvas/brokenGlass.ts가 이 수만큼 그립니다) */
export const BROKEN_PATTERNS = 4;

/** 고장 난 TV인지. 줌인, 전원, 영상 지정, C 키 대상, 강조 테두리에서 모두 빠집니다. */
export function isBroken(screen: ScreenState | undefined): boolean {
  return screen?.kind === "broken";
}

export function sameScreen(a: ScreenState | undefined, b: ScreenState | undefined): boolean {
  if (!a || !b) return a === b;
  switch (a.kind) {
    case "off":
      return b.kind === "off";
    case "gradient":
      return b.kind === "gradient" && a.gradientId === b.gradientId;
    case "youtube":
    case "panel":
      return b.kind === a.kind && a.videoId === b.videoId;
    case "static":
      return b.kind === "static";
    case "broken":
      return b.kind === "broken" && a.pattern === b.pattern;
  }
}
