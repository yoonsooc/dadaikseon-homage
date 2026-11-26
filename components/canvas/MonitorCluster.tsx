import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import type { Texture } from "three";
import type { MonitorConfig } from "@/config/monitors";
import { useGridStore } from "@/lib/store";
import { FIELD_TVS, findTv, type TvUnit } from "@/lib/tvs";
import { CrtMonitor } from "./CrtMonitor";
import { findBlockers, focusPose, focusView } from "./focus";
import type { GradientAtlas } from "./gradientAtlas";

interface MonitorClusterProps {
  atlas: GradientAtlas;
  /** gradient 텍스처 화면에 얹는 주사선·비네트 그림 */
  overlay: Texture | null;
  /** 유리 반사의 최대 세기(look.glass). 덮개가 없으면 0 */
  glass: number;
  onActivate: (tv: TvUnit) => void;
}

/** config/monitors.ts의 필드 배치를 그대로 장면에 올립니다. */
export function MonitorCluster({ atlas, overlay, glass, onActivate }: MonitorClusterProps) {
  const size = useThree((state) => state.size);
  const focusedId = useGridStore((state) => state.focusedId);

  // 초점 TV(필드든 타워든)의 정면 시야를 막는 필드 TV는 초점이 유지되는 동안 비켜 둡니다.
  const blockers = useMemo(() => {
    const focused = findTv(focusedId);
    return focused ? findBlockers(focused, focusPose(focused, focusView(size))) : [];
  }, [focusedId, size]);

  return (
    <group>
      {FIELD_TVS.map((tv) => (
        <CrtMonitor
          key={tv.id}
          tv={tv as TvUnit & { monitor: MonitorConfig }}
          ducked={blockers.includes(tv.id)}
          atlas={atlas}
          overlay={overlay}
          glass={glass}
          onActivate={onActivate}
        />
      ))}
    </group>
  );
}
