// 조작 키 안내(HudOverlay의 .hud-keys)에서 동작 글자 대신 쓰는 작은 그림. 선은 글자색(currentColor)을 따르고,
// 그림만으로는 낭독되지 않으므로 부르는 쪽이 sr-only 글자와 title을 함께 둡니다.
import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="hud-key-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** 좌우로 돌기(Q/E): 위로 휜 양방향 화살표 */
export function TurnIcon() {
  return (
    <Icon>
      <path d="M5 16a7 6 0 0 1 14 0" />
      <path d="M2.5 13.5 5 16l2.5-2.5" />
      <path d="M16.5 13.5 19 16l2.5-2.5" />
    </Icon>
  );
}

/** 위아래로 보기(R/F): 세로 양방향 화살표 */
export function LookIcon() {
  return (
    <Icon>
      <path d="M12 3v18" />
      <path d="m8 7 4-4 4 4" />
      <path d="m8 17 4 4 4-4" />
    </Icon>
  );
}

/** 달리기(Shift): 앞으로 기운 달리는 사람과 속도 선 */
export function RunIcon() {
  return (
    <Icon>
      <circle cx="15.5" cy="4" r="2" />
      <path d="m14.5 7.5-3 6" />
      <path d="m9 9.5 3.5-2 4 2.5" />
      <path d="m11.5 13.5 3.5 2.5-1 5" />
      <path d="m11.5 13.5-2.5 3H5" />
      <path d="M2 9h3M1.5 12.5h2.5" />
    </Icon>
  );
}

/** 뛰기(Space): 팔을 든 사람과 발밑의 위 화살표 자국 */
export function JumpIcon() {
  return (
    <Icon>
      <circle cx="12" cy="3.5" r="2" />
      <path d="M12 7v6" />
      <path d="m7.5 6 4.5 3 4.5-3" />
      <path d="m12 13-3 2.5 1.5 3" />
      <path d="m12 13 3 2.5-1.5 3" />
      <path d="M6 22h12" />
    </Icon>
  );
}
