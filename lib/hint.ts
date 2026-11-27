// HUD의 한 줄 안내(조작 버튼 위): 지금 할 수 있는 일을 하나만 고릅니다. 데스크톱은 키 이름(`X 길게`)을 함께 적고, 터치는 버튼 이름으로 말합니다.
// 새 동작이 생기면(id가 바뀜) HUD가 잠깐 강조합니다. DOM에 기대지 않아 node --test로 검증합니다.

export interface HintContext {
  /** 조작을 받는지(ready, 미래 전환·탈출 중이 아님) */
  control: boolean;
  touch: boolean;
  mode: "walk" | "zoom" | "full";
  /** 봇 점령 잠금 */
  occupied: boolean;
  /** 미래 세계(7a~) */
  future: boolean;
  /** 7b·7c 노이즈(깨기를 쓸 수 있는 시기) */
  noise: boolean;
  /** 7c 질문(또는 탈출 끝) */
  quiet: boolean;
  /** NPC 앞 */
  nearNpc: boolean;
  /** C로 줌인할 수 있는 TV 앞(잠금 아님) */
  zoomable: boolean;
  /** TV 조작 잠금(NPC가 멈춤) */
  tvLocked: boolean;
  /** 앞의 TV가 고장 났거나 깨진 화면 */
  blocked: boolean;
  /** 길게 눌러 깰 수 있는 대상: 앞의 탑 화면 또는 안테나 */
  breakable: "screen" | "antenna" | null;
}

export interface Hint {
  /** 바뀌면 HUD가 잠깐 강조합니다 */
  id: string;
  text: string;
  /** 데스크톱의 키 이름(터치는 null) */
  keys: string | null;
}

/** 지금의 한 줄 안내. 조작을 받지 않는 동안(불러오기·인트로·연출)은 null */
export function contextHint(c: HintContext): Hint | null {
  if (!c.control) return null;
  const key = (desktop: string) => (c.touch ? null : desktop);
  if (c.occupied) return { id: "occupied", text: c.touch ? "봇에게 둘러싸였습니다 · 위로 밀어 이전 시기로" : "봇에게 둘러싸였습니다 · 휠을 올려 이전 시기로", keys: key("Wheel ↑") };
  if (c.mode !== "walk") return { id: "zoom", text: "화면을 보는 중 · 나가면 다시 걷기", keys: key("Esc") };
  if (c.breakable === "antenna") return { id: "antenna", text: c.touch ? "안테나에서 깨기를 길게 눌러 신호 끊기" : "안테나에서 길게 눌러 신호 끊기", keys: key("X 길게") };
  if (c.nearNpc) return { id: "npc", text: "숨은 나에게 말 걸기", keys: key("C") };
  if (c.breakable === "screen" && c.zoomable) return { id: "break", text: c.touch ? "줌인하거나 깨기를 길게 눌러 깨기" : "줌인하거나 길게 눌러 깨기", keys: key("C · X 길게") };
  if (c.breakable === "screen") return { id: "break-only", text: c.touch ? "깨기를 길게 눌러 깨기" : "길게 눌러 깨기", keys: key("X 길게") };
  if (c.zoomable && c.tvLocked) return { id: "tv-locked", text: "TV 조작이 잠겨 있습니다", keys: null };
  if (c.zoomable) return { id: "zoom-ready", text: "화면 앞에 섰습니다 · 줌인", keys: key("C") };
  if (c.blocked) return { id: "blocked", text: "고장 난 화면입니다", keys: null };
  if (c.quiet) return { id: "quiet", text: "모든 화면이 꺼졌습니다 · 위로 밀면 노이즈가 돌아옵니다", keys: key("Wheel ↑") };
  if (c.noise) return { id: "noise", text: "화면 앞에 서면 줌인 · 길게 눌러 깨기", keys: key("C · X") };
  if (c.future) return { id: "future", text: "화면 앞에 서면 줌인", keys: key("C") };
  return { id: "walk", text: c.touch ? "왼쪽을 끌어 걷기 · 세로로 밀어 시기 바꾸기" : "걸어서 둘러보기 · 스크롤로 시기 바꾸기", keys: key("WASD · Wheel") };
}
