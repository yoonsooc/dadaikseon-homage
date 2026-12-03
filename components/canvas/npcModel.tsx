"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { Color, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import { PEOPLE } from "@/config/escape";
import { NPC } from "@/config/npc";
import { fixedLook } from "@/lib/people";
import { Character, type CharacterMotion } from "./Character";
import { PEOPLE_GEAR, PEOPLE_NODES, TINT_SLOT } from "./peopleModel";
import { RigidFigure } from "./rigidFigure";
import { FACE } from "@/config/face";
import { SkinnedFigure, type FigureGesture } from "./skinnedFigure";

// NPC(GUIDE)의 모습. 스키닝 guide_skinned(skinnedFigure: 캐릭터와 같은 걸음 섞기 + 손짓 Talk·Beckon·Point·Wave)가 그리고,
// 아래의 군중 모형 차림은 그것이 오기 전(또는 못 읽으면)의 대신 모형입니다. 경고 빛은 두 모형 모두 재질의 은은한 붉은 빛입니다.
// 사용자 캐릭터는 playerModel의 모형을 입고, NPC는 군중 모형 human_crowd.glb의 한 변형을 고정 색으로 입습니다.
// 변형 hood_up(후드), 짙은 청색 후드티·숯색 바지·밝은 운동화(config/npc.ts의 NPC.figure.look). 군중 텍스처는 색 없는 흰 천이라
// 부품(틴트 슬롯)마다 재질을 복제해 색을 곱합니다. 이 변형에 없는 머리 장식은 숨깁니다.
// 같은 GLB를 People도 읽으므로(캐시) 복제본에 손댑니다. 모형이 오기 전(또는 못 읽으면)에는 기본 도형 모형(Character)을 어두운 색으로 씁니다.
// Npc.tsx는 자리·몸 돌리기·머리 위 표식만 하고 모습은 이 컴포넌트에 맡깁니다(받는 값: alert 경고 상태, motion 걸음 빠르기·공중).

const FIGURE = NPC.figure;
const ALERT = new Color(NPC.color.alert);
const BLACK = new Color(0, 0, 0);
const LOOK = fixedLook(FIGURE.look.variant, PEOPLE.look.variants, FIGURE.look);
const MESH_NODES = new Set<string>([...PEOPLE_NODES, ...PEOPLE_GEAR]);

/** 복제한 군중 모형에 차림을 입힘: 슬롯마다 재질 하나(색 = 텍스처 × 슬롯 색), 안 쓰는 머리 장식은 숨김 */
function dress(scene: Object3D): MeshStandardMaterial[] {
  const bySlot = new Map<string, MeshStandardMaterial>();
  scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    let owner: Object3D | null = mesh;
    while (owner && !MESH_NODES.has(owner.name)) owner = owner.parent;
    if (!owner) return;
    if ((PEOPLE_GEAR as readonly string[]).includes(owner.name) && !LOOK.gear.includes(owner.name)) {
      mesh.visible = false;
      return;
    }
    const slot = TINT_SLOT[owner.name] ?? "top";
    let material = bySlot.get(slot);
    if (!material) {
      material = (mesh.material as MeshStandardMaterial).clone();
      material.color.set(LOOK.colors[slot] ?? "#ffffff");
      material.emissive.copy(BLACK);
      material.emissiveIntensity = 0;
      bySlot.set(slot, material);
    }
    mesh.material = material;
  });
  return [...bySlot.values()];
}

export function NpcFigure({ alert, motion, gesture }: { alert: boolean; motion: RefObject<CharacterMotion>; gesture: RefObject<FigureGesture | null> }) {
  /** 경고 상태(재질의 붉은 빛은 프레임에서 바뀔 때만 씀) */
  const alertNow = useRef(alert);
  useEffect(() => {
    alertNow.current = alert;
  }, [alert]);
  const glow = useCallback((materials: MeshStandardMaterial[]) => {
    const value = alertNow.current ? FIGURE.alertGlow : 0;
    for (const material of materials) {
      if (material.emissiveIntensity === value) continue;
      material.setValues({ emissive: alertNow.current ? ALERT : BLACK, emissiveIntensity: value });
    }
  }, []);

  return (
    <SkinnedFigure
      url={FIGURE.skinnedUrl}
      face={FACE.guide}
      motion={motion}
      gesture={gesture}
      onMaterials={glow}
      fallback={
        <Character color={alert ? NPC.color.alert : NPC.color.calm} accent={alert ? NPC.color.alertAccent : NPC.color.accent} motion={motion} />
      }
      failed={
        <RigidFigure
          url={FIGURE.url}
          scale={FIGURE.scale}
          gait={FIGURE}
          motion={motion}
          prepare={dress}
          onMaterials={glow}
          fallback={
            <Character color={alert ? NPC.color.alert : NPC.color.calm} accent={alert ? NPC.color.alertAccent : NPC.color.accent} motion={motion} />
          }
        />
      }
    />
  );
}
