import { create } from "zustand";
import { NPC } from "@/config/npc";
import type { EraSegmentId } from "@/config/era";
import type { GuideGesture, GuideTopic } from "@/config/guide";
import type { BootMarks, BootStep } from "./boot";
import type { EscapePhase } from "./escape";
import { eraAt } from "./era";
import { advanceTalk, pointsAtCut, speechMs, type TalkProgress } from "./guide";
import { HUD_DEFAULTS, type HudPrefs } from "./hudPrefs";
import type { IntroStage } from "./intro";
import { INITIAL_LOAD_STATE, type LoadForce, type LoadState } from "./load";
import * as screenActions from "./screenActions";
import type { ScreenState } from "./screens";
import type { ShiftPhase } from "./transition";

/** 진행률을 0~1로 자릅니다(NaN은 0). */
const clampEra = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export type RendererBackend = "webgpu" | "webgl2";

/**
 * Full 모드의 방식. "native"는 Fullscreen API(화면 DOM이 브라우저 전체 화면), "pose"는 그것을 쓸 수 없는
 * 환경의 대체(카메라가 화면이 뷰포트를 채우는 자리까지 다가감)입니다.
 */
export type FullMode = "off" | "native" | "pose";

export type Mode = "walk" | "zoom" | "full";

export interface GridState {
  /** 실제로 초기화된 렌더러 백엔드. 캔버스가 준비되기 전에는 null입니다. */
  rendererBackend: RendererBackend | null;
  /** 커서가 올라가 있는 TV */
  hoveredId: string | null;
  /** 캐릭터가 앞에 서 있어 C 키로 줌인할 수 있는 TV */
  nearbyId: string | null;
  /** 캐릭터가 앞에 서 있지만 고장 나서 조작할 수 없는 TV. 안내(HUD)에만 씁니다. */
  blockedId: string | null;
  /** 줌인한 TV. null이면 캐릭터로 걸어 다니는 상태입니다. */
  focusedId: string | null;
  /** 줌인한 TV를 Full 모드로 보고 있는지 */
  full: FullMode;
  /**
   * 시기(config/era.ts). EraScroll이 씁니다.
   * - `target`: 스크롤 위치에서 바로 나온 진행률(0~1). 스크롤할 때마다 바뀝니다.
   * - `progress`: 장면·자막·진행 표시가 쓰는 진행률(shown). target을 부드럽게, 1초에 ERA_FOLLOW.maxRate 이하로 따라갑니다
   *   (lib/era의 followProgress). 큰 점프에서도 구간을 차례로 지나가므로, 사건은 이 값이 경계를 넘을 때(lib/era의 eraCrossings로
   *   이전 값과 비교) 걸면 순서대로 일어납니다.
   * - `id`, `local`: progress가 속한 구간과 그 구간 안의 진행(0~1)
   * 장면 쪽은 useFrame 안에서 `useGridStore.getState().era`로 읽으면 React를 다시 그리지 않습니다.
   * 구간이 바뀔 때만 다시 그리면 되는 곳은 `state.era.id`만 고릅니다.
   */
  era: { target: number; progress: number; id: EraSegmentId; local: number };
  /** HUD에서 켜고 끄는 것(components/ui/HudOverlay, lib/hudPrefs). status는 상태 정보, keys는 조작 키 안내입니다. */
  hud: HudPrefs;
  /**
   * 2022 → 미래 전환 연출의 단계(lib/transition). idle이 아니면 스크롤과 조작(이동·시점·점프·C·클릭·메뉴)이 잠깁니다.
   * 바뀔 때만 다시 그리면 되는 UI(건너뛰기 버튼, 스크롤 잠금)가 고르고, 매 프레임의 시간은 components/canvas/eraSignals의 eraShift에 있습니다.
   */
  shift: ShiftPhase;
  /**
   * 탈출 결말(안테나에서 X 길게 → "신호 끊기", lib/escape). running 동안은 미래 전환처럼 스크롤과 조작이 잠기고, done은 끝 상태(탑이 무너지고
   * 봇이 사라진 채 7c의 정적)입니다. 7b 앞(< 0.70)으로 되감으면 idle로 돌아갑니다. 매 프레임의 시간은 components/canvas/escapeSignals에 있습니다.
   */
  escape: EscapePhase;
  /** 봇 점령 잠금(lib/escape의 stepOccupation). 켜진 동안 이동·점프·깨기를 받지 않고, 스크롤(7b 앞으로)만 풉니다. */
  occupied: boolean;
  /** 길게 눌러 깰 수 있는 대상(Player가 바뀔 때만 씀). HUD의 안내 줄과 터치의 깨기 버튼이 읽습니다. */
  breakable: "screen" | "antenna" | null;
  /** 이번 7b에서 화면을 하나라도 깼는지(NPC의 말이 바뀜) */
  broke: boolean;

  /** TV별 현재 화면(TV id → 내용). seedScreens가 채우기 전에는 비어 있습니다. */
  screens: Record<string, ScreenState>;
  /** TV별 처음 화면. "기본 피드로" 되돌릴 때 씁니다. */
  defaults: Record<string, ScreenState>;
  /** 꺼진 TV를 켰을 때 띄울 화면: 끄기 직전의 화면, 처음부터 꺼져 있던 타워 TV는 배정해 둔 gradient */
  wake: Record<string, ScreenState>;
  /**
   * 스트리밍(YouTube 플레이어가 떠서 재생) 중인 TV → 시작 시각(Date.now(), ms).
   * 줌인을 풀어도 남아 있으며, 전원을 끄거나 영상이 아닌 화면으로 바뀌면 지워집니다.
   */
  streamSince: Record<string, number>;

  /**
   * 부하 상태. LoadMonitor가 0.5초마다(스트림 수가 바뀌면 바로) 갱신합니다.
   * `load.over`가 초과 여부이고, 히스테리시스가 이미 적용된 값입니다.
   */
  load: LoadState;
  /** 검증용 강제: "over"는 항상 초과, "calm"은 초과하지 않음, null이면 신호대로. `?load=`가 처음 값을 정합니다. */
  loadForce: LoadForce | null;

  /**
   * NPC의 보이는 모습: 경고 상태인지(머리 위 !, 몸 색)와 서 있는 곳(null이면 제자리, 아니면 그 TV 옆).
   * 행동은 lib/npc.ts의 상태 기계가 정하고, Npc 컴포넌트가 바뀔 때만 옮겨 적습니다.
   */
  npc: { alert: boolean; at: string | null };
  /** NPC가 대답하는 중인지. 말을 걸면 켜지고 그 줄의 길이만큼 뒤 꺼집니다(lib/guide의 speechMs). */
  npcTalking: boolean;
  /**
   * GUIDE가 마지막으로 한 말(Phase 15b): 대사 묶음·줄 번호·글·손짓과 시작 시각(performance.now()). 말풍선·HUD 한 줄·손짓이 읽습니다.
   * 줄이 없는 상황(홀 시기)이면 null이고 말풍선은 말줄임표입니다.
   */
  guideSay: { topic: GuideTopic; index: number; text: string; gesture: GuideGesture; at: number; point: boolean } | null;
  /** 묶음마다 다음에 말할 줄 번호(lib/guide의 advanceTalk) */
  guideProgress: TalkProgress;
  /** GUIDE가 차단기를 가리키는 줄(config/guide의 point)을 말했는지(Phase 17f). 켜져 있는 동안 차단기의 빛기둥·화면 끝 화살표가 뜨고, 깬 화면이 없어지거나 탈출이 시작되면 GuideMarker가 끔 */
  guidePoint: boolean;
  /**
   * TV 조작 잠금이 끝나는 시각(Date.now(), ms). 0이면 잠겨 있지 않습니다.
   * 잠긴 동안에는 줌인·Full·전원 켜기·영상 지정이 막히고, 이동·점프·시점과 전원 끄기, NPC에게 말 걸기는 그대로입니다.
   */
  lockedUntil: number;

  /**
   * 접속 뒤의 단계: 불러오는 중(boot) → 시작 연출(intro) → 조작 가능(ready). ready가 되기 전에는 이동·시점·점프·C·클릭 줌인·
   * 빠른 메뉴를 받지 않습니다(lib/intro.ts). 3D를 쓸 수 없을 때도 메뉴를 쓰도록 ready로 둡니다.
   */
  stage: IntroStage;
  /** 이 접속에서 인트로를 재생할지. BootScreen이 처음에 정하고, 카메라는 불러오는 동안 시작 구도에 서 있을지를 이것으로 압니다. */
  introPlanned: boolean;
  /** 불러오기 단계별로 끝난 시각(performance.now(), ms)과, 장면이 오류로 멈췄을 때의 사유 */
  boot: { marks: BootMarks; failed: string | null };

  setRendererBackend: (backend: RendererBackend) => void;
  setHovered: (id: string | null) => void;
  setNearby: (id: string | null) => void;
  setBlocked: (id: string | null) => void;
  /** 스크롤 위치에서 나온 진행률(target)을 적습니다. shown(progress)은 EraScroll의 따라가기가 setEraShown으로 옮깁니다. */
  setEraTarget: (target: number) => void;
  /** 장면·자막이 쓰는 진행률(shown)을 적습니다. 구간과 구간 안의 진행은 lib/era.ts의 eraAt으로 함께 구합니다. */
  setEraShown: (progress: number) => void;
  /** target과 shown을 함께 옮깁니다(따라가기 없이 바로). 검증용 `?era=`만 씁니다. */
  jumpEra: (progress: number) => void;
  setHud: (prefs: Partial<HudPrefs>) => void;
  setShift: (shift: ShiftPhase) => void;
  setEscape: (escape: EscapePhase) => void;
  setOccupied: (occupied: boolean) => void;
  setBreakable: (breakable: "screen" | "antenna" | null) => void;
  setBroke: (broke: boolean) => void;
  setFull: (full: FullMode) => void;
  focus: (id: string) => void;
  unfocus: () => void;
  /** 처음 화면을 채웁니다. 이미 바뀐 TV는 건드리지 않습니다. */
  seedScreens: (defaults: Record<string, ScreenState>, wake: Record<string, ScreenState>) => void;
  /** 카메라가 TV에 도착했을 때. 영상 화면이면 이때 플레이어를 띄웁니다(스트리밍 시작). */
  activate: (id: string) => void;
  /** YouTube 영상을 지정하고 바로 스트리밍합니다. */
  assignVideo: (id: string, videoId: string) => void;
  /** 처음 화면으로 되돌립니다. */
  resetScreen: (id: string) => void;
  powerOff: (id: string) => void;
  powerOn: (id: string) => void;
  /** 부하 수집기 전용. overSince는 여기서 채웁니다. */
  setLoad: (load: Omit<LoadState, "overSince">) => void;
  forceLoad: (force: LoadForce | null) => void;
  setNpc: (npc: { alert: boolean; at: string | null }) => void;
  /** NPC에게 말을 겁니다(C). 지금 상황의 대사 묶음에서 다음 줄을 말하고(없으면 말줄임표), 차단기를 가리키는 줄이면 guidePoint를 켭니다. */
  talkToNpc: (topic: GuideTopic | null) => void;
  setGuidePoint: (point: boolean) => void;
  /** 지금부터 ms 동안 TV 조작을 잠급니다. 시간이 지나면 스스로 풀립니다. */
  lockTv: (ms: number) => void;
  setStage: (stage: IntroStage) => void;
  planIntro: (planned: boolean) => void;
  /** 불러오기 단계 하나가 끝났을 때. 처음 한 번만 적습니다. */
  markBoot: (step: BootStep) => void;
  failBoot: (reason: string) => void;
}

/** TV 조작이 잠겨 있는지. 시각을 직접 비교하므로 해제 타이머가 늦게 돌아도(가려진 탭) 정확합니다. */
export function isTvLocked(state: { lockedUntil: number }, now: number = Date.now()): boolean {
  return state.lockedUntil > now;
}

let speechTimer: ReturnType<typeof setTimeout> | undefined;
let lockTimer: ReturnType<typeof setTimeout> | undefined;

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

// 3D 캔버스(R3F 루트), drei <Html>의 별도 React 루트, 일반 DOM UI가 같은 상태를 봐야 하므로
// React 컨텍스트 대신 모듈 단위 스토어를 씁니다.
export const useGridStore = create<GridState>((set, get) => ({
  rendererBackend: null,
  hoveredId: null,
  nearbyId: null,
  blockedId: null,
  focusedId: null,
  full: "off",
  era: { target: 0, progress: 0, id: eraAt(0).id, local: 0 },
  hud: HUD_DEFAULTS,
  shift: "idle",
  escape: "idle",
  occupied: false,
  breakable: null,
  broke: false,
  screens: {},
  defaults: {},
  wake: {},
  streamSince: {},
  load: INITIAL_LOAD_STATE,
  loadForce: null,
  npc: { alert: false, at: null },
  npcTalking: false,
  guideSay: null,
  guideProgress: {},
  guidePoint: false,
  lockedUntil: 0,
  stage: "boot",
  introPlanned: false,
  boot: { marks: {}, failed: null },

  setRendererBackend: (rendererBackend) => set({ rendererBackend }),
  setHovered: (hoveredId) => set({ hoveredId }),
  setNearby: (nearbyId) => set({ nearbyId }),
  setBlocked: (blockedId) => set({ blockedId }),
  setEraTarget: (target) =>
    set((state) => {
      const value = clampEra(target);
      return state.era.target === value ? state : { era: { ...state.era, target: value } };
    }),
  setEraShown: (progress) =>
    set((state) => {
      const value = clampEra(progress);
      if (state.era.progress === value) return state;
      const { id, local } = eraAt(value);
      return { era: { ...state.era, progress: value, id, local } };
    }),
  jumpEra: (progress) =>
    set(() => {
      const value = clampEra(progress);
      const { id, local } = eraAt(value);
      return { era: { target: value, progress: value, id, local } };
    }),
  setHud: (prefs) => set((state) => ({ hud: { ...state.hud, ...prefs } })),
  setShift: (shift) => set((state) => (state.shift === shift ? state : { shift })),
  setEscape: (escape) => set((state) => (state.escape === escape ? state : { escape })),
  setOccupied: (occupied) => set((state) => (state.occupied === occupied ? state : { occupied })),
  setBreakable: (breakable) => set((state) => (state.breakable === breakable ? state : { breakable })),
  setBroke: (broke) => set((state) => (state.broke === broke ? state : { broke })),
  setFull: (full) => set((state) => ({ full: state.focusedId ? full : "off" })),
  // 다른 TV로 옮겨 가면 Full 모드는 풀립니다(전체 화면 요소가 그 TV의 화면이므로).
  // 잠금은 여기가 아니라 사용자가 TV를 고르는 길(useGridNavigation의 activateTv: E, 클릭, 빠른 메뉴)에서 막습니다.
  // 고장 난 TV(깨진 화면)에는 어느 길로도 줌인하지 않습니다.
  focus: (focusedId) =>
    set((state) =>
      state.focusedId === focusedId || !screenActions.canFocus(state, focusedId) ? state : { focusedId, full: "off" },
    ),
  unfocus: () => set({ focusedId: null, full: "off" }),

  seedScreens: (defaults, wake) =>
    set((state) => ({
      defaults,
      screens: { ...defaults, ...state.screens },
      wake: { ...wake, ...state.wake },
    })),
  // 화면을 바꾸는 계산은 lib/screenActions.ts에 있습니다(고장 난 TV는 어떤 조작도 받지 않는다는 규칙 포함).
  activate: (id) => set((state) => screenActions.activateScreen(state, id, Date.now()) ?? state),
  // 아래 셋(영상 지정, 처음 화면으로, 전원 켜기)은 잠긴 동안 아무것도 하지 않습니다. 전원 끄기는 잠그지 않습니다.
  assignVideo: (id, videoId) =>
    set((state) => (isTvLocked(state) ? state : (screenActions.assignVideo(state, id, videoId, Date.now()) ?? state))),
  resetScreen: (id) => set((state) => (isTvLocked(state) ? state : (screenActions.resetScreen(state, id) ?? state))),
  powerOff: (id) => set((state) => screenActions.powerOff(state, id) ?? state),
  powerOn: (id) =>
    set((state) => (isTvLocked(state) ? state : (screenActions.powerOn(state, id, Date.now()) ?? state))),

  setLoad: (next) =>
    set((state) => {
      const previous = state.load;
      // 내용이 같은 배열·객체는 이전 것을 그대로 써서, 바뀐 값을 보는 쪽만 다시 그려지게 합니다.
      const reasons = sameList(previous.reasons, next.reasons) ? previous.reasons : next.reasons;
      const signals = (Object.keys(next.signals) as (keyof LoadState["signals"])[]).every(
        (key) => previous.signals[key] === next.signals[key],
      )
        ? previous.signals
        : next.signals;
      if (
        previous.score === next.score &&
        previous.realScore === next.realScore &&
        previous.over === next.over &&
        previous.streamLimit === next.streamLimit &&
        reasons === previous.reasons &&
        signals === previous.signals
      ) {
        return state;
      }
      const overSince = next.over ? (previous.overSince ?? Date.now()) : null;
      return { load: { ...next, reasons, signals, overSince } };
    }),
  forceLoad: (loadForce) => set({ loadForce }),

  setNpc: (npc) => set((state) => (state.npc.alert === npc.alert && state.npc.at === npc.at ? state : { npc })),
  talkToNpc: (topic) => {
    const step = advanceTalk(get().guideProgress, topic);
    const line = step.line;
    set((state) => ({
      npcTalking: true,
      guideProgress: step.progress,
      guideSay: line && step.topic ? { topic: step.topic, index: step.index, text: line.text, gesture: line.gesture, at: performance.now(), point: pointsAtCut(line) } : null,
      guidePoint: state.guidePoint || pointsAtCut(line),
    }));
    clearTimeout(speechTimer);
    speechTimer = setTimeout(() => set({ npcTalking: false }), speechMs(line?.text ?? null, NPC.speechMs));
  },
  setGuidePoint: (guidePoint) => set((state) => (state.guidePoint === guidePoint ? state : { guidePoint })),
  lockTv: (ms) => {
    set({ lockedUntil: Date.now() + ms });
    clearTimeout(lockTimer);
    // 끝나는 시각에 값을 0으로 돌려, 잠금 여부를 구독하는 쪽(HUD)이 다시 그려지게 합니다.
    lockTimer = setTimeout(() => set({ lockedUntil: 0 }), ms);
  },
  setStage: (stage) => set({ stage }),
  planIntro: (introPlanned) => set({ introPlanned }),
  markBoot: (step) =>
    set((state) =>
      state.boot.marks[step] !== undefined
        ? state
        : { boot: { ...state.boot, marks: { ...state.boot.marks, [step]: Math.round(performance.now()) } } },
    ),
  failBoot: (reason) => set((state) => (state.boot.failed ? state : { boot: { ...state.boot, failed: reason } })),
}));

/** 잠금 여부를 구독할 때 쓰는 선택자. 막을지 말지를 판단할 때는 시각을 비교하는 isTvLocked를 씁니다. */
export function selectLocked(state: Pick<GridState, "lockedUntil">): boolean {
  return state.lockedUntil > 0;
}

/** 부하가 임계값을 넘은 상태인지. 전환 시점은 `useGridStore.subscribe`로 이전 값과 비교해 잡습니다. */
export function selectOver(state: Pick<GridState, "load">): boolean {
  return state.load.over;
}

/** 조작을 받는지: 시작 연출이 끝났고(ready) 미래 전환 연출·탈출 연출 중이 아님. 봇 점령 잠금(occupied)은 따로 봅니다(시점·C는 그대로). */
export function canControl(state: Pick<GridState, "stage" | "shift"> & { escape?: EscapePhase }): boolean {
  return state.stage === "ready" && state.shift === "idle" && state.escape !== "running";
}

/** 걷기(이동·점프·깨기)를 받는지: 조작을 받고 봇에게 점령되지 않음 */
export function canWalk(state: Pick<GridState, "stage" | "shift" | "occupied"> & { escape?: EscapePhase }): boolean {
  return canControl(state) && !state.occupied;
}

/** 지금의 조작 모드: 걷기 → (E) 줌인 → (F) Full */
export function selectMode(state: Pick<GridState, "focusedId" | "full">): Mode {
  if (state.focusedId === null) return "walk";
  return state.full === "off" ? "zoom" : "full";
}
