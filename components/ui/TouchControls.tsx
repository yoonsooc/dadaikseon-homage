"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { TOUCH_HUD, TOUCH_PAD } from "@/config/world";
import { touchControlsOpacity } from "@/lib/touchHud";
import { holdSecondsFor } from "@/lib/escape";
import { NPC } from "@/config/npc";
import { queue, setStick, setTouchBreak, setTouchPad, stickVector } from "@/lib/input";
import { PAD_IDLE, padDirection, type PadDirection } from "@/lib/touchLook";
import { NOISE_START } from "@/lib/noise";
import { NPC_ID } from "@/lib/npc";
import { selectLocked, selectMode, useGridStore } from "@/lib/store";
import { findTv } from "@/lib/tvs";
import { HoldGauge } from "./HudHelp";

/** 터치 뒤에 브라우저가 따라 보내는 click을 같은 입력으로 보는 시간(ms) */
const CLICK_ECHO_MS = 500;

/**
 * 왼쪽 가상 조이스틱. 민 방향과 정도를 키보드와 같은 입력 상태(lib/input)에 씁니다.
 * 손잡이 자리는 손가락이 움직일 때마다 바뀌므로 React 상태를 거치지 않고 스타일만 고칩니다.
 */
function MoveStick() {
  const knob = useRef<HTMLSpanElement>(null);
  /** 조이스틱을 잡은 손가락의 포인터 id. 시점을 끄는 다른 손가락의 이벤트와 섞이지 않게 이 id만 따라갑니다. */
  const finger = useRef<number | null>(null);
  const center = useRef({ x: 0, y: 0 });

  const paint = useCallback((x: number, y: number, run: boolean, held: boolean) => {
    const element = knob.current;
    if (!element) return;
    element.style.translate = `${x}px ${y}px`;
    element.dataset.run = String(run);
    element.dataset.held = String(held);
  }, []);

  const release = useCallback(() => {
    finger.current = null;
    setStick(0, 0, false);
    paint(0, 0, false, false);
  }, [paint]);

  // 줌인하거나 메뉴가 열려 조이스틱이 사라질 때, 밀고 있던 입력이 남지 않게 합니다.
  useEffect(() => release, [release]);

  function follow(event: PointerEvent<HTMLDivElement>) {
    const vector = stickVector(event.clientX - center.current.x, event.clientY - center.current.y);
    setStick(vector.right, vector.forward, vector.run);
    paint(vector.knobX, vector.knobY, vector.run, true);
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === finger.current) release();
  }

  return (
    <div
      className="touch-stick"
      role="group"
      aria-roledescription="조이스틱"
      aria-label="이동 조이스틱. 끌어서 이동하고 끝까지 밀면 달립니다"
      onPointerDown={(event) => {
        if (finger.current !== null) return;
        finger.current = event.pointerId;
        try {
          // 손가락이 조이스틱 밖으로 나가도 이 요소가 계속 이벤트를 받습니다.
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 이미 끝난 포인터면 잡을 수 없습니다. 그대로 두면 다음 이벤트에서 풀립니다.
        }
        const rect = event.currentTarget.getBoundingClientRect();
        center.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        follow(event);
      }}
      onPointerMove={(event) => {
        if (event.pointerId === finger.current) follow(event);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span ref={knob} className="touch-stick-knob" aria-hidden="true" />
    </div>
  );
}

/**
 * 점프 버튼. 손가락이 닿는 순간 반응해야 하므로 click이 아니라 pointerdown에서 대기열에 넣습니다.
 * 키보드나 화면 낭독기는 click만 내므로 그것도 받되, 터치에 따라온 click은 이미 처리한 것이라 흘려보냅니다.
 */
function JumpButton({ pinned }: { pinned: boolean }) {
  const touchedAt = useRef(-Infinity);
  return (
    <button
      type="button"
      className="touch-button touch-button-jump"
      aria-disabled={pinned}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        touchedAt.current = performance.now();
        queue("jump");
      }}
      onPointerUp={() => {
        touchedAt.current = performance.now();
      }}
      onClick={() => {
        if (performance.now() - touchedAt.current > CLICK_ECHO_MS) queue("jump");
      }}
    >
      <span className="touch-label">Jump</span>
      {pinned ? <span className="touch-note">잠김</span> : <span className="sr-only"> — 공중에서 한 번 더 누르면 더블점프</span>}
    </button>
  );
}

/**
 * 깨기 버튼(키보드의 X). 누르고 있는 동안(깨기 0.9초, 끊기 1.5초: lib/escape의 holdSecondsFor) 둘레의 게이지가 차고 다 차면 앞의 탑 화면이 깨집니다(안테나에서는 신호 끊기).
 * 판정은 Player가 하고(lib/escape의 stepHold), 여기서는 누르고 있는지만 씁니다. 키보드·화면 낭독기의 클릭은 그만큼 누른 것으로 칩니다.
 */
function BreakButton({ target, pinned }: { target: "screen" | "antenna" | null; pinned: boolean }) {
  const touchedAt = useRef(-Infinity);
  const release = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(release.current);
      setTouchBreak(false);
    },
    [],
  );
  const note = pinned ? "잠김" : target === "antenna" ? `${holdSecondsFor(target)}초 끊기` : target ? `${holdSecondsFor(target)}초 꾹` : "탑 화면 앞";
  return (
    <button
      type="button"
      className="touch-button touch-button-break"
      data-state={pinned ? "locked" : target ? "ready" : "idle"}
      aria-disabled={pinned || !target}
      aria-keyshortcuts="X"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        touchedAt.current = performance.now();
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 이미 끝난 포인터
        }
        setTouchBreak(true);
      }}
      onPointerUp={() => {
        touchedAt.current = performance.now();
        setTouchBreak(false);
      }}
      onPointerCancel={() => setTouchBreak(false)}
      onLostPointerCapture={() => setTouchBreak(false)}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (performance.now() - touchedAt.current <= CLICK_ECHO_MS) return;
        // 키보드(Enter·Space)·화면 낭독기: 그만큼 누르고 있던 것으로
        setTouchBreak(true);
        window.clearTimeout(release.current);
        release.current = window.setTimeout(() => setTouchBreak(false), holdSecondsFor(target) * 1000 + 150);
      }}
    >
      <HoldGauge className="touch-gauge" />
      <span className="touch-icon" aria-hidden="true">
        ✸
      </span>
      <span className="touch-label">{target === "antenna" ? "끊기" : "깨기"}</span>
      <span className="touch-note">{note}</span>
      <span className="sr-only"> — 길게 누르면 {target === "antenna" ? "안테나의 신호를 끊습니다" : "앞의 화면을 깹니다"}</span>
    </button>
  );
}

/** 방향 패드의 팔: 방향 값과 화면의 이름(data-dir), 삼각형 */
const PAD_ARMS = [
  { dir: "up", turn: 0, tilt: 1, mark: "▲" },
  { dir: "left", turn: -1, tilt: 0, mark: "◀" },
  { dir: "right", turn: 1, tilt: 0, mark: "▶" },
  { dir: "down", turn: 0, tilt: -1, mark: "▼" },
] as const;

function padName(direction: PadDirection): string {
  return PAD_ARMS.find((arm) => arm.turn === direction.turn && arm.tilt === direction.tilt)?.dir ?? "";
}

/**
 * 시점 방향 패드(키보드의 Q·E·R·F). 위·아래·왼쪽·오른쪽 팔이 있는 십자이고, 누르고 있는 동안 그쪽으로 시점을 돌립니다.
 * 손가락의 세로 밀기는 페이지 스크롤(시기 바꾸기)이라 위아래 시점은 이 패드가 맡고, 좌우는 화면 가로 밀기로도 됩니다.
 * 패드 전체가 손가락 하나를 잡고 패드 가운데에서의 방향으로 팔을 고르므로(lib/touchLook의 padDirection) 팔마다 누르는 자리가
 * 보이는 팔보다 넓고, 누른 채 굴리면 팔이 바뀝니다. 조이스틱을 잡은 다른 손가락과는 포인터 id로 나뉩니다.
 * 좌우 빠르기는 Player가 화면에 맞춰 정합니다(padTurnRate). 고른 팔은 React를 거치지 않고 data-dir만 고칩니다.
 */
function LookPad() {
  const finger = useRef<number | null>(null);
  const pad = useRef<HTMLDivElement>(null);
  const center = useRef({ x: 0, y: 0, r: 1 });

  const show = useCallback((direction: PadDirection) => {
    setTouchPad(direction.turn, direction.tilt);
    if (pad.current) pad.current.dataset.dir = padName(direction);
  }, []);

  const release = useCallback(() => {
    finger.current = null;
    show(PAD_IDLE);
  }, [show]);

  // 사라질 때(줌인, 메뉴 열기) 누르던 방향이 남지 않게 합니다.
  useEffect(() => release, [release]);

  function follow(event: PointerEvent<HTMLDivElement>) {
    show(padDirection(event.clientX - center.current.x, event.clientY - center.current.y, center.current.r, TOUCH_PAD));
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === finger.current) release();
  }

  return (
    <div
      ref={pad}
      className="touch-dpad"
      role="group"
      aria-roledescription="방향 패드"
      aria-label="시점 방향 패드. 누르고 있는 동안 위, 아래, 왼쪽, 오른쪽으로 시점을 돌립니다"
      data-dir=""
      onPointerDown={(event) => {
        if (finger.current !== null || event.button !== 0) return;
        finger.current = event.pointerId;
        try {
          // 손가락이 패드 밖으로 굴러 나가도 이 요소가 계속 이벤트를 받습니다.
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // 이미 끝난 포인터면 잡을 수 없습니다.
        }
        const rect = event.currentTarget.getBoundingClientRect();
        center.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, r: Math.min(rect.width, rect.height) / 2 };
        follow(event);
      }}
      onPointerMove={(event) => {
        if (event.pointerId === finger.current) follow(event);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      // 길게 눌렀을 때 뜨는 메뉴를 막습니다.
      onContextMenu={(event) => event.preventDefault()}
    >
      {PAD_ARMS.map((arm) => (
        <span key={arm.dir} className={`touch-dpad-arm touch-dpad-${arm.dir}`} aria-hidden="true">
          {arm.mark}
        </span>
      ))}
      <span className="touch-dpad-hub" aria-hidden="true" />
    </div>
  );
}

/** 상호작용 버튼의 글자와 화면 낭독기용 설명. HUD의 [C] 안내와 같은 갈래입니다. */
const INTERACT = {
  talk: { label: "말 걸기", detail: "GUIDE", note: "GUIDE" },
  locked: { label: "잠금", detail: "TV 조작이 잠겨 있습니다", note: "TV 잠금" },
  zoom: { label: "줌인", detail: "", note: "" },
  idle: { label: "줌인", detail: "화면 앞에 서면 쓸 수 있습니다", note: "화면 앞" },
  broken: { label: "고장", detail: "고장 난 화면이라 쓸 수 없습니다", note: "고장 난 화면" },
} as const;

interface TouchControlsProps {
  /** Full로 올리거나 되돌립니다(HUD의 F 키·FULL 버튼과 같은 동작) */
  onToggleFull: () => void;
  /** 줌인을 풀고 걷는 상태로 돌아갑니다(HUD의 나가기 버튼과 같은 동작) */
  onExit: () => void;
}

/**
 * 터치 화면용 조작. 거친 포인터(손가락)가 주 입력인 기기에서만 보입니다(globals.css의 .touch-controls).
 * 걷는 동안에는 왼쪽 조이스틱과 오른쪽의 상호작용·점프 버튼·시점 방향 패드, 줌인한 동안에는 Full과 나가기 버튼입니다.
 * 나머지 영역을 가로로 끄는 것은 좌우 시점 회전(CameraRig, 방향 패드의 좌우와 같은 일), 세로로 미는 것은 페이지 스크롤(시기 바꾸기)입니다.
 *
 * 조이스틱과 버튼은 키보드와 같은 입력 상태에 쓰기만 합니다. 대상에 따른 분기(TV 줌인, NPC에게 말 걸기)와
 * 조작 잠금은 그 입력을 읽는 쪽(Player, activateTv)에 이미 있어 그대로 적용됩니다.
 */
/**
 * 조작 버튼의 불투명도(lib/touchHud의 touchControlsOpacity). 화면을 만지지 않은 채 TOUCH_HUD.idleMs가 지나면 흐려지고,
 * 어디든 다시 만지거나 누를 대상(wake)이 바뀌면 돌아옵니다. 누르고 있는 손가락이 있으면 흐려지지 않습니다.
 */
function useIdleOpacity(wake: string): number {
  const [holding, setHolding] = useState(0);
  const [touchedAt, setTouchedAt] = useState(0);
  /** 마지막으로 흐려진 때의 열쇠. 만지거나 대상이 바뀌면 열쇠가 달라져 다시 또렷해집니다. */
  const [idleKey, setIdleKey] = useState<string | null>(null);
  const key = `${touchedAt}|${wake}`;
  useEffect(() => {
    const down = () => {
      setHolding((count) => count + 1);
      setTouchedAt(performance.now());
    };
    const up = () => setHolding((count) => Math.max(0, count - 1));
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, []);
  useEffect(() => {
    if (holding > 0) return;
    const timer = window.setTimeout(() => setIdleKey(key), TOUCH_HUD.idleMs);
    return () => window.clearTimeout(timer);
  }, [key, holding]);
  const idle = holding === 0 && idleKey === key;
  return touchControlsOpacity(idle ? Infinity : 0, holding > 0, TOUCH_HUD);
}

export function TouchControls({ onToggleFull, onExit }: TouchControlsProps) {
  const mode = useGridStore(selectMode);
  const nearbyId = useGridStore((state) => state.nearbyId);
  const blockedId = useGridStore((state) => state.blockedId);
  const locked = useGridStore(selectLocked);
  const full = useGridStore((state) => state.full);
  const breakable = useGridStore((state) => state.breakable);
  const occupied = useGridStore((state) => state.occupied);
  // 깨기는 미래 세계의 노이즈(7b·7c)에서만 뜻이 있어 그때만 보입니다
  const breakEra = useGridStore((state) => state.era.progress >= NOISE_START);
  const wake = `${mode}:${nearbyId ?? ""}:${blockedId ?? ""}:${breakable ?? ""}:${locked}:${occupied}`;
  const fade = { "--touch-opacity": useIdleOpacity(wake) } as CSSProperties;

  if (mode !== "walk") {
    return (
      <div className="touch-controls" role="group" aria-label="터치 조작" data-mode={mode} style={fade}>
        <div className="touch-pad">
          <button
            type="button"
            className="touch-button"
            aria-pressed={full !== "off"}
            disabled={locked && full === "off"}
            onClick={onToggleFull}
          >
            <span className="touch-icon" aria-hidden="true">
              ⛶
            </span>
            <span className="touch-label">{full === "off" ? "Full" : "Full 해제"}</span>
            {locked && full === "off" && <span className="touch-note">TV 잠금</span>}
          </button>
          <button type="button" className="touch-button" onClick={onExit}>
            <span className="touch-icon" aria-hidden="true">
              ✕
            </span>
            <span className="touch-label">나가기</span>
          </button>
        </div>
      </div>
    );
  }

  const nearNpc = nearbyId === NPC_ID;
  const tv = nearNpc ? undefined : findTv(nearbyId);
  const target = nearNpc ? "talk" : locked ? "locked" : tv ? "zoom" : blockedId ? "broken" : "idle";
  const detail = target === "zoom" && tv ? (tv.kind === "tower" ? tv.codeName : tv.label) : INTERACT[target].detail;

  return (
    <div className="touch-controls" role="group" aria-label="터치 조작" data-mode={mode} data-occupied={occupied ? "true" : undefined} style={fade}>
      <MoveStick />
      {/* 오른쪽 묶음(위에서 아래로): 깨기·상호작용 줄, 점프, 방향 패드. 화면 아래 안전 영역 가까이 붙고, 줄을 더 늘리면 진행 표시를 가림 */}
      <div className="touch-pad">
        <div className="touch-pad-row">
          {/* 깨기: 상호작용 버튼의 왼쪽. 미래 세계의 노이즈(7b·7c)에서만 */}
          {breakEra && <BreakButton target={breakable} pinned={occupied} />}
          {/* 대상이 없거나 잠긴 동안에도 누를 수는 있습니다. 눌러도 아무 일이 없다는 것만 알립니다(까닭은 버튼 안의 작은 글자로도 보임). */}
          <button
            type="button"
            className="touch-button touch-button-interact"
            data-state={target}
            aria-disabled={target === "locked" || target === "idle" || target === "broken"}
            style={{ "--accent": nearNpc ? NPC.color.accent : tv?.accentColor } as CSSProperties}
            onClick={() => queue("interact")}
          >
            <span className="touch-icon" aria-hidden="true">
              {nearNpc ? "…" : "◎"}
            </span>
            <span className="touch-label">{INTERACT[target].label}</span>
            {INTERACT[target].note && <span className="touch-note">{INTERACT[target].note}</span>}
            <span className="sr-only"> — {detail}</span>
          </button>
        </div>
        <JumpButton pinned={occupied} />
        <LookPad />
      </div>
    </div>
  );
}
