# antenna2026.py -- the broadcast / telecom mast on top of the future tower (original, brand-free)
#
#   blender -b --factory-startup -P antenna2026.py -- --out <dir> [--tex 1024] [--no-ao]
#
# A stepped triangular lattice mast in aviation red / white bands: base collar, four bolted lattice segments, a work
# platform, three drum dishes, three sector panels, a cable ladder with feeders, a top pole with a dipole array and
# a red warning bulb.  At the foot there is a switch cabinet with a lever: the place where the player cuts the signal.
#
# Every breakable part is its own glTF node, parented so that whatever stands on a part goes with it, and each node's
# translation is its pivot (no rotation, no scale):   Antenna > Segment_0 > Segment_1 > ... > Segment_4 > Beacon.
# Native height 10.0 m (origin = centre of the collar's underside = the deck it stands on).
#
# Textures are a 1024 x 1024 chart atlas painted in numpy (paint wear, galvanised steel, rust streaks, details in
# the normal map) and multiplied by a Cycles ambient-occlusion bake of the assembled mast.  Repeated members share
# charts.  LOD1 uses the same charts.   Blender space: X right, Z up, front -Y.   Writes antenna2026[_lod1].glb,
# textures/antenna2026_{baseColor,normal,orm}.png, antenna2026.json.

import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import assetlib as A
from assetlib import log, smoothstep, srgb2lin, lin2srgb, write_png, blur, fbm, vnoise

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
ap.add_argument("--tex", type=int, default=1024)
ap.add_argument("--ss", type=int, default=2)
ap.add_argument("--no-ao", action="store_true")
ap.add_argument("--ao-samples", type=int, default=48)
args = ap.parse_args(argv)
OUT = os.path.abspath(args.out)
TEXDIR = os.path.join(OUT, "textures")
os.makedirs(TEXDIR, exist_ok=True)
TEX = args.tex
Z = Vector((0, 0, 1))
TAU = 2 * math.pi

# ---- heights (m) ------------------------------------------------------------------------------------------
H_COLLAR = 0.42
SEG = [  # name, z0, z1, leg circle radius, leg tube radius, paint
    ("Segment_0", 0.42, 2.42, 0.45, 0.036, "red"),
    ("Segment_1", 2.42, 4.42, 0.45, 0.036, "white"),
    ("Segment_2", 4.42, 6.22, 0.32, 0.030, "red"),
    ("Segment_3", 6.22, 8.02, 0.32, 0.030, "white"),
]
Z_POLE0, Z_BULB0, Z_TOP = 8.02, 9.60, 10.00
Z_DECK = 4.36                      # top of the platform deck
LEG_ANG = (210.0, 330.0, 90.0)     # front-left, front-right, back: one flat face of the mast looks to the front


def leg_xy(Rs):
    return [Vector((Rs * math.cos(math.radians(a)), Rs * math.sin(math.radians(a)), 0.0)) for a in LEG_ANG]


# ============================================================================================================
# charts: every face maps into one rectangle of the atlas; members that repeat share a rectangle
# ============================================================================================================
class Chart:
    def __init__(self, key, w, h, paint, dens, kw):
        self.key, self.w, self.h, self.paint, self.dens, self.kw = key, w, h, paint, dens, kw
        self.rect = None

    def uv(self, a, b):
        x0, y0, x1, y1 = self.rect
        return ((x0 + a * (x1 - x0)) / TEX, (y0 + b * (y1 - y0)) / TEX)


CHARTS = {}
OWNER = {}


def chart(key, w, h, paint, dens=1.0, **kw):
    CHARTS[key] = Chart(key, w, h, paint, dens, kw)


JOINTS = (0.041, 0.520, 1.000, 1.480, 1.959)
for _c in ("red", "white"):
    chart(_c + "_leg", 2.00, 0.22, "tube", 1.0, base=_c, joints=JOINTS)
    chart(_c + "_hrod", 0.78, 0.088, "tube", 1.0, base=_c, ends=True, seed=11)
    chart(_c + "_drod", 0.93, 0.075, "tube", 1.0, base=_c, ends=True, seed=23)
    chart(_c + "_fl", 0.12, 0.12, "plain", 1.0, base=_c, wear=1.5)
chart("red_pole", 1.34, 0.33, "tube", 0.8, base="red", joints=(0.36, 0.71, 1.06))
chart("galv_rod", 1.00, 0.088, "galv", 1.0, tube=True)
chart("galv_plate", 0.50, 0.50, "galv", 0.6, dirty=True)
chart("galv_edge", 0.50, 0.06, "galv", 1.0)
chart("col_pside", 0.58, 0.04, "galv", 1.0, dirty=True)
chart("col_ptop", 0.58, 0.22, "ptop", 1.3)
chart("col_drum", 0.817, 0.26, "drum", 1.3)
chart("col_cone", 0.75, 0.115, "galv", 1.1, dirty=True, streak=True)
chart("col_fl", 0.45, 0.14, "galv", 0.8)
chart("col_ftop", 0.45, 0.28, "galv", 1.0, dirty=True)
chart("col_gus", 0.18, 0.24, "galv", 1.0)
chart("cab_front", 0.36, 0.50, "cab_front", 2.2)
chart("cab_side", 0.20, 0.50, "cab_side", 1.7)
chart("cab_top", 0.39, 0.24, "plain", 1.2, base="grey", wear=0.7, dust=True)
chart("lever", 0.20, 0.10, "lever", 2.0)
chart("feed", 0.70, 0.18, "cable", 1.5, ribs=True)
chart("cable", 2.00, 0.085, "cable", 1.0)
chart("rail", 2.00, 0.10, "rail", 0.8)
chart("dish_front", 0.90, 0.90, "radome", 0.75)
chart("dish_back", 0.90, 0.90, "dishback", 0.55)
chart("dish_shroud", 1.41, 0.20, "shroud", 0.8)
chart("panel", 0.50, 1.10, "panel", 0.9)
chart("grate", 0.98, 0.85, "grate", 0.75)
chart("emis", 0.06, 0.06, "plain", 1.0, base="white")
PAD = 4


def pack_charts():
    order = sorted(CHARTS.values(), key=lambda c: -c.h * c.dens)

    def attempt(D):                       # first-fit decreasing height: a chart goes into the first shelf with room
        shelves, ytop, out = [], 0, {}
        for c in order:
            w, h = int(math.ceil(c.w * c.dens * D)) + 2 * PAD, int(math.ceil(c.h * c.dens * D)) + 2 * PAD
            if w > TEX:
                return None
            sh = next((s_ for s_ in shelves if s_[2] + w <= TEX and h <= s_[1]), None)
            if sh is None:
                if ytop + h > TEX:
                    return None
                sh = [ytop, h, 0]
                shelves.append(sh)
                ytop += h
            out[c.key] = (sh[2] + PAD, sh[0] + PAD, sh[2] + w - PAD, sh[0] + h - PAD)
            sh[2] += w
        return out

    lo, hi = 50.0, 2000.0
    best = None
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        r = attempt(mid)
        if r is None:
            hi = mid
        else:
            lo, best = mid, r
    for k, r in best.items():
        CHARTS[k].rect = r
    used = sum((r[2] - r[0]) * (r[3] - r[1]) for r in best.values()) / TEX ** 2
    log("atlas: %d charts, base density %.0f px/m (%.2f mm/texel), coverage %.1f%%" % (len(best), lo, 1000 / lo, 100 * used))
    return lo


# ============================================================================================================
# mesh parts
# ============================================================================================================
SG = [0]
PRIM = [0]


def new_sg():
    SG[0] += 1
    return SG[0]


class Part:
    """One glTF node.  Geometry is given in root space; the node's translation becomes `pivot`."""

    def __init__(self, name, pivot, parent=None, breakable=False, out=(0, 0, 0), kind="structure", mat="Body", note="", lod=0):
        self.name, self.pivot, self.parent, self.breakable = name, Vector(pivot), parent, breakable
        self.out, self.kind, self.mat, self.note, self.lod = Vector(out), kind, mat, note, lod
        self.bm = bmesh.new()
        self.uvl = self.bm.loops.layers.uv.new("UVMap")
        self.repl = self.bm.faces.layers.int.new("rep")
        self.cache = {}
        self.ob = None

    def vert(self, p, sg):
        if sg == 0:
            return self.bm.verts.new(p)
        key = (sg, round(p[0], 5), round(p[1], 5), round(p[2], 5))
        v = self.cache.get(key)
        if v is None:
            v = self.cache[key] = self.bm.verts.new(p)
        return v

    def face(self, pts, key, uvs, nexp=None, sg=0, rep=True):
        c = CHARTS[key]
        vs = [self.vert(p, sg) for p in pts]
        if len(set(vs)) < 3:
            return None
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return None
        for l, (a, b) in zip(f.loops, uvs):
            l[self.uvl].uv = c.uv(a, b)
        f.normal_update()
        if nexp is not None and f.normal.dot(nexp) < 0:
            f.normal_flip()
        f.smooth = True
        own = self.lod == 0 and OWNER.setdefault(key, PRIM[0]) == PRIM[0]
        f[self.repl] = 1 if (rep and own) else 0
        return f

    # ---- emitters -----------------------------------------------------------------------------------------
    def tube(self, p0, p1, r0, r1, n, key, a=(0.0, 1.0), brep=1, caps=(None, None), smooth=True):
        PRIM[0] += 1
        p0, p1 = Vector(p0), Vector(p1)
        ax = (p1 - p0).normalized()
        u = ax.cross(Z)
        u = u.normalized() if u.length > 1e-4 else Vector((1, 0, 0))
        v = ax.cross(u)
        sg = new_sg() if smooth else 0
        R0 = [p0 + (u * math.cos(TAU * i / n) + v * math.sin(TAU * i / n)) * r0 for i in range(n)]
        R1 = [p1 + (u * math.cos(TAU * i / n) + v * math.sin(TAU * i / n)) * r1 for i in range(n)]
        for i in range(n):
            j = (i + 1) % n
            b0 = (i * brep / n) % 1.0
            b1 = b0 + brep / n
            t = TAU * (i + 0.5) / n
            self.face([R0[i], R0[j], R1[j], R1[i]], key, [(a[0], b0), (a[0], b1), (a[1], b1), (a[1], b0)],
                      u * math.cos(t) + v * math.sin(t), sg, rep=i < n / brep)
        for ring, ck, nrm in ((R0, caps[0], -ax), (R1, caps[1], ax)):
            if ck:
                self.face(ring, ck, [(0.5 + 0.42 * math.cos(TAU * i / n), 0.5 + 0.42 * math.sin(TAU * i / n)) for i in range(n)], nrm, 0)

    def polytube(self, pts, r, n, key, a=(0.0, 1.0)):
        PRIM[0] += 1
        pts = [Vector(p) for p in pts]
        cum = [0.0]
        for i in range(1, len(pts)):
            cum.append(cum[-1] + (pts[i] - pts[i - 1]).length)
        sg = new_sg()
        rings = []
        u = None
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if u is None:
                u = t.cross(Z)
                u = u.normalized() if u.length > 1e-4 else Vector((1, 0, 0))
            u = (u - t * u.dot(t)).normalized()
            v = t.cross(u)
            rings.append([(p + (u * math.cos(TAU * k / n) + v * math.sin(TAU * k / n)) * r, u * math.cos(TAU * (k + 0.5) / n) + v * math.sin(TAU * (k + 0.5) / n)) for k in range(n)])
        for i in range(len(pts) - 1):
            a0 = a[0] + (a[1] - a[0]) * cum[i] / cum[-1]
            a1 = a[0] + (a[1] - a[0]) * cum[i + 1] / cum[-1]
            for k in range(n):
                j = (k + 1) % n
                self.face([rings[i][k][0], rings[i][j][0], rings[i + 1][j][0], rings[i + 1][k][0]], key,
                          [(a0, k / n), (a0, (k + 1) / n), (a1, (k + 1) / n), (a1, k / n)], rings[i][k][1], sg)

    def lathe(self, prof, n, keys, M=None, rep=1, phase=0.0, groups=None, planar=None, bflip=(), smooth=True):
        """Revolve prof [(r, z), ...] about local Z.  Walk the profile with the solid on the left: outwards along an
        underside, up the outside, inwards along a top.  keys: chart per band (None = no faces).  groups: bands with
        the same label are smoothed together; smooth=False gives flat facets.  planar {band: radius}: planar UV."""
        PRIM[0] += 1
        M = M or Matrix.Identity(4)
        M3 = M.to_3x3()
        planar = planar or {}
        gid = {}
        reps = list(rep) if isinstance(rep, (list, tuple)) else [rep] * (len(prof) - 1)
        for bi in range(len(prof) - 1):
            key = keys[bi]
            if key is None:
                continue
            (r0, z0), (r1, z1) = prof[bi], prof[bi + 1]
            if not smooth:
                sg = 0
            elif groups:
                sg = gid.setdefault(groups[bi], new_sg())
            else:
                sg = new_sg()
            b0, b1 = (1.0, 0.0) if bi in bflip else (0.0, 1.0)
            rep = reps[bi]
            for k in range(n):
                t0, t1 = phase + TAU * k / n, phase + TAU * (k + 1) / n
                tm = 0.5 * (t0 + t1)
                a0 = (k * rep / n) % 1.0
                a1 = a0 + rep / n
                nexp = M3 @ Vector(((z1 - z0) * math.cos(tm), (z1 - z0) * math.sin(tm), -(r1 - r0)))
                loc = []
                if r0 < 1e-6:
                    loc = [((0, 0, z0), (0.5 * (a0 + a1), b0)), ((r1 * math.cos(t0), r1 * math.sin(t0), z1), (a0, b1)),
                           ((r1 * math.cos(t1), r1 * math.sin(t1), z1), (a1, b1))]
                elif r1 < 1e-6:
                    loc = [((r0 * math.cos(t0), r0 * math.sin(t0), z0), (a0, b0)), ((r0 * math.cos(t1), r0 * math.sin(t1), z0), (a1, b0)),
                           ((0, 0, z1), (0.5 * (a0 + a1), b1))]
                else:
                    loc = [((r0 * math.cos(t0), r0 * math.sin(t0), z0), (a0, b0)), ((r0 * math.cos(t1), r0 * math.sin(t1), z0), (a1, b0)),
                           ((r1 * math.cos(t1), r1 * math.sin(t1), z1), (a1, b1)), ((r1 * math.cos(t0), r1 * math.sin(t0), z1), (a0, b1))]
                if bi in planar:
                    Rp = planar[bi]
                    uvs = [(0.5 + 0.5 * p[0] / Rp, 0.5 + 0.5 * p[1] / Rp) for p, _ in loc]
                else:
                    uvs = [q for _, q in loc]
                self.face([M @ Vector(p) for p, _ in loc], key, uvs, nexp, sg, rep=(bi in planar) or k < n / rep)

    def box(self, lo, hi, keys, M=None, swap=False, sub=None):
        """keys: one chart key or {face: key}; faces x- x+ y- y+ z- z+.  swap: chart u runs along the vertical."""
        PRIM[0] += 1
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        F = {"y-": ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)), "y+": ((x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)),
             "x+": ((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)), "x-": ((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)),
             "z+": ((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), "z-": ((x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0))}
        N = {"y-": (0, -1, 0), "y+": (0, 1, 0), "x+": (1, 0, 0), "x-": (-1, 0, 0), "z+": (0, 0, 1), "z-": (0, 0, -1)}
        for fk, pts in F.items():
            key = keys.get(fk) if isinstance(keys, dict) else keys
            if key is None:
                continue
            u0, v0, u1, v1 = (sub or {}).get(fk, (0, 0, 1, 1))
            uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            if swap:
                uvs = [(b, a) for a, b in uvs]
            P = [Vector(p) for p in pts]
            nrm = Vector(N[fk])
            if M:
                P, nrm = [M @ p for p in P], M.to_3x3() @ nrm
            self.face(P, key, uvs, nrm, 0)

    def finish(self):
        bm = self.bm
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        co = np.array([v.co[:] for v in bm.verts]) if bm.verts else np.zeros((1, 3))
        self.lo, self.hi = co.min(0), co.max(0)
        self.rmax = float(np.hypot(co[:, 0], co[:, 1]).max())
        self.tris = len(bm.faces)
        for v in bm.verts:
            v.co -= self.pivot
        nm = self.name if self.lod == 0 else self.name + "_L1"
        me = bpy.data.meshes.new(nm)
        bm.to_mesh(me)
        bm.free()
        self.ob = bpy.data.objects.new(nm, me)
        bpy.context.scene.collection.objects.link(self.ob)
        return self.ob


# ============================================================================================================
# the mast
# ============================================================================================================
QUAL = [dict(leg_n=6, rod_n=4, flanges=True, collar_n=24, bolts=True, dish_n=16, detail=True, bulb_n=16, rung=0.25, cab_n=4, tube_n=6),
        dict(leg_n=4, rod_n=3, flanges=False, collar_n=16, bolts=False, dish_n=8, detail=False, bulb_n=8, rung=99, cab_n=3, tube_n=4)]
ANCHOR = {}


def build_segment(p, z0, z1, Rs, lr, col, q):
    legs = leg_xy(Rs)
    ft, fr = (0.03, lr * 1.9) if q["flanges"] else (0.0, 0.0)
    for L in legs:
        p.tube(L + Z * (z0 + ft), L + Z * (z1 - ft), lr, lr, q["leg_n"], col + "_leg")
        if q["flanges"]:
            M = Matrix.Translation(L)
            p.lathe([(0, z0), (fr, z0), (fr, z0 + ft), (lr, z0 + ft)], 6, [col + "_fl"] * 3, M=M, smooth=False, phase=TAU / 12)
            p.lathe([(lr, z1 - ft), (fr, z1 - ft), (fr, z1), (0, z1)], 6, [col + "_fl"] * 3, M=M, smooth=False, phase=TAU / 12)
    bays = 4
    zs = [z0 + 0.07 + (z1 - z0 - 0.14) * k / bays for k in range(bays + 1)]
    for i in range(3):
        j = (i + 1) % 3
        d = (legs[j] - legs[i]).normalized()
        a, b = legs[i] + d * lr * 0.7, legs[j] - d * lr * 0.7
        for z in (zs if q["detail"] else (zs[0], zs[-1])):
            p.tube(a + Z * z, b + Z * z, 0.014, 0.014, q["rod_n"], col + "_hrod")
        for k in range(bays):
            s, e = (a, b) if k % 2 == 0 else (b, a)
            p.tube(s + Z * zs[k], e + Z * zs[k + 1], 0.012, 0.012, q["rod_n"], col + "_drod")


def build_collar(p, q):
    n = q["collar_n"]
    prof = [(0.74, 0.0), (0.74, 0.04), (0.52, 0.04), (0.52, 0.30), (0.44, 0.38), (0.58, 0.38), (0.58, 0.42), (0.30, 0.42), (0.0, 0.42)]
    p.lathe(prof, n, ["col_pside", "col_ptop", "col_drum", "col_cone", "col_fl", "col_pside", "col_ftop", "galv_plate"],
            rep=[8, 8, 4, 4, 8, 8, 8, 1], groups=[1, 2, 3, 4, 5, 6, 7, 7], planar={7: 0.30}, phase=0.0)
    if q["bolts"]:
        for k in range(8):
            ang = TAU * (k + 0.5) / 8
            M = Matrix.Translation((0.64 * math.cos(ang), 0.64 * math.sin(ang), 0.04)) @ Matrix.Rotation(ang, 4, "Z")
            p.box((-0.028, -0.028, 0.0), (0.028, 0.028, 0.034), {"x-": "galv_edge", "x+": "galv_edge", "y-": "galv_edge", "y+": "galv_edge", "z+": "galv_plate"},
                  M=M, sub={"z+": (0.42, 0.42, 0.58, 0.58)})
        for k in range(8):                                        # gussets between the base plate and the drum
            ang = TAU * k / 8
            M = Matrix.Rotation(ang, 4, "Z")
            t = 0.007
            a, b, c = (0.52, 0.04), (0.70, 0.04), (0.52, 0.27)
            for s in (-1, 1):
                p.face([M @ Vector((r, s * t, z)) for r, z in (a, b, c)], "col_gus", [(0, 0), (1, 0), (0, 1)], M.to_3x3() @ Vector((0, s, 0)))
            p.face([M @ Vector(v) for v in ((b[0], -t, b[1]), (b[0], t, b[1]), (c[0], t, c[1]), (c[0], -t, c[1]))], "galv_edge",
                   [(0, 0), (0, 1), (1, 1), (1, 0)], M.to_3x3() @ Vector((0.8, 0, 0.6)))
            PRIM[0] += 1


def build_cutbox(p, lever, signal, q):
    x0, x1, y0, y1, z0, z1 = -0.18, 0.18, -0.47, -0.27, 0.45, 0.95
    p.box((x0, y0, z0), (x1, y1, z1), {"y-": "cab_front", "x-": "cab_side", "x+": "cab_side", "y+": "cab_top", "z-": "cab_top"})
    p.box((x0 - 0.015, y0 - 0.03, z1), (x1 + 0.015, y1 + 0.01, z1 + 0.025), "cab_top")                     # rain hood
    for sx in (-1, 1):
        p.box((sx * 0.13 - 0.03, y0 + 0.02, 0.42), (sx * 0.13 + 0.03, y1 - 0.02, z0), {"x-": "galv_edge", "x+": "galv_edge", "y-": "galv_edge", "y+": "galv_edge"})
    if q["detail"]:
        legs = leg_xy(0.45)
        for sx, L in ((-1, legs[0]), (1, legs[1])):
            p.tube((sx * 0.15, y1, 0.86), L + Z * 0.86, 0.012, 0.012, 4, "galv_rod")
        p.lathe([(0.034, z1 + 0.025), (0.034, z1 + 0.045), (0.022, z1 + 0.045)], 8, ["galv_edge", "galv_edge"], M=Matrix.Translation((-0.11, -0.40, 0)))
        p.lathe([(0.040, z1 + 0.025), (0.040, z1 + 0.075), (0.030, z1 + 0.075)], 8, ["galv_edge", "galv_edge"], M=Matrix.Translation((0.08, -0.36, 0)))
    # lever on the right side: hub on the X axis, arm upwards, grip pointing outwards
    hx, hy, hz = x1, -0.37, 0.76
    n = 8 if q["detail"] else 5
    lever.tube((hx, hy, hz), (hx + 0.035, hy, hz), 0.036, 0.036, n, "galv_rod", caps=(None, "galv_plate"))
    lever.box((hx + 0.012, hy - 0.016, hz), (hx + 0.030, hy + 0.016, hz + 0.17), "lever", sub={k: (0, 0, 0.5, 1) for k in ("x-", "x+", "y-", "y+", "z+")})
    lever.tube((hx + 0.012, hy, hz + 0.155), (hx + 0.105, hy, hz + 0.155), 0.019, 0.019, 6 if q["detail"] else 4, "lever", a=(0.5, 1.0), caps=(None, "lever"))
    ANCHOR["lever_pivot"] = Vector((hx + 0.017, hy, hz))
    ANCHOR["lever_grip"] = Vector((hx + 0.07, hy, hz + 0.155))
    ANCHOR["cut_point"] = Vector((0.0, y0 - 0.03, 0.74))
    ANCHOR["feed_gland"] = Vector((0.08, -0.36, z1 + 0.075))
    nb = 8 if q["detail"] else 6
    signal.lathe([(0.026, z1 + 0.045), (0.027, z1 + 0.062), (0.019, z1 + 0.080), (0.0, z1 + 0.086)], nb, ["emis"] * 3,
                 M=Matrix.Translation((-0.11, -0.40, 0)), groups=[1, 1, 1])
    ANCHOR["signal"] = Vector((-0.11, -0.40, z1 + 0.065))


def dish_frame(L, z, az, rd):
    d = Vector((math.cos(math.radians(az)), math.sin(math.radians(az)), 0.0))
    Lp = L + Z * z
    C = Lp + d * (0.26 * rd + 0.22)
    xl = Z.cross(d)
    M = Matrix(((xl.x, Z.x, d.x, C.x), (xl.y, Z.y, d.y, C.y), (xl.z, Z.z, d.z, C.z), (0, 0, 0, 1)))
    return d, Lp, C, M


def build_dish(p, L, z, az, rd, q):
    d, Lp, C, M = dish_frame(L, z, az, rd)
    sd = 0.42 * rd
    prof = [(0, -0.26 * rd), (0.26 * rd, -0.26 * rd), (rd, 0.0), (rd, sd), (0.70 * rd, sd + 0.13 * rd), (0, sd + 0.19 * rd)]
    p.lathe(prof, q["dish_n"], ["dish_back", "dish_back", "dish_shroud", "dish_front", "dish_front"], M=M, rep=2,
            groups=[1, 2, 3, 4, 4], planar={0: rd, 1: rd, 3: rd, 4: rd})
    p.tube(Lp, C - d * 0.26 * rd, 0.032, 0.032, q["tube_n"], "galv_rod")
    if q["detail"]:
        p.box((Lp.x - 0.06, Lp.y - 0.06, Lp.z - 0.07), (Lp.x + 0.06, Lp.y + 0.06, Lp.z + 0.07), "galv_edge")
    return C - d * 0.26 * rd


def build_panel(p, L, dr, z0, z1, q):
    t = Z.cross(dr)
    zm = 0.5 * (z0 + z1)
    hh = 0.5 * (z1 - z0)
    Cn = L + dr * 0.21 + Z * zm
    M = Matrix(((t.x, Z.x, dr.x, Cn.x), (t.y, Z.y, dr.y, Cn.y), (t.z, Z.z, dr.z, Cn.z), (0, 0, 0, 1))) @ Matrix.Rotation(math.radians(-5), 4, "X")
    w, dp, c = 0.085, 0.04, 0.028
    S = [(w, dp - c), (w - c, dp), (-w + c, dp), (-w, dp - c), (-w, -dp), (w, -dp)]
    U = [0.0, 0.03, 0.14, 0.17, 0.25, 0.42, 0.50]
    PRIM[0] += 1
    for i in range(6):
        j = (i + 1) % 6
        (xa, za), (xb, zb) = S[i], S[j]
        nrm = M.to_3x3() @ Vector((zb - za, 0, -(xb - xa)))
        p.face([M @ Vector(v) for v in ((xa, -hh, za), (xb, -hh, zb), (xb, hh, zb), (xa, hh, za))], "panel",
               [(U[i], 0), (U[i + 1], 0), (U[i + 1], 1), (U[i], 1)], -nrm if nrm.dot(M.to_3x3() @ Vector((0.5 * (xa + xb), 0, 0.5 * (za + zb)))) < 0 else nrm)
    for s in (-1, 1):
        p.face([M @ Vector((x, s * hh, zz)) for x, zz in S], "white_fl", [(0.5 + 4 * x, 0.5 + 6 * zz) for x, zz in S], M.to_3x3() @ Vector((0, s, 0)))
    pc = L + dr * 0.115
    if q["detail"]:
        p.tube(pc + Z * (z0 - 0.06), pc + Z * (z1 + 0.06), 0.022, 0.022, q["tube_n"], "galv_rod", caps=("galv_plate", "galv_plate"))
        for zz in (zm - 0.33, zm + 0.33):
            p.tube(L + Z * zz, L + dr * 0.19 + Z * zz, 0.014, 0.014, 4, "galv_rod")
    return M @ Vector((0, -hh, -dp))


def build_platform(p, q):
    zb, zt, Rd = Z_DECK - 0.03, Z_DECK, 0.98
    p.lathe([(0, zb), (Rd, zb), (Rd, zt), (0, zt)], 6, ["grate", "galv_edge", "grate"], rep=6, smooth=False, bflip=(0,))
    cor = [Vector((0.95 * math.cos(TAU * k / 6), 0.95 * math.sin(TAU * k / 6), 0)) for k in range(6)]
    for k in range(6):
        a, b = cor[k], cor[(k + 1) % 6]
        p.tube(a + Z * zt, a + Z * (zt + 0.55), 0.015, 0.015, q["rod_n"], "galv_rod")
        p.tube(a + Z * (zt + 0.55), b + Z * (zt + 0.55), 0.015, 0.015, q["rod_n"], "galv_rod")
        if q["detail"]:
            p.tube(a + Z * (zt + 0.28), b + Z * (zt + 0.28), 0.010, 0.010, 3, "galv_rod")
    if q["detail"]:
        for L in leg_xy(0.45):
            p.tube(L + Z * 3.92, L.normalized() * 0.82 + Z * zb, 0.014, 0.014, 4, "galv_rod")


def build_cable(p, z0, z1, yf, q, bend_from=None, jumpers=(), zstart=None):
    zs0 = z0 if zstart is None else zstart                     # the lowest section starts on top of the cabinet
    yr = yf - 0.06
    yc = yr - 0.032
    for sx in (-1, 1):
        x = sx * 0.11
        p.box((x - 0.007, yr - 0.018, zs0 + 0.06), (x + 0.007, yr + 0.018, z1 - 0.06),
              {"x-": "rail", "x+": "rail", "y-": "rail"} if q["detail"] else {"y-": "rail", ("x-" if sx < 0 else "x+"): "rail"}, swap=True)
        if q["detail"]:
            for z in (zs0 + 0.30, z1 - 0.45):
                p.tube((x, yr, z), (x, yf + 0.02, z), 0.009, 0.009, 3, "galv_rod")
    z = zs0 + 0.16
    while z < z1 - 0.10 and q["rung"] < 9:
        p.tube((-0.11, yr, z), (0.11, yr, z), 0.009, 0.009, 3, "galv_rod")
        z += q["rung"]
    for x, r in ((-0.055, 0.017), (0.0, 0.013), (0.055, 0.013)):
        if bend_from is not None:
            yb = bend_from - 0.032
            p.polytube([(x, yb, z0 - 0.02), (x, yb, z0 + 0.05), (x, yc, z0 + 0.27), (x, yc, z1 - 0.02)], r, q["cab_n"], "cable")
        else:
            p.tube((x, yc, zs0 + 0.02), (x, yc, z1 - 0.02), r, r, q["cab_n"], "cable")
    if q["detail"]:
        for (x, zs, E, sag) in jumpers:
            S = Vector((x, yc, zs))
            E = Vector(E)
            out = Vector((E.x - S.x, E.y - S.y, 0))
            out = out.normalized() if out.length > 1e-4 else Vector((0, -1, 0))
            mid = (S + E) / 2 - Z * sag
            p.polytube([S, S + Vector((0, -0.05, 0.05)) + out * 0.05, mid, E - out * 0.02 - Z * 0.10, E], 0.011, 4, "cable", a=(0.05, 0.75))


def build(lod):
    q = QUAL[lod]
    P = {}

    def part(name, pivot, parent, **kw):
        P[name] = Part(name, pivot, parent, lod=lod, **kw)
        return P[name]

    col = part("Collar", (0, 0, 0), "Antenna", kind="base", note="base collar bolted to the tower's top deck; stays when the mast breaks")
    build_collar(col, q)
    box = part("CutBox", (0, -0.37, 0.42), "Antenna", kind="interaction", note="switch cabinet on the collar; the feeder leaves through the gland on its top")
    lever = part("Lever", (0, 0, 0), "CutBox", kind="interaction")
    signal = part("Signal", (0, 0, 0), "CutBox", kind="emissive", mat="Signal", note="green signal lamp on the cabinet; switch its emission off / to red when the signal is cut")
    build_cutbox(box, lever, signal, q)
    lever.pivot = ANCHOR["lever_pivot"].copy()
    lever.note = "pivot = hinge; rotate about +X (glTF) by about +100 deg to throw it forwards (+Z) and down"
    signal.pivot = ANCHOR["signal"].copy()
    feed = part("Cable_Feed", (0.04, -0.317, 1.70), "Antenna", breakable=True, out=(0.4, -1, 0), kind="cable",
                note="feeder from the cabinet up to the ladder; pivot = its upper end, so it swings when cut at the gland")
    g = ANCHOR["feed_gland"]
    feed.polytube([g - Z * 0.01, g + Z * 0.16, Vector((0.07, -0.335, 1.36)), Vector((0.05, -0.317, 1.50)), Vector((0.04, -0.317, 1.70))],
                  0.027, 6 if lod == 0 else 4, "feed")

    hubs, pbot = {}, {}
    dish_def = {"Dish_0": ("Segment_1", 1, 3.42, 322.0, 0.45), "Dish_1": ("Segment_2", 0, 5.20, 205.0, 0.32), "Dish_2": ("Segment_2", 2, 5.62, 78.0, 0.30)}
    parent = "Antenna"
    for si, (name, z0, z1, Rs, lr, colr) in enumerate(SEG):
        s = part(name, (0, 0, z0), parent, breakable=True, out=(0, 0, 1), kind="segment",
                 note="bolted lattice segment, %s; pivot = centre of its foot" % colr)
        build_segment(s, z0, z1, Rs, lr, colr, q)
        if si == 2:                                                # adapter plate onto the wider segment below
            s.lathe([(0, z0), (0.58, z0), (0.58, z0 + 0.028), (0, z0 + 0.028)], 3, ["galv_plate", "galv_edge", "galv_plate"], smooth=False,
                    phase=math.radians(90), planar={0: 0.58, 2: 0.58})
        parent = name
    legs_lo, legs_hi = leg_xy(0.45), leg_xy(0.32)
    for name, (seg, li, z, az, rd) in dish_def.items():
        L = (legs_lo if seg in ("Segment_0", "Segment_1") else legs_hi)[li]
        d, Lp, C, M = dish_frame(L, z, az, rd)
        dp = part(name, Lp, seg, breakable=True, out=d, kind="dish", note="drum dish %.2f m; pivot = its clamp on the leg" % (2 * rd))
        hubs[name] = build_dish(dp, L, z, az, rd, q)
    for k in range(3):
        L = legs_hi[k]
        dr = L.normalized()
        pp = part("Panel_%d" % k, L + Z * 7.32, "Segment_3", breakable=True, out=dr, kind="panel", note="sector panel; pivot = on the leg at its mid height")
        pbot["Panel_%d" % k] = build_panel(pp, L, dr, 6.78, 7.86, q)
    plat = part("Platform_0", (0, 0, Z_DECK - 0.03), "Segment_1", breakable=True, out=(0, 0, 1), kind="platform", note="hexagonal work platform with a rail")
    build_platform(plat, q)

    yl, yu = -0.45 / 2, -0.32 / 2
    jl = {1: [(0.055, 3.10, hubs["Dish_0"], 0.20)],
          2: [(-0.055, 4.95, hubs["Dish_1"], 0.16), (0.055, 5.30, hubs["Dish_2"], 0.25)],
          3: [(-0.055, 6.50, pbot["Panel_0"], 0.10), (0.055, 6.55, pbot["Panel_1"], 0.10), (0.0, 6.42, pbot["Panel_2"], 0.14)]}
    for si, (name, z0, z1, Rs, lr, colr) in enumerate(SEG):
        yf = yl if si < 2 else yu
        c = part("Cable_%d" % si, (0, yf - 0.06, z1 - 0.06), name, breakable=True, out=(0, -1, 0), kind="cable",
                 note="cable ladder section with three feeders%s; pivot = its upper end" % (" and jumpers" if si in jl else ""))
        build_cable(c, z0, z1, yf, q, bend_from=(yl - 0.06 if si == 2 else None), jumpers=jl.get(si, ()), zstart=(0.98 if si == 0 else None))

    top = part("Segment_4", (0, 0, Z_POLE0), "Segment_3", breakable=True, out=(0, 0, 1), kind="segment", note="top pole with a dipole array and the lamp holder")
    top.lathe([(0, Z_POLE0), (0.40, Z_POLE0), (0.40, Z_POLE0 + 0.03), (0, Z_POLE0 + 0.03)], 3, ["galv_plate", "galv_edge", "galv_plate"], smooth=False,
              phase=math.radians(90), planar={0: 0.40, 2: 0.40})
    n8 = 8 if lod == 0 else 5
    top.lathe([(0.085, Z_POLE0 + 0.03), (0.085, Z_POLE0 + 0.13), (0.055, Z_POLE0 + 0.13)], n8, ["galv_edge", "galv_edge"])
    top.tube((0, 0, Z_POLE0 + 0.13), (0, 0, 9.48), 0.055, 0.044, n8, "red_pole")
    top.lathe([(0.044, 9.48), (0.105, 9.50), (0.105, 9.56), (0.058, Z_BULB0), (0.0, Z_BULB0)], n8, ["galv_edge", "galv_edge", "galv_edge", "galv_plate"],
              planar={3: 0.06})
    for k, zz in enumerate((8.50, 8.85, 9.20)):
        d = Vector((math.cos(math.radians(30 + 120 * k)), math.sin(math.radians(30 + 120 * k)), 0))
        top.tube(d * 0.04 + Z * zz, d * 0.27 + Z * zz, 0.011, 0.011, q["rod_n"], "galv_rod")
        top.tube(d * 0.27 + Z * (zz - 0.17), d * 0.27 + Z * (zz + 0.17), 0.010, 0.010, q["rod_n"], "galv_rod",
                 caps=("galv_plate", "galv_plate") if lod == 0 else (None, None))
    bulb = part("Beacon", (0, 0, Z_BULB0), "Segment_4", breakable=True, out=(0, 0, 1), kind="emissive", mat="Beacon",
                note="the red warning bulb: emissive material Beacon, drive its emission from the app; pivot = its base")
    prof = [(0.052, 9.60), (0.060, 9.655), (0.105, 9.73), (0.135, 9.815), (0.128, 9.89), (0.092, 9.955), (0.045, 9.99), (0.0, Z_TOP)]
    if lod:
        prof = [prof[0], prof[2], prof[3], prof[5], prof[7]]
    bulb.lathe(prof, q["bulb_n"], ["emis"] * (len(prof) - 1), groups=[1] * (len(prof) - 1))
    for p in P.values():
        p.finish()
    for p in P.values():
        par = P.get(p.parent)
        p.ob.location = p.pivot - (par.pivot if par else Vector((0, 0, 0)))
        if par:
            p.ob.parent = par.ob
    return P


# ============================================================================================================
# textures
# ============================================================================================================
PAL = {  # class: sRGB, roughness, metallic
    "galv": ((150, 156, 160), 0.46, 0.85),
    "zincox": ((186, 190, 190), 0.72, 0.25),
    "red": ((192, 50, 24), 0.48, 0.0),
    "white": ((222, 222, 215), 0.50, 0.0),
    "grey": ((142, 150, 148), 0.50, 0.0),
    "radome": ((212, 212, 204), 0.58, 0.0),
    "black": ((17, 17, 19), 0.62, 0.0),
    "dark": ((3, 3, 3), 0.90, 0.0),
    "rust": ((98, 54, 32), 0.86, 0.10),
    "yellow": ((222, 170, 22), 0.48, 0.0),
}


def sd_rbox(x, z, cx, cz, hw, hh, r):
    dx = np.abs(x - cx) - (hw - r)
    dz = np.abs(z - cz) - (hh - r)
    return np.hypot(np.maximum(dx, 0), np.maximum(dz, 0)) + np.minimum(np.maximum(dx, dz), 0) - r


def tube3(P, Q, h):
    r = h / TAU
    return np.stack([r * np.cos(Q / h * TAU), r * np.sin(Q / h * TAU), P], axis=-1)


def plane3(P, Q, seed):
    return np.stack([P, Q, np.full(P.shape, seed * 1.37)], axis=-1)


def wear(P3, amt=1.0, seed=3):
    n1, n2 = fbm(P3, 13.0, 4, seed), fbm(P3, 70.0, 3, seed + 6)
    t = n1 + 0.12 * (n2 - 0.5)
    lvl = 0.69 - 0.035 * (amt - 1)
    return smoothstep(lvl, lvl + 0.03, t), smoothstep(lvl + 0.045, lvl + 0.11, t), n2


def cov(sd, e):
    return 1 - smoothstep(-e, e, sd)


def p_tube(c, P, Q, e):
    kw = c.kw
    P3 = tube3(P, Q, c.h)
    chip, rust, fine = wear(P3, kw.get("wear", 1.0), kw.get("seed", 3))
    ov = {"galv": chip * (1 - rust), "rust": chip * rust}
    ao = np.ones(P.shape)
    if "joints" in kw:
        sn = fbm(P3 * np.array((1.0, 1.0, 0.05)), 50.0, 3, 21)
        st = np.zeros(P.shape)
        for zj in kw["joints"]:
            st = np.maximum(st, np.exp(-np.clip(zj - P, 0, None) / 0.17) * (P < zj + 0.012) * smoothstep(0.40, 0.70, sn))
            ao = ao * (1 - 0.28 * np.exp(-np.abs(P - zj) / 0.022))
        ov["rust"] = ov["rust"] + 0.50 * st * (1 - chip)
    if kw.get("ends"):
        end = np.exp(-P / 0.045) + np.exp(-(c.w - P) / 0.045)
        ao = ao * (1 - 0.30 * np.clip(end, 0, 1))
        ov["rust"] = ov["rust"] + 0.55 * np.clip(end, 0, 1) * smoothstep(0.40, 0.65, fine) * (1 - chip)
    return dict(h=-0.00025 * chip, base=kw["base"], ov=ov, ao=ao, rough=(fine - 0.5) * 0.10)


def p_plain(c, P, Q, e):
    kw = c.kw
    P3 = plane3(P, Q, 3)
    chip, rust, fine = wear(P3, kw.get("wear", 1.0), 5)
    ov = {"galv": chip * (1 - rust), "rust": chip * rust}
    out = dict(h=-0.00025 * chip, base=kw["base"], ov=ov, rough=(fine - 0.5) * 0.10)
    if kw.get("dust"):
        out["dust"] = 0.5 + 0.5 * fbm(P3, 9.0, 3, 8)
    return out


def galv_look(P3):
    sp = vnoise(P3, 150.0, 5)                                     # zinc spangle
    lo = fbm(P3, 5.0, 3, 14)
    return dict(alb=1 + 0.16 * (sp - 0.5) + 0.10 * (lo - 0.5), rough=0.10 * (sp - 0.5), ox=0.45 * smoothstep(0.52, 0.72, lo))


def p_galv(c, P, Q, e):
    kw = c.kw
    P3 = tube3(P, Q, c.h) if kw.get("tube") else plane3(P, Q, 7)
    g = galv_look(P3)
    fine = fbm(P3, 40.0, 3, 31)
    ov = {"zincox": g["ox"]}
    if kw.get("dirty"):
        ov["rust"] = 0.30 * smoothstep(0.55, 0.75, fbm(P3, 11.0, 4, 41))
    if kw.get("streak"):
        sn = fbm(P3 * np.array((1.0, 0.08, 1.0)), 45.0, 3, 9)
        ov["rust"] = ov.get("rust", 0) + 0.40 * smoothstep(0.45, 0.7, sn) * np.clip(1 - Q / c.h, 0, 1)
    if kw.get("tube"):
        end = np.clip(np.exp(-P / 0.04) + np.exp(-(c.w - P) / 0.04), 0, 1)
        ov["rust"] = 0.40 * end * smoothstep(0.42, 0.66, fine)
    return dict(h=0.0, base="galv", ov=ov, alb=g["alb"], rough=g["rough"])


def p_ptop(c, P, Q, e):                    # collar base plate, one anchor bolt per repeat; Q = 0 at the outer edge
    P3 = plane3(P, Q, 2)
    g = galv_look(P3)
    d = np.hypot(P - c.w / 2, Q - 0.10)
    washer = cov(d - 0.046, e)
    halo = np.exp(-np.clip(d - 0.046, 0, None) / 0.03)
    grime = smoothstep(0.35, 0.75, fbm(P3, 14.0, 4, 77))
    ov = {"zincox": g["ox"] * (1 - washer), "rust": np.clip(0.55 * halo * grime * (1 - washer) + 0.35 * np.exp(-(c.h - Q) / 0.03) * grime, 0, 1)}
    ao = (1 - 0.45 * np.exp(-(c.h - Q) / 0.025)) * (1 - 0.3 * np.exp(-np.clip(d - 0.03, 0, None) / 0.012))
    return dict(h=0.003 * washer, base="galv", ov=ov, ao=ao, alb=g["alb"], rough=g["rough"], dust=0.6 * grime)


def p_drum(c, P, Q, e):                    # collar drum, a quarter of the way round
    P3 = plane3(P, Q, 4)
    g = galv_look(P3)
    h = 0.004 * np.exp(-((Q - 0.13) / 0.012) ** 2)                               # stiffening rib
    bolt = np.zeros(P.shape)
    pitch = c.w / 12
    px = (P / pitch - np.floor(P / pitch) - 0.5) * pitch
    for zq in (0.03, 0.23):
        d = np.hypot(px, Q - zq)
        bolt = np.maximum(bolt, cov(d - 0.010, e))
        h = h + 0.004 * np.clip(1 - (d / 0.011) ** 2, 0, 1)
    hx, hz = P - 0.41, Q - 0.13                                                  # access hatch
    sd = sd_rbox(hx, hz, 0, 0, 0.12, 0.075, 0.02)
    plate = cov(sd, e)
    h = h * (1 - plate) + 0.003 * plate - 0.002 * cov(np.abs(sd) - 0.0025, e)
    for sx in (-0.095, 0.095):
        for sz in (-0.05, 0.05):
            d = np.hypot(hx - sx, hz - sz)
            h = h + 0.003 * np.clip(1 - (d / 0.009) ** 2, 0, 1)
            bolt = np.maximum(bolt, cov(d - 0.008, e))
    weld = np.exp(-(np.minimum(P, c.w - P) / 0.006) ** 2)
    h = h + 0.0015 * weld * (0.6 + 0.4 * np.sin(Q * 420))
    sn = fbm(P3 * np.array((1.0, 0.07, 1.0)), 42.0, 3, 9)
    streak = smoothstep(0.42, 0.70, sn) * np.clip(1.15 - Q / c.h, 0, 1)
    under = np.exp(-np.clip(0.225 - Q, 0, None) / 0.10) * (Q < 0.23) * np.exp(-(px / 0.012) ** 2)
    ov = {"zincox": g["ox"], "rust": np.clip(0.42 * streak + 0.5 * under + 0.5 * cov(np.abs(sd) - 0.003, e), 0, 0.85) * (1 - bolt)}
    return dict(h=h, base="galv", ov=ov, alb=g["alb"] * (1 - 0.10 * plate), rough=g["rough"], ao=1 - 0.35 * np.exp(-Q / 0.03))


def p_cab_front(c, P, Q, e):
    P3 = plane3(P, Q, 12)
    edge = np.minimum(np.minimum(P, c.w - P), np.minimum(Q, c.h - Q))
    chip, rust, fine = wear(P3, 1.0 + 1.6 * np.exp(-edge / 0.012), 15)
    sd = sd_rbox(P, Q, c.w / 2, c.h / 2, c.w / 2 - 0.016, c.h / 2 - 0.016, 0.012)
    gap = cov(np.abs(sd) - 0.0016, e)
    h = -0.0025 * gap + 0.0015 * cov(sd, e)                                     # door stands proud of the frame
    dark = gap
    galv = np.zeros(P.shape)
    for zq in (0.11, 0.39):                                                      # hinges
        hd = sd_rbox(P, Q, 0.016, zq, 0.007, 0.028, 0.006)
        h = h + 0.005 * np.clip(-hd / 0.004, 0, 1)
        galv = np.maximum(galv, cov(hd, e))
    lv = (Q - 0.335) / 0.021                                                      # louvres
    li = np.floor(lv)
    inl = (li >= 0) & (li < 5) & (np.abs(P - 0.18) < 0.105)
    fr = lv - li
    slot = inl * cov(np.abs(fr - 0.30) - 0.16, 0.03) * cov(np.abs(P - 0.18) - 0.100, e)
    h = h + inl * 0.003 * (fr - 0.5) * cov(np.abs(P - 0.18) - 0.103, e) - 0.004 * slot
    dark = np.maximum(dark, slot)
    lab = cov(sd_rbox(P, Q, 0.15, 0.235, 0.075, 0.032, 0.004), e)               # blank plate with greeked bars
    bars = np.zeros(P.shape)
    for i, ln in enumerate((0.80, 0.80, 0.45)):
        bars = np.maximum(bars, cov(sd_rbox(P, Q, 0.09 + 0.06 * ln, 0.252 - i * 0.017, 0.06 * ln, 0.0038, 0.001), e))
    lock = np.hypot(P - 0.305, Q - 0.25)
    galv = np.maximum(galv, cov(lock - 0.015, e))
    h = h + 0.003 * cov(lock - 0.015, e) - 0.003 * cov(sd_rbox(P, Q, 0.305, 0.25, 0.0025, 0.008, 0.001), e)
    dark = np.maximum(dark, cov(sd_rbox(P, Q, 0.305, 0.25, 0.0025, 0.008, 0.001), e))
    band = cov(sd_rbox(P, Q, c.w / 2, 0.075, c.w / 2 - 0.03, 0.028, 0.003), e)   # hazard stripes
    stripe = (np.floor((P + Q) / 0.028) % 2 == 0)
    sn = fbm(P3 * np.array((1.0, 0.07, 1.0)), 42.0, 3, 9)
    streak = smoothstep(0.45, 0.72, sn) * np.clip(Q / c.h - 0.1, 0, 1) * 0.35
    keep = (1 - chip) * (1 - dark)
    ov = {"dark": dark, "galv": np.clip(galv * (1 - dark) + chip * (1 - rust) * (1 - dark) * (1 - galv), 0, 1), "rust": chip * rust * (1 - dark) * (1 - galv) + streak * keep * (1 - galv) * (1 - lab),
          "white": lab * (1 - bars) * keep * (1 - galv), "black": (lab * bars + band * (1 - stripe)) * keep * (1 - galv), "yellow": band * stripe * keep * (1 - galv) * (1 - lab)}
    return dict(h=h - 0.0003 * chip, base="grey", ov=ov, ao=1 - 0.5 * gap, rough=(fine - 0.5) * 0.10)


def p_cab_side(c, P, Q, e):
    P3 = plane3(P, Q, 18)
    edge = np.minimum(np.minimum(P, c.w - P), np.minimum(Q, c.h - Q))
    chip, rust, fine = wear(P3, 1.0 + 1.6 * np.exp(-edge / 0.012), 19)
    sn = fbm(P3 * np.array((1.0, 0.07, 1.0)), 42.0, 3, 9)
    streak = smoothstep(0.42, 0.70, sn) * np.clip(Q / c.h, 0, 1) * 0.45
    d = np.hypot(P - 0.10, Q - 0.31)                                              # boss under the lever hub
    boss = cov(d - 0.05, e)
    h = 0.002 * boss - 0.0003 * chip
    ov = {"galv": chip * (1 - rust), "rust": chip * rust + streak * (1 - chip) + 0.4 * np.exp(-np.clip(0.31 - Q, 0, None) / 0.12) * (Q < 0.31) * np.exp(-((P - 0.10) / 0.03) ** 2) * (1 - chip)}
    return dict(h=h, base="grey", ov=ov, rough=(fine - 0.5) * 0.10, ao=1 - 0.25 * np.exp(-np.clip(d - 0.036, 0, None) / 0.01))


def p_lever(c, P, Q, e):
    P3 = plane3(P, Q, 25)
    chip, rust, fine = wear(P3, 1.5, 27)
    grip = smoothstep(0.5 * c.w - e, 0.5 * c.w + e, P)
    ribs = grip * 0.0012 * np.sin(P * TAU / 0.012)
    ov = {"black": grip, "galv": chip * (1 - rust) * (1 - grip), "rust": chip * rust * (1 - grip)}
    return dict(h=ribs - 0.0003 * chip * (1 - grip), base="yellow", ov=ov, rough=(fine - 0.5) * 0.08)


def p_cable(c, P, Q, e):
    P3 = tube3(P, Q, c.h)
    fine = fbm(P3, 30.0, 3, 33)
    per = 0.5
    t = np.abs((P / per - np.floor(P / per)) - 0.5) * per
    tie = cov(t - 0.011, e)
    h = 0.0015 * tie
    if c.kw.get("ribs"):
        h = h + 0.0016 * np.sin(P * TAU / 0.016) * (1 - tie)
    return dict(h=h, base="black", ov={"galv": 0.9 * tie}, rough=(fine - 0.5) * 0.14, dust=0.35 + 0.5 * fine, ao=1 - 0.2 * np.exp(-t / 0.02) * (1 - tie))


def p_rail(c, P, Q, e):
    P3 = plane3(P, Q, 37)
    g = galv_look(P3)
    per = 0.10
    px = (P / per - np.floor(P / per) - 0.5) * per
    slot = cov(np.hypot(np.maximum(np.abs(px) - 0.014, 0), Q - c.h / 2) - 0.007, e)
    return dict(h=-0.003 * slot, base="galv", ov={"dark": slot, "zincox": g["ox"] * (1 - slot)}, alb=g["alb"], rough=g["rough"])


def p_radome(c, P, Q, e):
    Rr = c.w / 2
    x, y = P - Rr, Q - Rr
    rho = np.hypot(x, y) / Rr
    P3 = plane3(P, Q, 44)
    fine = fbm(P3, 30.0, 3, 45)
    seam = cov(np.abs(rho - 0.935) - 0.006, 0.004)
    rim = smoothstep(0.935, 0.945, rho)
    ang = np.arctan2(y, x)
    k = np.round(ang / TAU * 16)
    d = np.hypot(x - 0.968 * Rr * np.cos(k * TAU / 16), y - 0.968 * Rr * np.sin(k * TAU / 16))
    riv = cov(d - 0.008, e)
    sn = fbm(P3 * np.array((1.0, 0.06, 1.0)), 34.0, 3, 9)
    streak = smoothstep(0.45, 0.72, sn) * np.clip(1.1 - Q / c.h, 0, 1) * (1 - rim)
    yel = fbm(P3, 3.0, 3, 61)
    ov = {"galv": rim * (1 - seam), "dark": 0.7 * seam, "rust": 0.28 * streak + 0.25 * rim * smoothstep(0.5, 0.7, fine)}
    return dict(h=-0.002 * seam + 0.002 * riv, base="radome", ov=ov, alb=1 - 0.10 * yel * (1 - rim), rough=(fine - 0.5) * 0.08, dust=0.3 * (1 - rim))


def p_dishback(c, P, Q, e):
    Rr = c.w / 2
    x, y = P - Rr, Q - Rr
    rho = np.hypot(x, y) / Rr
    ang = np.arctan2(y, x)
    P3 = plane3(P, Q, 52)
    chip, rust, fine = wear(P3, 0.8, 53)
    hub = cov(rho - 0.27, 0.01)
    da = (ang / TAU * 8 - np.round(ang / TAU * 8)) * TAU / 8 * rho * Rr          # distance to the nearest of 8 ribs
    rib = np.exp(-(da / 0.012) ** 2) * smoothstep(0.28, 0.33, rho) * (1 - smoothstep(0.92, 0.97, rho))
    ov = {"galv": np.clip(hub + chip * (1 - rust) * (1 - hub), 0, 1), "rust": chip * rust * (1 - hub)}
    return dict(h=0.006 * rib - 0.0003 * chip, base="grey", ov=ov, rough=(fine - 0.5) * 0.10, ao=1 - 0.25 * np.exp(-np.abs(rho - 0.27) / 0.03))


def p_shroud(c, P, Q, e):
    P3 = plane3(P, Q, 57)
    chip, rust, fine = wear(P3, 1.1, 58)
    band = smoothstep(c.h - 0.022, c.h - 0.020, Q)
    sn = fbm(P3 * np.array((0.06, 1.0, 1.0)), 30.0, 3, 9)
    ov = {"galv": np.clip(band + chip * (1 - rust) * (1 - band), 0, 1), "rust": chip * rust * (1 - band) + 0.25 * smoothstep(0.5, 0.75, sn) * (1 - band) * (1 - chip)}
    return dict(h=0.0015 * band - 0.0003 * chip, base="grey", ov=ov, rough=(fine - 0.5) * 0.10, ao=1 - 0.3 * np.exp(-Q / 0.02))


def p_panel(c, P, Q, e):                   # around the section: front 0-0.17 | side | back 0.25-0.42 | side
    P3 = plane3(P, Q, 63)
    fine = fbm(P3, 30.0, 3, 64)
    back = cov(np.abs(P - 0.335) - 0.085, e)
    cap = 1 - smoothstep(0.055, 0.057, Q)
    seam = np.maximum(cov(np.abs(P - 0.25) - 0.0015, e), cov(np.abs(P - 0.42) - 0.0015, e))
    seam = np.maximum(seam, cov(np.abs(Q - 0.057) - 0.0015, e))
    pad = np.zeros(P.shape)
    for zq in (0.22, 0.88):
        pad = np.maximum(pad, cov(sd_rbox(P, Q, 0.335, zq, 0.05, 0.035, 0.005), e))
    sn = fbm(P3 * np.array((1.0, 0.05, 1.0)), 40.0, 3, 9)
    streak = smoothstep(0.45, 0.72, sn) * np.clip(Q / c.h, 0, 1) * 0.30
    chip, rust, _ = wear(P3, 0.9, 66)
    ov = {"grey": np.clip(back + cap, 0, 1) * (1 - pad) * (1 - seam), "galv": pad, "dark": 0.8 * seam * (1 - pad), "rust": (streak + 0.6 * chip * back) * (1 - pad) * (1 - seam)}
    return dict(h=-0.0015 * seam + 0.004 * pad, base="radome", ov=ov, rough=(fine - 0.5) * 0.08, dust=0.25)


def p_grate(c, P, Q, e):                   # deck sector: Q = 0 at the outer edge, bars run along the edge
    P3 = plane3(P, Q, 71)
    g = galv_look(P3)
    fb = Q / 0.034 - np.floor(Q / 0.034)
    fc = P / 0.098 - np.floor(P / 0.098)
    bar = np.maximum(cov(np.abs(fb - 0.5) - 0.13, 0.05), cov(np.abs(fc - 0.5) - 0.045, 0.02))
    bar = np.maximum(bar, 1 - smoothstep(0.030, 0.032, Q))
    hole = 1 - bar
    return dict(h=-0.004 * hole, base="galv", ov={"dark": hole, "zincox": g["ox"] * bar, "rust": 0.25 * bar * smoothstep(0.55, 0.75, fbm(P3, 9.0, 3, 5))},
                alb=g["alb"], rough=g["rough"], ao=1 - 0.5 * hole)


PAINT = {"tube": p_tube, "plain": p_plain, "galv": p_galv, "ptop": p_ptop, "drum": p_drum, "cab_front": p_cab_front, "cab_side": p_cab_side,
         "lever": p_lever, "cable": p_cable, "rail": p_rail, "radome": p_radome, "dishback": p_dishback, "shroud": p_shroud,
         "panel": p_panel, "grate": p_grate}


def make_textures(ao_bake):
    SS = args.ss
    N = TEX * SS
    f4 = np.float32
    SU, SV = np.zeros((N, N), f4), np.zeros((N, N), f4)
    AO, ALB, RGH, DUST = np.ones((N, N), f4), np.ones((N, N), f4), np.zeros((N, N), f4), np.zeros((N, N), f4)
    W = {k: np.zeros((N, N), f4) for k in PAL}
    W["galv"][:] = 1.0
    pad = (PAD - 1) * SS
    for c in CHARTS.values():
        x0, y0, x1, y1 = [v * SS for v in c.rect]
        ys, xs = slice(max(y0 - pad, 0), min(y1 + pad, N)), slice(max(x0 - pad, 0), min(x1 + pad, N))
        yy, xx = np.mgrid[ys, xs]
        P = np.clip((xx + 0.5 - x0) / (x1 - x0), 0, 1) * c.w
        Q = np.clip((yy + 0.5 - y0) / (y1 - y0), 0, 1) * c.h
        e = 0.5 * c.h / (y1 - y0)
        r = PAINT[c.paint](c, P, Q, e)
        h = r["h"] + np.zeros(P.shape)
        SU[ys, xs] = np.gradient(h, axis=1) / (c.w / (x1 - x0))
        SV[ys, xs] = np.gradient(h, axis=0) / (c.h / (y1 - y0))
        cav = np.clip((blur(h, 2 * SS) - h) / 0.002, 0, 1)
        AO[ys, xs] = (r.get("ao", 1.0) + np.zeros(P.shape)) * (1 - 0.5 * cav)
        ALB[ys, xs] = r.get("alb", 1.0) + np.zeros(P.shape)
        RGH[ys, xs] = r.get("rough", 0.0) + np.zeros(P.shape)
        DUST[ys, xs] = r.get("dust", 0.0) + np.zeros(P.shape)
        tot = np.zeros(P.shape)
        for k in PAL:
            W[k][ys, xs] = 0.0
        for k, v in r["ov"].items():
            v = np.clip(v + np.zeros(P.shape), 0, 1)
            v = np.minimum(v, 1 - tot)
            W[k][ys, xs] = v
            tot = tot + v
        W[r["base"]][ys, xs] += 1 - tot

    def down(a):
        return a.reshape(TEX, SS, TEX, SS, *a.shape[2:]).mean(axis=(1, 3), dtype=np.float64)

    nrm = np.stack([-np.clip(SU, -4, 4), -np.clip(SV, -4, 4), np.ones((N, N), f4)], axis=-1)
    nrm = nrm / np.linalg.norm(nrm, axis=-1, keepdims=True)
    nrm = down(nrm)
    nrm = nrm / np.linalg.norm(nrm, axis=-1, keepdims=True)
    ao = np.clip(down(AO), 0, 1)
    if ao_bake is not None:
        ao = ao * np.clip(0.25 + 0.75 * ao_bake, 0, 1)
    w = {k: down(a) for k, a in W.items()}
    alb = sum(w[k][..., None] * srgb2lin(PAL[k][0]) for k in PAL) * down(ALB)[..., None]
    rough = sum(w[k] * PAL[k][1] for k in PAL) + down(RGH)
    metal = sum(w[k] * PAL[k][2] for k in PAL)
    d = np.clip(down(DUST), 0, 1) * 0.30
    alb = alb + (srgb2lin((104, 98, 88)) - alb) * d[..., None]
    rough = rough + d * 0.25
    metal = metal * (1 - d)
    alb = alb * (0.45 + 0.55 * ao ** 1.1)[..., None]
    paths = [os.path.join(TEXDIR, "antenna2026_%s.png" % t) for t in ("baseColor", "orm", "normal")]
    write_png(paths[0], lin2srgb(alb))
    write_png(paths[1], np.stack([ao, np.clip(rough, 0.05, 1), np.clip(metal, 0, 1)], axis=-1))
    write_png(paths[2], nrm * 0.5 + 0.5)
    log("textures %d x %d written" % (TEX, TEX))
    return paths


def bake_ao(P):
    """Cycles AO of the assembled LOD0 mast into the atlas.  Only the first user of every chart is a bake target;
    all the other geometry (and the deck) only casts occlusion."""
    sc = bpy.context.scene
    reps, occs = [], []
    for p in P.values():
        for want, lst in ((1, reps), (0, occs)):
            bm = bmesh.new()
            bm.from_mesh(p.ob.data)
            lay = bm.faces.layers.int["rep"]
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[lay] != want], context="FACES")
            if not bm.faces:
                bm.free()
                continue
            bmesh.ops.translate(bm, verts=bm.verts[:], vec=p.pivot)
            me = bpy.data.meshes.new("bk")
            bm.to_mesh(me)
            bm.free()
            ob = bpy.data.objects.new("bk", me)
            sc.collection.objects.link(ob)
            lst.append(ob)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, radius=4.0, segments=24)
    me = bpy.data.meshes.new("deck")
    bm.to_mesh(me)
    bm.free()
    deck = bpy.data.objects.new("deck", me)
    sc.collection.objects.link(deck)

    def join(lst, name):
        bpy.ops.object.select_all(action="DESELECT")
        for o in lst:
            o.select_set(True)
        bpy.context.view_layer.objects.active = lst[0]
        bpy.ops.object.join()
        lst[0].name = name
        return lst[0]

    rep, occ = join(reps, "BakeRep"), join(occs, "BakeOcc")
    for p in P.values():
        p.ob.hide_render = True
    A.setup(TEX=TEX, SS=1)
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    world = bpy.data.worlds.new("W")
    sc.world = world
    world.light_settings.distance = 0.45
    mat = A.make_lp_bake_material()
    rep.data.materials.append(mat)
    arr = A.bake(rep, mat, [], "ao", "AO", args.ao_samples, margin=6)
    ao = np.where(arr[..., 3] > 0.5, arr[..., 0], 1.0)
    ao = blur(ao, 1)
    for o in (rep, occ, deck):
        bpy.data.objects.remove(o, do_unlink=True)
    for p in P.values():
        p.ob.hide_render = False
    return np.clip(ao, 0, 1)


def emissive(name, base, emit, strength=1.0):
    mat = bpy.data.materials.new(name)
    nt, bsdf = A.clear_nodes(mat)
    bsdf.inputs["Base Color"].default_value = (*base, 1)
    bsdf.inputs["Roughness"].default_value = 0.18
    bsdf.inputs["Emission Color"].default_value = (*emit, 1)
    bsdf.inputs["Emission Strength"].default_value = strength
    mat.use_backface_culling = True
    return mat


def export(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_render = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
                              export_tangents=True, export_normals=True, export_texcoords=True, export_materials="EXPORT",
                              export_image_format="AUTO", export_vertex_color="NONE", export_cameras=False, export_animations=False,
                              export_extras=False)
    log("wrote", path, "%.2f MB" % (os.path.getsize(path) / 1e6))


def g3(v):                                 # Blender (x, y, z) -> glTF (x, z, -y)
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


def main():
    A.reset_scene()
    A.setup(NAME="antenna2026")
    dens = pack_charts()
    P0 = build(0)
    P1 = build(1)
    t0, t1 = sum(p.tris for p in P0.values()), sum(p.tris for p in P1.values())
    log("triangles: lod0 %d  lod1 %d" % (t0, t1))
    assert t0 <= 6000, "triangle budget exceeded"
    ao = None
    if not args.no_ao:
        for p in P1.values():
            p.ob.hide_render = True
        try:
            ao = bake_ao(P0)
        except Exception as ex:                                    # the painted textures still stand on their own
            log("AO bake failed, continuing without it:", ex)
        for p in P1.values():
            p.ob.hide_render = False
    tex = make_textures(ao)
    mats = {"Body": A.make_body_material(tex[0], tex[1], tex[2]),
            "Beacon": emissive("Beacon", (0.55, 0.02, 0.02), (1.0, 0.06, 0.03)),
            "Signal": emissive("Signal", (0.02, 0.30, 0.08), (0.20, 1.0, 0.35))}
    cut = ANCHOR["cut_point"]
    for li, P in enumerate((P0, P1)):
        for p in P.values():
            p.ob.data.materials.append(mats[p.mat])
        for o in bpy.data.objects:
            if not o.name.startswith("x_"):
                o.name = "x_" + o.name
        root = bpy.data.objects.new("Antenna", None)
        bpy.context.scene.collection.objects.link(root)
        cp = bpy.data.objects.new("CutPoint", None)
        bpy.context.scene.collection.objects.link(cp)
        cp.parent = root
        cp.location = cut
        cp.empty_display_size = 0.1
        for p in P.values():
            p.ob.name = p.name
            p.ob.data.name = p.name
            if p.parent == "Antenna":
                p.ob.parent = root
        export(os.path.join(OUT, "antenna2026%s.glb" % ("" if li == 0 else "_lod1")), [root, cp] + [p.ob for p in P.values()])
        root.name, cp.name = "x_root%d" % li, "x_cut%d" % li
        for p in P.values():
            p.ob.name = "x_%d_%s" % (li, p.name)
            p.ob.data.name = "x_%d_%s" % (li, p.name)

    nodes = [{"name": "Antenna", "parent": None, "pivot": [0, 0, 0], "kind": "root", "breakable": False},
             {"name": "CutPoint", "parent": "Antenna", "pivot": g3(cut), "kind": "interaction", "breakable": False,
              "note": "empty node 3 cm in front of the cabinet door at lever height: where the player stands / where to draw the prompt"}]
    for name, p in P0.items():
        par = P0.get(p.parent)
        lo, hi = p.lo, p.hi
        nodes.append({
            "name": name, "parent": p.parent, "kind": p.kind, "material": p.mat, "breakable": p.breakable,
            "pivot": g3(p.pivot), "translation": g3(p.pivot - (par.pivot if par else Vector((0, 0, 0)))),
            "bounds_min": [round(float(lo[0]), 4), round(float(lo[2]), 4), round(float(-hi[1]), 4)],
            "bounds_max": [round(float(hi[0]), 4), round(float(hi[2]), 4), round(float(-lo[1]), 4)],
            "break_dir": g3(p.out.normalized()) if p.out.length > 0 else None,
            "triangles": p.tris, "triangles_lod1": P1[name].tris, "note": p.note,
        })
    spec = {
        "name": "antenna2026",
        "description": "Broadcast / telecom mast for the top of the future tower: base collar, four bolted lattice segments in red / white "
                       "bands, work platform, three drum dishes, three sector panels, cable ladder, top pole with the red warning bulb, and "
                       "a switch cabinet at the foot where the player cuts the signal. Original design, no logos or text.",
        "units": "meters",
        "convention": {"up": "+Y", "front": "+Z (the cabinet / CutPoint side)", "origin": "centre of the collar's underside = the deck the mast stands on",
                       "node_transforms": "translation only: every node's translation is its pivot relative to the parent; no rotation, no scale",
                       "coordinates_in_this_file": "pivot, bounds_min / bounds_max and anchors are in the root (Antenna) space, glTF axes"},
        "height": Z_TOP,
        "scale_guidance": "native height 10.0 m; meant to be used at 0.8x - 1.2x (8 - 12 m). The collar's base plate has radius 0.74 m (the footprint), "
                          "the platform reaches 0.98 m at y = 4.36 m and the largest dish reaches max_radius, all inside the tower's top tier (radius 1.45 m).",
        "footprint_radius": 0.74,
        "max_radius": round(max(p.rmax for p in P0.values()), 3),
        "max_radius_node": max(P0.values(), key=lambda p: p.rmax).name,
        "heights": {"collar_top": H_COLLAR, **{s[0] + "_foot": s[1] for s in SEG}, "platform_deck": Z_DECK, "Segment_4_foot": Z_POLE0,
                    "beacon_base": Z_BULB0, "beacon_centre": 9.815, "top": Z_TOP},
        "interaction": {
            "cut_point": g3(cut), "cut_point_facing": [0, 0, 1],
            "suggested_trigger_radius": 1.1,
            "reach_note": "the player stands on the deck (y = 0) in front of the collar plate (radius 0.74 m); CutPoint is 0.74 m above the deck and "
                          "0.50 m from the axis, so it is within reach of a 1.0 m figure standing at radius 1.0 m",
            "anchors": {k: g3(v) for k, v in ANCHOR.items()},
            "suggested_sequence": ["hold: rotate Lever about +X towards +100 deg (pivot = hinge), fade Signal's emission",
                                   "cut: detach Cable_Feed (it swings from its upper end), switch Signal off or to red",
                                   "break: release nodes from the top down or by kind -- Panel_*, Dish_*, Cable_*, Platform_0, then Segment_4..Segment_1 "
                                   "(a child goes with its parent until it is released; Object3D.attach keeps its world pose)",
                                   "Beacon is a separate emissive node at the very top: keep it lit, or let it be the last thing to go"],
        },
        "nodes": nodes,
        "materials": {"Body": "baseColor + normal + ORM atlas", "Beacon": "untextured emissive red (emissiveFactor 1.0, 0.06, 0.03)",
                      "Signal": "untextured emissive green (emissiveFactor 0.2, 1.0, 0.35)"},
        "triangles": {"total": t0, "by_node": {n: p.tris for n, p in P0.items()}},
        "triangles_lod1": {"total": t1},
        "triangle_budget": 6000,
        "texture_size": [TEX, TEX],
        "texel_density_px_per_m": round(dens, 1),
        "textures": ["textures/antenna2026_baseColor.png", "textures/antenna2026_normal.png", "textures/antenna2026_orm.png"],
        "texture_notes": "ORM = occlusion R, roughness G, metallic B; normal is OpenGL (+Y); tangents exported. Repeated members share atlas "
                         "charts (all red legs one chart, all dishes one set, ...). Ambient occlusion: %s." % ("Cycles bake of the assembled mast x painted cavities" if ao is not None else "painted only"),
        "files": {"lod0": "antenna2026.glb", "lod1": "antenna2026_lod1.glb"},
    }
    with open(os.path.join(OUT, "antenna2026.json"), "w") as fh:
        json.dump(spec, fh, indent=2)
    log("done: height %.2f m, lod0 %d tris, lod1 %d tris" % (Z_TOP, t0, t1))


main()
