"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import { ERA_HOLD, type EraSegmentId } from "@/config/era";
import {
  activeMarker,
  captionFor,
  eraAt,
  eraFromQuery,
  eraMarkers,
  eraSpans,
  followProgress,
  progressFromScroll,
  scrollFromProgress,
  stepSegment,
} from "@/lib/era";
import { useGridStore } from "@/lib/store";
import { beginShift, gateShown, settleAfter, shiftCaption } from "@/lib/transition";
import { ESCAPE } from "@/config/escape";
import { eraShift } from "@/components/canvas/eraSignals";
import { holdScrollSpeed, initialScrollHint, railState, readScrollLearned, stepScrollHint, writeScrollLearned } from "@/lib/eraRail";

/** ▲▼를 누르고 있는 동안의 상태: 다음 프레임 번호, 누르기 시작한 시각·지난 프레임 시각(ms), 소수점까지 든 스크롤 위치(px) */
interface Hold {
  frame: number;
  started: number;
  last: number;
  y: number;
}

const MARKERS = eraMarkers();
/** 마지막 구간(7c 질문)의 시작. 더 내려갈 곳이 없으므로 여기부터는 스크롤 안내를 띄우지 않습니다. */
const FINAL_START = eraSpans().at(-1)?.start ?? 1;
/** 스크롤 안내를 다시 따지는 간격(ms) */
const HINT_TICK_MS = 500;
const localStore = () => window.localStorage;

/** 구획(`[data-era]`)마다 윗변이 화면 위에 닿는 스크롤 위치와, 끝까지 내린 스크롤 위치(px) */
interface Layout {
  anchors: number[];
  maxScroll: number;
}

function measure(): Layout {
  const sections = document.querySelectorAll<HTMLElement>("[data-era]");
  const top = window.scrollY;
  const anchors = Array.from(sections, (section) => section.getBoundingClientRect().top + top);
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  return { anchors, maxScroll };
}

/** 동작 줄이기 설정이면 부드러운 스크롤 대신 바로 옮깁니다. */
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
}

/**
 * 페이지 스크롤과 시기(era)를 잇습니다. 스크롤은 시기만 바꾸고 카메라는 움직이지 않습니다.
 * - 스크롤 위치를 진행률(0~1)로 바꿔 스토어의 `era.target`에 씁니다. 휠·밀기는 브라우저 기본 스크롤 그대로입니다(가로채지 않음).
 * - 장면·자막·진행 표시가 쓰는 `era.progress`(shown)는 target을 따라가는 값입니다. target과 다른 동안만 requestAnimationFrame으로
 *   lib/era의 followProgress를 돌립니다(속도 제한이 있어 큰 점프도 시기를 차례로 지나감, 값은 config/era.ts의 ERA_FOLLOW).
 * - 자막은 lib/era의 captionFor가 고릅니다(큰 점프 중에는 비우고 멈출 곳의 자막만).
 * - 동작 줄이기(prefers-reduced-motion: reduce)에서는 따라가지 않고 shown을 바로 target으로 옮깁니다. 넘은 경계는 이전 값과
 *   지금 값 사이의 lib/era의 eraCrossings로 차례대로 알 수 있으므로, 사건 쪽은 움직임 대신 페이드 등으로 처리하면 됩니다.
 * - 불러오는 동안·인트로 중(stage가 ready가 아님)과 TV에 줌인·Full인 동안에는 페이지 스크롤을 잠급니다(<html data-scroll>).
 * - 접속하면 맨 위에서 시작합니다(브라우저의 스크롤 복원을 끔). 검증용 `?era=0.9`는 조작 단계가 되면 그 진행률로 바로 옮깁니다.
 * - 오른쪽에 1988·2003·2018·2022·미래 눈금이 있는 진행 표시를 그립니다. 눈금을 누르면 그 시기로 스크롤합니다.
 *   방송 타임코드 모양: 어두운 유리 캡슐 안에서 지나온 쪽은 흰 선, 남은 쪽은 흐린 선이고, 지금 자리는 캡슐을 가로지르는 빨간
 *   재생선(.era-playhead)이 shown을 따라 눈금 사이에서도 이어서 움직입니다(lib/eraRail의 railState). 지나온 눈금에는 data-passed를 붙입니다.
 * - 스크롤 안내: 레일 옆의 작은 "스크롤 ↓ 시기 이동"(터치는 "밀어 올려 시기 이동"). 처음 온 방문자에게 보이고, 조금
 *   스크롤하면 숨고 localStorage에 기억하며, 스크롤 없이 한동안 있으면 다시 보입니다(lib/eraRail의 stepScrollHint).
 */
export function EraScroll() {
  const stage = useGridStore((state) => state.stage);
  const zoomed = useGridStore((state) => state.focusedId !== null || state.full !== "off");
  const shifting = useGridStore((state) => state.shift !== "idle" || state.escape === "running");
  const active = useGridStore((state) => activeMarker(state.era.progress, MARKERS));
  /** ▲▼ 단추가 갈 곳이 있는지(스크롤 위치 그대로의 target 기준). 누르고 있기는 구간 안에서도 움직이므로 맨 위·맨 아래에서만 막습니다. */
  const canPrev = useGridStore((state) => state.era.target > 0);
  const canNext = useGridStore((state) => state.era.target < 1);
  const layout = useRef<Layout>({ anchors: [], maxScroll: 0 });
  const track = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [hint, setHint] = useState(false);
  /** `?era=`로 옮길 진행률. 조작 단계가 된 뒤 한 번만 씁니다. */
  const pending = useRef<number | null | undefined>(undefined);
  /**
   * 눈금을 눌러 부드럽게 스크롤하는 동안의 도착지. 부드러운 스크롤은 끝에서 아주 천천히 다가가 경계 바로 앞(예: 0.5399)에
   * 잠깐 머무는데, 그 값을 target으로 쓰면 앞 구간의 자막이 잠깐 떴다가 바뀝니다. 그래서 도착할 때까지(또는 사용자가 휠·키·터치로
   * 끼어들 때까지) target은 도착지로 둡니다.
   */
  const destination = useRef<{ progress: number; y: number } | null>(null);
  /** ▲▼를 누르고 있는 동안의 스크롤(startHold). 떼면 null */
  const hold = useRef<Hold | null>(null);

  // 접속하면 맨 위에서 시작합니다. 새로 고침해도 브라우저가 지난 스크롤 위치로 되돌리지 않게 합니다.
  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo({ top: 0, behavior: "instant" });
    pending.current = eraFromQuery(window.location.search);
  }, []);

  // 스크롤 → target. 구획 높이가 바뀌면(창 크기, 글꼴 도착) 위치를 다시 잽니다.
  useEffect(() => {
    const update = () => {
      const { anchors, maxScroll } = layout.current;
      if (anchors.length === 0) return;
      const goal = destination.current;
      if (goal && Math.abs(window.scrollY - goal.y) >= 1) {
        useGridStore.getState().setEraTarget(goal.progress);
        return;
      }
      destination.current = null;
      useGridStore.getState().setEraTarget(progressFromScroll(window.scrollY, anchors, maxScroll));
    };
    // 사용자가 직접 스크롤하면 눈금의 도착지는 버리고 스크롤 위치를 따릅니다.
    const interrupt = () => {
      if (!destination.current) return;
      destination.current = null;
      update();
    };
    const interrupts = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    for (const type of interrupts) window.addEventListener(type, interrupt, { capture: true, passive: true });
    const remeasure = () => {
      layout.current = measure();
      update();
    };
    remeasure();
    const observer = new ResizeObserver(remeasure);
    const main = document.querySelector("main");
    if (main) observer.observe(main);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", remeasure);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", remeasure);
      for (const type of interrupts) window.removeEventListener(type, interrupt, { capture: true });
    };
  }, []);

  // target → shown 따라가기와 자막 고르기. target이 바뀌면 깨어나 프레임마다 한 걸음씩 가고, shown이 target에 닿으면 잠듭니다.
  // 자막은 지금 자막의 구획에 data-current를 붙여 보이고(나머지는 흐려짐, globals.css), <html data-era-caption>에 그 id를 적습니다
  // (자막이 비면 "none"). 글자는 모두 DOM에 그대로 있어 낭독·검색에 걸립니다.
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    let last = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let painted: EraSegmentId | null | undefined;
    const paintCaption = (id: EraSegmentId | null) => {
      if (id === painted) return;
      if (painted) document.querySelector(`[data-era="${painted}"]`)?.removeAttribute("data-current");
      if (id) document.querySelector(`[data-era="${id}"]`)?.setAttribute("data-current", "true");
      root.dataset.eraCaption = id ?? "none";
      painted = id;
    };
    const tick = (now: number) => {
      // 깨어난 첫 프레임은 지난 시각이 없으므로 한 프레임(1/60초)으로 셈합니다. 긴 끊김은 followProgress가 maxStep에서 자릅니다.
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      const state = useGridStore.getState();
      const { era, setEraShown } = state;
      const next = reduced.matches ? era.target : followProgress(era.progress, era.target, dt);
      // 미래 전환 연출의 문지기(lib/transition): shown이 2022 ↔ 미래 경계를 넘는 프레임이면 연출을 시작하고 경계 앞에 붙잡습니다.
      // 3D 장면이 돌고 있을 때만(장면이 시간을 셈) 겁니다. 3D를 쓸 수 없으면 예전처럼 진행률만 바뀝니다.
      const scene = state.boot.marks.frame !== undefined && state.boot.failed === null;
      const gate = scene ? gateShown(era.progress, next, state.shift, reduced.matches) : { shown: next, start: null };
      if (gate.start) {
        eraShift.state = beginShift(gate.start);
        eraShift.run += 1;
        eraShift.amount = gate.start === "reverse" || gate.start === "fade-reverse" ? 1 : 0;
        state.setShift(gate.start);
      }
      const shown = gate.shown;
      setEraShown(shown);
      const override = shiftCaption(eraShift.state);
      paintCaption(override === undefined ? captionFor(painted ?? null, shown, era.target) : override);
      if (shown === era.target && useGridStore.getState().shift === "idle") {
        frame = 0;
        last = 0;
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const start = useGridStore.getState().era;
    paintCaption(captionFor(eraAt(start.target).id, start.progress, start.target));
    wake();
    const unsubscribe = useGridStore.subscribe((state, prev) => {
      if (state.era.target !== prev.era.target || state.era.progress !== prev.era.progress || state.shift !== prev.shift) wake();
      // 앞으로 가는 연출이 끝나면(건너뛰기 포함) 스크롤을 7a의 시작으로 옮기고 shown도 그 자리에 둡니다(lib/transition의 settleAfter).
      // 되감기가 끝나면 붙잡아 둔 자리에서 다시 target을 따라갑니다.
      // 탈출 결말이 끝나면(건너뛰기 포함) 스크롤을 7c 질문의 판으로 옮깁니다(이미 그 뒤면 그대로).
      if (state.escape === "done" && prev.escape === "running") {
        layout.current = measure();
        const { anchors, maxScroll } = layout.current;
        if (state.era.target < ESCAPE.settle) {
          window.scrollTo({ top: Math.ceil(scrollFromProgress(ESCAPE.settle, anchors, maxScroll)), behavior: "instant" });
          useGridStore.getState().jumpEra(Math.max(ESCAPE.settle, progressFromScroll(window.scrollY, anchors, maxScroll)));
        }
      }
      if (state.shift === "idle" && prev.shift !== "idle") {
        const settle = settleAfter(prev.shift);
        if (settle !== null) {
          layout.current = measure();
          const { anchors, maxScroll } = layout.current;
          window.scrollTo({ top: Math.ceil(scrollFromProgress(settle, anchors, maxScroll)), behavior: "instant" });
          useGridStore.getState().jumpEra(Math.max(settle, progressFromScroll(window.scrollY, anchors, maxScroll)));
        }
      }
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      delete root.dataset.eraCaption;
    };
  }, []);

  // 진행 표시의 채움(shown)은 매 프레임 바뀌므로 React를 거치지 않고 DOM 속성만 고칩니다. <html data-era-current>는 shown의 구간입니다.
  useEffect(() => {
    let passedCount = -1;
    const paint = (state: ReturnType<typeof useGridStore.getState>) => {
      const rail = railState(state.era.progress, MARKERS);
      track.current?.parentElement?.style.setProperty("--era-progress", rail.position.toFixed(4));
      document.documentElement.dataset.eraCurrent = state.era.id;
      if (rail.passed.length !== passedCount && list.current) {
        passedCount = rail.passed.length;
        list.current.querySelectorAll<HTMLElement>(".era-marker").forEach((marker, index) => {
          if (index < passedCount) marker.dataset.passed = "true";
          else delete marker.dataset.passed;
        });
      }
    };
    paint(useGridStore.getState());
    const unsubscribe = useGridStore.subscribe(paint);
    return () => {
      unsubscribe();
      delete document.documentElement.dataset.eraCurrent;
    };
  }, []);

  // 줌인·Full인 동안에는 화면 가운데의 TV를 가리지 않게 자막을 숨깁니다(globals.css의 html[data-era-zoom]).
  useEffect(() => {
    const root = document.documentElement;
    if (zoomed) root.dataset.eraZoom = "true";
    else delete root.dataset.eraZoom;
  }, [zoomed]);

  // 스크롤 잠금. 불러오는 동안·인트로 중에는 시기를 바꾸지 않고(카메라 연출과 자막이 어긋나지 않게),
  // 줌인·Full인 동안에는 휠·밀기가 페이지를 움직이지 않게 합니다. 미래 전환 연출 중에도 잠급니다(끝나면 7a의 시작으로 옮김).
  // 탈출 연출 중에도 잠급니다(끝나면 7c 질문으로 옮김). 봇 점령 잠금은 스크롤을 잠그지 않습니다(위로 밀어야 풀림).
  // 풀면 잠그기 전의 위치에서 이어집니다.
  const locked = stage !== "ready" || zoomed || shifting;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.scroll = locked ? "locked" : "free";
    if (locked || pending.current === undefined) return;
    const target = pending.current;
    pending.current = undefined;
    if (target === null) return;
    layout.current = measure();
    const { anchors, maxScroll } = layout.current;
    window.scrollTo({ top: Math.ceil(scrollFromProgress(target, anchors, maxScroll)), behavior: "instant" });
    // 검증에서 그 시기를 바로 보도록 따라가기 없이 옮깁니다. 스크롤 이벤트가 정수 px의 target을 다시 적어도 차이는 snap 안쪽입니다.
    useGridStore.getState().jumpEra(progressFromScroll(window.scrollY, anchors, maxScroll));
  }, [locked]);
  useEffect(() => () => void delete document.documentElement.dataset.scroll, []);

  // 스크롤 안내. 상태는 lib/eraRail의 stepScrollHint가 정하고, 여기서는 0.5초마다 스크롤 위치(era.target)와 막힘을 넘깁니다.
  // 막힘: 조작 단계가 아님, 줌인·Full, 미래 전환·탈출 연출, 마지막 구간, 개인정보처리방침·출처 판이 열림.
  useEffect(() => {
    let state = initialScrollHint(useGridStore.getState().era.target, readScrollLearned(localStore));
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const store = useGridStore.getState();
      const blocked =
        store.stage !== "ready" ||
        store.focusedId !== null ||
        store.full !== "off" ||
        store.shift !== "idle" ||
        store.escape === "running" ||
        store.era.target >= FINAL_START ||
        window.location.hash !== "";
      const next = stepScrollHint(state, { progress: store.era.target, dt: (now - last) / 1000, blocked });
      last = now;
      if (next.learned && !state.learned) writeScrollLearned(localStore);
      state = next;
      setHint(next.shown);
    }, HINT_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  function jump(event: MouseEvent<HTMLButtonElement>, progress: number) {
    // 마우스·터치로 누른 뒤에는 포커스를 풀어, 다음 스페이스가 이 버튼을 다시 누르지 않고 점프가 되게 합니다.
    if (event.detail > 0) event.currentTarget.blur();
    layout.current = measure();
    const { anchors, maxScroll } = layout.current;
    // 스크롤 위치는 정수 px로 반올림되므로 올림해서, 눈금의 시기가 시작하는 자리보다 앞에 멈추지 않게 합니다.
    const y = Math.min(maxScroll, Math.ceil(scrollFromProgress(progress, anchors, maxScroll)));
    const behavior = scrollBehavior();
    if (behavior === "smooth" && Math.abs(window.scrollY - y) >= 1) {
      destination.current = { progress: progressFromScroll(y, anchors, maxScroll), y };
      useGridStore.getState().setEraTarget(destination.current.progress);
    }
    window.scrollTo({ top: y, behavior });
  }

  /**
   * ▲▼를 누르고 있는 동안 페이지를 이어서 스크롤합니다(빠르기는 lib/eraRail의 holdScrollSpeed). 떼면 그 자리에 멈춥니다.
   * 손가락으로 미는 것과 같은 길(스크롤 → target)이라 장면과 자막이 스크롤을 따라 천천히 바뀝니다. 한 번에 구간을 건너뛰지 않습니다.
   */
  function startHold(event: PointerEvent<HTMLButtonElement>, direction: 1 | -1) {
    if (event.button !== 0) return;
    // 길게 눌러도 글 선택·문맥 메뉴가 뜨지 않고, 떼기 전까지 손가락이 단추 밖으로 나가도 이 단추가 받습니다.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    stopHold();
    destination.current = null;
    layout.current = measure();
    const now = performance.now();
    const state: Hold = { frame: 0, started: now, last: now, y: window.scrollY };
    hold.current = state;
    const tick = (time: number) => {
      if (hold.current !== state) return;
      const dt = Math.min(0.1, Math.max(0, (time - state.last) / 1000));
      state.last = time;
      const { maxScroll } = layout.current;
      const speed = holdScrollSpeed((time - state.started) / 1000, ERA_HOLD) * window.innerHeight;
      state.y = Math.min(maxScroll, Math.max(0, state.y + direction * speed * dt));
      window.scrollTo({ top: Math.round(state.y), behavior: "instant" });
      if (direction < 0 ? state.y <= 0 : state.y >= maxScroll) {
        hold.current = null;
        return;
      }
      state.frame = requestAnimationFrame(tick);
    };
    state.frame = requestAnimationFrame(tick);
  }

  function stopHold() {
    if (hold.current) cancelAnimationFrame(hold.current.frame);
    hold.current = null;
  }

  // 잠기면(미래 전환·탈출 연출, 줌인) 누르고 있어도 멈춥니다. 사라질 때도 멈춥니다.
  useEffect(() => {
    if (locked) stopHold();
  }, [locked]);
  useEffect(() => stopHold, []);

  /** 키보드(Enter·Space)로 누르면 자막 하나만큼(이웃 구간의 시작으로) 옮깁니다(lib/era의 stepSegment). 포인터는 위의 누르고 있기를 씁니다. */
  function step(event: MouseEvent<HTMLButtonElement>, direction: 1 | -1) {
    if (event.detail > 0) return;
    const to = stepSegment(useGridStore.getState().era.target, direction);
    if (to !== null) jump(event, to);
  }

  return (
    <nav className="era-progress" aria-label="시기" data-stage={stage} inert={locked}>
      <div ref={track} className="era-track" aria-hidden="true">
        <span className="era-fill" />
      </div>
      {/* 지금 자리: 캡슐을 가로지르는 빨간 재생선. shown을 따라 이어서 움직입니다(--era-progress). */}
      <span className="era-playhead" aria-hidden="true" />
      <ol ref={list}>
        {MARKERS.map((marker, index) => (
          <li key={marker.id} style={{ "--at": (index + 0.5) / MARKERS.length } as CSSProperties}>
            <button
              type="button"
              className="era-marker"
              aria-current={active === marker.id ? "step" : undefined}
              onClick={(event) => jump(event, marker.progress)}
            >
              <span className="era-marker-label">{marker.label}</span>
              <span className="era-marker-dot" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {/* 터치 기기에서만: 누르고 있는 동안 시기를 앞뒤로 옮기는 단추. 세로로 밀기와 같은 일을 합니다(globals.css의 .era-step). */}
      <div className="era-step">
        <button
          type="button"
          className="era-step-button"
          aria-label="이전 시기"
          disabled={!canPrev}
          onPointerDown={(event) => startHold(event, -1)}
          onPointerUp={stopHold}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => step(event, -1)}
        >
          <span aria-hidden="true">▲</span>
        </button>
        <button
          type="button"
          className="era-step-button"
          aria-label="다음 시기"
          disabled={!canNext}
          onPointerDown={(event) => startHold(event, 1)}
          onPointerUp={stopHold}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => step(event, 1)}
        >
          <span aria-hidden="true">▼</span>
        </button>
      </div>
      {/* 스크롤 안내. 데스크톱은 마우스 휠, 터치는 밀어 올리기 그림. 동작 줄이기에서는 움직이지 않습니다(globals.css). */}
      <p className="era-hint" data-shown={hint} aria-hidden={!hint}>
        <svg className="era-hint-icon hud-fine-only" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <rect x="6.5" y="2.5" width="11" height="17" rx="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <line className="era-hint-wheel" x1="12" y1="6" x2="12" y2="9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M9 21.2 12 23l3-1.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <svg className="era-hint-icon hud-coarse-only" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path className="era-hint-wheel" d="M12 3v9M8.5 6.5 12 3l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="17.5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <span className="era-hint-text">
          <span className="hud-fine-only">스크롤 ↓</span>
          <span className="hud-coarse-only">밀어 올려</span>
          <span>시기 이동</span>
        </span>
      </p>
    </nav>
  );
}
