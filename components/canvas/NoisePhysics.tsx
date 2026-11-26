"use client";

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Physics, useRapier, type RapierCollider, type RapierRigidBody } from "@react-three/rapier";
import { CHASSIS_SIZE } from "@/config/monitors";
import { NOISE } from "@/config/noise";
import { CHARACTER } from "@/config/world";
import { BOT, turnToward } from "@/lib/crowd";
import { hash01 } from "@/lib/noise";
import { TOWER_TIERS } from "@/lib/tvs";
import { NOISE_LEVEL, noisePhysics, noiseSignals } from "./noiseSignals";
import { FALLS, REPLICAS } from "./noisePlan";
import { playerBody } from "./playerBody";

// 7b 노이즈의 물리(Rapier, @react-three/rapier). Noise가 미래 세계에 들어선 뒤(진행률 0.64) 지연 로드하는 별도 묶음이고, Rapier 자체는
// 복원(RestorePhysics)·미래 전환(CollapsePhysics)과 같은 묶음을 나눠 씁니다. 몸은 world에 바로 만들고 지웁니다(시나리오 6절, 상한이 있는 작은 풀).
// - 봇: 캐릭터에게 가장 가까운 봇 pool마리(데스크톱 24, 휴대폰 8)만 몸(회전을 잠근 캡슐)이 되어 서로·캐릭터와 부딪칩니다. 나머지는 lib/crowd의
//   계산식 무리입니다. 몸이 있는 봇은 같은 다가가기 규칙의 빠르기로 조금씩 당겨지고, 그 자리를 무리(crowd)에 써 넣습니다.
// - 스팸 블록: 앞으로 작게 넘어 태어난 블록(want)만 pool개까지 몸으로 떨어지고, 쉬면 그 자세의 고정 충돌체가 되어 뒤 블록이 그 위에 쌓입니다.
//   계산식으로 쌓인 블록도 내려앉으면 고정 충돌체가 됩니다.
// - 넘친 TV: 앞으로 작게 넘어 떨어진 TV(want)만 fallPool대까지 몸이고, 쉬면 그 자세를 적고 몸을 지웁니다.
// 캐릭터는 키네마틱 캡슐이라 봇·블록·TV를 밀어낼 뿐 막히지 않습니다(이동은 lib/character 그대로). 되감기(그리는 쪽이 mode를 0으로 돌림)면 그 몸을 지웁니다.
// 7c 질문과 7b 밖에서는 시간을 멈춥니다(질문에서 모든 것이 그 자리에 멈춤).

const BOT_POOL = NOISE.bots.pool[NOISE_LEVEL];
const BLOCK_POOL = NOISE.spam.pool[NOISE_LEVEL];
const FALL_POOL = NOISE.excess.fallPool[NOISE_LEVEL];
const BLOCK_CAP = NOISE.spam.cap[NOISE_LEVEL];
/** 봇 몸: 캡슐 반지름·반높이(m), 바닥에서 가운데까지 */
const BOT_RADIUS = 0.13;
const BOT_HALF = 0.18;
const BOT_CENTER = BOT_RADIUS + BOT_HALF;
/** 이 거리(m) 안의 봇만 몸이 됩니다. 몸을 다시 고르는 간격(초) */
const BOT_NEAR = 5;
const REPICK = 0.2;
/** 블록 몸이 이만큼(초) 지나면 쉬지 않아도 고정 충돌체로 바꿈 */
const BLOCK_SETTLE = 5;
const SETTLED = 0.06;

function Bodies({ onRunning }: { onRunning: (running: boolean) => void }) {
  const { world, rapier } = useRapier();
  const player = useRef<RapierRigidBody | null>(null);
  const bots = useRef(new Map<number, RapierRigidBody>());
  const blocks = useRef(new Map<number, { body: RapierRigidBody; born: number }>());
  const blockFixed = useRef(new Map<number, RapierCollider>());
  const falls = useRef(new Map<number, { body: RapierRigidBody; born: number }>());
  const anchor = useRef<RapierRigidBody | null>(null);
  const picked = useRef(-1);
  const running = useRef(false);

  useEffect(() => {
    const fixed: RapierRigidBody[] = [];
    const ground = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    world.createCollider(rapier.ColliderDesc.cuboid(60, 0.5, 60).setFriction(0.9), ground);
    fixed.push(ground);
    // 미래 탑: 단마다 원기둥(다 자란 모양)
    for (const tier of TOWER_TIERS) {
      const body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, (tier.yMin + tier.yMax) / 2, 0));
      world.createCollider(rapier.ColliderDesc.cylinder((tier.yMax - tier.yMin) / 2, tier.outerRadius), body);
      fixed.push(body);
    }
    // 쌓인 블록의 고정 충돌체를 붙이는 몸 하나
    anchor.current = world.createRigidBody(rapier.RigidBodyDesc.fixed());
    fixed.push(anchor.current);
    const capsule = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(playerBody.x, playerBody.y + 0.5, playerBody.z));
    world.createCollider(rapier.ColliderDesc.capsule(CHARACTER.height / 2 - CHARACTER.radius, CHARACTER.radius), capsule);
    player.current = capsule;
    noisePhysics.ready = true;
    const own = { bots: bots.current, blocks: blocks.current, falls: falls.current, fixed: blockFixed.current };
    return () => {
      noisePhysics.ready = false;
      noisePhysics.botBodies = 0;
      const crowd = noiseSignals.crowd;
      own.bots.forEach((body, id) => {
        world.removeRigidBody(body);
        if (crowd) crowd.physical[id] = 0;
      });
      own.blocks.forEach(({ body }, i) => {
        world.removeRigidBody(body);
        noisePhysics.blocks.mode[i] = 0;
      });
      own.falls.forEach(({ body }, k) => {
        world.removeRigidBody(body);
        noisePhysics.falls.mode[k] = 0;
      });
      own.bots.clear();
      own.blocks.clear();
      own.falls.clear();
      own.fixed.clear();
      fixed.forEach((body) => world.removeRigidBody(body));
      if (player.current) world.removeRigidBody(player.current);
      player.current = null;
      anchor.current = null;
    };
  }, [world, rapier]);

  useFrame((_, delta) => {
    const state = noiseSignals.state;
    const run = state.active && !state.quiet && !noiseSignals.reduced;
    if (run !== running.current) {
      running.current = run;
      onRunning(run);
    }
    const crowd = noiseSignals.crowd;
    const dt = Math.min(delta, 0.05);
    const now = noiseSignals.time;
    player.current?.setNextKinematicTranslation({ x: playerBody.x, y: playerBody.y + CHARACTER.height / 2, z: playerBody.z });

    // ---- 봇: 가까운 pool마리
    if (crowd) {
      const bodies = bots.current;
      // 되감기·없앰으로 나와 있지 않게 된 봇의 몸을 지움
      bodies.forEach((body, id) => {
        if (crowd.state[id] === BOT.walking && state.active) return;
        world.removeRigidBody(body);
        bodies.delete(id);
        crowd.physical[id] = 0;
      });
      if (run && now - picked.current > REPICK) {
        picked.current = now;
        const near: Array<[number, number]> = [];
        for (let i = 0; i < crowd.capacity; i++) {
          if (crowd.state[i] !== BOT.walking) continue;
          const d = Math.hypot(crowd.x[i] - playerBody.x, crowd.z[i] - playerBody.z);
          if (d < BOT_NEAR) near.push([d, i]);
        }
        near.sort((a, b) => a[0] - b[0]);
        const keep = new Set(near.slice(0, BOT_POOL).map(([, i]) => i));
        bodies.forEach((body, id) => {
          if (keep.has(id)) return;
          const v = body.linvel();
          crowd.vx[id] = v.x;
          crowd.vz[id] = v.z;
          world.removeRigidBody(body);
          bodies.delete(id);
          crowd.physical[id] = 0;
        });
        keep.forEach((id) => {
          if (bodies.has(id)) return;
          const body = world.createRigidBody(
            rapier.RigidBodyDesc.dynamic()
              .setTranslation(crowd.x[id], BOT_CENTER, crowd.z[id])
              .setLinvel(crowd.vx[id], 0, crowd.vz[id])
              .lockRotations()
              .setLinearDamping(1.2),
          );
          world.createCollider(rapier.ColliderDesc.capsule(BOT_HALF, BOT_RADIUS).setFriction(0.2).setDensity(300), body);
          bodies.set(id, body);
          crowd.physical[id] = 1;
        });
      }
      const { maxSpeed, arrive, idleSpeed } = NOISE.bots;
      bodies.forEach((body, id) => {
        const t = body.translation();
        const v = body.linvel();
        crowd.x[id] = t.x;
        crowd.z[id] = t.z;
        crowd.y[id] = Math.max(0, t.y - BOT_CENTER);
        crowd.vx[id] = v.x;
        crowd.vz[id] = v.z;
        if (!run) return;
        // 같은 다가가기 규칙(lib/crowd)의 빠르기로 조금씩 당김. 부딪힘은 그대로 남습니다.
        const dx = playerBody.x - t.x;
        const dz = playerBody.z - t.z;
        const dist = Math.hypot(dx, dz) || 1e-6;
        const want = dist <= arrive ? 0 : Math.min(maxSpeed, (dist - arrive) * 1.6);
        const k = Math.min(1, dt * 5);
        body.setLinvel({ x: v.x + ((dx / dist) * want - v.x) * k, y: v.y, z: v.z + ((dz / dist) * want - v.z) * k }, true);
        const speed = Math.hypot(v.x, v.z);
        const face = speed > idleSpeed ? Math.atan2(v.x, v.z) : Math.atan2(dx, dz);
        crowd.heading[id] = turnToward(crowd.heading[id], face, dt * 8);
        crowd.phase[id] = (crowd.phase[id] + (speed / 1.14) * dt) % 1;
      });
      noisePhysics.botBodies = bodies.size;
    }

    // ---- 스팸 블록
    const bp = noisePhysics.blocks;
    const rest = noisePhysics.blockRest;
    const [sx, sy, sz] = NOISE.spam.size;
    blocks.current.forEach((entry, i) => {
      if (bp.mode[i] === 0 || i >= state.blocks) {
        world.removeRigidBody(entry.body);
        blocks.current.delete(i);
        bp.mode[i] = 0;
        return;
      }
      const t = entry.body.translation();
      const r = entry.body.rotation();
      bp.pose.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w], i * 7);
      const v = entry.body.linvel();
      if (!run) return;
      if (entry.body.isSleeping() || Math.hypot(v.x, v.y, v.z) < SETTLED || now - entry.born > BLOCK_SETTLE) {
        // 쉬면 그 자세의 고정 충돌체로(뒤 블록이 그 위에 쌓임)
        world.removeRigidBody(entry.body);
        blocks.current.delete(i);
        bp.mode[i] = 2;
        if (anchor.current) {
          blockFixed.current.set(
            i,
            world.createCollider(
              rapier.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setTranslation(t.x, t.y, t.z).setRotation(r).setFriction(0.8),
              anchor.current,
            ),
          );
        }
      }
    });
    blockFixed.current.forEach((collider, i) => {
      if (i < state.blocks && (bp.mode[i] === 2 || noisePhysics.blockLanded[i])) return;
      world.removeCollider(collider, false);
      blockFixed.current.delete(i);
    });
    if (run) {
      for (let i = 0; i < Math.min(state.blocks, BLOCK_CAP); i++) {
        if (bp.mode[i] === 0 && bp.want[i] && blocks.current.size < BLOCK_POOL) {
          const x = rest[i * 4];
          const z = rest[i * 4 + 2];
          const yaw = rest[i * 4 + 3];
          const body = world.createRigidBody(
            rapier.RigidBodyDesc.dynamic()
              .setTranslation(x, rest[i * 4 + 1] + NOISE.spam.dropHeight, z)
              .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
              .setLinvel(0, -2, 0)
              .setAngvel({ x: (hash01(i * 3) - 0.5) * 3, y: (hash01(i * 5) - 0.5) * 2, z: (hash01(i * 7) - 0.5) * 3 })
              .setCanSleep(true),
          );
          world.createCollider(rapier.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setFriction(0.8).setRestitution(0.1).setDensity(120), body);
          blocks.current.set(i, { body, born: now });
          bp.mode[i] = 1;
          bp.want[i] = 0;
        } else if (bp.mode[i] === 0 && noisePhysics.blockLanded[i] && !blockFixed.current.has(i) && anchor.current) {
          // 계산식으로 내려앉은 블록도 고정 충돌체로(몸으로 떨어지는 블록이 그 위에 얹힘)
          const yaw = rest[i * 4 + 3];
          blockFixed.current.set(
            i,
            world.createCollider(
              rapier.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
                .setTranslation(rest[i * 4], rest[i * 4 + 1], rest[i * 4 + 2])
                .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
              anchor.current,
            ),
          );
        }
      }
    }

    // ---- 넘친 TV
    const fp = noisePhysics.falls;
    falls.current.forEach((entry, k) => {
      if (fp.mode[k] === 0) {
        world.removeRigidBody(entry.body);
        falls.current.delete(k);
        return;
      }
      const t = entry.body.translation();
      const r = entry.body.rotation();
      fp.pose.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w], k * 7);
      const v = entry.body.linvel();
      if (run && now - entry.born > 0.4 && (entry.body.isSleeping() || Math.hypot(v.x, v.y, v.z) < SETTLED)) {
        world.removeRigidBody(entry.body);
        falls.current.delete(k);
        fp.mode[k] = 2;
      }
    });
    if (run) {
      FALLS.forEach((plan, k) => {
        if (fp.mode[k] !== 0 || !fp.want[k] || falls.current.size >= FALL_POOL) return;
        const replica = REPLICAS[plan.replica];
        const half = Math.sin(replica.yaw / 2);
        const body = world.createRigidBody(
          rapier.RigidBodyDesc.dynamic()
            .setTranslation(...replica.position)
            .setRotation({ x: 0, y: half, z: 0, w: Math.cos(replica.yaw / 2) })
            .setLinvel(...plan.velocity)
            .setAngvel({ x: (hash01(k * 3 + 1) - 0.5) * 4, y: (hash01(k * 5 + 1) - 0.5) * 2, z: (hash01(k * 7 + 1) - 0.5) * 4 })
            .setCanSleep(true),
        );
        const [w, h, d] = CHASSIS_SIZE;
        const s = replica.scale;
        world.createCollider(rapier.ColliderDesc.cuboid((w * s) / 2, (h * s) / 2, (d * s) / 2).setFriction(0.7).setRestitution(0.15).setDensity(300), body);
        falls.current.set(k, { body, born: now });
        fp.mode[k] = 1;
        fp.want[k] = 0;
      });
    }
  });

  return null;
}

export default function NoisePhysics() {
  const [running, setRunning] = useState(false);
  return (
    <Physics timeStep="vary" paused={!running} colliders={false} gravity={[0, -9.81, 0]}>
      <Bodies onRunning={setRunning} />
    </Physics>
  );
}
