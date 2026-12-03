"use client";

import type { RefObject } from "react";
import type { MeshStandardMaterial } from "three";
import { PLAYER_FIGURE } from "@/config/world";
import { Character, type CharacterMotion } from "./Character";
import { RigidFigure } from "./rigidFigure";
import { FACE } from "@/config/face";
import { SkinnedFigure } from "./skinnedFigure";

// 사용자 캐릭터의 모습. 검정에 가까운 바가지 머리, 흰 마스크, 짙은 칼라·어깨의 갈색 누빔 재킷, 작은 꽃무늬의 밝은 바지, 짙은 펠트 실내화,
// 이목구비 없는 얼굴. 키 약 1m라 scale 1이면 CHARACTER.height(1m)와 같고 충돌·카메라·발밑 그림자는 Player가 그대로 맡습니다.
// 스키닝 hero_skinned(SkinnedMesh + AnimationMixer, skinnedFigure)가 그리고, 걸음은 실제 수평 빠르기로 Idle·Walk·Run·Sprint를
// 하나의 위상으로 섞으며 Start·Stop·Land·Jump를 짧게 섞고 가속·도는 데 몇 도 기웁니다(lib/locomotion).
// 스키닝 모형이 오기 전에는 기본 도형 모형이고, 못 읽으면 그때 단단한 노드 모형(human_hidden, rigidFigure)을 받아 씁니다(평소에는 받지 않음).

// onMaterials로 몸 재질을 받아 어둠 속 빛(emissive)을 Player가 매 프레임 씁니다.
export function PlayerFigure({ motion, onMaterials }: { motion: RefObject<CharacterMotion>; onMaterials?: (materials: MeshStandardMaterial[]) => void }) {
  return (
    <SkinnedFigure
      url={PLAYER_FIGURE.skinnedUrl}
      face={FACE.hero}
      motion={motion}
      onMaterials={onMaterials}
      fallback={<Character color="#eceef2" accent="#ef4444" motion={motion} />}
      failed={
        <RigidFigure
          url={PLAYER_FIGURE.url}
          scale={PLAYER_FIGURE.scale}
          gait={PLAYER_FIGURE}
          motion={motion}
          onMaterials={onMaterials}
          fallback={<Character color="#eceef2" accent="#ef4444" motion={motion} />}
        />
      }
    />
  );
}
