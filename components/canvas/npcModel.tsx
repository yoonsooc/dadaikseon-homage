import type { RefObject } from "react";
import { NPC } from "@/config/npc";
import { Character, type CharacterMotion } from "./Character";

// NPC "숨은 나"의 모습. 지금은 사용자의 캐릭터와 같은 기본 도형 모형(Character)을 어두운 색으로 씁니다.
//
// Fable의 새 NPC 모형으로 바꾸는 법(사용자 검토 뒤): 이 파일의 NpcFigure만 바꿉니다. Npc.tsx는 자리·몸 돌리기·머리 위 표식만 하고
// 모습은 이 컴포넌트에 맡깁니다(받는 값: alert 경고 상태, motion 걸음 빠르기·공중). GLB는 peopleModel과 같은 단단한 노드 모형
// (Root > Pelvis > Torso > Head·ArmL·ArmR, Pelvis > LegL > ShinL, LegR > ShinR, 클립 Idle·Walk, 키 약 1m, 발이 원점, +Z가 정면)을
// 기대하고, components/canvas/models.ts의 loadRigidGlb로 읽어 노드마다 메시를 붙이면 됩니다. 경고 색은 재질 색이나 빛 띠로 나타냅니다.

export function NpcFigure({ alert, motion }: { alert: boolean; motion: RefObject<CharacterMotion> }) {
  return <Character color={alert ? NPC.color.alert : NPC.color.calm} accent={alert ? NPC.color.alertAccent : NPC.color.accent} motion={motion} />;
}
