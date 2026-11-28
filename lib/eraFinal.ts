// 7c 질문 판의 최소화·되살리기 움직임(Phase 17h). 판이 줄어들며 "질문 보기" 버튼 자리로 가서 사라지므로 방문자가 버튼의 자리를 봅니다.
// 순수 계산이라 node --test로 검증합니다(DOM 측정은 components/ui/EraFinalToggle이 하고 여기에는 사각형만 넘김).
import { ERA_FINAL_MOTION } from "../config/era.ts";

/** 화면 위 사각형(CSS px, getBoundingClientRect와 같은 뜻) */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MinimizeMotion {
  /** 판의 가운데를 버튼 가운데로 옮기는 거리(px) */
  x: number;
  y: number;
  /** 버튼에 닿았을 때의 크기(판 대비 몫) */
  scale: number;
  /** 줄어드는 기준점(판의 가운데). CSS transform-origin 값 */
  origin: string;
  /** 판이 버튼 자리에 닿은 모습의 CSS transform. 최소화는 none → 이것, 되살리기는 이것 → none */
  transform: string;
}

/**
 * 판(panel)이 버튼(target) 자리로 줄어드는 움직임. 기준점을 판 가운데로 두고 크기를 줄인 뒤 가운데를 버튼 가운데로 옮깁니다
 * (CSS는 오른쪽부터 적용하므로 `translate(...) scale(...)`). 크기는 버튼의 가로·세로 몫 가운데 큰 쪽이고 [minScale, 1]로 묶습니다.
 */
export function minimizeMotion(panel: Box, target: Box, minScale: number = ERA_FINAL_MOTION.minScale): MinimizeMotion {
  const pw = Math.max(1, panel.width);
  const ph = Math.max(1, panel.height);
  const x = target.left + target.width / 2 - (panel.left + pw / 2);
  const y = target.top + target.height / 2 - (panel.top + ph / 2);
  const scale = Math.min(1, Math.max(minScale, target.width / pw, target.height / ph));
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    x: round(x),
    y: round(y),
    scale: round(scale * 1000) / 1000,
    origin: "50% 50%",
    transform: `translate(${round(x)}px, ${round(y)}px) scale(${round(scale * 1000) / 1000})`,
  };
}
