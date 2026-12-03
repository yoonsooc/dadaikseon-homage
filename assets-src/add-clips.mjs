// add-clips.mjs -- 사람 모형 두 개의 원본 GLB에 키프레임 클립을 더합니다(Blender 없이, 다시 돌려도 같은 결과).
//
//   node assets-src/add-clips.mjs                  원본에 클립을 쓰고 숫자 점검을 출력
//   node assets-src/add-clips.mjs --check          쓰지 않고 점검만(build-web 뒤에 돌리면 public/models도 봄)
//   node assets-src/add-clips.mjs --check --sheet=<폴더>   클립마다 몇 장을 늘어놓은 확인용 그림(PNG)을 그 폴더에 저장
//
// - 군중 human_crowd(.glb, _lod1.glb): Stretch(기지개, 2.8초, 한 번), LookUp(하늘 올려다보기, 4.0초, 반복)
// - 캐릭터 hero_skinned.glb: Pull(차단기 레버 당기기, 1.4초, 한 번), Roll(앞구르기 착지, 0.8초, 한 번)
// - 모두 제자리입니다(자리 옮김은 앱이 함). 미터, +Y 위, 정면 +Z, 왼쪽 +X. 쉬는 자세의 회전은 모두 단위이고
//   +X 회전의 양수는 "위쪽이 앞으로 숙음 / 늘어진 팔다리가 뒤로"입니다(build/human.json, build/skinned.json).
// - 처음 돌릴 때 build/<이름>.orig.glb 사본을 한 번 남기고, 늘 그 사본에서 읽어 build/<이름>.glb를 다시 씁니다.
//   기존 클립의 키 값은 그대로 옮깁니다(점검이 해시로 비교). 원본을 Blender로 다시 만들었으면 .orig.glb를 지우고 돌립니다.
// - LOD1 원본에도 같은 클립을 씁니다(원본 규약: 두 LOD가 같은 클립). build-web.mjs는 LOD1의 클립을 버리고 LOD0 것만 넣으며,
//   앱(peopleModel.ts)이 LOD0 노드로 자세를 뽑아 같은 이름의 _lod1 부품에 씁니다.
// - 채널은 기존 클립과 같습니다: 관절마다 rotation(군중 15, 캐릭터 21) + 골반 translation 하나, LINEAR.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

const HERE = dirname(fileURLToPath(import.meta.url));
const BUILD = join(HERE, "build");
const PUBLIC = join(HERE, "..", "public", "models");
const args = process.argv.slice(2);
const CHECK_ONLY = args.includes("--check");
const SHEET = args.find((a) => a.startsWith("--sheet="))?.slice(8);

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

const TARGETS = [
  { file: "human_crowd", kind: "crowd" },
  { file: "human_crowd_lod1", kind: "crowd" },
  { file: "hero_skinned", kind: "hero" },
];
const NEW = { crowd: ["Stretch", "LookUp"], hero: ["Pull", "Roll"] };
const HIP = { crowd: "Pelvis", hero: "Hips" };
const GEAR = /^(Hair_|Cap|Hood)/;
const SIDES = [["L", 1], ["R", -1]];
/** 땅 아래로 이만큼(m)보다 더 내려가면 실패 */
const GROUND_LIMIT = -0.02;

// ---------------------------------------------------------------- 벡터·사원수
const RAD = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, t) => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => scale(a, 1 / len(a));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const nmix = (a, b, t) => norm(mix(a, b, t));
const QI = [0, 0, 0, 1];
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qaxis = (axis, deg) => { const h = (deg * RAD) / 2, s = Math.sin(h); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]; };
const qx = (deg) => qaxis([1, 0, 0], deg);
const qy = (deg) => qaxis([0, 1, 0], deg);
const qz = (deg) => qaxis([0, 0, 1], deg);
const qrot = (q, v) => { const u = [q[0], q[1], q[2]], c1 = cross(u, v), c2 = cross(u, c1); return [v[0] + 2 * (q[3] * c1[0] + c2[0]), v[1] + 2 * (q[3] * c1[1] + c2[1]), v[2] + 2 * (q[3] * c1[2] + c2[2])]; };
const qunit = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]); return q.map((v) => v / l); };
function qslerp(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  let d = dot4(a, b), s = 1;
  if (d < 0) { d = -d; s = -1; }
  if (d > 0.9995) return qunit(a.map((v, i) => v + (s * b[i] - v) * t));
  const th = Math.acos(d), wa = Math.sin((1 - t) * th) / Math.sin(th), wb = (s * Math.sin(t * th)) / Math.sin(th);
  return a.map((v, i) => wa * v + wb * b[i]);
}
/** 두 회전 사이의 각(도) */
const qangle = (a, b) => { const d = qmul(qconj(a), b); return (2 * Math.atan2(Math.hypot(d[0], d[1], d[2]), Math.abs(d[3]))) / RAD; };
/** 서로 수직인 단위 벡터 쌍 (e1, e2)를 (f1, f2)로 보내는 회전 */
function frameRot(e1, e2, f1, f2) {
  const E = [e1, e2, cross(e1, e2)], F = [f1, f2, cross(f1, f2)];
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) m[i][j] += F[k][i] * E[k][j];
  const tr = m[0][0] + m[1][1] + m[2][2];
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]; }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; q = [s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s]; }
  else if (m[1][1] > m[2][2]) { const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; q = [(m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s]; }
  else { const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; q = [(m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4, (m[1][0] - m[0][1]) / s]; }
  return qunit(q);
}
/** 키 [시각, 값]을 지나는 단조 3차 곡선(PCHIP: 키 사이에서 넘치지 않음). 양 끝 기울기는 0, free면 처음 기울기를 첫 구간 그대로 */
function curve(keys, free = false) {
  const n = keys.length, x = keys.map((k) => k[0]), y = keys.map((k) => k[1]), h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h.push(x[i + 1] - x[i]); d.push((y[i + 1] - y[i]) / h[i]); }
  const m = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) continue;
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
    m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  }
  if (free) m[0] = d[0];
  return (t) => {
    if (t <= x[0]) return y[0];
    if (t >= x[n - 1]) return y[n - 1];
    let i = 0;
    while (t > x[i + 1]) i++;
    const u = (t - x[i]) / h[i], u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * y[i] + (u3 - 2 * u2 + u) * h[i] * m[i] + (-2 * u3 + 3 * u2) * y[i + 1] + (u3 - u2) * h[i] * m[i + 1];
  };
}
const curve3 = (keys, free) => { const c = [0, 1, 2].map((k) => curve(keys.map(([t, v]) => [t, v[k]]), free)); return (t) => c.map((f) => f(t)); };

// ---------------------------------------------------------------- 뼈대·자세·꼭짓점
/** Root 아래 노드를 부모가 먼저 오는 순서로 읽습니다(쉬는 자세의 회전은 단위, 크기는 1) */
function readRig(doc) {
  const rootNode = doc.getRoot().listScenes()[0].listChildren().find((n) => n.getName() === "Root");
  const rig = { order: [], parent: {}, t: {}, node: {} };
  const walk = (node, parent) => {
    const name = node.getName();
    rig.order.push(name);
    rig.parent[name] = parent;
    rig.t[name] = [...node.getTranslation()];
    rig.node[name] = node;
    for (const child of node.listChildren()) walk(child, name);
  };
  walk(rootNode, null);
  return rig;
}
const restPose = (rig, hip) => ({ rot: Object.fromEntries(rig.order.map((n) => [n, QI])), pos: { [hip]: rig.t[hip] } });
const clonePose = (p) => ({ rot: { ...p.rot }, pos: { ...p.pos } });
/** 순방향 기구학: 노드마다 세계 회전 q와 자리 p */
function fk(rig, pose) {
  const W = {};
  for (const name of rig.order) {
    const q = pose.rot[name] ?? QI, t = pose.pos[name] ?? rig.t[name], parent = rig.parent[name];
    W[name] = parent === null ? { q, p: t } : { q: qmul(W[parent].q, q), p: add(W[parent].p, qrot(W[parent].q, t)) };
  }
  return W;
}
/**
 * 두 뼈 풀이: 끝 관절(손목·발목)을 target(세계)에 놓고 가운데 관절(팔꿈치·무릎)을 pole 쪽으로 굽힙니다.
 * pose에 위·아래 뼈(endWorld를 주면 끝 뼈도)의 지역 회전을 쓰고 아래 뼈의 세계 회전을 돌려줍니다. 닿지 않으면 다 편 데까지만 갑니다.
 */
function solveLimb(rig, pose, [upper, lower, end], target, pole, endWorld) {
  const W = fk(rig, pose), parent = W[rig.parent[upper]];
  const a = rig.t[lower], c = rig.t[end], l1 = len(a), l2 = len(c);
  const v = sub(target, W[upper].p), tHat = norm(v);
  const d = clamp(len(v), Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.9995);
  const A = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const side = norm(sub(pole, scale(tHat, dot(pole, tHat))));
  const dir1 = add(scale(tHat, Math.cos(A)), scale(side, Math.sin(A)));
  const dir2 = norm(sub(scale(tHat, d), scale(dir1, l1)));
  // 굽는 축: 쉬는 자세의 두 뼈가 이루는 면의 법선(쉬는 자세가 조금 굽어 있어 정해짐)을 지금 굽는 면의 법선에 맞춤
  const n = norm(cross(side, tHat)), hinge = norm(cross(a, c));
  const R1 = frameRot(hinge, norm(a), n, dir1), R2 = frameRot(hinge, norm(c), n, dir2);
  pose.rot[upper] = qmul(qconj(parent.q), R1);
  pose.rot[lower] = qmul(qconj(R1), R2);
  if (endWorld) pose.rot[end] = qmul(qconj(R2), endWorld);
  return R2;
}
/** 지금 자세에서 가운데 관절이 뿌리-끝 선에서 벗어난 쪽(solveLimb에 주면 그 자세가 다시 나옴) */
function poleOf(W, [upper, lower, end]) {
  const t = norm(sub(W[end].p, W[upper].p)), v = sub(W[lower].p, W[upper].p);
  return norm(sub(v, scale(t, dot(v, t))));
}
/** 꼭짓점: 단단한 모형은 노드 하나에, 스키닝 모형은 뼈 여럿에 가중치로 붙음. group은 가장 크게 붙은 노드·뼈 이름 */
function readBody(doc, rig) {
  const verts = [], tris = [];
  const pushIndices = (prim, base, count) => {
    const indices = prim.getIndices();
    if (indices) for (const i of indices.getArray()) tris.push(base + i);
    else for (let i = 0; i < count; i++) tris.push(base + i);
  };
  const skin = doc.getRoot().listSkins()[0];
  if (skin) {
    const joints = skin.listJoints().map((j) => j.getName()), ibm = skin.getInverseBindMatrices().getArray();
    const meshNode = doc.getRoot().listNodes().find((n) => n.getSkin());
    for (const prim of meshNode.getMesh().listPrimitives()) {
      const P = prim.getAttribute("POSITION"), J = prim.getAttribute("JOINTS_0"), Wt = prim.getAttribute("WEIGHTS_0"), base = verts.length;
      for (let i = 0; i < P.getCount(); i++) {
        const v = P.getElement(i, []), j = J.getElement(i, []), w = Wt.getElement(i, []);
        const total = w.reduce((s, x) => s + x, 0), infl = [];
        let best = 0;
        for (let k = 0; k < w.length; k++) {
          if (!(w[k] > 0)) continue;
          const o = j[k] * 16;
          const local = [0, 1, 2].map((r) => ibm[o + r] * v[0] + ibm[o + 4 + r] * v[1] + ibm[o + 8 + r] * v[2] + ibm[o + 12 + r]);
          infl.push([joints[j[k]], w[k] / total, local]);
          if (w[k] > infl[best][1] * total) best = infl.length - 1;
        }
        verts.push({ group: infl[best][0], infl });
      }
      pushIndices(prim, base, P.getCount());
    }
  } else {
    for (const name of rig.order) {
      const mesh = rig.node[name].getMesh();
      if (!mesh) continue;
      for (const prim of mesh.listPrimitives()) {
        const P = prim.getAttribute("POSITION"), base = verts.length;
        for (let i = 0; i < P.getCount(); i++) verts.push({ group: name, infl: [[name, 1, P.getElement(i, [])]] });
        pushIndices(prim, base, P.getCount());
      }
    }
  }
  return { verts, tris };
}
function place(body, W) {
  const out = new Float64Array(body.verts.length * 3);
  body.verts.forEach((v, i) => {
    for (const [bone, w, local] of v.infl) {
      const p = add(W[bone].p, qrot(W[bone].q, local));
      out[3 * i] += w * p[0];
      out[3 * i + 1] += w * p[1];
      out[3 * i + 2] += w * p[2];
    }
  });
  return out;
}
const partOf = (group) => (/^(Foot|Toe)/.test(group) ? "feet" : /^Hand/.test(group) ? "hands" : /^Head/.test(group) || GEAR.test(group) ? "head" : "body");
/** 발·손·머리와 몸 전체의 가장 낮은 꼭짓점 높이(m) */
function lowest(body, W) {
  const P = place(body, W), low = { feet: Infinity, hands: Infinity, head: Infinity, all: Infinity };
  body.verts.forEach((v, i) => {
    const y = P[3 * i + 1], part = partOf(v.group);
    if (part !== "body") low[part] = Math.min(low[part], y);
    low.all = Math.min(low.all, y);
  });
  return low;
}

// ---------------------------------------------------------------- 클립 읽기·쓰기
function floats(accessor) {
  const array = accessor.getArray();
  if (array instanceof Float32Array && !accessor.getNormalized()) return array;
  const n = accessor.getCount(), size = accessor.getElementSize(), out = new Float32Array(n * size), el = [];
  for (let i = 0; i < n; i++) out.set(accessor.getElement(i, el), i * size);
  return out;
}
function clipData(doc) {
  const out = new Map();
  for (const animation of doc.getRoot().listAnimations()) {
    const channels = animation.listChannels().map((channel) => {
      const sampler = channel.getSampler(), input = sampler.getInput(), output = sampler.getOutput();
      return { node: channel.getTargetNode().getName(), path: channel.getTargetPath(), mode: sampler.getInterpolation(), times: floats(input), values: floats(output), raw: [input.getArray(), output.getArray()] };
    });
    out.set(animation.getName(), { duration: Math.max(...channels.map((c) => c.times[c.times.length - 1])), keys: Math.max(...channels.map((c) => c.times.length)), channels });
  }
  return out;
}
/** 클립의 키 시각·값 바이트 전체의 해시(채널은 노드·경로 순) */
function clipHash(clip) {
  const hash = createHash("sha256");
  for (const c of [...clip.channels].sort((p, q) => (`${p.node}|${p.path}` < `${q.node}|${q.path}` ? -1 : 1))) {
    hash.update(`${c.node}|${c.path}|${c.mode}|`);
    for (const array of c.raw) hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
  }
  return hash.digest("hex").slice(0, 16);
}
function samplePose(clip, t) {
  const pose = { rot: {}, pos: {} };
  for (const c of clip.channels) {
    const n = c.times.length, size = c.path === "rotation" ? 4 : 3;
    let i = 0;
    while (i < n - 2 && c.times[i + 1] <= t) i++;
    const j = Math.min(i + 1, n - 1), u = c.times[j] > c.times[i] ? clamp((t - c.times[i]) / (c.times[j] - c.times[i])) : 0;
    const v0 = Array.from(c.values.subarray(i * size, i * size + size)), v1 = Array.from(c.values.subarray(j * size, j * size + size));
    if (c.path === "rotation") pose.rot[c.node] = qslerp(v0, v1, u);
    else if (c.path === "translation") pose.pos[c.node] = mix(v0, v1, u);
  }
  return pose;
}
/** 키 값을 그대로(보간 없이) 읽은 자세: k = 0은 첫 키, -1은 끝 키 */
function keyPose(clip, k) {
  const pose = { rot: {}, pos: {} };
  for (const c of clip.channels) {
    const size = c.path === "rotation" ? 4 : 3, i = k < 0 ? c.times.length + k : k;
    const v = Array.from(c.values.subarray(i * size, i * size + size));
    if (c.path === "rotation") pose.rot[c.node] = v;
    else if (c.path === "translation") pose.pos[c.node] = v;
  }
  return pose;
}
/** 같은 이름의 클립이 있으면 지우고 다시 만듭니다. 사원수는 이웃 키와 같은 반구에 둡니다 */
function writeClip(doc, rig, bones, hip, { name, times, poses }) {
  const root = doc.getRoot(), buffer = root.listBuffers()[0];
  for (const old of root.listAnimations()) {
    if (old.getName() !== name) continue;
    for (const channel of old.listChannels()) channel.dispose();
    for (const sampler of old.listSamplers()) sampler.dispose();
    old.dispose();
  }
  const input = doc.createAccessor(`${name}_time`).setType("SCALAR").setArray(new Float32Array(times)).setBuffer(buffer);
  const animation = doc.createAnimation(name);
  const channel = (bone, path, type, values) => {
    const output = doc.createAccessor(`${name}_${bone}_${path}`).setType(type).setArray(values).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
    animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(rig.node[bone]).setTargetPath(path).setSampler(sampler));
  };
  channel(hip, "translation", "VEC3", Float32Array.from(poses.flatMap((p) => p.pos[hip])));
  for (const bone of bones) {
    const values = new Float32Array(times.length * 4);
    let prev = null;
    poses.forEach((p, k) => {
      let q = p.rot[bone] ?? QI;
      if (prev && dot4(q, prev) < 0) q = q.map((v) => -v);
      values.set(q, k * 4);
      prev = q;
    });
    channel(bone, "rotation", "VEC4", values);
  }
}
/** 0..duration을 fps로 고르게 나눈 키. 처음·끝 키는 first·last가 있으면 그 자세를 그대로 씀 */
function bake(name, duration, fps, pose, { first, last } = {}) {
  const n = Math.round(duration * fps), times = [], poses = [];
  for (let k = 0; k <= n; k++) {
    const t = k === n ? duration : k / fps;
    times.push(t);
    poses.push(k === 0 && first ? first : k === n && last ? last : pose(t, k));
  }
  return { name, times, poses };
}

// ---------------------------------------------------------------- 군중: Stretch, LookUp
function crowdClips(rig, body) {
  const rest = restPose(rig, "Pelvis"), W0 = fk(rig, rest);
  const leg = (s) => [`Thigh${s}`, `Shin${s}`, `Foot${s}`], arm = (s) => [`UpperArm${s}`, `Forearm${s}`, `Hand${s}`];
  // 발끝(발바닥 높이에서 가장 앞): 발꿈치를 들 때 도는 축. 발목 기준
  const foot = body.verts.filter((v) => v.group === "FootL").map((v) => v.infl[0][2]);
  const sole = Math.min(...foot.map((v) => v[1]));
  const pivot = [0, sole, Math.max(...foot.filter((v) => v[1] < sole + 0.006).map((v) => v[2]))];
  // 왼팔(몸통 기준). 오른팔은 x를 뒤집음
  const sh = rig.t.UpperArmL, a = rig.t.ForearmL, c = rig.t.HandL, reach = len(a) + len(c);
  const restWrist = add(sh, add(a, c)), along = norm(add(a, c)), restPole = norm(sub(a, scale(along, dot(a, along))));

  // Stretch: 손이 몸 옆으로 올라와 머리 위 양옆에서 V자로 뻗음(0.92초) → 허리를 젖히고 발꿈치를 듦(1.25초쯤) → 1.6초부터 팔을 옆으로 크게 돌려 내림
  // 군중 모형은 머리가 크고(몸통 기준 높이 0.19~0.36m, 폭 ±0.08m) 팔이 짧아(0.27m) 손을 머리 위에서 모으면 올라가는 길과 팔뚝이 얼굴 앞을 지납니다.
  // 그래서 손목 길을 머리 폭 바깥(x 0.17~0.24m)으로 둡니다.
  const top = add(sh, scale(norm([0.5, 0.86, -0.05]), reach * 0.997));
  const TOP_POLE = [1, -0.2, -0.4];
  const rise = curve3([[0, restWrist], [0.32, [0.17, 0.05, 0.1]], [0.62, [0.22, 0.2, 0.06]], [0.78, [0.235, 0.3, 0.02]], [0.92, top]]);
  const risePole = curve3([[0, restPole], [0.32, [1, -0.6, -0.2]], [0.62, [1, -0.3, -0.2]], [0.92, TOP_POLE]]);
  const phi0 = Math.atan2(top[0] - sh[0], top[1] - sh[1]), phi1 = Math.atan2(restWrist[0] - sh[0], restWrist[1] - sh[1]);
  const rho0 = Math.hypot(top[0] - sh[0], top[1] - sh[1]), rho1 = Math.hypot(restWrist[0] - sh[0], restWrist[1] - sh[1]);
  const fall = curve([[0, 0], [0.3, 0.2], [0.72, 0.8], [1, 1]]);
  const fallPole = curve3([[0, TOP_POLE], [0.5, [0.15, -0.75, -0.65]], [1, restPole]]);
  /** 왼 손목 자리와 팔꿈치가 향하는 쪽 */
  const wrist = (t) => {
    if (t <= 0.92) return [rise(t), risePole(t)];
    if (t <= 1.6) return [top, TOP_POLE];
    const u = (t - 1.6) / 1.2, e = fall(u), phi = phi0 + (phi1 - phi0) * e, rho = rho0 + (rho1 - rho0) * e - 0.012 * Math.sin(Math.PI * e);
    return [[sh[0] + rho * Math.sin(phi), sh[1] + rho * Math.cos(phi), top[2] + (restWrist[2] - top[2]) * e], fallPole(u)];
  };
  const lean = curve([[0, 0], [0.5, 0], [0.92, -3], [1.25, -9], [1.6, -8], [2.3, -0.8], [2.8, 0]]);
  const hipTilt = curve([[0, 0], [0.5, 0], [0.92, -1.5], [1.25, -3], [1.6, -2.5], [2.3, 0], [2.8, 0]]);
  const hipForward = curve([[0, 0], [0.5, 0], [0.92, 0.006], [1.25, 0.014], [1.6, 0.012], [2.3, 0.001], [2.8, 0]]);
  const headPitch = curve([[0, 0], [0.45, 5], [0.92, -8], [1.25, -16], [1.6, -13], [2.3, -2], [2.8, 0]]);
  const heel = curve([[0, 0], [0.6, 0], [0.95, 10], [1.25, 15], [1.6, 12], [2.1, 0], [2.8, 0]]);
  const handIn = curve([[0, 0], [0.6, 0], [0.92, 1], [1.6, 1], [1.95, 0], [2.8, 0]]);
  const stretch = (t) => {
    const p = clonePose(rest), footQ = qx(heel(t));
    const lift = sub(pivot, qrot(footQ, pivot)); // 발끝을 축으로 돌 때 발목이 옮겨 가는 양
    // 골반을 앞으로 내민 만큼 조금 낮춰 다리가 닿는 거리 안에 둠(발이 뜨지 않게)
    p.pos.Pelvis = add(rig.t.Pelvis, [0, lift[1] - 0.15 * hipForward(t), lift[2] * 0.8 + hipForward(t)]);
    p.rot.Pelvis = qx(hipTilt(t));
    for (const [s] of SIDES) solveLimb(rig, p, leg(s), add(W0[`Foot${s}`].p, lift), [0, 0, 1], footQ);
    p.rot.Torso = qx(lean(t));
    p.rot.Head = qx(headPitch(t));
    const torso = fk(rig, p).Torso, [w, pole] = wrist(t);
    for (const [s, sign] of SIDES) {
      const mirror = (v) => [v[0] * sign, v[1], v[2]];
      const R2 = solveLimb(rig, p, arm(s), add(torso.p, qrot(torso.q, mirror(w))), qrot(torso.q, mirror(pole)));
      p.rot[`Hand${s}`] = qmul(qconj(R2), qmul(qz(sign * 25 * handIn(t)), R2)); // 머리 위에서 손끝을 안쪽으로
    }
    return p;
  };

  // LookUp: 머리를 들고 몸통을 조금 젖힌 채 숨만 쉼. 모두 4초 주기의 사인이라 처음과 끝이 같음
  const W = (2 * Math.PI) / 4;
  const lookUp = (t) => {
    const p = clonePose(rest), breath = Math.sin(W * t);
    p.pos.Pelvis = add(rig.t.Pelvis, [0, -0.0025 + 0.0012 * breath, 0.008]);
    p.rot.Pelvis = qx(-2);
    for (const [s] of SIDES) solveLimb(rig, p, leg(s), W0[`Foot${s}`].p, [0, 0, 1], QI);
    p.rot.Torso = qx(-6 + 0.8 * breath);
    // 골반 -2° + 몸통 -6° + 머리 -27° = 세계 기준 약 35° 올려다봄
    p.rot.Head = qmul(qy(2.5 * Math.sin(W * t + 0.9)), qx(-27 + 1.2 * Math.sin(W * t - 0.7)));
    for (const [s, sign] of SIDES) {
      p.rot[`UpperArm${s}`] = qmul(qz(sign * 2.5), qx(7.5 + 0.9 * Math.sin(W * t + 0.4 + sign * 0.3)));
      p.rot[`Forearm${s}`] = qx(-7 - 1.0 * breath);
    }
    return p;
  };
  const lookFirst = lookUp(0);
  return [bake("Stretch", 2.8, 30, stretch, { first: rest, last: rest }), bake("LookUp", 4, 15, lookUp, { first: lookFirst, last: lookFirst })];
}

// ---------------------------------------------------------------- 캐릭터: Pull, Roll
/** Pull에서 손 가운데(레버를 쥐는 자리)가 두 손목의 가운데에서 떨어진 양(m). 앱이 레버 자리를 맞출 때 씀 */
const PULL_HAND = [0, 0.012, 0.04];
/**
 * Roll에서 골반을 이 높이(m) 아래로 내리지 않습니다. 0이면 몸이 땅에 닿는 대로 구릅니다(등·엉덩이가 닿을 때 골반이 약 0.1m까지 내려감).
 * 0.3처럼 올리면 골반은 그 높이에 머물지만 등으로 구르는 동안 몸이 그만큼 땅에서 뜹니다.
 */
const ROLL_HIPS_FLOOR = 0;
function heroClips(rig, body, clips) {
  const leg = (s) => [`UpperLeg.${s}`, `LowerLeg.${s}`, `Foot.${s}`], arm = (s) => [`UpperArm.${s}`, `LowerArm.${s}`, `Hand.${s}`];
  const rest = restPose(rig, "Hips");

  // Pull: Idle의 첫 자세에서 시작. 두 발은 Idle 자리에 붙여 두고(다리는 두 뼈 풀이) 골반이 뒤·아래로 물러남
  //   0 ~ 0.24초  두 손을 레버로 뻗어 잡음(r)
  //   0 ~ 1.0초   버팀 s = 시각(고르게): 골반이 뒤로 5.5cm·아래로 5cm, 몸이 뒤로 12°, 굽었던 팔이 다 펴짐
  //   1.0 ~ 1.18초 레버를 아래·뒤로 잡아 내림(yank), 1.18 ~ 1.4초 반동(rec)이 가라앉아 버틴 자세로 멈춤
  const idle = samplePose(clips.get("Idle"), 0), I0 = fk(rig, idle);
  const legPole0 = { L: poleOf(I0, leg("L")), R: poleOf(I0, leg("R")) }, armPole0 = { L: poleOf(I0, arm("L")), R: poleOf(I0, arm("R")) };
  const param = (t) => {
    const b = clamp((t - 1.18) / 0.22);
    return { s: clamp(t), r: smooth(0, 0.24, t), yank: smooth(1.0, 1.18, t), rec: Math.sin(Math.PI * b) * (1 - b) };
  };
  const core = (t) => {
    const { s, r, yank, rec } = param(t), p = clonePose(idle);
    p.pos.Hips = add(idle.pos.Hips, [0, -0.05 * s - 0.035 * yank - 0.02 * rec, -0.055 * s - 0.04 * yank - 0.015 * rec]);
    const back = 5 * r * (1 - s) - 12 * s + 6 * yank - 6 * rec; // 몸 기울기(도, 음수 = 뒤로)
    p.rot.Hips = qmul(idle.rot.Hips, qx(0.25 * back));
    p.rot.Spine = qmul(idle.rot.Spine, qx(0.35 * back));
    p.rot.Chest = qmul(idle.rot.Chest, qx(0.4 * back));
    p.rot.Neck = qmul(idle.rot.Neck, qx(-0.3 * back));
    p.rot.Head = qmul(idle.rot.Head, qx(-0.3 * back - 6 * r * (1 - yank) + 10 * yank));
    for (const [sd, sign] of SIDES) {
      p.rot[`Shoulder.${sd}`] = qmul(idle.rot[`Shoulder.${sd}`], qz(sign * 8 * r * (1 - yank)));
      solveLimb(rig, p, leg(sd), I0[`Foot.${sd}`].p, nmix(legPole0[sd], norm([sign * 0.25, 0, 1]), smooth(0, 0.3, t)), I0[`Foot.${sd}`].q);
    }
    return p;
  };
  // 레버 손잡이: 다 버틴 자세(1.0초)의 어깨에서 팔을 98.5% 편 자리(팔 길이 0.27m가 정하는 한계), 어깨 높이(앙각 0°).
  // 앙각은 안테나 차단기 옆의 레버 끝 높이(버티는 동안의 가운데, 앱에서 잼)에 맞춘 값입니다(20°이면 손이 약 10cm 높음). 내린 자리는 배 앞
  const braced = fk(rig, core(1))["UpperArm.L"].p, GRIP_X = 0.035, armReach = (len(rig.t["LowerArm.L"]) + len(rig.t["Hand.L"])) * 0.985;
  const inPlane = Math.sqrt(armReach * armReach - (braced[0] - GRIP_X) ** 2), elevation = 0;
  const G1 = [0, braced[1] + inPlane * Math.sin(elevation) + PULL_HAND[1], braced[2] + inPlane * Math.cos(elevation) + PULL_HAND[2]];
  const G2 = [0, 0.5, 0.06];
  const pull = (t) => {
    const { r, yank, rec } = param(t), p = core(t);
    const grip = add(add(G1, scale(sub(G2, G1), yank)), scale([0, 0.035, -0.012], rec));
    for (const [sd, sign] of SIDES) {
      const held = [sign * GRIP_X, grip[1] - PULL_HAND[1], grip[2] - PULL_HAND[2]];
      const target = add(mix(I0[`Hand.${sd}`].p, held, r), scale([sign * 0.02, 0, 0.05], Math.sin(Math.PI * r)));
      const pole = nmix(nmix(armPole0[sd], norm([sign * 0.55, -0.8, -0.25]), r), norm([sign * 0.75, -0.25, -0.6]), yank);
      solveLimb(rig, p, arm(sd), target, pole);
      p.rot[`Hand.${sd}`] = qslerp(idle.rot[`Hand.${sd}`], QI, r);
    }
    return p;
  };

  // Roll: 쭈그려 닿음 → 골반이 앞으로 한 바퀴 → 일어서며 Run의 첫 자세(왼발 디딤)로 끝남. 골반의 x·z는 쉬는 자리 그대로
  //   0 ~ 0.14초  두 발을 딛고 앞으로 쏟아짐(골반 높이 baseY), 0.14 ~ 0.42초 몸을 만 채 머리·등·엉덩이 순으로 땅에 닿아 구름
  //   (골반 높이 = 가장 낮은 꼭짓점이 땅에 닿는 높이), 0.4 ~ 0.5초 발이 다시 땅을 딛고 일어서며 0.6 ~ 0.8초에 Run 자세로 섞임
  const run = samplePose(clips.get("Run"), 0), hip = rig.t.Hips, ankleY = fk(rig, rest)["Foot.L"].p[1];
  const rollLast = { rot: { ...run.rot }, pos: { Hips: [hip[0], run.pos.Hips[1], hip[2]] } }, R0 = fk(rig, rollLast);
  const runPole = { L: poleOf(R0, leg("L")), R: poleOf(R0, leg("R")) };
  const theta = curve([[0, 25], [0.09, 62], [0.19, 130], [0.31, 212], [0.42, 283], [0.52, 332], [0.62, 353], [0.72, 359.2], [0.8, 360]], true);
  const curl = curve([[0, 0.35], [0.1, 0.85], [0.18, 1], [0.36, 1], [0.46, 0.75], [0.58, 0.35], [0.7, 0.1], [0.8, 0]]);
  const armPitch = curve([[0, -95], [0.1, -120], [0.2, -75], [0.36, -70], [0.5, -40], [0.62, -20], [0.8, -20]]);
  const elbow = curve([[0, -25], [0.1, -15], [0.2, -70], [0.36, -75], [0.5, -60], [0.62, -70], [0.8, -70]]);
  const baseY = curve([[0, 0.33], [0.08, 0.37], [0.19, 0.36], [0.42, 0.14], [0.5, 0.2], [0.6, 0.31], [0.7, 0.43], [0.8, run.pos.Hips[1]]]);
  const plantA = { L: [0.05, ankleY, 0.07], R: [-0.05, ankleY, 0.07] }, plantC = { L: [0.05, ankleY, 0.15], R: [-0.05, ankleY, 0.06] };
  const TUCK = [qx(-125), qx(135), qx(-15)];
  const plantWeights = (t) => [1 - smooth(0.04, 0.14, t), smooth(0.4, 0.5, t)];
  const rollAt = (t, y, lift) => {
    const w = smooth(0.6, 0.8, t), c = curl(t), [wA, wC] = plantWeights(t);
    const p = { rot: {}, pos: { Hips: [hip[0], y, hip[2]] } };
    const set = (name, q) => { p.rot[name] = qslerp(q, run.rot[name], w); };
    p.rot.Hips = qmul(qx(theta(t)), qslerp(QI, run.rot.Hips, w));
    set("Spine", qx(34 * c));
    set("Chest", qx(36 * c));
    set("Neck", qx(28 * c));
    set("Head", qx(24 * c));
    for (const [sd, sign] of SIDES) {
      set(`Shoulder.${sd}`, QI);
      set(`UpperArm.${sd}`, qmul(qz(sign * 8), qx(armPitch(t))));
      set(`LowerArm.${sd}`, qx(elbow(t)));
      set(`Hand.${sd}`, QI);
      set(`Toe.${sd}`, QI);
      const names = leg(sd);
      // 딛는 다리: 발목을 목표에 놓고 발바닥은 땅과 나란히. 끝에서는 목표·무릎 쪽·발 회전이 Run 첫 자세의 것으로 옮겨 감
      const planted = (target, pole, footQ) => { const q = { rot: { Hips: p.rot.Hips }, pos: p.pos }; solveLimb(rig, q, names, add(target, [0, lift[sd], 0]), pole, footQ); return names.map((n) => q.rot[n]); };
      let local = TUCK;
      if (wA > 0) { const A = planted(plantA[sd], [0, 0.2, 1], QI); local = local.map((q, k) => qslerp(q, A[k], wA)); }
      if (wC > 0) { const C = planted(mix(plantC[sd], R0[`Foot.${sd}`].p, w), nmix([0, 0.5, 1], runPole[sd], w), qslerp(QI, R0[`Foot.${sd}`].q, w)); local = local.map((q, k) => qslerp(q, C[k], wC)); }
      names.forEach((n, k) => { p.rot[n] = local[k]; });
    }
    return p;
  };
  // 발과 함께 재는 꼭짓점: 발·발끝·정강이(딛고 있을 때 정강이 아래쪽은 발목을 따라가서 골반을 올려도 그대로임)
  const footIndex = { L: [], R: [], other: [] };
  body.verts.forEach((v, i) => footIndex[/^(Foot|Toe|LowerLeg)\.L$/.test(v.group) ? "L" : /^(Foot|Toe|LowerLeg)\.R$/.test(v.group) ? "R" : "other"].push(i));
  const lows = (p) => { const P = place(body, fk(rig, p)); return Object.fromEntries(Object.entries(footIndex).map(([key, list]) => [key, Math.min(...list.map((i) => P[3 * i + 1]))])); };
  const roll = (t) => {
    const ground = smooth(0.08, 0.16, t) * (1 - smooth(0.42, 0.56, t)), feetDown = Math.max(...plantWeights(t)) > 0.5, lift = { L: 0, R: 0 };
    // touch: 가장 낮은 꼭짓점이 땅에 닿는 골반 높이. 발을 딛고 있을 때는 발을 빼고 재고, 발이 땅을 파면 발목 목표를 올림
    let touch = baseY(t), p = rollAt(t, touch, lift);
    for (let i = 0; i < 6; i++) {
      const m = lows(p), dug = feetDown && (m.L < -1e-5 || m.R < -1e-5), low = feetDown ? m.other : Math.min(m.other, m.L, m.R);
      if (Math.abs(low) < 1e-5 && !dug) break;
      if (feetDown) for (const [sd] of SIDES) if (m[sd] < -1e-5) lift[sd] -= m[sd];
      touch -= low;
      p = rollAt(t, touch, lift);
    }
    // 구르는 동안은 닿는 높이, 딛고 있는 처음·끝은 baseY(닿는 높이보다 낮아지지는 않음)
    const y = Math.max(touch, baseY(t) + (touch - baseY(t)) * ground, ROLL_HIPS_FLOOR);
    p = rollAt(t, y, lift);
    if (feetDown) { const m = lows(p); for (const [sd] of SIDES) if (m[sd] < -1e-5) lift[sd] -= m[sd]; p = rollAt(t, y, lift); }
    return p;
  };
  return [bake("Pull", 1.4, 60, pull, { first: idle }), bake("Roll", 0.8, 60, roll, { last: rollLast })];
}

// ---------------------------------------------------------------- 쓰기
if (!CHECK_ONLY) {
  let crowd = null;
  for (const { file, kind } of TARGETS) {
    const path = join(BUILD, `${file}.glb`), orig = join(BUILD, `${file}.orig.glb`);
    if (!existsSync(orig)) copyFileSync(path, orig);
    const doc = await io.read(orig), rig = readRig(doc);
    // 군중의 두 LOD는 관절 자리가 같아 LOD0에서 만든 자세를 그대로 씁니다
    const clips = kind === "crowd" ? (crowd ??= crowdClips(rig, readBody(doc, rig))) : heroClips(rig, readBody(doc, rig), clipData(doc));
    const bones = rig.order.filter((n) => n !== "Root" && !GEAR.test(n));
    for (const clip of clips) writeClip(doc, rig, bones, HIP[kind], clip);
    await io.write(path, doc);
  }
}

// ---------------------------------------------------------------- 점검(숫자만)
const f = (v, n = 4) => (Number.isFinite(v) ? v.toFixed(n) : String(v));
const fv = (v, n = 3) => `(${v.map((x) => f(x, n)).join(", ")})`;
const failures = [];
const fail = (text) => { failures.push(text); console.log(`  실패: ${text}`); };
/** 두 자세의 차이: 회전은 가장 큰 각(도), 골반 자리는 거리(m) */
function poseDiff(p, q, hip) {
  let angle = 0;
  for (const name of Object.keys(p.rot)) if (q.rot[name]) angle = Math.max(angle, qangle(p.rot[name], q.rot[name]));
  return { angle, move: len(sub(p.pos[hip], q.pos[hip])) };
}
const listClips = (clips) => [...clips].map(([name, c]) => `${name} ${f(c.duration, 3)}s ch${c.channels.length} k${c.keys}`).join(" | ");

async function check() {
  const sources = {};
  for (const { file, kind } of TARGETS) {
    const path = join(BUILD, `${file}.glb`), orig = join(BUILD, `${file}.orig.glb`), hip = HIP[kind];
    const doc = await io.read(path), rig = readRig(doc), body = readBody(doc, rig), clips = clipData(doc), before = clipData(await io.read(orig));
    sources[file] = { rig, body, clips, kind };
    console.log(`== build/${file}.glb  ${statSync(orig).size} → ${statSync(path).size} bytes`);
    console.log(`  클립: ${listClips(clips)}`);
    const same = [...before].filter(([name, c]) => clips.has(name) && clipHash(clips.get(name)) === clipHash(c)).length;
    console.log(`  기존 클립 키 데이터 해시가 .orig와 같음: ${same}/${before.size}`);
    if (same !== before.size) fail(`${file}: 기존 클립이 바뀜`);
    const rest = restPose(rig, hip);
    for (const name of NEW[kind]) {
      const clip = clips.get(name);
      if (!clip) { fail(`${file}: ${name} 없음`); continue; }
      const times = [...clip.channels[0].times], frames = times.map((t) => fk(rig, samplePose(clip, t)));
      const lows = frames.map((W) => lowest(body, W)), min = (key) => Math.min(...lows.map((l) => l[key]));
      console.log(`  ${name}: 최저 높이(m) 발 ${f(min("feet"))} 손 ${f(min("hands"))} 머리 ${f(min("head"))} 전체 ${f(min("all"))}`);
      if (min("all") < GROUND_LIMIT) fail(`${file} ${name}: 땅 아래 ${f(min("all"))}m`);
      const first = keyPose(clip, 0), last = keyPose(clip, -1), at = (t) => fk(rig, samplePose(clip, t));
      const every = (step, value) => { const out = []; for (let t = 0; t <= clip.duration + 1e-6; t += step) out.push(value(Math.min(t, clip.duration))); return out.join(" "); };
      if (name === "Stretch") {
        const end = poseDiff(last, rest, hip), start = poseDiff(first, rest, hip), idle = poseDiff(last, keyPose(clips.get("Idle"), 0), hip);
        console.log(`    끝 자세와 쉬는 자세의 차이: ${f(end.angle, 6)}°, ${f(end.move, 6)}m (처음: ${f(start.angle, 6)}°, ${f(start.move, 6)}m, Idle 첫 키와는 ${f(idle.angle, 2)}°, ${f(idle.move)}m)`);
        if (end.angle > 1e-6 || end.move > 1e-7 || start.angle > 1e-6 || start.move > 1e-7) fail("Stretch가 쉬는 자세로 시작·끝나지 않음");
        const peak = times.reduce((best, t, k) => (frames[k].HandL.p[1] > frames[best].HandL.p[1] ? k : best), 0), P = frames[peak];
        console.log(`    손목 최고 ${f(P.HandL.p[1], 3)}m(t=${f(times[peak], 2)}s), 그때 두 손목 사이 ${f(len(sub(P.HandL.p, P.HandR.p)), 3)}m, 손목 z ${f(P.HandL.p[2], 3)}`);
        console.log(`    0.4초마다 손목 높이: ${every(0.4, (t) => f(at(t).HandL.p[1], 2))} / 골반 높이: ${every(0.4, (t) => f(at(t).Pelvis.p[1], 3))}`);
      }
      if (name === "LookUp") {
        const loop = poseDiff(first, last, hip);
        console.log(`    처음·끝 차이: ${f(loop.angle, 6)}°, ${f(loop.move, 6)}m`);
        if (loop.angle > 1e-6 || loop.move > 1e-7) fail("LookUp의 처음과 끝이 다름");
        const up = frames.map((W) => Math.asin(clamp(qrot(W.Head.q, [0, 0, 1])[1], -1, 1)) / RAD);
        console.log(`    머리가 올려다보는 각(세계): ${f(Math.min(...up), 1)}° ~ ${f(Math.max(...up), 1)}°, 발목 움직임 최대 ${f(Math.max(...frames.map((W) => len(sub(W.FootL.p, frames[0].FootL.p)))) * 1000, 2)}mm`);
      }
      if (name === "Pull") {
        const slide = Math.max(...frames.flatMap((W) => ["Foot.L", "Foot.R", "Toe.L", "Toe.R"].map((n) => len(sub(W[n].p, frames[0][n].p)))));
        const turn = Math.max(...frames.flatMap((W) => ["Foot.L", "Foot.R"].map((n) => qangle(W[n].q, frames[0][n].q))));
        console.log(`    발목·발끝 관절의 움직임 최대 ${f(slide * 1000, 3)}mm, 발 회전 최대 ${f(turn, 3)}°`);
        if (slide > 0.002) fail("Pull에서 발이 움직임");
        const start = poseDiff(first, keyPose(clips.get("Idle"), 0), hip);
        console.log(`    첫 키와 Idle 첫 키의 차이: ${f(start.angle, 6)}°, ${f(start.move, 6)}m`);
        const armLength = len(rig.t["LowerArm.L"]) + len(rig.t["Hand.L"]);
        for (const t of [0, 0.24, 0.5, 1.0, 1.18, 1.4]) {
          const W = at(t), mid = scale(add(W["Hand.L"].p, W["Hand.R"].p), 0.5);
          console.log(`    t=${f(t, 2)}s 손 가운데 ${fv(add(mid, PULL_HAND))} 두 손목 사이 ${f(len(sub(W["Hand.L"].p, W["Hand.R"].p)), 3)} 팔 폄 ${f(len(sub(W["Hand.L"].p, W["UpperArm.L"].p)) / armLength, 3)} 골반 ${fv(W.Hips.p)} 가슴 기울기 ${f(Math.asin(clamp(qrot(W.Chest.q, [0, 1, 0])[2], -1, 1)) / RAD, 1)}°`);
        }
      }
      if (name === "Roll") {
        const hips = frames.map((W) => W.Hips.p), x = hips.map((p) => p[0]), z = hips.map((p) => p[2]), y = hips.map((p) => p[1]);
        const drift = Math.max(Math.max(...x) - Math.min(...x), Math.max(...z) - Math.min(...z));
        console.log(`    골반 수평 이동 ${f(drift, 7)}m, 골반 높이 ${f(Math.min(...y), 3)} ~ ${f(Math.max(...y), 3)}m (처음 ${f(y[0], 3)}, 끝 ${f(y[y.length - 1], 3)})`);
        if (drift > 1e-6) fail("Roll에서 골반이 수평으로 움직임");
        let total = 0;
        for (let k = 1; k < frames.length; k++) total += qangle(frames[k].Hips.q, frames[k - 1].Hips.q);
        const pitch0 = Math.asin(clamp(qrot(frames[0].Hips.q, [0, 1, 0])[2], -1, 1)) / RAD;
        console.log(`    골반이 돈 각의 합 ${f(total, 1)}°(처음 앞으로 숙인 각 ${f(pitch0, 1)}° 포함하면 ${f(total + pitch0, 1)}°)`);
        const run = keyPose(clips.get("Run"), 0), end = poseDiff(last, run, hip);
        console.log(`    끝 자세와 Run 첫 키의 차이: ${f(end.angle, 6)}°, 골반 ${f(end.move, 5)}m`);
        console.log(`    0.05초마다 골반 높이: ${every(0.05, (t) => f(at(t).Hips.p[1], 2))}`);
        console.log(`    0.05초마다 전체 최저 높이: ${every(0.05, (t) => f(lowest(body, at(t)).all, 2))}`);
      }
    }
  }
  // 앱용 모델(build-web.mjs 뒤). 전 크기와 기존 클립은 git HEAD의 파일과 견줌
  for (const [name, file] of [["human_crowd", "human_crowd"], ["hero_skinned", "hero_skinned"]]) {
    const path = join(PUBLIC, `${name}.glb`), clips = clipData(await io.read(path)), kind = sources[file].kind;
    let old = null;
    try { old = execFileSync("git", ["show", `HEAD:public/models/${name}.glb`], { cwd: join(HERE, ".."), maxBuffer: 1 << 28 }); } catch { /* git이 없거나 새 파일 */ }
    console.log(`== public/models/${name}.glb  ${old ? old.length : "?"}(HEAD) → ${statSync(path).size} bytes`);
    console.log(`  클립: ${listClips(clips)}`);
    const missing = NEW[kind].filter((n) => !clips.has(n));
    if (missing.length) { console.log(`  새 클립 없음(${missing.join(", ")}): build-web.mjs --only=human_crowd,hero_skinned 를 아직 돌리지 않았습니다`); continue; }
    if (old) {
      const before = clipData(await io.readBinary(new Uint8Array(old))), kept = [...before].filter(([n]) => !NEW[kind].includes(n));
      const same = kept.filter(([n, c]) => clips.has(n) && clipHash(clips.get(n)) === clipHash(c)).length;
      console.log(`  기존 클립 키 데이터 해시가 HEAD의 파일과 같음: ${same}/${kept.length}`);
      if (same !== kept.length) fail(`public ${name}: 기존 클립이 바뀜`);
    }
    for (const n of NEW[kind]) {
      const source = sources[file].clips.get(n), built = clips.get(n);
      let worst = 0;
      for (const c of source.channels) {
        const d = built.channels.find((b) => b.node === c.node && b.path === c.path);
        if (!d || d.values.length !== c.values.length) { worst = Infinity; break; }
        for (let i = 0; i < c.values.length; i++) worst = Math.max(worst, Math.abs(c.values[i] - d.values[i]));
      }
      console.log(`  ${n}: 원본과의 키 값 차이 최대 ${f(worst, 6)}`);
      if (worst > 1e-3) fail(`public ${name} ${n}: 원본과 다름`);
    }
  }
  console.log(failures.length ? `실패 ${failures.length}건` : "점검 통과");
  if (failures.length) process.exitCode = 1;
  return sources;
}
const sources = await check();

// ---------------------------------------------------------------- 확인용 그림
/** 클립마다 몇 장을 옆(정면이 오른쪽)과 앞 비스듬히에서 본 그림. 텍스처 없이 부위 색과 면 밝기만 */
async function sheet(directory, { rig, body }, name, clip, count) {
  const CELL = 230, ROW = 280, PX = 210, views = [{ c: [-1, 0, 0], r: [0, 0, 1] }, { c: norm([0.57, 0, 0.82]), r: [0.82, 0, -0.57] }];
  const light = norm([0.3, 0.8, 0.5]);
  const tint = (group) => {
    const base = /^(Foot|Toe)/.test(group) ? [60, 60, 66] : /^(Hand|Head|Neck)/.test(group) ? [232, 196, 160] : GEAR.test(group) ? [70, 50, 40]
      : /^(Pelvis|Hips|Thigh|UpperLeg)/.test(group) ? [74, 90, 130] : /^(Shin|LowerLeg)/.test(group) ? [100, 120, 165] : /^(Forearm|LowerArm)/.test(group) ? [225, 140, 110] : [200, 90, 65];
    return /L$/.test(group) ? base.map((v) => Math.min(255, v + 28)) : base;
  };
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${CELL * count}" height="${ROW * views.length + 24}"><rect width="100%" height="100%" fill="#f4f4f1"/>`];
  for (let k = 0; k < count; k++) {
    const t = (clip.duration * k) / (count - 1), P = place(body, fk(rig, samplePose(clip, t)));
    const point = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    views.forEach((view, row) => {
      const ox = CELL * (k + 0.5), oy = ROW * (row + 1) - 24, faces = [];
      for (let i = 0; i < body.tris.length; i += 3) {
        const group = body.verts[body.tris[i]].group;
        if (GEAR.test(group) && group !== "Hair_Crop") continue;
        const a = point(body.tris[i]), b = point(body.tris[i + 1]), c = point(body.tris[i + 2]), n = cross(sub(b, a), sub(c, a));
        if (dot(n, view.c) <= 0 || len(n) < 1e-12) continue;
        const shade = 0.55 + 0.45 * Math.max(0, dot(norm(n), light)), color = tint(group).map((v) => Math.round(v * shade)).join(",");
        const xy = [a, b, c].map((p) => `${(ox + dot(p, view.r) * PX).toFixed(1)},${(oy - p[1] * PX).toFixed(1)}`).join(" ");
        faces.push([dot(add(a, add(b, c)), view.c), `<polygon points="${xy}" fill="rgb(${color})" stroke="rgb(${color})" stroke-width="0.4"/>`]);
      }
      faces.sort((p, q) => p[0] - q[0]);
      parts.push(`<line x1="${ox - CELL / 2}" x2="${ox + CELL / 2}" y1="${oy}" y2="${oy}" stroke="#888"/>`, ...faces.map((face) => face[1]));
    });
    parts.push(`<text x="${CELL * (k + 0.5)}" y="${ROW * views.length + 16}" font-size="14" font-family="sans-serif" text-anchor="middle">${name} t=${t.toFixed(2)}s</text>`);
  }
  parts.push("</svg>");
  const svg = parts.join("\n");
  try {
    const sharp = (await import("sharp")).default;
    await sharp(Buffer.from(svg), { unlimited: true }).png().toFile(join(directory, `${name}.png`));
    return `${name}.png`;
  } catch (error) {
    writeFileSync(join(directory, `${name}.svg`), svg);
    return `${name}.svg(PNG 변환 실패: ${error.message})`;
  }
}
if (SHEET) {
  mkdirSync(SHEET, { recursive: true });
  const made = [];
  for (const [file, name, count] of [["human_crowd", "Stretch", 8], ["human_crowd", "LookUp", 5], ["hero_skinned", "Pull", 8], ["hero_skinned", "Roll", 9]]) {
    const clip = sources[file].clips.get(name);
    if (clip) made.push(await sheet(SHEET, sources[file], name, clip, count));
  }
  console.log(`확인용 그림: ${SHEET} ← ${made.join(", ")}`);
}
