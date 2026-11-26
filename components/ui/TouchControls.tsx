"use client";

import { useCallback, useEffect, useRef, type CSSProperties, type PointerEvent } from "react";
import { NPC } from "@/config/npc";
import { queue, setStick, setTouchTilt, stickVector } from "@/lib/input";
import { NPC_ID } from "@/lib/npc";
import { selectLocked, selectMode, useGridStore } from "@/lib/store";
import { findTv } from "@/lib/tvs";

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
function JumpButton() {
  const touchedAt = useRef(-Infinity);
  return (
    <button
      type="button"
      className="touch-button touch-button-jump"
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
      점프<span className="sr-only"> — 공중에서 한 번 더 누르면 더블점프</span>
    </button>
  );
}

/**
 * 위·아래 시점 버튼(키보드의 R·F). 손가락의 세로 밀기는 페이지 스크롤(시기 바꾸기)이라 위아래 시점은 이 버튼이 맡습니다.
 * 누르고 있는 동안 기울이고, 떼거나 손가락이 버튼 밖으로 나가 취소되면 멈춥니다.
 */
function LookButtons() {
  // 사라질 때(줌인, 메뉴 열기) 누르던 기울기가 남지 않게 합니다.
  useEffect(() => () => setTouchTilt(0), []);
  const hold = (tilt: number) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // 이미 끝난 포인터면 잡을 수 없습니다.
      }
      setTouchTilt(tilt);
    },
    onPointerUp: () => setTouchTilt(0),
    onPointerCancel: () => setTouchTilt(0),
    onLostPointerCapture: () => setTouchTilt(0),
    // 길게 눌렀을 때 뜨는 메뉴를 막습니다.
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
  });
  return (
    <div className="touch-look" role="group" aria-label="시점 위아래">
      <button type="button" className="touch-button touch-button-look" {...hold(1)}>
        <span aria-hidden="true">▲</span>
        <span className="sr-only">시점 위로(누르고 있는 동안)</span>
      </button>
      <button type="button" className="touch-button touch-button-look" {...hold(-1)}>
        <span aria-hidden="true">▼</span>
        <span className="sr-only">시점 아래로(누르고 있는 동안)</span>
      </button>
    </div>
  );
}

/** 상호작용 버튼의 글자와 화면 낭독기용 설명. HUD의 [C] 안내와 같은 갈래입니다. */
const INTERACT = {
  talk: { label: "말 걸기", detail: "숨은 나" },
  locked: { label: "잠금", detail: "TV 조작이 잠겨 있습니다" },
  zoom: { label: "줌인", detail: "" },
  idle: { label: "줌인", detail: "화면 앞에 서면 쓸 수 있습니다" },
  broken: { label: "고장", detail: "고장 난 화면이라 쓸 수 없습니다" },
} as const;

interface TouchControlsProps {
  /** Full로 올리거나 되돌립니다(HUD의 F 키·FULL 버튼과 같은 동작) */
  onToggleFull: () => void;
  /** 줌인을 풀고 걷는 상태로 돌아갑니다(HUD의 나가기 버튼과 같은 동작) */
  onExit: () => void;
}

/**
 * 터치 화면용 조작. 거친 포인터(손가락)가 주 입력인 기기에서만 보입니다(globals.css의 .touch-controls).
 * 걷는 동안에는 왼쪽 조이스틱과 오른쪽의 상호작용·점프 버튼·위아래 시점 버튼, 줌인한 동안에는 Full과 나가기 버튼입니다.
 * 나머지 영역을 가로로 끄는 것은 좌우 시점 회전(CameraRig), 세로로 미는 것은 페이지 스크롤(시기 바꾸기)입니다.
 *
 * 조이스틱과 버튼은 키보드와 같은 입력 상태에 쓰기만 합니다. 대상에 따른 분기(TV 줌인, NPC에게 말 걸기)와
 * 조작 잠금은 그 입력을 읽는 쪽(Player, activateTv)에 이미 있어 그대로 적용됩니다.
 */
export function TouchControls({ onToggleFull, onExit }: TouchControlsProps) {
  const mode = useGridStore(selectMode);
  const nearbyId = useGridStore((state) => state.nearbyId);
  const blockedId = useGridStore((state) => state.blockedId);
  const locked = useGridStore(selectLocked);
  const full = useGridStore((state) => state.full);

  if (mode !== "walk") {
    return (
      <div className="touch-controls" role="group" aria-label="터치 조작" data-mode={mode}>
        <div className="touch-pad">
          <button
            type="button"
            className="touch-button"
            aria-pressed={full !== "off"}
            disabled={locked && full === "off"}
            onClick={onToggleFull}
          >
            {full === "off" ? "Full" : "Full 해제"}
          </button>
          <button type="button" className="touch-button" onClick={onExit}>
            나가기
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
    <div className="touch-controls" role="group" aria-label="터치 조작" data-mode={mode}>
      <MoveStick />
      <LookButtons />
      <div className="touch-pad">
        {/* 대상이 없거나 잠긴 동안에도 누를 수는 있습니다. 눌러도 아무 일이 없다는 것만 알립니다. */}
        <button
          type="button"
          className="touch-button touch-button-interact"
          data-state={target}
          aria-disabled={target === "locked" || target === "idle" || target === "broken"}
          style={{ "--accent": nearNpc ? NPC.color.accent : tv?.accentColor } as CSSProperties}
          onClick={() => queue("interact")}
        >
          {INTERACT[target].label}
          <span className="sr-only"> — {detail}</span>
        </button>
        <JumpButton />
      </div>
    </div>
  );
}
