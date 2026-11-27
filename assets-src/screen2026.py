# screen2026.py -- thin-bezel flat and curved monitors for the "future" video tower (generic, brand-free)
#
#   blender -b --factory-startup -P screen2026.py -- --out <dir> [--only flat27,curved34] [--tex 512]
#
# Six variants share ONE 512 x 512 texture set per colour (a hand-laid trim sheet, not a per-model atlas):
#   flat24 / flat27 / flat32   16:9 panels (23.8", 27", 31.5" active diagonal)
#   flat27p                    the 27" panel built upright (9:16)
#   curved34                   34" 21:9 ultrawide, 1800R
#   curved49                   49" 32:9 super-ultrawide, 1800R
# Every variant: Body (baked trim sheet, graphite or silver) + Screen (placeholder, UV 0..1 = active area)
# + Glow (status light bar in the lower border) + Mount (optional VESA-style plate and arm stub).
#
# The panel is modelled flat in "panel space" (s = along the width, d = depth behind the front glass, z = up),
# cut at the arc stations and bent about a vertical axis in front of the screen (curved variants only).
# The driver housing and the mount stay rigid.  Blender space: X right, Z up, front faces -Y.
# Writes screen2026_<variant>_<colour>[_lod1].glb, textures/screen2026_*.png, screen2026.json.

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
from assetlib import log, smoothstep, srgb2lin, lin2srgb, write_png, blur, fbm

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
ap.add_argument("--only", default="")
ap.add_argument("--tex", type=int, default=512)
ap.add_argument("--ss", type=int, default=4, help="texture supersampling")
args = ap.parse_args(argv)
OUT = os.path.abspath(args.out)
TEXDIR = os.path.join(OUT, "textures")
os.makedirs(TEXDIR, exist_ok=True)
A.setup(NAME="screen2026")

# ---- the family --------------------------------------------------------------------------------------
# AW x AH = active area (for curved panels AW is the arc length = the width of the unrolled panel)
VARIANTS = {
    "flat24": dict(kind="flat", AW=0.5270, AH=0.2964, inch=23.8, aspect="16:9", label='24"-class 16:9'),
    "flat27": dict(kind="flat", AW=0.5977, AH=0.3362, inch=27.0, aspect="16:9", label='27"-class 16:9'),
    "flat32": dict(kind="flat", AW=0.6974, AH=0.3923, inch=31.5, aspect="16:9", label='32"-class 16:9'),
    "flat27p": dict(kind="flat", AW=0.3362, AH=0.5977, inch=27.0, aspect="9:16", label='27"-class portrait 9:16'),
    "curved34": dict(kind="curved", AW=0.7970, AH=0.3336, inch=34.0, aspect="21:9 (43:18)", R=1.8, segs=12, segs1=6,
                     label='34"-class 21:9 ultrawide, 1800R'),
    "curved49": dict(kind="curved", AW=1.1981, AH=0.3370, inch=49.0, aspect="32:9", R=1.8, segs=16, segs1=8,
                     label='49"-class 32:9 super-ultrawide, 1800R'),
}
COLOURS = ("graphite", "silver")
BUDGET = {"flat": (300, 120), "curved": (600, 300)}

BZ = 0.0050            # visible border around the picture: RIMW of chassis rim + black matrix under the glass
RIMW = 0.0015
CC = 0.0030            # corner cut of the outline in the front view
CH = 0.0040            # 45 degree chamfer of the rear edge
TH_FLAT, TH_CURVED = 0.0090, 0.0120                # panel thickness at the edge
HW, HH, HD, HT = 0.260, 0.190, 0.024, 0.022        # driver housing: footprint, height above the back, taper
FW, FH = HW - 2 * HT, HH - 2 * HT                  # its flat rear face
SL = math.hypot(HT, HD)                            # slant width of its sides
SK = 0.025                                         # contact-shadow skirt around the housing
MP, MT = 0.124, 0.0028                             # mount plate (VESA 100 pattern), height above the housing face
STUB, STUB_L = 0.050, 0.030                        # square arm stub behind the plate
GLW, GLH = 0.060, 0.0018                           # status light bar

# ---- trim sheet layout (pixels at 512, origin bottom-left) -------------------------------------------
REG = {
    "hface": (4, 4, 356, 244),        # housing rear face          FW x FH
    "back": (364, 4, 508, 148),       # plain back shell           stretched
    "skirt": (364, 156, 492, 196),    # shell next to the housing  stretched x SK
    "frame": (364, 204, 492, 244),    # front border               stretched x BZ   (v 0 = outer edge)
    "htop": (4, 252, 420, 302),       # housing top slope          HW x SL          (v 0 = at the back shell)
    "rim": (428, 252, 508, 284),      # side wall of the panel     stretched        (v 0 = front)
    "hbot": (4, 310, 420, 360),       # housing bottom slope (ports)
    "chamf": (428, 310, 508, 334),    # rear chamfer               stretched
    "medge": (428, 340, 508, 360),    # mount edges and arm stub   stretched
    "hside": (4, 368, 308, 418),      # housing left / right slope HH x SL
    "mface": (380, 372, 504, 496),    # mount plate                MP x MP
}
REG_SIZE = {"hface": (FW, FH), "back": (None, None), "skirt": (None, SK), "frame": (None, BZ), "htop": (HW, SL),
            "rim": (None, 0.005), "hbot": (HW, SL), "chamf": (None, 0.0057), "medge": (None, None),
            "hside": (HH, SL), "mface": (MP, MP)}
BASE = 512.0


def R(name, a, b):
    x0, y0, x1, y1 = REG[name]
    return ((x0 + a * (x1 - x0)) / BASE, (y0 + b * (y1 - y0)) / BASE)


# ======================================================================================================
# textures: analytic height field -> normal / cavity, class masks -> colour / roughness / metal
# ======================================================================================================
PALETTE = {
    # class: graphite (sRGB, rough, metal), silver (sRGB, rough, metal)
    "shell": (((30, 31, 34), 0.62, 0.00), ((184, 186, 190), 0.46, 0.55)),     # matte back cover
    "rim": (((62, 64, 69), 0.34, 0.90), ((206, 208, 212), 0.30, 0.95)),       # anodised edge band
    "glass": (((3, 3, 4), 0.07, 0.00), ((3, 3, 4), 0.07, 0.00)),              # black matrix under the cover glass
    "dark": (((2, 2, 2), 0.90, 0.00), ((5, 5, 5), 0.90, 0.00)),
    "metal": (((150, 152, 150), 0.34, 0.90), ((168, 170, 170), 0.32, 0.90)),  # threaded inserts, bolt heads
    "port": (((92, 95, 100), 0.40, 0.80), ((100, 103, 108), 0.40, 0.80)),
    "mount": (((38, 40, 44), 0.50, 0.65), ((44, 46, 50), 0.48, 0.70)),        # powder-coated steel
}


def sd_rbox(x, z, cx, cz, hw, hh, r):
    dx = np.abs(x - cx) - (hw - r)
    dz = np.abs(z - cz) - (hh - r)
    return np.hypot(np.maximum(dx, 0), np.maximum(dz, 0)) + np.minimum(np.maximum(dx, dz), 0) - r


def make_textures():
    T, SS = args.tex, args.ss
    N = T * SS
    k = T / BASE                               # region rectangles scale with the texture size
    Hh = np.zeros((N, N))
    SU, SV = np.zeros((N, N)), np.zeros((N, N))
    AO = np.ones((N, N))
    W = {c: np.zeros((N, N)) for c in PALETTE if c != "shell"}
    DUST = np.zeros((N, N))
    pad = 4 * SS

    def region(name, painter):
        x0, y0, x1, y1 = [int(round(v * k * SS)) for v in REG[name]]
        Lu, Lv = REG_SIZE[name]
        ys, xs = slice(max(y0 - pad, 0), min(y1 + pad, N)), slice(max(x0 - pad, 0), min(x1 + pad, N))
        yy, xx = np.mgrid[ys, xs]
        a = np.clip((xx + 0.5 - x0) / (x1 - x0), 0, 1)
        b = np.clip((yy + 0.5 - y0) / (y1 - y0), 0, 1)
        e = 0.5 * (Lv or Lu or 0.1) / (y1 - y0)                 # half a supersample, metres
        P = a * Lu if Lu else a
        Q = b * Lv if Lv else b
        h, w, ao, dust = painter(P, Q, e)
        h = h + np.zeros(P.shape)
        Hh[ys, xs] = h
        if Lu:
            SU[ys, xs] = np.gradient(h, axis=1) / (Lu / (x1 - x0))
        if Lv:
            SV[ys, xs] = np.gradient(h, axis=0) / (Lv / (y1 - y0))
        cav = np.clip((blur(h, 3 * SS) - h) / 0.0012, 0, 1)
        AO[ys, xs] = (ao + np.zeros(P.shape)) * (1 - 0.55 * cav)
        for c in W:
            W[c][ys, xs] = np.clip(w.get(c, 0.0) + np.zeros(P.shape), 0, 1)
        DUST[ys, xs] = dust

    def cover(sd, e):
        return 1 - smoothstep(-e, e, sd)

    def p_frame(P, Q, e):
        r = 0.0006
        t = np.clip(1 - Q / r, 0, 1)
        h = -r * (1 - np.sqrt(np.clip(1 - t * t, 0, 1)))                    # rounded outer edge of the rim
        gap = 1 - smoothstep(0.00007, 0.00016, np.abs(Q - RIMW))            # shadow gap between rim and glass
        glass = smoothstep(RIMW - e, RIMW + e, Q)
        return h - 0.0003 * gap, dict(rim=(1 - glass) * (1 - gap), glass=glass * (1 - gap), dark=gap), 1 - 0.5 * gap, 0.0

    def p_rim(P, Q, e):
        q = Q / 0.005
        seam = 1 - smoothstep(0.025, 0.055, np.abs(q - 0.56))               # metal band / back cover parting line
        band = 1 - smoothstep(0.55, 0.57, q)
        return -0.00025 * seam, dict(rim=band * (1 - seam), dark=0.85 * seam), 1 - 0.45 * seam, 0.0

    def p_plain(P, Q, e):
        return 0.0, {}, 1.0, 0.0

    def p_skirt(P, Q, e):
        return 0.0, {}, 1 - 0.50 * np.exp(-Q / 0.006), 0.0

    def p_hface(P, Q, e):
        x, z = P - FW / 2, Q - FH / 2
        sd = sd_rbox(x, z, 0, 0, MP / 2 + 0.002, MP / 2 + 0.002, 0.006)     # recess the mount plate drops into
        h = -0.0012 * smoothstep(0, 1, np.clip(-sd / 0.0012, 0, 1))
        metal, dark = 0.0, 0.0
        for sx in (-0.05, 0.05):
            for sz in (-0.05, 0.05):
                d = np.hypot(x - sx, z - sz)
                ring, hole = cover(d - 0.0050, e), cover(d - 0.0027, e)
                h = h + 0.0005 * ring * (1 - hole) - 0.0030 * hole
                metal, dark = metal + ring * (1 - hole), dark + hole
        ax = np.abs(x)
        vx, vw, vh, pitch = 0.0875, 0.0150, 0.0590, 0.0045                    # two blocks of fine slots
        h = h - 0.0004 * smoothstep(0, 1, np.clip(-sd_rbox(ax, z, vx, 0, vw + 0.004, vh + 0.004, 0.004) / 0.0008, 0, 1))
        rows = int(2 * (vh - 0.001) / pitch)
        fr = (z + rows * pitch / 2) / pitch
        valid = (fr > 0) & (fr < rows)
        dz = (fr - np.floor(fr) - 0.5) * pitch
        dx = np.maximum(np.abs(ax - vx) - (vw - 0.0009), 0)
        slot = cover(np.hypot(dx, dz) - 0.0009, e) * valid
        h = h - 0.0022 * slot
        return h, dict(metal=metal, dark=dark + slot), 1.0, 0.0

    def p_htop(P, Q, e):
        x = P - HW / 2
        pitch, half = 0.0045, 0.0855
        fr = (x + half) / pitch
        valid = (fr > 0) & (fr < int(2 * half / pitch))
        dx = (fr - np.floor(fr) - 0.5) * pitch
        dz = np.maximum(np.abs(Q - 0.55 * SL) - (0.0075 - 0.0009), 0)
        slot = cover(np.hypot(dx, dz) - 0.0009, e) * valid
        dust = smoothstep(0.0, 1.0, Q / SL) * 0.6 + 0.2
        return -0.0022 * slot, dict(dark=slot), 1.0, dust

    def p_hbot(P, Q, e):
        x, z = P - HW / 2, Q - 0.50 * SL
        bay = sd_rbox(x, z, 0, 0, 0.088, 0.0095, 0.003)
        inb = np.clip(-bay / 0.0015, 0, 1)
        h = -0.0026 * smoothstep(0, 1, inb)
        port, dark = 0.0, 0.75 * cover(bay + 0.0008, e)
        for cx, hw, hh, r in ((-0.066, 0.0085, 0.0038, 0.0012), (-0.042, 0.0085, 0.0038, 0.0012), (-0.018, 0.0075, 0.0030, 0.0010),
                              (0.004, 0.0060, 0.0030, 0.0028), (0.028, 0.0045, 0.0045, 0.0044), (0.062, 0.0125, 0.0058, 0.0030)):
            body = cover(sd_rbox(x, z, cx, 0, hw, hh, r), e)
            slit = cover(sd_rbox(x, z, cx, 0, hw - 0.0013, hh - 0.0013, max(r - 0.0010, 0.0004)), e)
            h = h + 0.0009 * body - 0.0016 * slit
            port, dark = port + body * (1 - slit), np.maximum(dark * (1 - body), slit)
        return h, dict(port=port, dark=dark), 1.0, 0.0

    def p_mface(P, Q, e):
        x, z = P - MP / 2, Q - MP / 2
        edge = np.clip(-sd_rbox(x, z, 0, 0, MP / 2, MP / 2, 0.004) / 0.0008, 0, 1)
        h = -0.0008 * (1 - np.sqrt(np.clip(1 - (1 - edge) ** 2, 0, 1)))
        metal, dark = 0.0, 0.0
        for sx in (-0.05, 0.05):
            for sz in (-0.05, 0.05):
                d = np.hypot(x - sx, z - sz)
                head = cover(d - 0.0046, e)
                h = h + 0.0013 * head * np.sqrt(np.clip(1 - (d / 0.0062) ** 2, 0, 1)) - 0.0008 * cover(d - 0.0020, e)
                metal, dark = metal + head, dark + 0.6 * cover(d - 0.0020, e)
        for sz in (-0.036, 0.036):                                            # two keyhole slots
            dxs = np.maximum(np.abs(x) - 0.016, 0)
            slot = cover(np.hypot(dxs, z - sz) - 0.0030, e)
            h = h - 0.0022 * slot
            dark = dark + slot
        boss = np.clip(-sd_rbox(x, z, 0, 0, 0.032, 0.022, 0.004) / 0.0010, 0, 1)   # pressed boss the arm stub sits on
        h = h + 0.0008 * smoothstep(0, 1, boss)
        return h, dict(mount=1.0 - np.clip(metal + dark, 0, 1), metal=metal, dark=dark), 1.0, 0.0

    def p_medge(P, Q, e):
        return 0.0, dict(mount=1.0), 1.0, 0.0

    for name, fn in (("hface", p_hface), ("back", p_plain), ("skirt", p_skirt), ("frame", p_frame), ("htop", p_htop),
                     ("rim", p_rim), ("hbot", p_hbot), ("chamf", p_plain), ("medge", p_medge), ("hside", p_plain),
                     ("mface", p_mface)):
        region(name, fn)

    def down(a):
        return a.reshape(T, SS, T, SS, *a.shape[2:]).mean(axis=(1, 3))

    nrm = np.stack([-np.clip(SU, -4, 4), -np.clip(SV, -4, 4), np.ones((N, N))], axis=-1)
    nrm = nrm / np.linalg.norm(nrm, axis=-1, keepdims=True)
    nrm = down(nrm)
    nrm = nrm / np.linalg.norm(nrm, axis=-1, keepdims=True)
    ao = np.clip(down(AO), 0, 1)
    w = {c: down(a) for c, a in W.items()}
    dust = down(DUST)
    w["shell"] = np.clip(1.0 - sum(w.values()), 0, 1)

    yy, xx = np.mgrid[0:T, 0:T]
    P3 = np.stack([xx / T, yy / T, np.zeros((T, T))], axis=-1)
    lo, mid = fbm(P3, 5.0, 3, 7), fbm(P3, 40.0, 3, 19)
    paths = {"normal": os.path.join(TEXDIR, "screen2026_normal.png")}
    write_png(paths["normal"], nrm * 0.5 + 0.5)
    for ci, col in enumerate(COLOURS):
        alb = sum(w[c][..., None] * srgb2lin(PALETTE[c][ci][0]) for c in PALETTE)
        rough = sum(w[c] * PALETTE[c][ci][1] for c in PALETTE)
        metal = sum(w[c] * PALETTE[c][ci][2] for c in PALETTE)
        soft = w["shell"] + w["mount"]
        alb = alb * (1 + soft[..., None] * ((lo[..., None] - 0.5) * 0.10 + (mid[..., None] - 0.5) * 0.05))
        rough = rough + soft * ((lo - 0.5) * 0.08 + (mid - 0.5) * 0.05) + w["rim"] * (mid - 0.5) * 0.05
        d = dust * soft * (0.5 + 0.5 * mid)
        alb = alb + (srgb2lin((96, 92, 84)) - alb) * (d * 0.16)[..., None]
        rough = rough + d * 0.16
        alb = alb * (0.40 + 0.60 * ao ** 1.1)[..., None]
        bp = os.path.join(TEXDIR, "screen2026_%s_baseColor.png" % col)
        op = os.path.join(TEXDIR, "screen2026_%s_orm.png" % col)
        write_png(bp, lin2srgb(alb))
        write_png(op, np.stack([ao, np.clip(rough, 0.04, 1), np.clip(metal, 0, 1)], axis=-1))
        paths[col] = (bp, op)
    log("textures %d x %d written" % (T, T))
    return paths


# ======================================================================================================
# geometry
# ======================================================================================================
class Builder:
    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.cache = {}

    def vert(self, p, ns):
        key = (ns, round(p[0], 6), round(p[1], 6), round(p[2], 6))
        v = self.cache.get(key)
        if v is None:
            v = self.cache[key] = self.bm.verts.new(p)
        return v

    def face(self, pts, uvs, n, ns=0):
        f = self.bm.faces.new([self.vert(p, ns) for p in pts])
        for l, uv in zip(f.loops, uvs):
            l[self.uv].uv = uv
        f.normal_update()
        if f.normal.dot(Vector(n)) < 0:
            f.normal_flip()
        f.smooth = True
        return f

    def cut_and_bend(self, stations, Rc):
        bm = self.bm
        for s in stations:
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-6, plane_co=(s, 0, 0),
                                   plane_no=(1, 0, 0), clear_inner=False, clear_outer=False)
        for v in bm.verts:
            s, d, z = v.co
            v.co = ((Rc + d) * math.sin(s / Rc), (Rc + d) * math.cos(s / Rc) - Rc, z)
        self.cache = {}

    def finish(self, name):
        bm = self.bm
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        bm.normal_update()
        for e in bm.edges:
            if len(e.link_faces) == 2 and abs(e.calc_face_angle_signed(0.0)) > math.radians(30):
                e.smooth = False
        ob = A.bm_to_object(bm, name)
        bm.free()
        A.add_weighted_normals(ob, keep_sharp=True, apply=True)
        return ob


def outline(hw, z0, z1, c):
    """Rectangle with cut corners, counter-clockwise seen from the front; c = 0 gives four points."""
    if c <= 0:
        return [(-hw, z0), (hw, z0), (hw, z1), (-hw, z1)]
    return [(-hw + c, z0), (hw - c, z0), (hw, z0 + c), (hw, z1 - c), (hw - c, z1), (-hw + c, z1), (-hw, z1 - c), (-hw, z0 + c)]


def build_variant(v, lod):
    """-> dict of objects (Body, Screen, Glow, Mount) and the numbers the json needs.  lod 0 or 1."""
    AW, AH, curved = v["AW"], v["AH"], v["kind"] == "curved"
    TH = TH_CURVED if curved else TH_FLAT
    Rc = v.get("R")
    aw, hw = AW / 2, AW / 2 + BZ
    z0, z1 = 0.0, AH + 2 * BZ
    az0, az1 = BZ, BZ + AH
    zc = (z0 + z1) / 2
    cc, ch = (CC, CH) if lod == 0 else (0.0, 0.0)
    segs = (v["segs"] if lod == 0 else v["segs1"]) if curved else 1
    stations = [-aw + AW * i / segs for i in range(1, segs)]

    B = Builder()
    L1 = outline(hw, z0, z1, cc)
    n8 = len(L1)
    Act = [(-aw, az0), (aw, az0), (aw, az1), (-aw, az1)]

    def fuv(p):          # front border: v = distance from the outer rectangle
        s, z = p
        return R("frame", (s + hw) / (2 * hw), min(max(min(hw - abs(s), z - z0, z1 - z) / BZ, 0.0), 1.0))

    def fuv_side(p):
        s, z = p
        return R("frame", (z - z0) / (z1 - z0), min(max(min(hw - abs(s), z - z0, z1 - z) / BZ, 0.0), 1.0))

    def front(poly, side=False):
        B.face([(s, 0.0, z) for s, z in poly], [(fuv_side if side else fuv)(p) for p in poly], (0, -1, 0))

    g = GLW / 2
    gz0, gz1 = BZ / 2 - GLH / 2 + 0.0004, BZ / 2 + GLH / 2 + 0.0004
    Gl = [(-g, gz0), (g, gz0), (g, gz1), (-g, gz1)]
    if cc > 0:
        P = L1
        for poly, side in (([P[0], P[1], Gl[1], Gl[0]], False), ([P[1], Act[1], Gl[2], Gl[1]], False),
                           ([Act[1], Act[0], Gl[3], Gl[2]], False), ([Act[0], P[0], Gl[0], Gl[3]], False),
                           ([P[1], P[2], Act[1]], False), ([P[2], P[3], Act[2], Act[1]], True), ([P[3], P[4], Act[2]], False),
                           ([P[4], P[5], Act[3], Act[2]], False), ([P[5], P[6], Act[3]], False),
                           ([P[6], P[7], Act[0], Act[3]], True), ([P[7], P[0], Act[0]], False)):
            front(poly, side)
    else:
        P = L1
        front([P[0], P[1], Act[1], Act[0]])
        front([P[1], P[2], Act[2], Act[1]], True)
        front([P[2], P[3], Act[3], Act[2]])
        front([P[3], P[0], Act[0], Act[3]], True)

    # side wall, rear chamfer
    d_rim = TH - ch
    L3 = outline(hw - ch, z0 + ch, z1 - ch, max(cc - ch * 0.4142, 0.0005) if cc > 0 else 0.0)
    for i in range(n8):
        j = (i + 1) % n8
        a, b = L1[i], L1[j]
        nrm = (b[1] - a[1], 0.0, -(b[0] - a[0]))
        B.face([(a[0], 0, a[1]), (b[0], 0, b[1]), (b[0], d_rim, b[1]), (a[0], d_rim, a[1])],
               [R("rim", 0, 0), R("rim", 1, 0), R("rim", 1, 1), R("rim", 0, 1)], nrm)
        if ch > 0:
            a3, b3 = L3[i], L3[j]
            B.face([(a[0], d_rim, a[1]), (b[0], d_rim, b[1]), (b3[0], TH, b3[1]), (a3[0], TH, a3[1])],
                   [R("chamf", 0, 0), R("chamf", 1, 0), R("chamf", 1, 1), R("chamf", 0, 1)], (nrm[0], 1.0, nrm[2]))

    def buv(p):
        return R("back", (p[0] + hw) / (2 * hw), (p[1] - z0) / (z1 - z0))

    def back(poly):
        B.face([(s, TH, z) for s, z in poly], [buv(p) for p in poly], (0, 1, 0))

    kx, kz = HW / 2 + SK, HH / 2 + SK
    K = [(-kx, zc - kz), (kx, zc - kz), (kx, zc + kz), (-kx, zc + kz)]
    F = [(-HW / 2, zc - HH / 2), (HW / 2, zc - HH / 2), (HW / 2, zc + HH / 2), (-HW / 2, zc + HH / 2)]
    if lod == 0:
        Q = L3
        back([Q[0], Q[1], K[1], K[0]]), back([Q[1], Q[2], K[1]]), back([Q[2], Q[3], K[2], K[1]]), back([Q[3], Q[4], K[2]])
        back([Q[4], Q[5], K[3], K[2]]), back([Q[5], Q[6], K[3]]), back([Q[6], Q[7], K[0], K[3]]), back([Q[7], Q[0], K[0]])
        for i in range(4):
            j = (i + 1) % 4
            along = 0 if i % 2 == 0 else 1
            lo_, hi_ = (K[0][0], K[1][0]) if along == 0 else (K[0][1], K[3][1])
            poly = [K[i], K[j], F[j], F[i]]
            uvs = [R("skirt", (p[along] - lo_) / (hi_ - lo_), vv) for p, vv in zip(poly, (1, 1, 0, 0))]
            B.face([(s, TH, z) for s, z in poly], uvs, (0, 1, 0))
    else:
        back(L3)

    if curved:
        B.cut_and_bend(stations, Rc)
        d0 = TH - ((Rc + TH) * (1 - math.cos(HW / 2 / Rc)) + 0.0008)
    else:
        d0 = TH

    # driver housing (rigid, its own vertices so that nothing is smoothed across the inner corner)
    d1 = TH + HD
    Tp = [(-FW / 2, zc - FH / 2), (FW / 2, zc - FH / 2), (FW / 2, zc + FH / 2), (-FW / 2, zc + FH / 2)]
    for i, reg in enumerate(("hbot", "hside", "htop", "hside")):
        j = (i + 1) % 4
        poly = [(F[i], d0), (F[j], d0), (Tp[j], d1), (Tp[i], d1)]
        if i % 2 == 0:
            uvs = [R(reg, (p[0] + HW / 2) / HW, 0.0 if d == d0 else 1.0) for p, d in poly]
        else:
            uvs = [R(reg, (p[1] - (zc - HH / 2)) / HH, 0.0 if d == d0 else 1.0) for p, d in poly]
        nrm = ((0, 0.7, -0.7), (0.7, 0.7, 0), (0, 0.7, 0.7), (-0.7, 0.7, 0))[i]
        B.face([(p[0], d, p[1]) for p, d in poly], uvs, nrm, ns=1)
    B.face([(s, d1, z) for s, z in Tp], [R("hface", (s + FW / 2) / FW, (z - (zc - FH / 2)) / FH) for s, z in Tp], (0, 1, 0), ns=1)
    body = B.finish("Body")

    # mount: plate on the housing face + arm stub
    M = Builder()
    m, st = MP / 2, STUB / 2
    dm, de = d1 + MT, d1 + MT + STUB_L
    Pl = [(-m, zc - m), (m, zc - m), (m, zc + m), (-m, zc + m)]
    St = [(-st, zc - st), (st, zc - st), (st, zc + st), (-st, zc + st)]
    M.face([(s, dm, z) for s, z in Pl], [R("mface", (s + m) / MP, (z - zc + m) / MP) for s, z in Pl], (0, 1, 0))
    for ring, da, db, ns in ((Pl, d1, dm, 0), (St, dm, de, 1)):
        for i in range(4):
            j = (i + 1) % 4
            a, b = ring[i], ring[j]
            M.face([(a[0], da, a[1]), (b[0], da, b[1]), (b[0], db, b[1]), (a[0], db, a[1])],
                   [R("medge", 0, 0), R("medge", 1, 0), R("medge", 1, 1), R("medge", 0, 1)], (b[1] - a[1], 0, -(b[0] - a[0])), ns=ns)
    M.face([(s, de, z) for s, z in St], [R("medge", 0.1, 0.1), R("medge", 0.9, 0.1), R("medge", 0.9, 0.9), R("medge", 0.1, 0.9)],
           (0, 1, 0), ns=1)
    mount = M.finish("Mount")

    # screen: one strip of quads, u linear in arc length, v up (Blender stores 1 - v, the exporter flips it back)
    Sc = Builder()
    xs = [-aw] + stations + [aw]
    for a, b in zip(xs[:-1], xs[1:]):
        poly = [(a, az0), (b, az0), (b, az1), (a, az1)]
        Sc.face([(s, 0.0, z) for s, z in poly], [((s + aw) / AW, 1.0 - (z - az0) / AH) for s, z in poly], (0, -1, 0))
    Gb = Builder()
    Gb.face([(s, 0.0, z) for s, z in Gl], [(0, 0), (1, 0), (1, 1), (0, 1)], (0, -1, 0))
    if curved:
        for b_ in (Sc, Gb):
            b_.cut_and_bend(stations if b_ is Gb else [], Rc)
    screen, glow = Sc.finish("Screen"), Gb.finish("Glow")

    # origin: bottom centre of the footprint of Body + Screen (the optional mount is not counted)
    co = np.array([o.matrix_world @ vv.co for o in (body, screen) for vv in o.data.vertices])
    lo, hi = co.min(0), co.max(0)
    shift = Vector((0.0, -(lo[1] + hi[1]) / 2, -lo[2]))
    for o in (body, screen, glow, mount):
        o.data.transform(Matrix.Translation(shift))
    co = co + np.array(shift)
    lo, hi = co.min(0), co.max(0)
    yf = shift[1]                                  # Blender y of the front glass at the screen centre
    info = dict(
        lo=lo, hi=hi, yf=yf, zc=zc + shift[2], TH=TH, stations=len(stations) + 1,
        mount_y=de + shift[1], housing_y=d1 + shift[1],
        tris={"Body": A.tri_count(body), "Screen": A.tri_count(screen), "Glow": A.tri_count(glow), "Mount": A.tri_count(mount)},
    )
    return dict(Body=body, Screen=screen, Glow=glow, Mount=mount), info


def glow_material():
    mat = bpy.data.materials.new("Glow")
    nt, bsdf = A.clear_nodes(mat)
    bsdf.inputs["Base Color"].default_value = (0.01, 0.012, 0.014, 1)
    bsdf.inputs["Roughness"].default_value = 0.3
    bsdf.inputs["Emission Color"].default_value = (0.42, 0.86, 1.0, 1)
    bsdf.inputs["Emission Strength"].default_value = 1.0
    mat.use_backface_culling = True
    return mat


def r4(x):
    return round(float(x), 4)


def main():
    tex = make_textures()
    only = [s for s in args.only.split(",") if s.strip()]
    spec_path = os.path.join(OUT, "screen2026.json")
    spec = {
        "name": "screen2026",
        "description": "Thin-bezel flat and curved monitors for the future tower. Generic and brand-free. All variants and "
                       "both LODs of one colour share a single 512 x 512 trim-sheet texture set, so one material covers the family.",
        "units": "meters",
        "convention": {
            "up": "+Y", "front": "+Z",
            "origin": "bottom centre of the footprint of Body + Screen (x centred, y = lowest point, z = middle of the depth "
                      "extents; the optional Mount node is not counted). Same rule as the CRT / LCD family. Use 'anchors' for "
                      "a rear-mount or screen-centred placement.",
            "node_transforms": "identity",
        },
        "nodes": {
            "Body": "chassis, material Body (baseColor + normal + ORM trim sheet)",
            "Screen": "active picture area only, material Screen (untextured placeholder), UV 0..1 = picture",
            "Glow": "status light bar (%.0f x %.1f mm) centred in the lower border, emissive material Glow; not in LOD1" % (GLW * 1000, GLH * 1000),
            "Mount": "optional VESA-style plate + arm stub on the driver housing, material Body; hide or drop it freely; not in LOD1",
        },
        "materials": ["Body", "Screen", "Glow"],
        "bezel": {"visible_border_m": BZ, "chassis_rim_m": RIMW, "black_matrix_m": round(BZ - RIMW, 4), "uniform_on_all_four_sides": True},
        "texture_size": [args.tex, args.tex],
        "textures": {
            "normal": "textures/screen2026_normal.png (shared by both colours)",
            "graphite": ["textures/screen2026_graphite_baseColor.png", "textures/screen2026_graphite_orm.png"],
            "silver": ["textures/screen2026_silver_baseColor.png", "textures/screen2026_silver_orm.png"],
            "packing": "ORM = occlusion R, roughness G, metallic B; normal is OpenGL (+Y); tangents are exported",
            "note": "every glb embeds the same three images of its colour; in the app load one material and reuse it for all variants",
        },
        "screen_uv": "TEXCOORD_0 as stored in the glb / three.js geometry.attributes.uv: u 0->1 = left->right (+X, along the arc on "
                     "curved panels, linear in arc length), v 0->1 = bottom->top (+Y); the 0..1 square is exactly the active area",
        "variants": {},
    }
    if only and os.path.exists(spec_path):
        spec["variants"] = json.load(open(spec_path)).get("variants", {})
    for name, v in VARIANTS.items():
        if only and name not in only:
            continue
        A.reset_scene()
        A.setup(NAME="screen2026_" + name)
        lods = [build_variant(v, 0), build_variant(v, 1)]
        smat = A.make_screen_material((0.004, 0.005, 0.007, 1), 0.05)       # unlit panel: blue-black, glossy
        gmat = glow_material()
        files = {}
        for col in COLOURS:
            bmat = A.make_body_material(tex[col][0], tex[col][1], tex["normal"])
            files[col] = {}
            for li, (obs, info) in enumerate(lods):
                for key in ("Body", "Mount"):
                    obs[key].data.materials.clear()
                    obs[key].data.materials.append(bmat)
                for key, m in (("Screen", smat), ("Glow", gmat)):
                    obs[key].data.materials.clear()
                    obs[key].data.materials.append(m)
                fn = "screen2026_%s_%s%s.glb" % (name, col, "" if li == 0 else "_lod1")
                keys = ("Body", "Screen", "Glow", "Mount") if li == 0 else ("Body", "Screen")
                A.export_as(os.path.join(OUT, fn), [(obs[k], k) for k in keys])
                files[col]["lod%d" % li] = fn
        (o0, i0), (o1, i1) = lods
        t0 = dict(i0["tris"])
        t0["total"] = sum(t0.values())
        t0["total_without_mount"] = t0["total"] - t0["Mount"]
        t1 = {"Body": i1["tris"]["Body"], "Screen": i1["tris"]["Screen"]}
        t1["total"] = sum(t1.values())
        kind = v["kind"]
        assert t0["total"] <= BUDGET[kind][0] and t1["total"] <= BUDGET[kind][1], "triangle budget exceeded: %s %s" % (t0, t1)
        lo, hi = i0["lo"], i0["hi"]
        AW, AH = v["AW"], v["AH"]
        pw, ph = float(hi[0] - lo[0]), float(hi[2] - lo[2])

        def fit(sc):
            return {"scale": round(sc, 4), "width": r4(sc * pw), "height": r4(sc * ph), "border_mm": round(sc * BZ * 1000, 1)}

        zf = -i0["yf"]                                     # glTF z of the front glass at the screen centre
        ycen = i0["zc"]
        scr = {
            "node": "Screen", "material": "Screen", "aspect": v["aspect"],
            "diagonal_inch": v["inch"], "diagonal_m": r4(math.hypot(AW, AH)),
            "height": AH, "center": [0.0, r4(ycen), r4(zf)],
            "uv_origin": "bottom-left", "uv_v_up_in_gltf": True,
        }
        if kind == "flat":
            scr.update({"shape": "flat", "width": AW, "normal": [0, 0, 1],
                        "rect_min": [r4(-AW / 2), r4(ycen - AH / 2)], "rect_max": [r4(AW / 2), r4(ycen + AH / 2)]})
        else:
            Rc = v["R"]
            th = AW / Rc
            scr.update({
                "shape": "cylinder section, concave towards the viewer (edges come forward to +Z)",
                "radius": Rc, "arc_length": AW, "arc_angle_rad": round(th, 5), "arc_angle_deg": round(math.degrees(th), 3),
                "chord": r4(2 * Rc * math.sin(th / 2)), "sagitta": r4(Rc * (1 - math.cos(th / 2))),
                "axis": {"direction": [0, 1, 0], "point": [0.0, r4(ycen), r4(zf + Rc)]},
                "segments": {"lod0": v["segs"], "lod1": v["segs1"]},
                "y_min": r4(ycen - AH / 2), "y_max": r4(ycen + AH / 2),
                "point_at_uv": "phi = (u - 0.5) * arc_angle_rad;  x = radius * sin(phi);  y = y_min + v * height;  "
                               "z = center.z + radius * (1 - cos(phi));  normal = (-sin(phi), 0, cos(phi))",
                "center": [0.0, r4(ycen), r4(zf)],
                "center_note": "center = the deepest point of the picture (u = v = 0.5)",
            })
        spec["variants"][name] = {
            "label": v["label"], "kind": kind,
            "dimensions": {"width": r4(hi[0] - lo[0]), "height": r4(hi[2] - lo[2]), "depth": r4(hi[1] - lo[1]),
                           "depth_with_mount": r4(i0["mount_y"] - lo[1]), "panel_edge_thickness": i0["TH"]},
            "bounds": {"min": [r4(lo[0]), r4(lo[2]), r4(-hi[1])], "max": [r4(hi[0]), r4(hi[2]), r4(-lo[1])]},
            "anchors": {
                "origin": [0, 0, 0],
                "screen_center": [0.0, r4(ycen), r4(zf)],
                "housing_back_center": [0.0, r4(ycen), r4(-i0["housing_y"])],
                "mount_center": [0.0, r4(ycen), r4(-i0["mount_y"])],
            },
            "screen": scr,
            "glow": {"node": "Glow", "center": [0.0, r4(BZ / 2 + 0.0004), r4(zf)], "width": GLW, "height": GLH},
            "tower_fit": {
                "note": "uniform scales for the tower. app_cell = inside one cell of today's tower (1.126 m wide x 0.92 m row, "
                        "25 mm side gap, 45 mm above): 16:9 is width-limited there and leaves a band free above it. "
                        "row_0.70 = four rows of 0.70 m per 2.8 m tier, height-limited, width free (the layout of the tower-wall sheet).",
                "app_cell_1.126x0.92": fit(min((0.92 - 0.045) / ph, (1.126 - 0.025) / pw)),
                "row_0.70": fit((0.70 - 0.045) / ph),
            },
            "triangles": t0, "triangles_lod1": t1,
            "triangle_budget": {"lod0": BUDGET[kind][0], "lod1": BUDGET[kind][1]},
            "files": files,
        }
        log("%s: lod0 %s  lod1 %s  size %s" % (name, t0, t1, spec["variants"][name]["dimensions"]))
    with open(spec_path, "w") as fh:
        json.dump(spec, fh, indent=2)
    log("wrote", spec_path)


main()
