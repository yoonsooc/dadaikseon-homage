"use client";

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Physics, useRapier, type RapierRigidBody } from "@react-three/rapier";
import { REPAIR } from "@/config/restoration";
import { CHARACTER } from "@/config/world";
import { bodyCenter, palletFrame, poseFromCenter, releaseCrossed, releaseMotion, restoreAt, type Pose } from "@/lib/restoration";
import { useGridStore } from "@/lib/store";
import { activeWorld } from "./activeWorld";
import { eraShift } from "./eraSignals";
import { playerBody } from "./playerBody";
import { REMOVED, forgetRest, restorePhysics, startBlend } from "./restorePlan";

// 5c에 떼어 낸 TV가 팰릿에 떨어져 쌓이는 물리(Rapier, @react-three/rapier). Restoration이 지연 로드하는 별도 묶음이고, Rapier 자체는
// 미래 전환 연출(CollapsePhysics)과 같은 묶음을 나눠 씁니다. 몸은 world에 바로 만들고 지웁니다(InstancedRigidBodies는 인스턴스 행렬을 덮어씀).
//
// 되감기에 맞추는 방식(시나리오 6절):
// - 몸은 앞으로 가는 동안(또는 멈춘 동안) 내려놓는 순간을 작게 넘었을 때만 만듭니다(lib/restoration의 releaseCrossed). 큰 점프·`?era=`는
//   물리 없이 계산식 자세(removedPose)입니다.
// - 몸이 잠들면 그 자세를 쉬는 자세로 적습니다(restorePhysics.rest). 계산식 자세가 쌓인 자리 대신 이것을 써서, 다시 달기와 되감기가
//   물리로 떨어진 그 자리에서 이어집니다.
// - 뒤로 가거나, 다시 달 때가 되거나, 5c를 벗어나면 몸을 지웁니다. 그때 몸이 아직 움직이고 있었다면 그 자세에서 계산식 자세로 짧게 섞습니다.
// - 내려놓는 순간 앞으로 되감으면 쉬는 자세 기록을 지워, 다음에 앞으로 갈 때 다시 물리로 떨어집니다.
// 고정 몸은 땅과 팰릿, 캐릭터는 키네마틱 캡슐(떨어진 TV를 밀어낼 뿐 막히지 않음, 시나리오 3절).

/** 쉬는 것으로 보는 빠르기(m/s) */
const SETTLED = 0.05;

function Bodies({ onRunning }: { onRunning: (running: boolean) => void }) {
  const { world, rapier } = useRapier();
  const bodies = useRef<Array<RapierRigidBody | null>>(REMOVED.map(() => null));
  const born = useRef<number[]>(REMOVED.map(() => 0));
  const player = useRef<RapierRigidBody | null>(null);
  const previous = useRef<number | null>(null);
  const running = useRef(false);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fixed: RapierRigidBody[] = [];
    const ground = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    world.createCollider(rapier.ColliderDesc.cuboid(20, 0.5, 20).setFriction(0.9), ground);
    fixed.push(ground);
    const [w, h, d] = REPAIR.palletSize;
    REPAIR.pallets.forEach((_, p) => {
      const frame = palletFrame(p);
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.fixed()
          .setTranslation(frame.center[0], h / 2, frame.center[2])
          .setRotation({ x: 0, y: Math.sin(frame.azimuth / 2), z: 0, w: Math.cos(frame.azimuth / 2) }),
      );
      world.createCollider(rapier.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setFriction(0.8), body);
      fixed.push(body);
    });
    const capsule = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(playerBody.x, playerBody.y + 0.5, playerBody.z));
    world.createCollider(rapier.ColliderDesc.capsule(CHARACTER.height / 2 - CHARACTER.radius, CHARACTER.radius), capsule);
    player.current = capsule;
    restorePhysics.ready = true;
    const own = bodies.current;
    return () => {
      restorePhysics.ready = false;
      restorePhysics.running = false;
      own.forEach((body, k) => {
        if (body) world.removeRigidBody(body);
        own[k] = null;
        restorePhysics.live[k] = 0;
      });
      fixed.forEach((body) => world.removeRigidBody(body));
      if (player.current) world.removeRigidBody(player.current);
      player.current = null;
    };
  }, [world, rapier]);

  useFrame(() => {
    const progress = useGridStore.getState().era.progress;
    const state = restoreAt(progress);
    const repair = state.repair;
    const before = previous.current ?? repair;
    previous.current = repair;
    const backward = repair < before;
    // 물리는 5c 안에서 앞으로 가거나 멈춘 동안만(홀 세계, 미래 전환 연출이 아닐 때, 동작 줄이기 아님)
    const run = state.inRepair && !backward && activeWorld.mode === "hall" && eraShift.state.phase === "idle" && !reduced.current;
    if (run !== running.current) {
      running.current = run;
      restorePhysics.running = run;
      onRunning(run);
    }
    const now = performance.now();

    REMOVED.forEach((item, k) => {
      const body = bodies.current[k];
      // 내려놓는 순간 앞으로 되감으면 쉬는 자세 기록을 지움(다음에 앞으로 가면 다시 떨어짐)
      if (repair < item.release && restorePhysics.rested[k]) forgetRest(k);
      if (body) {
        const t = body.translation();
        const r = body.rotation();
        const pose: Pose = poseFromCenter([t.x, t.y, t.z], [r.x, r.y, r.z, r.w], item.dims);
        const v = body.linvel();
        const settled = body.isSleeping() || Math.hypot(v.x, v.y, v.z) < SETTLED;
        // 쉬는 동안은 그 자세를 쉬는 자세로 적어 둠(캐릭터가 밀어 옮기면 새 자리)
        if (settled && now - born.current[k] > 300) {
          restorePhysics.rest[k] = pose;
          restorePhysics.rested[k] = 1;
        }
        const leave = !run || repair >= item.reinstall || repair < item.release;
        if (leave) {
          world.removeRigidBody(body);
          bodies.current[k] = null;
          restorePhysics.live[k] = 0;
          // 움직이던 중이면 그 자세에서 계산식 자세로 섞음(쉬고 있었다면 계산식 자세가 곧 그 자세라 섞을 것이 없음)
          if (!settled) startBlend(k, pose, now);
          return;
        }
        restorePhysics.body.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w], k * 7);
        restorePhysics.live[k] = 1;
        return;
      }
      if (!run || restorePhysics.rested[k] || !releaseCrossed(before, repair, item.release)) return;
      const motion = releaseMotion(item);
      const center = bodyCenter(motion.pose, item.dims);
      const [qx, qy, qz, qw] = motion.pose.quat;
      const created = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic()
          .setTranslation(center[0], center[1], center[2])
          .setRotation({ x: qx, y: qy, z: qz, w: qw })
          .setLinvel(...motion.velocity)
          .setAngvel({ x: motion.spin[0], y: motion.spin[1], z: motion.spin[2] })
          .setCanSleep(true),
      );
      world.createCollider(
        rapier.ColliderDesc.cuboid(item.dims[0] / 2, item.dims[1] / 2, item.dims[2] / 2).setFriction(0.7).setRestitution(0.05).setDensity(400),
        created,
      );
      bodies.current[k] = created;
      born.current[k] = now;
      restorePhysics.body.set([center[0], center[1], center[2], qx, qy, qz, qw], k * 7);
      restorePhysics.live[k] = 1;
      restorePhysics.spawned += 1;
    });

    player.current?.setNextKinematicTranslation({ x: playerBody.x, y: playerBody.y + CHARACTER.height / 2, z: playerBody.z });
  });

  return null;
}

export default function RestorePhysics() {
  // 5c 안에서 앞으로 가거나 멈춘 동안만 시간을 흘림. 그 밖에는 멈춘 세계(고정 몸과 캡슐만)라 비용이 거의 없습니다.
  const [running, setRunning] = useState(false);
  return (
    <Physics timeStep="vary" paused={!running} colliders={false} gravity={[0, -9.81, 0]}>
      <Bodies onRunning={setRunning} />
    </Physics>
  );
}
