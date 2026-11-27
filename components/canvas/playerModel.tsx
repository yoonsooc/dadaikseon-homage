"use client";

import type { RefObject } from "react";
import { PLAYER_FIGURE } from "@/config/world";
import { Character, type CharacterMotion } from "./Character";
import { RigidFigure } from "./rigidFigure";

// 캐릭터의 모습(Phase 14a): Fable의 「숨은 나」 human_hidden.glb. 검정에 가까운 바가지 머리, 흰 마스크, 짙은 칼라·어깨의 갈색 누빔 재킷,
// 작은 꽃무늬의 밝은 바지, 짙은 펠트 실내화, 이목구비 없는 얼굴. 키 0.999m라 scale 1이면 CHARACTER.height(1m)와 같고 충돌·카메라는 그대로입니다.
// 걸음은 Player가 쓰는 실제 수평 빠르기로 Idle·Walk·Run을 섞고, 공중에서는 Run의 한 장에 멈춥니다(rigidFigure).
// 모형이 오기 전(또는 못 읽으면)에는 옛 기본 도형 모형(밝은 회색, 붉은 얼굴 띠)입니다. 발밑 그림자는 Player가 따로 그립니다.

export function PlayerFigure({ motion }: { motion: RefObject<CharacterMotion> }) {
  return (
    <RigidFigure
      url={PLAYER_FIGURE.url}
      scale={PLAYER_FIGURE.scale}
      gait={PLAYER_FIGURE}
      motion={motion}
      fallback={<Character color="#eceef2" accent="#ef4444" motion={motion} />}
    />
  );
}
