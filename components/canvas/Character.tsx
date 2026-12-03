import { useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";

/** 팔다리 움직임을 정하는 값. 소유한 쪽(Player 등)이 매 프레임 갱신합니다. */
export interface CharacterMotion {
  /** 수평 속도(m/s) */
  speed: number;
  airborne: boolean;
  /** 몸이 바라보는 요(라디안). 스키닝 모형(skinnedFigure)이 도는 빠르기로 옆 기울기를 구할 때 씀. 없으면 기울지 않음 */
  yaw?: number;
  /** 발 높이(m). 주면 높은 데서 떨어져 내려앉을 때 앞구르기(Roll)를 고름(lib/locomotion) */
  y?: number;
  /** 레버 당기기(Pull 클립)의 시각과 몫(lib/escape의 pullPose). 몫이 있으면 걸음 클립을 그만큼 덮음 */
  pull?: { time: number; weight: number };
}

interface CharacterProps {
  color: string;
  /** 얼굴 띠 색. 앞(+Z)이 어느 쪽인지 알려 줍니다. */
  accent: string;
  motion: RefObject<CharacterMotion>;
}

const SKIN = { roughness: 0.5, metalness: 0.15 } as const;

/**
 * 기본 도형으로 만든 간단한 사람 모형(키 약 1m, 발이 원점). 캐릭터(playerModel)와 NPC(npcModel)의 모형이 오기 전(또는 못 읽으면) 쓰는 대신 모형입니다.
 * 원점 기준 +Z가 정면입니다.
 */
export function Character({ color, accent, motion }: CharacterProps) {
  const upper = useRef<Group>(null);
  const leftLeg = useRef<Group>(null);
  const rightLeg = useRef<Group>(null);
  const leftArm = useRef<Group>(null);
  const rightArm = useRef<Group>(null);
  const stride = useRef(0);

  useFrame((_, delta) => {
    const { speed, airborne } = motion.current;
    stride.current += delta * (3 + speed * 2.4);
    const effort = Math.min(1, speed / 3.2);
    // 걷는 동안은 팔다리를 엇갈려 흔들고, 공중에서는 벌린 채로 둡니다.
    const swing = airborne ? 0.55 : Math.sin(stride.current) * 0.75 * effort;
    if (leftLeg.current) leftLeg.current.rotation.x = swing;
    if (rightLeg.current) rightLeg.current.rotation.x = -swing;
    if (leftArm.current) leftArm.current.rotation.x = -swing * 0.8;
    if (rightArm.current) rightArm.current.rotation.x = swing * 0.8;
    if (upper.current) upper.current.position.y = airborne ? 0 : Math.abs(Math.cos(stride.current)) * 0.02 * effort;
  });

  return (
    <group>
      <group ref={upper}>
        {/* 몸통 */}
        <mesh position={[0, 0.62, 0]} scale={[1, 1, 0.72]}>
          <capsuleGeometry args={[0.15, 0.12, 4, 12]} />
          <meshStandardMaterial color={color} {...SKIN} />
        </mesh>
        {/* 머리와 얼굴 띠 */}
        <mesh position={[0, 0.9, 0]}>
          <sphereGeometry args={[0.125, 20, 14]} />
          <meshStandardMaterial color={color} {...SKIN} />
        </mesh>
        <mesh position={[0, 0.91, 0.105]}>
          <boxGeometry args={[0.16, 0.042, 0.05]} />
          <meshBasicMaterial color={accent} toneMapped={false} />
        </mesh>
        {/* 팔: 어깨를 축으로 흔듭니다 */}
        <group ref={leftArm} position={[-0.215, 0.77, 0]}>
          <mesh position={[0, -0.18, 0]}>
            <capsuleGeometry args={[0.05, 0.26, 4, 8]} />
            <meshStandardMaterial color={color} {...SKIN} />
          </mesh>
        </group>
        <group ref={rightArm} position={[0.215, 0.77, 0]}>
          <mesh position={[0, -0.18, 0]}>
            <capsuleGeometry args={[0.05, 0.26, 4, 8]} />
            <meshStandardMaterial color={color} {...SKIN} />
          </mesh>
        </group>
      </group>
      {/* 다리: 골반을 축으로 흔듭니다 */}
      <group ref={leftLeg} position={[-0.085, 0.44, 0]}>
        <mesh position={[0, -0.22, 0]}>
          <capsuleGeometry args={[0.065, 0.31, 4, 8]} />
          <meshStandardMaterial color={color} {...SKIN} />
        </mesh>
      </group>
      <group ref={rightLeg} position={[0.085, 0.44, 0]}>
        <mesh position={[0, -0.22, 0]}>
          <capsuleGeometry args={[0.065, 0.31, 4, 8]} />
          <meshStandardMaterial color={color} {...SKIN} />
        </mesh>
      </group>
    </group>
  );
}
