"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Physics, useRapier, type RapierCollider, type RapierRigidBody } from "@react-three/rapier";
import { RAMP } from "@/config/hall";
import { SHIFT } from "@/config/transition";
import { CHARACTER } from "@/config/world";
import { releaseMotion, restingQuat } from "@/lib/collapse";
import { rampHeightAt, RAMP_SWEEP } from "@/lib/hall";
import { useGridStore } from "@/lib/store";
import { TOWER_TIERS } from "@/lib/tvs";
import { eraShift } from "./eraSignals";
import { playerBody } from "./playerBody";
import { towerReachAt, towerTopAt } from "@/lib/morph";
import { CHUNKS, DROP_UNITS, MORPH_PLAN, chunkReleases, shiftPhysics } from "./shiftPlan";

// 무너지는 조각과 떨어지는 TV의 물리(Rapier, @react-three/rapier). 이 파일은 Collapse가 5c 무렵부터 지연 로드하는 별도 묶음입니다.
// Rapier(WASM 약 2MB) 묶음은 복원 물리(RestorePhysics)와 같은 것을 나눠 쓰며 그쪽이 진행률 0.3(5a)에 먼저 받습니다. 렌더러와 상관없이 CPU(WASM)에서 돌아 WebGPU와 WebGL2가 같습니다.
// 몸은 React 요소가 아니라 world에 바로 만들고 지웁니다(조각 수백 개를 하나의 InstancedMesh로 그리므로, 자세만 shiftPhysics에 써 넣음).
// - 고정 몸: 땅, 경사로(바퀴를 짧은 상자로 나눔), 미래 탑(단마다 원기둥). 경사로는 번쩍임까지 서 있어 조각이 그 위에 떨어집니다.
//   탑의 원기둥은 변하는 탑(lib/morph)을 따라 매 프레임 반지름을 바꿉니다(아직 자라지 않은 단은 아주 가늚). 다 자란 모양으로 두면 일찍 떨어지는
//   TV가 원기둥 안에서 생겨 튕겨 나갑니다(첫 측정에서 발견).
// - 캐릭터: 키네마틱 캡슐(시나리오 6절). 조각을 밀어낼 뿐 캐릭터는 조각에 막히지 않습니다(이동은 lib/character 그대로).
// - 조각·TV: 떨어지는 A가 되면 그 자리에서 처음 빠르기를 받아 생깁니다. 번쩍임(SHIFT.swapAt)에 그리는 쪽이 모두 숨기고, 그 뒤 몸을 나눠 지웁니다.

const RAMP_PIECES = Math.round(RAMP.turns * 24);

function Bodies() {
  const { world, rapier } = useRapier();
  const bodies = useRef<{ run: number; chunk: Array<RapierRigidBody | null>; drop: Array<RapierRigidBody | null> }>({
    run: -1,
    chunk: CHUNKS.map(() => null),
    drop: DROP_UNITS.map(() => null),
  });
  const player = useRef<RapierRigidBody | null>(null);
  const tiers = useRef<RapierCollider[]>([]);
  /** 탑 원기둥마다 마지막으로 정한 반지름. 바뀐 만큼이 작으면 다시 정하지 않습니다(모양을 바꿀 때마다 WASM 안에서 새로 만듦). */
  const radii = useRef<number[]>([]);

  // 고정 몸과 캐릭터 캡슐(한 번)
  useEffect(() => {
    const fixed: RapierRigidBody[] = [];
    const ground = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    world.createCollider(rapier.ColliderDesc.cuboid(80, 0.5, 80).setFriction(0.9), ground);
    fixed.push(ground);
    // 경사로: 한 바퀴 24조각. 상자는 띠 가운데 둘레로 놓고 방위만큼 돌림(기울기 7%는 조각 길이 약 3.6m에 0.25m라 무시)
    const mid = RAMP.innerRadius + RAMP.width / 2;
    const step = RAMP_SWEEP / RAMP_PIECES;
    for (let k = 0; k < RAMP_PIECES; k++) {
      const sweep = (k + 0.5) * step;
      const angle = RAMP.startAngle + RAMP.direction * sweep;
      const h = rampHeightAt(sweep);
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.fixed()
          .setTranslation(Math.sin(angle) * mid, h - RAMP.thickness / 2, Math.cos(angle) * mid)
          .setRotation({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) }),
      );
      world.createCollider(rapier.ColliderDesc.cuboid((step * mid) / 2 + 0.05, RAMP.thickness / 2, RAMP.width / 2), body);
      fixed.push(body);
    }
    // 미래 탑: 단마다 원기둥(다 자란 모양. 조각이 떨어질 무렵에는 탑이 거의 다 자라 있음)
    tiers.current = TOWER_TIERS.map((tier) => {
      const body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, (tier.yMin + tier.yMax) / 2, 0));
      fixed.push(body);
      return world.createCollider(rapier.ColliderDesc.cylinder((tier.yMax - tier.yMin) / 2, 0.05), body);
    });
    radii.current = TOWER_TIERS.map(() => 0.05);
    const capsule = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(playerBody.x, playerBody.y + 0.5, playerBody.z));
    world.createCollider(rapier.ColliderDesc.capsule(CHARACTER.height / 2 - CHARACTER.radius, CHARACTER.radius), capsule);
    player.current = capsule;
    shiftPhysics.ready = true;
    return () => {
      shiftPhysics.ready = false;
      fixed.forEach((body) => world.removeRigidBody(body));
      if (player.current) world.removeRigidBody(player.current);
      player.current = null;
    };
  }, [world, rapier]);

  useFrame(() => {
    const own = bodies.current;
    const { phase } = eraShift.state;
    const a = eraShift.amount;
    /** 몸을 limit개까지 지움. 그리는 쪽은 마지막 자세(live 1 그대로)를 계속 씁니다. */
    const remove = (limit: number) => {
      let left = limit;
      for (const list of [own.chunk, own.drop]) {
        for (let i = 0; i < list.length && left > 0; i++) {
          const body = list[i];
          if (!body) continue;
          world.removeRigidBody(body);
          list[i] = null;
          left--;
        }
      }
    };
    // 새 연출이면 지난 몸을 모두 지우고 자세 표시도 비움
    if (own.run !== eraShift.run) {
      remove(Infinity);
      shiftPhysics.chunkLive.fill(0);
      shiftPhysics.dropLive.fill(0);
      own.run = eraShift.run;
      shiftPhysics.run = eraShift.run;
    }
    // 앞으로 가는 연출이 아니면 모두, 번쩍임(조각이 사라짐) 뒤에는 한 프레임에 40개씩 지움(한꺼번에 지우면 그 프레임이 길어짐).
    if (phase !== "forward" || a >= SHIFT.swapAt) {
      remove(phase !== "forward" ? Infinity : 40);
      return;
    }
    // 탑 원기둥: 밑동이 자란 만큼(A의 밑동 / 다 자란 밑동) 넓히고, 꼭대기가 아직 닿지 않은 단은 가늘게. 8cm 넘게 바뀔 때만 다시 정합니다.
    const grown = towerReachAt(MORPH_PLAN, a) / towerReachAt(MORPH_PLAN, 1);
    const top = towerTopAt(MORPH_PLAN, a);
    tiers.current.forEach((collider, i) => {
      const tier = TOWER_TIERS[i];
      const radius = top > tier.yMin ? Math.max(0.05, tier.outerRadius * grown) : 0.05;
      const final = radius >= tier.outerRadius - 1e-6 && radii.current[i] < tier.outerRadius - 1e-6;
      if (Math.abs(radius - radii.current[i]) < 0.08 && !final) return;
      radii.current[i] = radius;
      collider.setRadius(radius);
    });
    player.current?.setNextKinematicTranslation({ x: playerBody.x, y: playerBody.y + CHARACTER.height / 2, z: playerBody.z });

    // 떨어지는 때가 된 조각과 TV를 만듦
    const releases = chunkReleases(eraShift.run, eraShift.azimuth);
    CHUNKS.forEach((chunk, i) => {
      if (own.chunk[i] || a < releases[i]) return;
      const { velocity, spin } = releaseMotion(chunk, eraShift.azimuth);
      const q = restingQuat(chunk);
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic()
          .setTranslation(...chunk.center)
          .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
          .setLinvel(...velocity)
          .setAngvel({ x: spin[0], y: spin[1], z: spin[2] })
          .setCanSleep(true),
      );
      world.createCollider(
        rapier.ColliderDesc.cuboid(chunk.size[0] / 2, chunk.size[1] / 2, chunk.size[2] / 2).setFriction(0.8).setRestitution(0.05),
        body,
      );
      own.chunk[i] = body;
    });
    DROP_UNITS.forEach((u, k) => {
      const unit = MORPH_PLAN.units[u];
      const drop = unit.drop!;
      if (own.drop[k] || a < drop.at) return;
      const [qx, qy, qz, qw] = unit.from.quat;
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic()
          .setTranslation(...unit.from.center)
          .setRotation({ x: qx, y: qy, z: qz, w: qw })
          .setLinvel(...drop.velocity)
          .setAngvel({ x: drop.spin[0], y: drop.spin[1], z: drop.spin[2] }),
      );
      world.createCollider(rapier.ColliderDesc.cuboid(unit.from.dims[0] / 2, unit.from.dims[1] / 2, unit.from.dims[2] / 2).setRestitution(0.2), body);
      own.drop[k] = body;
    });

    // 지금 자세를 그리는 쪽에 넘김(한 스텝 늦을 수 있음. 보기에는 차이 없음)
    const write = (target: Float32Array, live: Uint8Array, index: number, body: RapierRigidBody | null) => {
      if (!body) return;
      const t = body.translation();
      const r = body.rotation();
      // 홀 밖 멀리(바닥 아래로 빠짐 등)는 숨김 대신 땅 위로 둡니다.
      target.set([t.x, Math.max(-2, t.y), t.z, r.x, r.y, r.z, r.w], index * 7);
      live[index] = 1;
    };
    own.chunk.forEach((body, i) => write(shiftPhysics.chunk, shiftPhysics.chunkLive, i, body));
    own.drop.forEach((body, k) => write(shiftPhysics.drop, shiftPhysics.dropLive, k, body));
  });

  return null;
}

export default function CollapsePhysics() {
  // 앞으로 가는 연출 동안만 시간을 흘림. 그 밖에는 멈춘 빈 세계(고정 몸과 캡슐만)라 비용이 거의 없습니다.
  const running = useGridStore((state) => state.shift === "forward");
  return (
    <Physics timeStep="vary" paused={!running} colliders={false} gravity={[0, -9.81, 0]}>
      <Bodies />
    </Physics>
  );
}

