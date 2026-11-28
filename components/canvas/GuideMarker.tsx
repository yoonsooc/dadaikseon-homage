import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, MathUtils, Vector3, type MeshBasicMaterial } from "three";
import { GUIDE_MARK } from "@/config/guide";
import { beamLevel, edgeArrow, markerShown } from "@/lib/guide";
import { NOISE_START } from "@/lib/noise";
import { useGridStore } from "@/lib/store";
import { TOWER_TIERS } from "@/lib/tvs";
import { activeWorld } from "./activeWorld";
import { escapeSignals } from "./escapeSignals";
import { guideSignals } from "./guideSignals";
import { playerBody } from "./playerBody";
import { CUT_TARGET } from "./Player";

/** 꼭대기 턱의 윗면(고리를 까는 높이) */
const LEDGE_Y = TOWER_TIERS.at(-1)?.yMax ?? 0;

/**
 * 차단기 표시(Phase 17f). GUIDE가 앞장서 걷는 대신 제자리에서 차단기를 가리키고(Npc), 그 줄부터 끊기 전까지 여기서 길을 알립니다:
 * 차단기(CutBox) 위로 선 가는 빛기둥과 그 둘레의 고리(내장 meshBasicMaterial, 더하기 섞기·안개 끔, 땅에서도 보임),
 * 그리고 차단기가 화면 밖일 때 HUD의 화면 끝 화살표에 쓸 자리·각·거리(guideSignals).
 * 빛기둥은 3Hz 이하로 천천히 숨 쉬고(lib/guide의 beamLevel) 동작 줄이기에서는 멈춘 밝기입니다.
 * 두 메시는 처음부터 보이게(불투명도 0) 두어 셰이더가 불러오기 화면 뒤에서 만들어지게 합니다.
 */
export function GuideMarker() {
  const beam = useRef<MeshBasicMaterial>(null);
  const ring = useRef<MeshBasicMaterial>(null);
  const fade = useRef(0);
  const point = useMemo(() => new Vector3(), []);

  useFrame(({ camera, size, clock }, delta) => {
    const store = useGridStore.getState();
    // 7b 앞으로 되감아 깬 화면이 없어지거나 끊어(탈출) 끝나면 가리킨 기억을 지움. 다시 깨면 GUIDE가 다시 가리킬 때 켜짐
    if (store.guidePoint && (!store.broke || store.escape !== "idle")) store.setGuidePoint(false);
    const shown = markerShown({
      pointed: store.guidePoint,
      noise: activeWorld.mode === "future" && store.era.progress >= NOISE_START,
      broke: store.broke,
      escape: store.escape,
      towerDown: escapeSignals.towerDown,
    });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    fade.current = reduced ? (shown ? 1 : 0) : MathUtils.damp(fade.current, shown ? 1 : 0, 4, Math.min(delta, 0.1));
    if (fade.current < 0.005) fade.current = 0;
    const level = beamLevel(clock.elapsedTime, reduced) * fade.current;
    if (beam.current) beam.current.opacity = level;
    if (ring.current) ring.current.opacity = Math.min(1, level * 1.3);

    // 화면 끝 화살표: 줌인 중이 아니고 띄우는 중일 때만
    guideSignals.shown = shown && store.focusedId === null;
    if (!guideSignals.shown) return;
    point.set(CUT_TARGET.x, CUT_TARGET.y, CUT_TARGET.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = point.z > 0;
    point.set(CUT_TARGET.x, CUT_TARGET.y, CUT_TARGET.z).project(camera);
    const arrow = edgeArrow(point.x, point.y, behind, size.width, size.height, GUIDE_MARK.arrow.margin);
    guideSignals.onScreen = arrow.onScreen;
    guideSignals.x = arrow.x;
    guideSignals.y = arrow.y;
    guideSignals.angle = arrow.angle;
    guideSignals.distance = Math.hypot(CUT_TARGET.x - playerBody.x, CUT_TARGET.y - playerBody.y, CUT_TARGET.z - playerBody.z);
  });

  return (
    <group>
      <mesh position={[CUT_TARGET.x, CUT_TARGET.y + GUIDE_MARK.height / 2, CUT_TARGET.z]} renderOrder={5} raycast={() => undefined}>
        <cylinderGeometry args={[GUIDE_MARK.radius, GUIDE_MARK.radius, GUIDE_MARK.height, 12, 1, true]} />
        <meshBasicMaterial
          ref={beam}
          color={GUIDE_MARK.color}
          transparent
          opacity={0}
          blending={AdditiveBlending}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[CUT_TARGET.x, LEDGE_Y + 0.03, CUT_TARGET.z]} rotation-x={-Math.PI / 2} renderOrder={5} raycast={() => undefined}>
        <ringGeometry args={[GUIDE_MARK.ring.inner, GUIDE_MARK.ring.outer, 40]} />
        <meshBasicMaterial
          ref={ring}
          color={GUIDE_MARK.color}
          transparent
          opacity={0}
          blending={AdditiveBlending}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
