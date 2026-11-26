# bot_human.py -- "Drop" (추 II), the humanoid agent bot of the noise scene.  Supersedes bot.py ("Plumb").
#
#   blender -b --factory-startup -P bot_human.py -- --out <dir> [--stage geo] [--tex 512] [--ao-samples 160]
#
# Chosen from three block-outs (bot_human_concepts.py; rationale in NOTES.md).  An original design: every part is
# a drop -- a blank inverted-drop head balanced on its tip in a tilted collar of light, a plumb-bob torso with a
# pin waist, limb segments that are a ball at the joint and taper into the next ball, one-piece tusk arms
# without hands.  No face, no visor, no screen.  0.62 m tall (the app's player is 1.0 m).
#
# Revision 2 (after review): the pelvis was a dark saddle between the hip balls and read as briefs.  It is now a
# shell-coloured hip bar -- a short round bar on the hip axis, flat underneath -- with the waist ball on it; the
# arm tips end in a round cap instead of a point.  Pivots, clips, materials and file names are unchanged.
#
# Writes bot_human_{black,light}.glb (LOD0), bot_human_{black,light}_lod1.glb, bot_human.json and
# textures/bot_human_normal.png, bot_human_orm.png (both shared by the colourways), bot_human_{black,light}_baseColor.png.
#
# Every glb is a hierarchy of ten rigid nodes whose origins are the joint pivots (no skinning):
#   Root > Pelvis > Torso > Head, ArmL, ArmR        Pelvis > LegL > ShinL        Pelvis > LegR > ShinR
# with two materials -- "Body" (textured) and "Glow" (untextured emissive: collar, waist band, cuffs, ankle
# bands; tint it with material.emissive) -- and two looping node animations, "Run" (0.6 s) and "Tumble" (1.0 s).
# The right limbs are mirrored copies of the left ones and share their UVs, so they cost no texture space.
# LOD1 keeps a subset of the LOD0 vertices and therefore the same UV atlas and textures; the clips are identical.
#
# Blender space while building: X right (= the bot's LEFT, as in glTF), Z up, the front faces -Y.
# Exported glTF: +Y up, front +Z, origin on the floor between the feet.

import argparse
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

import assetlib as A
from assetlib import Floaters, fbm, lin2srgb, log, new_bm, set_cls, smoothstep, srgb2lin, tag_face, write_png

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
ap.add_argument("--stage", default="full", choices=["geo", "full"])
ap.add_argument("--tex", type=int, default=512)
ap.add_argument("--ao-samples", type=int, default=160)
args = ap.parse_args(argv)
OUT = os.path.abspath(args.out)
TEXDIR = os.path.join(OUT, "textures")
os.makedirs(TEXDIR, exist_ok=True)

NAME = "bot_human"
BUDGET = {0: 1200, 1: 400}
# hub, hubcap: shell-coloured, groups of their own only for the UV weight.  "joint" (the dark pelvis of revision 1) has no faces any more.
GROUPS = ["shell", "tip", "joint", "glow", "socket", "hub", "hubcap"]
CLASSES = ["dark", "accent"]
LP_CLASS_A = {"tip": 0, "joint": 1, "glow": 2}           # exact low-poly class maps (group -> channel)
LP_CLASS_B = {"socket": 0}
CAGE_B, CAGE_F = 0.0075, 0.0085
HP_SUB, HP_N, CHAMFER = 12, 48, 0.0007                   # high poly: rings per station span, points per ring, corner chamfer
LOD1_INFLATE = {4: 1.10, 6: 1.04}                        # LOD1 rings grow a little so the coarser section keeps its visual width

P_PELVIS, P_TORSO, P_HEAD, P_ARM, P_THIGH, P_SHIN, P_FOOT, P_HUB = range(8)
PART_NAMES = ["pelvis", "torso", "head", "arm", "thigh", "shin", "foot", "hub"]
# Each shell is baked on its own, far from the others (no rays between parts that move against each other).
OFF = {p: Vector(((p - 3) * 0.36, 0.0, 0.0)) for p in range(8)}

# ---- joints (Blender space, metres).  The right side mirrors the left one in X.
PIV = {
    "Root": Vector((0, 0, 0)),
    "Pelvis": Vector((0, 0, 0.296)),
    "Torso": Vector((0, 0, 0.330)),          # waist
    "Head": Vector((0, -0.011, 0.4925)),     # the tip of the drop, inside the collar
    "ArmL": Vector((0.092, -0.008, 0.447)),
    "LegL": Vector((0.044, 0, 0.296)),
    "ShinL": Vector((0.044, -0.005, 0.162)),
}
MIRROR = {"ArmR": "ArmL", "LegR": "LegL", "ShinR": "ShinL"}
for _r, _l in MIRROR.items():
    PIV[_r] = Vector((-PIV[_l].x, PIV[_l].y, PIV[_l].z))
PARENT = {"Pelvis": "Root", "Torso": "Pelvis", "Head": "Torso", "ArmL": "Torso", "ArmR": "Torso",
          "LegL": "Pelvis", "ShinL": "LegL", "LegR": "Pelvis", "ShinR": "LegR"}
NODES = ["Root", "Pelvis", "Torso", "Head", "ArmL", "ArmR", "LegL", "ShinL", "LegR", "ShinR"]
NODE_PARTS = {"Pelvis": (P_PELVIS, P_HUB), "Torso": (P_TORSO,), "Head": (P_HEAD,), "ArmL": (P_ARM,), "LegL": (P_THIGH,),
              "ShinL": (P_SHIN, P_FOOT)}
ANKLE = Vector((0.044, 0.007, 0.030))
COLLAR_TILT = 9.0                            # degrees, front edge low: the echo of the first bot's tilted ring


# ----------------------------------------------------------------------------------------------------------
# Parametric shells: a closed surface lofted through ring stations (centre, two radii, superellipse exponent).
# The high poly samples the spline densely, the low poly takes the stations themselves, so every low-poly
# vertex sits on (or, with the straddle factor, just outside) the high poly and LOD1 is a vertex subset.
# ----------------------------------------------------------------------------------------------------------
def ring(c, ru, rv=None, p=2.0, tilt=0.0, lod=0, grp="shell", corner=False, hard=0):
    """lod: 0 = in LOD0 and LOD1, 1 = LOD0 only, 2 = high poly only.  grp: group of the band towards the next station."""
    return dict(c=tuple(c), ru=ru, rv=ru if rv is None else rv, p=p, tilt=math.radians(tilt), lod=lod, grp=grp,
                corner=corner, hard=hard, pole=False)


def pole(c, grp="shell", hard=0):
    return dict(c=tuple(c), ru=0.0, rv=0.0, p=2.0, tilt=0.0, lod=0, grp=grp, corner=False, hard=hard, pole=True)


def sup(a, p):
    c, s = math.cos(a), math.sin(a)
    return math.copysign(abs(c) ** (2.0 / p), c), math.copysign(abs(s) ** (2.0 / p), s)


def cut_circle(cut_deg, fillet):
    """Section of a round bar with a flat cut: the unit circle, cut by a chord `cut_deg` away from column 0, the two
    corners rounded with `fillet` (unit radius).  Of eight columns, 3 and 5 sit in the middle of the corners and 4
    in the middle of the flat; the high poly gets three points on each corner."""
    h = -math.cos(math.radians(cut_deg))                   # the chord is this far beyond the centre
    vc = math.sqrt((1 - fillet) ** 2 - (h - fillet) ** 2)  # fillet centre (-h + fillet, vc)
    p1 = math.atan2(vc, fillet - h)                        # where the fillet leaves the circle
    k0, k1 = math.radians(127.5), math.radians(142.5)

    def f(a):
        a %= 2 * math.pi
        m = a if a <= math.pi else 2 * math.pi - a
        if m <= math.pi / 2:
            q = (math.cos(m), math.sin(m))
        elif m <= k0:
            w = math.pi / 2 + (m - math.pi / 2) / (k0 - math.pi / 2) * (p1 - math.pi / 2)
            q = (math.cos(w), math.sin(w))
        elif m <= k1:
            w = p1 + (m - k0) / (k1 - k0) * (math.pi - p1)
            q = (fillet - h + fillet * math.cos(w), vc + fillet * math.sin(w))
        else:
            q = (-h, vc * (math.pi - m) / (math.pi - k1))
        return (q[0], q[1] if a <= math.pi else -q[1])
    return f


class Shell:
    def __init__(self, part, n, st, axis=None, recess=(), prof=None, lod1_phase=0, lod1_scale=None):
        self.part, self.n, self.st = part, n, st
        self.lod1_scale = lod1_scale                       # LOD1 ring scale about the ring centre (default: LOD1_INFLATE)
        self.prof = prof                                   # angle -> unit section point, instead of the superellipse
        self.lod1_phase = lod1_phase                       # LOD1 keeps the columns phase, phase + 2, ...; the UV sectors start there
        self.axis = None if axis is None else np.array(Vector(axis).normalized())
        self.m = len(st) - 1
        for i in (0, self.m):                              # a pole takes exponent and tilt from its neighbour
            if st[i]["pole"]:
                nb = st[1 if i == 0 else self.m - 1]
                st[i]["p"], st[i]["tilt"] = nb["p"], nb["tilt"]
        self.V = np.array([[*s["c"], s["ru"], s["rv"], s["p"], s["tilt"]] for s in st], float)
        self.recess = []                                   # (t0, t1, depth, dt0, dt1): radial recess with ramps outside
        self._spd = {}
        for t0, t1, depth, bevel in recess:
            self.recess.append((t0, t1, depth, bevel / self.speed(t0), bevel / self.speed(t1)))

    def _phantom(self, i, d):
        """The station beyond i in direction d as the spline segment on the other side of i sees it."""
        s, other = self.st[i], self.V[i - d]
        if s["pole"]:
            q = other.copy()
            q[3:5] *= -1.0                                 # mirrored through the pole: the tip closes round
            return q
        j = i + d
        if s["corner"] or j < 0 or j > self.m:
            return 2 * self.V[i] - other
        return self.V[j]

    def vec(self, t):
        i = min(max(int(math.floor(t)), 0), self.m - 1)
        f = t - i
        p1, p2 = self.V[i], self.V[i + 1]
        p0, p3 = self._phantom(i, -1), self._phantom(i + 1, 1)
        return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3)

    def frame(self, t, tilt):
        if self.axis is not None:
            tg = self.axis
        else:
            d = self.vec(min(self.m, t + 0.02))[:3] - self.vec(max(0.0, t - 0.02))[:3]
            tg = d / np.linalg.norm(d)
        ref = np.array((1.0, 0.0, 0.0)) if abs(tg[0]) < 0.99 else np.array((0.0, 0.0, 1.0))   # a shell along X starts its columns on top
        u = ref - tg * ref.dot(tg)
        u /= np.linalg.norm(u)
        v = np.cross(tg, u)
        if tilt:
            v = v * math.cos(tilt) + tg * math.sin(tilt)
        return u, v

    def pt(self, t, a, scale=1.0, off=0.0, x=None, fr=None):
        x = self.vec(t) if x is None else x
        u, v = fr or self.frame(t, x[6])
        ce, se = self.prof(a) if self.prof else sup(a, x[5])
        return x[:3] + u * ((x[3] * scale + off) * ce) + v * ((x[4] * scale + off) * se)

    def ring_pts(self, t, n, scale=1.0, off=0.0):
        x = self.vec(t)
        fr = self.frame(t, x[6])
        return [self.pt(t, 2 * math.pi * j / n, scale, off, x, fr) for j in range(n)]

    def speed(self, t):
        """Metres of surface travelled per unit of t (mean over four columns)."""
        k = round(t, 5)
        if k not in self._spd:
            e = 1e-3
            a, b = max(0.0, t - e), min(self.m, t + e)
            self._spd[k] = max(1e-6, sum(np.linalg.norm(self.pt(b, q) - self.pt(a, q)) for q in (0.3, 1.9, 3.4, 5.0)) / 4 / (b - a))
        return self._spd[k]

    def off(self, t):
        o = 0.0
        for t0, t1, depth, d0, d1 in self.recess:
            o -= depth * min(1.0, max(0.0, min((t - (t0 - d0)) / d0, ((t1 + d1) - t) / d1)))
        return o

    def hp_ts(self):
        ts = {round(i + k / HP_SUB, 6) for i in range(self.m) for k in range(HP_SUB + 1)}
        for t0, t1, _, d0, d1 in self.recess:
            ts |= {t0 - d0, t0, t1, t1 + d1}
        for i, s in enumerate(self.st):
            if s["corner"]:                                # a small chamfer instead of the exact crease
                dm, dp = CHAMFER / self.speed(i - 1e-3), CHAMFER / self.speed(i + 1e-3)
                ts = {t for t in ts if not (i - dm < t < i + dp)} | {i - dm, i + dp}
        out = []
        for t in sorted(t for t in ts if 0.0 <= t <= self.m):
            if not out or t - out[-1] > 1e-5:
                out.append(t)
        return out

    def surf(self, t, a_deg):
        """Point, outward normal, tangent around, tangent along (all as mathutils Vectors)."""
        a = math.radians(a_deg)
        p = self.pt(t, a)
        da = self.pt(t, a + 0.02) - self.pt(t, a - 0.02)
        dt = self.pt(min(self.m, t + 0.02), a) - self.pt(max(0.0, t - 0.02), a)
        n = np.cross(da, dt)
        return Vector(p), Vector(n).normalized(), Vector(da).normalized(), Vector(dt).normalized()

    def t_at(self, comp, value, lo, hi):
        """Bisection for the t in [lo, hi] where centre component `comp` equals value."""
        flo = self.vec(lo)[comp] - value
        for _ in range(50):
            mid = 0.5 * (lo + hi)
            if (self.vec(mid)[comp] - value) * flo > 0:
                lo = mid
            else:
                hi = mid
        return 0.5 * (lo + hi)


def lerp(a, b, t):
    return a + (b - a) * t


R_SHOULDER, R_HIP, R_KNEE = 0.0290, 0.0390, 0.0265      # joint balls
R_HUB, HUB_HALF, HUB_CUT = 0.0315, 0.0420, 110.0         # hip bar: radius, half length, where the flat underside starts (degrees from the top)


def make_shells():
    S = {}
    # ---- pelvis: a machine part, not a body part.  A short round bar on the hip axis, slimmer than the hip balls
    # that turn on its buried ends and cut flat underneath, so that between the legs there is a level edge with an
    # open arch below it -- no pouch, no cleft, nothing hanging.  The waist ball stands on it.  Both are shell-coloured
    # (a dark piece between pale thighs reads as clothing whatever its outline).  The ends stay inside the LOD0 hip
    # balls in every pose: the low-poly bar reaches 32.8 mm from a hip centre, the low-poly ball never dips below 34.3.
    hz = PIV["LegL"].z
    S[P_HUB] = Shell(P_HUB, 8, [
        pole((-HUB_HALF - 0.001, 0, hz), "hubcap", hard=1),
        ring((-HUB_HALF, 0, hz), R_HUB, corner=True, grp="hub", hard=1),
        ring((HUB_HALF, 0, hz), R_HUB, corner=True, grp="hubcap", hard=1),
        pole((HUB_HALF + 0.001, 0, hz), "hubcap", hard=1),
    ], axis=(1, 0, 0), prof=cut_circle(HUB_CUT, 0.0020 / R_HUB), lod1_phase=1,
       lod1_scale=0.80)                                    # the LOD1 thighs are four-sided spindles: a full-size bar would stand out of them as a box
    S[P_PELVIS] = Shell(P_PELVIS, 8, [
        pole((0, 0, 0.3040), "hub"),
        ring((0, 0, 0.3190), 0.0200, lod=1, grp="hub"),
        ring((0, 0, 0.3340), 0.0220, grp="hub"),
        pole((0, 0, 0.3475), "hub"),
    ], axis=(0, 0, 1))

    # ---- torso: a plumb bob that leans into its run.  Pin waist with a band of light, round shoulders, tilted collar
    y = PIV["Head"].y
    tl = COLLAR_TILT
    torso = [
        pole((0, 0, 0.337)),
        ring((0, 0, 0.346), 0.0250, 0.0230, grp="glow"),                       # 1 waist band
        ring((0, 0, 0.358), 0.0325, 0.0295, p=2.1),                            # 2
        ring((0, -0.003, 0.394), 0.0590, 0.0500, p=2.2, lod=1),
        ring((0, -0.007, 0.432), 0.0800, 0.0640, p=2.3, lod=1),
        ring((0, -0.009, 0.456), 0.0850, 0.0670, p=2.3),                       # 5 shoulders
        ring((0, -0.010, 0.474), 0.0760, 0.0600, p=2.3, lod=1),
        ring((0, y, 0.4845), 0.0560, 0.0470, p=2.1, lod=2),
        ring((0, y, 0.4880), 0.0425, 0.0410, tilt=tl, corner=True, grp="glow", hard=1),     # 8 collar wall
        ring((0, y, 0.4965), 0.0385, 0.0370, tilt=tl, corner=True, grp="glow", hard=1),     # 9 collar rim
        ring((0, y, 0.4965), 0.0300, 0.0290, tilt=tl, corner=True, grp="socket", hard=1),   # 10 socket
        ring((0, y, 0.4930), 0.0200, 0.0190, tilt=tl, lod=2, grp="socket", hard=1),
        pole((0, y, 0.4922), "socket", hard=1),
    ]
    band = (1, 2, 0.0008, 0.0010)
    tz = Shell(P_TORSO, 12, torso, axis=(0, 0, 1)).t_at(2, 0.4670, 5, 6)       # cap seam of the plumb bob
    S[P_TORSO] = Shell(P_TORSO, 12, torso, axis=(0, 0, 1), recess=[band, (tz - 0.012, tz + 0.012, 0.0006, 0.0005)])

    # ---- head: a blank inverted drop, hanging a little forward
    S[P_HEAD] = Shell(P_HEAD, 12, [
        pole((0, -0.0110, 0.4928)),
        ring((0, -0.0120, 0.5010), 0.0125, 0.0135, lod=2),
        ring((0, -0.0145, 0.5220), 0.0320, 0.0350),
        ring((0, -0.0170, 0.5470), 0.0480, 0.0540, lod=1),
        ring((0, -0.0180, 0.5730), 0.0550, 0.0625),
        ring((0, -0.0170, 0.5960), 0.0500, 0.0575, lod=1),
        ring((0, -0.0150, 0.6130), 0.0335, 0.0395),
        pole((0, -0.0138, 0.6225)),
    ], axis=(0, 0, 1), recess=[(1.30, 1.36, 0.0006, 0.0005)])

    # ---- arm: one long curved tusk, ball at the shoulder, cuff of light, blunt tip (no elbow joint, no hand)
    P = PIV["ArmL"]
    C, T = P + Vector((0.030, 0.040, -0.140)), P + Vector((0.020, -0.085, -0.235))
    bez = lambda t: P * (1 - t) ** 2 + C * (2 * t * (1 - t)) + T * (t * t)
    a0 = (bez(0.08) - P).normalized()
    a1 = (bez(1.0) - bez(0.96)).normalized()
    fl = 0.94
    r = R_SHOULDER
    S[P_ARM] = Shell(P_ARM, 8, [
        pole(P - a0 * (r * 0.985)),
        ring(P - a0 * (r * 0.60), r * 0.78, r * 0.78 * fl, lod=1),
        ring(P, r, r * fl),
        ring(bez(0.27), 0.0225, 0.0225 * fl, lod=1),
        ring(bez(0.52), 0.0185, 0.0185 * fl),
        ring(bez(0.715), 0.0150, 0.0150 * fl, grp="glow"),                     # 5 cuff
        ring(bez(0.775), 0.0140, 0.0140 * fl, grp="tip"),                      # 6
        ring(bez(0.955), 0.0110, 0.0110 * fl, grp="tip"),                      # 7 the taper ends in a round cap, not in a point
        ring(bez(0.990), 0.0085, 0.0085 * fl, lod=1, grp="tip"),
        pole(bez(1.0) + a1 * 0.003, "tip"),
    ], recess=[(5, 6, 0.0008, 0.0010), (2.22, 2.30, 0.0006, 0.0005)])

    # ---- thigh and shin: drops, the ball is the joint
    hip, kn = PIV["LegL"], PIV["ShinL"]
    a = (kn - hip).normalized()
    r = R_HIP
    S[P_THIGH] = Shell(P_THIGH, 8, [
        pole(hip - a * (r * 0.985)),
        ring(hip - a * (r * 0.60), r * 0.80, lod=1),
        ring(hip, r),
        ring(lerp(hip, kn, 0.40), 0.0310, lod=1),
        ring(lerp(hip, kn, 0.78), 0.0215, lod=2),
        ring(kn, 0.0165),
        pole(kn + a * 0.006),
    ], axis=a, recess=[(2.30, 2.38, 0.0006, 0.0005)])
    a = (ANKLE - kn).normalized()
    r = R_KNEE
    S[P_SHIN] = Shell(P_SHIN, 8, [
        pole(kn - a * (r * 0.985)),
        ring(kn - a * (r * 0.60), r * 0.80, lod=1),
        ring(kn, r),
        ring(lerp(kn, ANKLE, 0.38), 0.0210, lod=1),
        ring(lerp(kn, ANKLE, 0.735), 0.0158, grp="glow"),                      # 4 ankle band
        ring(lerp(kn, ANKLE, 0.815), 0.0147, grp="tip"),                       # 5
        ring(ANKLE, 0.0122, grp="tip"),
        pole(ANKLE + a * 0.006, "tip"),
    ], axis=a, recess=[(4, 5, 0.0008, 0.0010), (2.24, 2.33, 0.0006, 0.0005)])

    # ---- foot: a small drop lying forward, flat-ish sole (rigid with the shin)
    x, k8 = ANKLE.x, 1.0 / math.sqrt(math.cos(math.pi / 8))
    sole = lambda rv: rv * k8 + 0.0002                     # centre height that puts the low-poly sole on the floor
    S[P_FOOT] = Shell(P_FOOT, 8, [
        pole((x, 0.0285, 0.0130), "tip"),
        ring((x, 0.0160, sole(0.0145)), 0.0160, 0.0145, p=3.0, lod=1, grp="tip"),
        ring((x, -0.0100, sole(0.0160)), 0.0190, 0.0160, p=3.0, grp="tip"),
        ring((x, -0.0440, sole(0.0095)), 0.0145, 0.0095, p=3.0, grp="tip"),
        pole((x, -0.0720, 0.0048), "tip"),
    ], axis=(0, -1, 0))
    return S


def add_shell(bm, L, sh, mode, offset, inflate=None):
    """mode 0 / 1: low poly of that LOD (tagged faces), 'hp': dense high poly.  Returns nothing."""
    off = np.array(offset)
    hp = mode == "hp"
    if hp:
        keys = sh.hp_ts()
        n, cols = HP_N, list(range(HP_N))
    else:
        keys = [i for i, s in enumerate(sh.st) if s["pole"] or s["lod"] <= 1 - mode]
        n, cols = sh.n, list(range(sh.n)) if mode == 0 else list(range(sh.lod1_phase, sh.n, 2))
        ks = 1.0 / math.sqrt(math.cos(math.pi / sh.n))     # the low poly straddles the round high poly
    rings = []
    for t in keys:
        end = (t == 0 and sh.st[0]["pole"]) or (t == sh.m and sh.st[sh.m]["pole"])
        if end:
            rings.append([bm.verts.new(sh.vec(t)[:3] + off)])
        elif hp:
            rings.append([bm.verts.new(p + off) for p in sh.ring_pts(t, n, 1.0, sh.off(t))])
        else:
            pts = sh.ring_pts(t, n, ks)
            vs = [bm.verts.new(pts[j] + off) for j in cols]
            rings.append(vs)
            if inflate is not None and sh.part != P_FOOT:      # the sole must stay on the floor
                c = Vector(sh.vec(t)[:3] + off)
                inflate.extend((v, c, sh.lod1_scale or LOD1_INFLATE[len(cols)]) for v in vs)
    m = len(cols)
    for q in range(len(keys) - 1):
        a, b = keys[q], keys[q + 1]
        ra, rb = rings[q], rings[q + 1]
        if not hp:
            grp, hard = sh.st[a]["grp"], sh.st[a]["hard"]
            assert all(sh.st[k]["grp"] == grp for k in range(a, b)), "LOD band crosses a group boundary"
        for e in range(m):
            e2 = (e + 1) % m
            if len(ra) == 1:
                f = bm.faces.new((ra[0], rb[e2], rb[e]))
            elif len(rb) == 1:
                f = bm.faces.new((ra[e], ra[e2], rb[0]))
            else:
                f = bm.faces.new((ra[e], ra[e2], rb[e2], rb[e]))
            if hp:
                f.smooth = True
                set_cls(L, f, None)
            else:
                tag_face(L, f, grp, 0 if (cols[e] - sh.lod1_phase) % sh.n < sh.n // 2 else 1, a, cols[e], sh.part, hard)


def build_lp(S, lod):
    bm, L = new_bm(False)
    inflate = [] if lod == 1 else None
    for p in sorted(S):
        add_shell(bm, L, S[p], lod, OFF[p], inflate)
    bm.normal_update()
    assert all(f.calc_area() > 1e-9 for f in bm.faces)
    return bm, L, inflate


def build_hp(S):
    bm, L = new_bm(True)
    for p in sorted(S):
        add_shell(bm, L, S[p], "hp", OFF[p])
    bm.normal_update()
    return bm


def build_occluders(S):
    """AO-only helpers: for every shell (at its bake offset) the things that stay next to it in every pose --
    the shells of the same rigid part, the neighbour's joint ball, the parent it plugs into."""
    bm, L = new_bm(True)

    def copy(src, dst, mirror=False):
        before = len(bm.verts)
        add_shell(bm, L, S[src], "hp", OFF[dst])
        if mirror:
            bm.verts.ensure_lookup_table()
            for v in bm.verts[before:]:
                v.co.x = 2 * OFF[dst].x - v.co.x
            # winding does not matter for occlusion

    def ball(c, r, dst):
        bmesh.ops.create_icosphere(bm, subdivisions=3, radius=r, matrix=Matrix.Translation(Vector(c) + OFF[dst]))

    copy(P_TORSO, P_HEAD)
    copy(P_HEAD, P_TORSO)
    copy(P_PELVIS, P_TORSO)
    copy(P_HUB, P_TORSO)
    for sx in (1, -1):
        ball((sx * PIV["ArmL"].x, PIV["ArmL"].y, PIV["ArmL"].z), R_SHOULDER, P_TORSO)
        ball((sx * PIV["LegL"].x, PIV["LegL"].y, PIV["LegL"].z), R_HIP, P_PELVIS)
        ball((sx * PIV["LegL"].x, PIV["LegL"].y, PIV["LegL"].z), R_HIP, P_HUB)
    copy(P_TORSO, P_PELVIS)
    copy(P_HUB, P_PELVIS)
    copy(P_PELVIS, P_HUB)
    copy(P_TORSO, P_ARM)
    copy(P_PELVIS, P_THIGH)
    copy(P_HUB, P_THIGH)
    ball(PIV["ShinL"], R_KNEE, P_THIGH)
    ball((-PIV["LegL"].x, PIV["LegL"].y, PIV["LegL"].z), R_HIP, P_THIGH)
    copy(P_FOOT, P_SHIN)
    copy(P_SHIN, P_FOOT)
    for f in bm.faces:
        if not f.smooth:
            f.smooth = True
            set_cls(L, f, None)
    return bm


def build_floaters(S):
    """Baked details: the unit plate and vents of a mass-produced thing.  No letters -- only bars."""
    F = Floaters()
    up = Vector((0, 0, 1))
    T, o = S[P_TORSO], OFF[P_TORSO]
    # --- back: recessed plate with bars of different length (a barcode without a code), vent below it
    t = T.t_at(2, 0.4410, 4, 5)
    c, n, ta, tt = T.surf(t, 90.0)
    F.panel(c + o, n, ta, 0.058, 0.026, 0.004, 0.0009, None, dref=0.004)
    for i, ln in enumerate((0.016, 0.010, 0.016, 0.007, 0.013, 0.016, 0.009)):
        F.slot(c + o + ta * ((i - 3) * 0.0068) + tt * ((ln - 0.016) * 0.5), n, tt, ln, 0.0022, d0=0.2)
    t = T.t_at(2, 0.4030, 3, 4)
    c, n, ta, tt = T.surf(t, 90.0)
    F.vent(c + o, n, ta, 4, 0.0062, 0.028, 0.0024, margin=0.004)
    # --- back of the collar: a service port
    t = T.t_at(2, 0.4720, 5, 6)
    c, n, ta, tt = T.surf(t, 90.0)
    F.ring(c + o, n, ta, 0.0060, 0.0034, "accent")
    # --- front: a small unit tag on the bot's left chest, two pin-hole sensors under the collar
    t = T.t_at(2, 0.4450, 4, 5)
    c, n, ta, tt = T.surf(t, 296.0)
    F.panel(c + o, n, ta, 0.030, 0.013, 0.003, 0.0008, None, dref=0.004)
    for i, ln in enumerate((0.020, 0.012, 0.016)):
        F.slot(c + o + tt * ((1 - i) * 0.0034) + ta * ((ln - 0.020) * 0.5), n, ta, ln, 0.0016, d0=0.2)
    t = T.t_at(2, 0.4735, 5, 6)
    for dx in (-0.0045, 0.0045):
        c, n, ta, tt = T.surf(t, 270.0 + math.degrees(dx / 0.055))
        F.well(c + o, n, ta, 0.0017)
    # --- head: nothing but the eyelet where a plumb line would be tied, on the crown
    Hd = S[P_HEAD]
    c = Vector(Hd.vec(Hd.m)[:3])
    F.well(c + OFF[P_HEAD], up, Vector((1, 0, 0)), 0.0034)
    # --- joint balls: an axle cap on the outer side of shoulder, hip and knee (mirrored to the right side)
    for part, st, r_out, r_in in ((P_ARM, 2, 0.0072, 0.0040), (P_THIGH, 2, 0.0085, 0.0048), (P_SHIN, 2, 0.0062, 0.0034)):
        c, n, ta, tt = S[part].surf(st, 0.0)
        F.ring(c + OFF[part], n, tt, r_out, r_in, "accent")
    return F


def check_bake_fit(lp_ob, hp_ob, fl_ob):
    """The bake only works if the high poly lies inside the cage and the floaters inside the floater rays."""
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(lp_ob, dg)

    def signed(co):
        loc, nrm, _, _ = bvh.find_nearest(co)
        return (co - loc).dot(nrm) if (co - loc).length > 1e-9 else 0.0

    names = PART_NAMES
    per = {}
    for v in hp_ob.data.vertices:
        q = signed(v.co)
        k = int(round(v.co.x / 0.36)) + 3
        lo, hi = per.get(k, (0.0, 0.0))
        per[k] = (min(lo, q), max(hi, q))
    log("high poly vs low poly (mm, cage %.1f): " % (CAGE_B * 1000) + "  ".join("%s %.1f..%.1f" % (names[k], per[k][0] * 1000, per[k][1] * 1000) for k in sorted(per)))
    d = [x for k in per for x in per[k]]
    assert max(d) < CAGE_B - 0.0004, "high poly pokes through the bake cage"
    d = [signed(v.co) for v in fl_ob.data.vertices]
    log("floaters vs low poly: %.2f .. %.2f mm (rays %.1f .. %.1f mm)" % (min(d) * 1000, max(d) * 1000, -1.5, CAGE_F * 1000))
    assert min(d) > -0.0013 and max(d) < CAGE_F - 0.0004, "a floater leaves the floater ray range"


def island_weight(g, sec):
    return {"glow": 0.45, "socket": 0.6, "joint": 0.8, "hub": 0.8, "hubcap": 0.35}.get(g, 1.0)   # the bar's ends are buried in the hip balls


# ----------------------------------------------------------------------------------------------------------
# Textures
# ----------------------------------------------------------------------------------------------------------
PALETTE = {       # sRGB 0..255 per colourway; roughness and metallic are shared (one ORM for both)
    "black": {"shell": (27, 28, 31), "tip": (9, 9, 10), "joint": (13, 13, 14), "seat": (4, 4, 4), "socket": (5, 5, 6),
              "dark": (3, 3, 3), "accent": (132, 132, 128)},
    "light": {"shell": (212, 208, 197), "tip": (20, 20, 22), "joint": (25, 25, 27), "seat": (6, 6, 6), "socket": (8, 8, 9),
              "dark": (4, 4, 4), "accent": (150, 150, 146)},
}
ROUGH = {"shell": 0.42, "tip": 0.60, "joint": 0.78, "seat": 0.50, "socket": 0.60, "dark": 0.90, "accent": 0.34}
METAL = {"accent": 0.85}
GLOW_COLOR = (0.30, 0.86, 1.00)     # linear; only a default -- the app sets material.emissive


def pre_derive(maps):
    a, b = maps["lpa"], maps["lpb"]
    maps["tip"], maps["joint"], maps["seat"] = a[..., 0], a[..., 1], a[..., 2]
    maps["socket"] = b[..., 0]


def weights(maps):
    w = dict(maps["ids"])
    rest = 1.0 - np.clip(sum(w.values()), 0, 1)
    for c in ("tip", "joint", "seat", "socket"):
        w[c] = rest * maps[c]
    w["shell"] = rest - w["tip"] - w["joint"] - w["seat"] - w["socket"]
    return w


def compose_orm(maps):
    w = weights(maps)
    P, N, ao = maps["pos"], maps["nobj"], maps["ao"]
    rough = sum(w[c] * ROUGH[c] for c in w)
    metal = sum(w[c] * METAL.get(c, 0.0) for c in w)
    plastic = np.clip(w["shell"] + w["tip"] + w["joint"], 0, 1)
    lo, mid = fbm(P, 12.0, 4, 3), fbm(P, 70.0, 3, 11)
    up = np.clip(N[..., 2], 0, 1) ** 2
    dust = np.clip(up * (0.30 + 0.70 * lo) + 0.5 * smoothstep(0.15, 0.6, 1.0 - ao) * (0.4 + 0.6 * mid), 0, 1) * plastic
    rough = rough + plastic * ((lo - 0.5) * 0.10 + (mid - 0.5) * 0.05) + w["accent"] * (mid - 0.5) * 0.12
    rough = rough - maps["edge"] * plastic * 0.10 + dust * 0.18           # handling polish on edges, dust on top
    occ = np.clip(ao, 0, 1)
    orm = np.stack([occ, np.clip(rough, 0.04, 1.0), np.clip(metal, 0, 1)], axis=-1)
    orm = np.where(maps["valid"][..., None], orm, np.array((1.0, ROUGH["shell"], 0.0)))
    return orm, dict(w=w, lo=lo, mid=mid, dust=dust, plastic=plastic, occ=occ)


def compose_base(maps, variant, d):
    pal, w = PALETTE[variant], d["w"]
    alb = sum(w[c][..., None] * srgb2lin(pal[c]) for c in w)
    plastic, lo, mid, edge = d["plastic"], d["lo"], d["mid"], maps["edge"]
    alb = alb * (1 + plastic[..., None] * (lo[..., None] - 0.5) * (0.10 if variant == "black" else 0.05)
                 + w["accent"][..., None] * (mid[..., None] - 0.5) * 0.12)
    if variant == "black":
        alb = alb + (edge * plastic)[..., None] * 0.005
        dcol, dk = srgb2lin((96, 90, 80)), 0.10
    else:
        wear = edge * smoothstep(0.50, 0.85, mid) * w["shell"]             # grime collecting on the pale shell's edges
        alb = alb * (1 - 0.18 * wear[..., None])
        dcol, dk = srgb2lin((92, 84, 70)), 0.14
    alb = alb + (dcol - alb) * (d["dust"] * dk)[..., None]
    alb = alb * (0.40 + 0.60 * d["occ"] ** 1.1)[..., None]                 # same cavity share in albedo as the CRT family
    return np.where(maps["valid"][..., None], lin2srgb(alb), lin2srgb(srgb2lin(pal["shell"])))


def make_glow_material():
    mat = bpy.data.materials.get("Glow") or bpy.data.materials.new("Glow")
    mat.use_backface_culling = True
    nt, bsdf = A.clear_nodes(mat)
    bsdf.inputs["Base Color"].default_value = (0.012, 0.014, 0.016, 1)
    bsdf.inputs["Roughness"].default_value = 0.35
    bsdf.inputs["Emission Color"].default_value = (*GLOW_COLOR, 1)
    bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


# ----------------------------------------------------------------------------------------------------------
# Rig: split the baked low poly into pivot-centred nodes, mirror the right limbs, export, add the clips
# ----------------------------------------------------------------------------------------------------------
def node_mesh(src, name, parts, pivot, mirror):
    me = src.data
    part = [a.value for a in me.attributes["part"].data]
    grp = [a.value for a in me.attributes["grp"].data]
    uv = me.uv_layers.active.data if me.uv_layers.active else None
    cn = me.corner_normals
    verts, vmap, faces, uvs, nors, mats = [], {}, [], [], [], []
    for p in me.polygons:
        if part[p.index] not in parts:
            continue
        loops = list(p.loop_indices)
        if mirror:
            loops = [loops[0]] + loops[:0:-1]
        f = []
        for li in loops:
            vi = me.loops[li].vertex_index
            if vi not in vmap:
                co = me.vertices[vi].co - OFF[part[p.index]] - pivot
                if mirror:
                    co.x = -co.x
                vmap[vi] = len(verts)
                verts.append(co)
            f.append(vmap[vi])
            if uv is not None:
                uvs.extend(uv[li].uv[:])
            q = cn[li].vector
            nors.append((-q.x if mirror else q.x, q.y, q.z))
        faces.append(f)
        mats.append(1 if GROUPS[grp[p.index]] == "glow" else 0)
    new = bpy.data.meshes.new(name)
    new.from_pydata(verts, [], faces)
    new.polygons.foreach_set("use_smooth", [True] * len(faces))
    new.polygons.foreach_set("material_index", mats)
    if uv is not None:
        new.uv_layers.new(name="UVMap").data.foreach_set("uv", uvs)
    new.update()
    new.normals_split_custom_set(nors)
    ob = bpy.data.objects.new(name, new)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def make_rig(src, tag, z0):
    """-> {node name: object}.  z0: height of the lowest sole point, taken out of the Pelvis so the feet stand on y = 0."""
    obs = {"Root": bpy.data.objects.new(tag + "Root", None)}
    bpy.context.scene.collection.objects.link(obs["Root"])
    for name in NODES[1:]:
        left = MIRROR.get(name, name)
        obs[name] = node_mesh(src, tag + name, NODE_PARTS[left], PIV[left], name in MIRROR)
    for name in NODES[1:]:
        obs[name].parent = obs[PARENT[name]]
        obs[name].location = PIV[name] - PIV[PARENT[name]] - (Vector((0, 0, z0)) if name == "Pelvis" else Vector())
    return obs


def export_rig(path, obs, mats):
    for o in bpy.data.objects:                               # free the node names
        if o.name in NODES:
            o.name = "old_" + o.name
    for m in bpy.data.meshes:
        if m.name in NODES:
            m.name = "old_" + m.name
    bpy.ops.object.select_all(action="DESELECT")
    for name in NODES:
        o = obs[name]
        o.name = name
        if o.data:
            o.data.name = name
            for i, m in enumerate(mats):                     # (materials.clear() would reset the face material indices)
                if i < len(o.data.materials):
                    o.data.materials[i] = m
                else:
                    o.data.materials.append(m)
        o.hide_render = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs["Root"]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_apply=False, export_tangents=True, export_normals=True, export_texcoords=True,
                              export_materials="EXPORT", export_image_format="AUTO", export_vertex_color="NONE",
                              export_cameras=False, export_animations=False, export_extras=False)
    for name in NODES:
        obs[name].name = "done_" + name
        if obs[name].data:
            obs[name].data.name = "done_" + name


# ---- animation, authored directly in glTF space: +Y up, +Z front, +X = the bot's left.
# pitch = about +X (positive: the top leans forward, a hanging limb swings BACK), yaw = about +Y (positive:
# turn to the bot's left), roll = about +Z (positive: a hanging left limb moves outwards).
def gl(v):
    return Vector((v.x, v.z, -v.y))


def Q(pitch=0.0, yaw=0.0, roll=0.0):
    return (Quaternion((0, 1, 0), math.radians(yaw)) @ Quaternion((1, 0, 0), math.radians(pitch))
            @ Quaternion((0, 0, 1), math.radians(roll)))


RUN_T, RUN_KEYS = 0.6, 36
TUMBLE_T, TUMBLE_KEYS = 1.0, 30


RUN_STANCE = 0.32                 # share of the cycle one foot spends on the floor (< 0.5: there is a flight phase)
RUN_SPEED = 1.90                  # ground speed (m/s) at which the standing foot does not slide
RUN_Z0 = 0.135                    # the ankle strikes this far in front of the hip line (metres, Root space)
RUN_DROP, RUN_BOB = -0.034, 0.010  # the run is a crouch: pelvis below its rest height, bobbing twice per cycle


def hermite(pts, x):
    """Cubic through [(x, value...)] with finite-difference tangents (the first and last entry carry their own)."""
    for i in range(len(pts) - 1):
        if x <= pts[i + 1][0] or i == len(pts) - 2:
            (x0, p0, m0), (x1, p1, m1) = pts[i], pts[i + 1]
            h = x1 - x0
            t = min(1.0, max(0.0, (x - x0) / h))
            return ((2 * t ** 3 - 3 * t * t + 1) * p0 + (t ** 3 - 2 * t * t + t) * h * m0
                    + (-2 * t ** 3 + 3 * t * t) * p1 + (t ** 3 - t * t) * h * m1)


def run_body(u):
    """Everything but the legs.  u = 0..1, u = 0: the left foot strikes."""
    ph = 2 * math.pi * u
    c, s = math.cos(ph), math.sin(ph)
    pose = {"Pelvis": Q(16 + 2.0 * math.cos(2 * ph - 0.6), -7 * c, 2.5 * s),
            "Torso": Q(9, 13 * c, -2.0 * s),
            "Head": Q(-18 - 2.5 * math.cos(2 * ph + 0.4), -5 * c, 0)}
    for side, o, sg in (("L", 0.0, 1.0), ("R", math.pi, -1.0)):
        pose["Arm" + side] = Q(6 + 46 * math.cos(ph + o + 0.3), sg * -8, sg * 9)
    dy = RUN_DROP - RUN_BOB * math.cos(4 * math.pi * (u - RUN_STANCE / 2))      # lowest in mid-stance, highest in flight
    return pose, dy


def ik_leg(tr, side, Wp, target, ankle):
    """Hip and knee pitch (degrees) that put the ankle on `target` (Root space); planar, in the pelvis frame."""
    k0, s0 = tr["Shin" + side], ankle
    p = Wp.inverted() @ target - tr["Leg" + side]
    ang = lambda v: math.atan2(-v.z, -v.y)                   # from straight down, positive towards the back
    l1, l2 = math.hypot(k0.y, k0.z), math.hypot(s0.y, s0.z)
    d = min(max(math.hypot(p.y, p.z), abs(l1 - l2) + 1e-4), l1 + l2 - 1e-5)
    bend = math.pi - math.acos((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))
    delta = math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))
    return math.degrees(ang(p) - delta - ang(k0)), math.degrees(bend - (ang(s0) - ang(k0)))


def run_frames(tr, soles):
    """-> poses, pelvis offsets.  Stance: key by key the ankle is placed so that the lowest vertex of the foot is
    on the floor and the vertex the foot stood on a key earlier has moved back by exactly speed x dt (the foot is
    rigid with the shin, so it rolls from heel to toe).  Swing: the ankle follows a kick-and-reach arc back to the
    strike point.  The legs are solved onto those ankle positions."""
    ankle = gl(ANKLE - PIV["ShinL"])
    dt = RUN_T / RUN_KEYS
    n_st = int(RUN_STANCE * RUN_KEYS) + 1                    # keys on the floor per foot

    def solve(u, side, z, y):
        pose, dy = run_body(u)
        Wp = Matrix.Translation(tr["Pelvis"] + Vector((0, dy, 0))) @ pose["Pelvis"].to_matrix().to_4x4()
        h, k = ik_leg(tr, side, Wp, Vector((tr["Leg" + side].x, y, z)), ankle)
        pose["Leg" + side], pose["Shin" + side] = Q(h), Q(k)
        return (h, k), fk(pose, tr, Vector((0, dy, 0)))["Shin" + side]

    def track(side):
        shin, pts = "Shin" + side, soles["Shin" + side]
        shift = 0 if side == "L" else RUN_KEYS // 2
        out = [None] * RUN_KEYS
        z, y, prev, floor = RUN_Z0, 0.030, None, []
        for k in range(n_st):                                # stance, in order
            u = ((k - shift) % RUN_KEYS) / RUN_KEYS
            for _ in range(8):
                hk, W = solve(u, side, z, y)
                y -= min((W @ q).y for q in pts)
                if prev is not None:
                    z -= (W @ prev[0]).z - (prev[1] - RUN_SPEED * dt)
            hk, W = solve(u, side, z, y)
            q = min(pts, key=lambda v: (W @ v).y)
            prev = (q, (W @ q).z)
            out[(k - shift) % RUN_KEYS] = hk
            floor.append(Vector((z, y)))
        vz = -RUN_SPEED * dt * (RUN_KEYS - n_st + 1)         # d(z)/d(swing fraction) while on the floor
        path = [(0.00, floor[-1], Vector((vz, 0.30))), (0.26, Vector((floor[-1].x - 0.020, 0.165)), None),
                (0.56, Vector((-0.030, 0.118)), None), (0.82, Vector((0.130, 0.105)), None),
                (1.00, floor[0], Vector((vz, -0.30)))]
        for i in range(1, len(path) - 1):
            path[i] = (path[i][0], path[i][1], (path[i + 1][1] - path[i - 1][1]) / (path[i + 1][0] - path[i - 1][0]))
        for k in range(n_st, RUN_KEYS):                      # swing
            u = ((k - shift) % RUN_KEYS) / RUN_KEYS
            z, y = hermite(path, (k - n_st + 1) / (RUN_KEYS - n_st + 1))
            hk, W = solve(u, side, z, y)
            low = min((W @ q).y for q in pts)
            if low < 0.006:                                  # never scuff the floor on the way forward
                hk, W = solve(u, side, z, y + 0.006 - low)
            out[(k - shift) % RUN_KEYS] = hk
        return out, floor

    legs = {side: track(side) for side in ("L", "R")}
    poses, dys = [], []
    for i in range(RUN_KEYS):
        pose, dy = run_body(i / RUN_KEYS)
        for side in ("L", "R"):
            h, k = legs[side][0][i]
            pose["Leg" + side], pose["Shin" + side] = Q(h), Q(k)
        poses.append(pose)
        dys.append(dy)
    return poses, dys, {"run_ankle_strike_toeoff_z_m": [round(legs["L"][1][0].x, 3), round(legs["L"][1][-1].x, 3)]}


def tumble_pose(u):
    """u = 0..1: one forward somersault about the pelvis with a wobble, limbs flailing out of step."""
    w = 2 * math.pi * u
    pose = {"Pelvis": Q(360.0 * u, 0, 0) @ Q(0, 22 * math.sin(2 * w + 1.0), 26 * math.sin(w)),
            "Torso": Q(14 * math.sin(2 * w + 0.5) - 6, 24 * math.sin(w + 2.0), 10 * math.sin(3 * w)),
            "Head": Q(22 * math.sin(2 * w + 2.2), 18 * math.sin(w + 0.3), 12 * math.sin(3 * w + 1.0))}
    for side, sg, k in (("L", 1.0, 0.0), ("R", -1.0, 1.9)):
        pose["Arm" + side] = Q(-70 + 80 * math.sin(2 * w + k), sg * 20 * math.sin(w + k), sg * (48 + 34 * math.sin(3 * w + 1.3 * k + 0.4)))
        pose["Leg" + side] = Q(-34 + 52 * math.sin(2 * w + 2.6 + k), 0, sg * (16 + 13 * math.sin(w + 2 * k)))
        pose["Shin" + side] = Q(58 + 48 * math.sin(3 * w + 0.7 + 1.6 * k))
    return pose


def fk(pose, tr, dpelvis=Vector()):
    """World matrices (glTF space) of every node for a pose."""
    W = {"Root": Matrix.Identity(4)}
    for name in NODES[1:]:
        t = tr[name] + (dpelvis if name == "Pelvis" else Vector())
        W[name] = W[PARENT[name]] @ Matrix.Translation(t) @ pose.get(name, Quaternion()).to_matrix().to_4x4()
    return W


def make_clips(tr, soles):
    """tr: rest translations (glTF), soles: {ShinL/ShinR: [local vertices of shin + foot (glTF)]}.  -> clips, info"""
    poses, dy, run_info = run_frames(tr, soles)
    # measure what the feet really do: height of the lower foot, and how fast the point a foot stands on moves back
    cen = {n: sum(soles[n], Vector()) / len(soles[n]) for n in soles}
    Ws = [fk(pose, tr, Vector((0, d, 0))) for pose, d in zip(poses, dy)]
    low = [{n: min((W[n] @ q).y for q in soles[n]) for n in soles} for W in Ws]
    zs = []
    for i in range(RUN_KEYS):
        j = (i + 1) % RUN_KEYS
        if low[i]["ShinL"] < 0.002 and low[j]["ShinL"] < 0.002:
            q = min(soles["ShinL"], key=lambda v: (Ws[i]["ShinL"] @ v).y)          # the vertex it stands on
            zs.append(((Ws[i]["ShinL"] @ q).z - (Ws[j]["ShinL"] @ q).z) / (RUN_T / RUN_KEYS))
    if os.environ.get("BOT_DEBUG"):
        for i, W in enumerate(Ws):
            log("key %2d dy %6.1f | L y %6.1f z %7.1f | R y %6.1f z %7.1f" % (
                i, dy[i] * 1000, low[i]["ShinL"] * 1000, (W["ShinL"] @ cen["ShinL"]).z * 1000,
                low[i]["ShinR"] * 1000, (W["ShinR"] @ cen["ShinR"]).z * 1000))

    def clip(name, T, poses, dys):
        times = np.array([T * i / (len(poses)) for i in range(len(poses) + 1)], np.float32)
        ch = []
        for node in NODES[1:]:
            qs, prev = [], None
            for pose in poses + [poses[0]]:
                q = pose.get(node, Quaternion()).normalized()
                if prev is not None and q.dot(prev) < 0:
                    q = -q
                prev = q
                qs.append((q.x, q.y, q.z, q.w))
            ch.append((node, "rotation", np.array(qs, np.float32)))
        ch.append(("Pelvis", "translation", np.array([(0.0, d, 0.0) for d in dys + [dys[0]]], np.float32)))
        return dict(name=name, duration=T, times=times, channels=ch)

    run = clip("Run", RUN_T, poses, dy)
    tposes = [tumble_pose(i / TUMBLE_KEYS) for i in range(TUMBLE_KEYS)]
    tumble = clip("Tumble", TUMBLE_T, tposes, [0.0] * TUMBLE_KEYS)
    info = {"run_ground_speed_mps": round(RUN_SPEED, 3), "run_stance_share_per_foot": RUN_STANCE, **run_info,
            "run_stride_m": round(RUN_SPEED * RUN_T, 3),
            "run_contact_point_speed_mps": [round(min(zs), 2), round(max(zs), 2)] if zs else None,
            "run_lowest_foot_mm_at_keys": [round(min(min(l.values()) for l in low) * 1000, 1), round(max(min(l.values()) for l in low) * 1000, 1)],
            "run_pelvis_dy_mm": [round(min(dy) * 1000, 1), round(max(dy) * 1000, 1)]}
    return [run, tumble], info


def inject_animations(path, clips):
    """Append the clips to an exported glb (the Blender exporter is not asked to do it: the keys are authored in
    glTF space and written byte for byte, so they do not depend on exporter settings)."""
    d = open(path, "rb").read()
    jl = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    bl = struct.unpack("<I", d[20 + jl:24 + jl])[0]
    binb = bytearray(d[28 + jl:28 + jl + bl])
    idx = {n["name"]: i for i, n in enumerate(j["nodes"])}
    assert all(not any(k in n for k in ("rotation", "scale", "matrix")) for n in j["nodes"]), "node is not translation-only"

    def add(arr, typ):
        while len(binb) % 4:
            binb.append(0)
        raw = np.ascontiguousarray(arr, "<f4").tobytes()
        j["bufferViews"].append({"buffer": 0, "byteOffset": len(binb), "byteLength": len(raw)})
        binb.extend(raw)
        acc = {"bufferView": len(j["bufferViews"]) - 1, "componentType": 5126, "count": int(arr.shape[0]), "type": typ}
        if typ == "SCALAR":
            acc["min"], acc["max"] = [float(arr.min())], [float(arr.max())]
        j["accessors"].append(acc)
        return len(j["accessors"]) - 1

    j["animations"] = []
    for c in clips:
        tacc = add(c["times"], "SCALAR")
        samplers, channels = [], []
        for node, prop, arr in c["channels"]:
            if prop == "translation":
                arr = arr + np.array(j["nodes"][idx[node]].get("translation", (0, 0, 0)), np.float32)
            samplers.append({"input": tacc, "output": add(arr, "VEC3" if prop == "translation" else "VEC4"), "interpolation": "LINEAR"})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": idx[node], "path": prop}})
        j["animations"].append({"name": c["name"], "samplers": samplers, "channels": channels})
    while len(binb) % 4:
        binb.append(0)
    j["buffers"][0]["byteLength"] = len(binb)
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    with open(path, "wb") as fh:
        fh.write(b"glTF" + struct.pack("<II", 2, 12 + 8 + len(js) + 8 + len(binb)))
        fh.write(struct.pack("<I", len(js)) + b"JSON" + js)
        fh.write(struct.pack("<I", len(binb)) + b"BIN\x00" + bytes(binb))


def finish_lp(bm, L, name, uv=True):
    ob = A.bm_to_object(bm, name)
    bm.free()
    return ob


def main():
    A.reset_scene()
    A.setup(NAME=NAME, TEX=args.tex, SS=max(1, 2048 // args.tex), GROUPS=GROUPS, NOSPLIT=set(), CLASSES=CLASSES,
            LP_CLASS_A=LP_CLASS_A, LP_CLASS_B=LP_CLASS_B, island_weight=island_weight, CAGE_B=CAGE_B, CAGE_F=CAGE_F,
            POS_LO=np.array((-1.8, -0.4, -0.1)), POS_HI=np.array((1.8, 0.4, 0.8)))
    S = make_shells()
    full = args.stage == "full"

    # ---- LOD0 low poly
    bm, L, _ = build_lp(S, 0)
    A.paint_lp_classes(bm, L)
    n_isl = A.mark_sharp_and_islands(bm, L)
    lp0 = finish_lp(bm, L, "LP0")
    table = None
    if full:
        A.layout_uvs(lp0)
        table, igrp = A.uv_table(lp0)
    A.triangulate(lp0)
    A.add_weighted_normals(lp0, keep_sharp=True, apply=True)

    # ---- LOD1: a vertex subset of LOD0, so it borrows the UV atlas
    bm, L, inflate = build_lp(S, 1)
    if full:
        A.transfer_uvs(bm, L, table, igrp)
    for v, c, k in inflate:
        v.co = c + (v.co - c) * k
    A.mark_sharp(bm, L)
    lp1 = finish_lp(bm, L, "LP1")
    A.triangulate(lp1)
    A.add_weighted_normals(lp1, keep_sharp=True, apply=True)

    # ---- bake
    tex_files, maps = [], None
    if full:
        hbm = build_hp(S)
        hp = A.bm_to_object(hbm, "HP_body")
        hbm.free()
        A.add_weighted_normals(hp, keep_sharp=False, apply=True)
        F = build_floaters(S)
        fl = A.bm_to_object(F.bm, "HP_float")
        F.bm.free()
        A.add_weighted_normals(fl, keep_sharp=False, apply=True)
        obm = build_occluders(S)
        occ = A.bm_to_object(obm, "HP_occluders")
        obm.free()
        check_bake_fit(lp0, hp, fl)
        lp1.hide_render = True
        maps = A.bake_maps(lp0, [lp1], [hp], fl, [occ], args.ao_samples, 0.10, pre_derive)
        for o in (hp, fl, occ):
            o.hide_render = True
        nrm_path = os.path.join(TEXDIR, NAME + "_normal.png")
        orm_path = os.path.join(TEXDIR, NAME + "_orm.png")
        write_png(nrm_path, maps["normal"] * 0.5 + 0.5)
        orm, derived = compose_orm(maps)
        write_png(orm_path, orm)
        tex_files += ["textures/%s_normal.png" % NAME, "textures/%s_orm.png" % NAME]

    # ---- rigs
    co = [v.co - OFF[P_FOOT] for v in lp0.data.vertices if abs(v.co.x - OFF[P_FOOT].x) < 0.15]
    z0 = min(c.z for c in co)
    rigs = {0: make_rig(lp0, "L0_", z0), 1: make_rig(lp1, "L1_", z0)}
    tr = {n: gl(rigs[0][n].location) for n in NODES[1:]}
    soles = {}
    for n in ("ShinL", "ShinR"):
        soles[n] = [gl(v.co) for v in rigs[0][n].data.vertices]      # any vertex of shin + foot may be the lowest one
    clips, anim_info = make_clips(tr, soles)
    tris = {}
    for lod, obs in rigs.items():
        tris[lod] = {n: A.tri_count(obs[n]) for n in NODES[1:]}
        tris[lod]["glow"] = sum(1 for n in NODES[1:] for p in obs[n].data.polygons if p.material_index == 1)
        tris[lod]["total"] = sum(tris[lod][n] for n in NODES[1:])
        log("LOD%d triangles %d (glow %d): %s" % (lod, tris[lod]["total"], tris[lod]["glow"],
                                                   " ".join("%s %d" % (n, tris[lod][n]) for n in NODES[1:])))
        assert tris[lod]["total"] <= BUDGET[lod], "triangle budget exceeded"
    log("islands %d, run %s" % (n_isl, json.dumps(anim_info)))

    glow = make_glow_material()
    files = {}
    if not full:
        body = A.make_body_material(None, None, None)
        for lod, suffix in ((0, "_geo"), (1, "_geo_lod1")):
            path = os.path.join(OUT, NAME + suffix + ".glb")
            export_rig(path, rigs[lod], [body, glow])
            inject_animations(path, clips)
            log("wrote", path)
    else:
        for variant in ("black", "light"):
            bp = os.path.join(TEXDIR, "%s_%s_baseColor.png" % (NAME, variant))
            write_png(bp, compose_base(maps, variant, derived))
            tex_files.append("textures/%s_%s_baseColor.png" % (NAME, variant))
            body = A.make_body_material(bp, orm_path, nrm_path)
            files[variant] = {}
            for lod, suffix in ((0, ""), (1, "_lod1")):
                fn = "%s_%s%s.glb" % (NAME, variant, suffix)
                export_rig(os.path.join(OUT, fn), rigs[lod], [body, glow])
                inject_animations(os.path.join(OUT, fn), clips)
                files[variant]["lod%d" % lod] = fn
                log("wrote", fn, "%.2f MB" % (os.path.getsize(os.path.join(OUT, fn)) / 1e6))

    # ---- side-car
    pts = []
    for n in NODES[1:]:
        o = rigs[0][n]
        base = Vector()
        q = o
        while q is not None:
            base += q.location
            q = q.parent
        pts += [gl(v.co + base) for v in o.data.vertices]
    lo = [min(p[i] for p in pts) for i in range(3)]
    hi = [max(p[i] for p in pts) for i in range(3)]
    r4 = lambda v: [round(float(x), 4) for x in v]
    world = {"Root": Vector()}
    for n in NODES[1:]:
        world[n] = world[PARENT[n]] + tr[n]
    meta = {
        "name": NAME,
        "description": "'Drop' humanoid agent bot (supersedes bot.py 'Plumb'): blank inverted-drop head in a tilted collar of "
                       "light, plumb-bob torso on a hip bar, drop-shaped limb segments, one-piece tusk arms.  Ten rigid nodes, no skinning, "
                       "one %d texture set, two colourways, LOD0 + LOD1, clips Run and Tumble." % args.tex,
        "supersedes": "bot",
        "revision": {"number": 2, "changes": "pelvis: the dark saddle between the hip balls (read as briefs) is replaced by a "
                     "shell-coloured hip bar, flat underneath, with the waist ball on it; arm tips end in a round cap "
                     "instead of a point.  Pivots, node names, clips, materials and file names are unchanged."},
        "units": "meters",
        "convention": {"up": "+Y", "front": "+Z", "origin": "on the floor between the feet",
                       "left": "+X (anatomical left of a figure facing +Z; the app's Character.tsx calls -X 'left')"},
        "height": round(hi[1] - lo[1], 4),
        "height_rationale": "player Character is ~1.0 m (config/world.ts CHARACTER.height = 1, head top 1.025 m); 0.62 m = 62 %: "
                            "a crowd reaches the player's chest and leaves the head above it",
        "dimensions": {"width": round(hi[0] - lo[0], 4), "height": round(hi[1] - lo[1], 4), "depth": round(hi[2] - lo[2], 4)},
        "bounds": {"min": r4(lo), "max": r4(hi), "pose": "rest"},
        "rig": {
            "skinned": False,
            "nodes": [{"name": n, "parent": PARENT.get(n), "translation": r4(tr[n]) if n in tr else [0.0, 0.0, 0.0],
                       "pivot_model_space": r4(world[n]), "mesh": n != "Root",
                       "mirror_of": MIRROR.get(n)} for n in NODES],
            "pivots": {"Pelvis": "hip centre", "Torso": "waist", "Head": "tip of the drop in the collar", "ArmL/ArmR": "shoulder",
                       "LegL/LegR": "hip", "ShinL/ShinR": "knee (the foot is rigid with the shin)"},
            "axes": "all rest rotations are identity; rotate a node about +X to pitch it (positive: limb swings back / top leans "
                    "forward), about +Y to yaw, about +Z to roll (positive: a hanging left limb moves outwards)",
        },
        "animations": [{"name": c["name"], "duration": c["duration"], "keys": int(len(c["times"])), "interpolation": "LINEAR",
                        "loop": True, "channels": ["%s.%s" % (n, p) for n, p, _ in c["channels"]]} for c in clips],
        "animation_notes": dict(anim_info, **{
            "Run": "in place, no root motion; one cycle = two steps, left foot strikes at t = 0; move Root at about "
                   "run_ground_speed_mps for timeScale 1 (scale timeScale with speed)",
            "Tumble": "one forward somersault about the Pelvis origin (0.30 m above Root) with a wobble and flailing limbs; "
                      "Root stays put, so the app flies / drops Root"}),
        "materials": {"Body": "baseColor + normal + ORM, no emissive", "Glow": "untextured emissive, default linear %s; "
                      "set material.emissive / emissiveIntensity (collar, waist band, wrist cuffs, ankle bands)" % (GLOW_COLOR,)},
        "glow_nodes": ["Torso", "ArmL", "ArmR", "ShinL", "ShinR"],
        "nodes": NODES, "triangles": {"lod0": tris[0], "lod1": tris[1]}, "triangle_budget": {"lod0": BUDGET[0], "lod1": BUDGET[1]},
        "texture_size": [A.TEX, A.TEX], "textures": tex_files, "variants": files,
        "texture_sharing": "normal and ORM are shared by both colourways; right limbs reuse the UVs of the left ones (mirrored); "
                           "LOD1 uses the LOD0 atlas",
    }
    if full:
        with open(os.path.join(OUT, NAME + ".json"), "w") as fh:
            json.dump(meta, fh, indent=2)
    log("done", json.dumps(meta["dimensions"]), "LOD0 %d LOD1 %d" % (tris[0]["total"], tris[1]["total"]))


main()
