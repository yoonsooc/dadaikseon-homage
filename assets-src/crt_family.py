# crt_family.py -- the CRT sets of the video tower: 25 / 20 / 14 / 10 / 6 inch, black and silver, two LODs
#
#   blender -b --factory-startup -P crt_family.py -- --out <dir> [--sizes 25,20,14,10,6]
#
# One parameterised builder.  A size is a table of numbers (spec25() is the original crt25.py verbatim,
# derive() produces the smaller sets from a handful of primary dimensions) and everything else --
# profile loft, high-poly, floating details, bake, texture composition, export -- is shared.
#
# Per size it writes
#   crt<N>_black.glb, crt<N>_silver.glb            LOD0  (nodes Body + Screen)
#   crt<N>_black_lod1.glb, crt<N>_silver_lod1.glb  LOD1  (same nodes, same textures, same UV atlas)
#   textures/crt<N>_normal.png, crt<N>_{black,silver}_{baseColor,orm}.png
#   crt<N>.json
#
# Blender space while building: X right, Z up, the picture tube faces -Y.

import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import assetlib as A
from assetlib import (S, inset, Node, sample_profile, new_bm, tag_face, loft, add_cyl, set_cls, Floaters, log,
                      SEC_R, SEC_T, SEC_L, SEC_B, smoothstep, fbm, srgb2lin, lin2srgb, write_png)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
ap.add_argument("--sizes", default="25,20,14,10,6")
ap.add_argument("--stage", default="full", choices=["geo", "uv", "full"])
ap.add_argument("--tex", type=int, default=0, help="override the per-size texture size")
ap.add_argument("--ao-samples", type=int, default=160)
ap.add_argument("--debug", action="store_true", help="also write intermediate bake maps to <out>/debug")
args = ap.parse_args(argv)
OUT = os.path.abspath(args.out)
TEXDIR = os.path.join(OUT, "textures")
os.makedirs(TEXDIR, exist_ok=True)

GROUPS = ["lip", "slope", "rim", "frame", "shell", "groove", "cover", "back", "neck", "ncap",
          "btn", "foot", "jack", "pocket", "knob"]
NOSPLIT = {"back", "ncap", "btn", "foot", "jack", "pocket", "knob"}
CLASSES = ["mask", "dark", "button", "ir", "led", "metal", "rubber", "label", "accent"]
LP_CLASS_A = {"lip": 0, "slope": 0, "btn": 1, "knob": 1, "foot": 2}                 # mask, button, rubber
LP_CLASS_B = {"jack": 0, "cover": 1, "back": 1, "neck": 1, "ncap": 1, "pocket": 1}  # metal, rear cover
BUDGET = {25: 2100, 20: 2000, 14: 1600, 10: 1200, 6: 900}                           # LOD0 triangles
BUDGET_STRICT = True


# ----------------------------------------------------------------------------------------------
# Size tables (metres)
# ----------------------------------------------------------------------------------------------
def spec25():
    """The original 25-inch set, number for number (crt25.py)."""
    jx, bz = 0.152, 0.0475
    return dict(
        SIZE=25, TEX=1024, AO_DIST=0.30,
        YF=-0.2390, YS=-0.1170, YB=0.2022, YN=0.2422,   # front plane, shell/cover seam, rear plane, neck cap
        HW_F=0.3035, HW_S=0.3060,                       # half width at the front / at the seam (mould draft)
        ZB=0.012, ZT_F=0.5245, ZT_S=0.5260,             # body bottom (feet below), top at front / at seam
        RC=0.018, AF=0.010,                             # cabinet corner radius, front edge radius
        SW=0.480, SH=0.360, SR=0.022, SXC=0.0,          # visible picture: width, height, corner radius, centre x
        FR_TOP=0.030, SL=0.025, BEZ_D=0.0272,           # frame above screen, mask slope run, mask depth
        RIM_W=0.0090, RIM_H=0.0022, OPN_R=0.010,        # raised surround of the opening; extra radius of the opening
        GLASS_SAG=0.010, GW=0.0032, DS=1.0,             # tube bulge, seam groove width, small-feature scale
        K_LP=6, K_HP=20, K_NECK=4,                      # segments per 90 degree corner
        LPSEG=dict(lip_f=1, open=2, rim_o=1, corner=4, seam=1, c1=2, c2=2, cr=3, ncor=2),
        C1_HW=0.3035, C1_R=0.022, C1_Y=-0.085, C1_F=(0.014, 0.030),          # end of the collar behind the seam
        C2_HW=0.1950, C2_ZT=0.3940, C2_R=0.034, C2_Y=0.165, C2_F=(0.030, 0.016),   # end of the taper
        CR_HW=0.1900, CR_ZT=0.3880, CR_R=0.030, CR_F=0.012,                  # flat rear face
        NECK=True, NKX=0.0, NK_HW=0.120, NK_ZT=0.302, NK_R=0.030,            # neck housing: base ring
        NKC_HW=0.108, NKC_ZT=0.287, NKC_R=0.026, NK_F=0.010,                 # ... and its cap
        CTRL_SEC=SEC_B, CHIN_SPLIT=True,
        BUTTONS=[(-0.039, bz, 0.018, 0.010, 0.0026), (-0.013, bz, 0.018, 0.010, 0.0026),
                 (0.013, bz, 0.018, 0.010, 0.0026), (0.039, bz, 0.018, 0.010, 0.0026),
                 (0.083, bz, 0.032, 0.014, 0.0032)],                         # cx, cz, w, h, protrusion
        BTN_C=0.0012, KNOBS=[], KNOB_N=8,
        FEET=[(-0.245, -0.195), (0.245, -0.195), (-0.150, 0.130), (0.150, 0.130)],
        FOOT_R=(0.021, 0.019), FOOT_N=8, FOOT_BEVEL=0.0025, FOOT_EMB=0.004,
        JACK=(jx, 0.228), JACK_GEO=True, JACK_R=0.0055, JACK_P=0.010,
        POCKET=(0.20, 0.72, 0.12, 0.23, 0.014, 0.80), POCKET_BEVEL=0.0022,
        GRILLES=[(-0.190, bz, 7, 0.0060, 0.140, 0.0026, 0.004), (0.190, bz, 7, 0.0060, 0.140, 0.0026, 0.004)],
        IR=(-0.083, bz, 0.032, 0.012, 0.006), LED=(0.1080, bz, 0.0046),
        BADGE=(0.0, bz + 0.0175, 0.030, 0.0055), SWITCH=None,
        TOP_VENTS=dict(xs=(-0.087, 0.087), shift=-0.010, count=11, pitch=0.0110, length=0.110, width=0.0048, margin=0.006),
        SIDE_VENTS=dict(z=0.295, shift=-0.012, count=6, pitch=0.0105, length=0.085, width=0.0046, margin=0.006),
        REAR_VENTS=dict(xs=(-0.082, 0.082), z=0.340, count=6, pitch=0.0098, length=0.115, width=0.0044, margin=0.006),
        REAR_WELLS=[(-0.165, 0.042), (0.165, 0.042), (-0.165, 0.362), (0.165, 0.362)], WELL_R=0.0055,
        PLATE=dict(x=jx, z=0.172, w=0.040, h=0.150, rings=(0.193, 0.170, 0.147), ring_r=(0.0062, 0.0036),
                   switch=(0.120, 0.016, 0.007), dots=(0.104, 0.240), coax=None),
        LABEL=(-jx, 0.205, 0.042, 0.085),
        INLET=dict(x=-jx, z=0.110, w=0.032, h=0.024, pin=(0.007, 0.003, 0.009)),
        NECK_VENT=dict(z=0.2246, count=5, pitch=0.0098, length=0.120, width=0.0044, margin=0.006),
        NECK_PLUG=(0.120, 0.012), NECK_WELLS=[(-0.078, 0.045), (0.078, 0.045)],
        LOD1=dict(arc=(1, 5), feet=True,
                  rings=dict(lip_f="b", open="b", rim_o="x", corner="e", seam="b", g0="x", g1="x",
                             c1="b", c2="b", cr="b", nb="x", ncor="b", nend="x")),
    )


# Primary dimensions of the derived sets.  Picture sizes are the usual visible areas of 20V/14V/10V/6V tubes.
#   SW visible width | W, D body width, depth | DS scale of radii, fillets, slots | SL, BEZ_D mask slope run / depth
#   FR_TOP, FR_BOT frame above / below the opening | ZB feet | shell, collar, neck: depths of the three body sections
#   cr / nk: rear face and neck housing as fractions of (half width, height)
PRIMARY = {
    20: dict(SW=0.384, W=0.500, D=0.458, DS=0.88, SL=0.021, BEZ_D=0.0232, FR_TOP=0.028, FR_BOT=0.062, ZB=0.011,
             shell=0.108, collar=0.028, neck=0.038, cr=(0.64, 0.75), nk=(0.41, 0.58), K_LP=6, K_NECK=4,
             LPSEG=dict(lip_f=1, open=1, rim_o=1, corner=4, seam=1, c1=2, c2=2, cr=2, ncor=2),
             BTN_Z=0.0414, pmax=0.0030, FOOT_N=8, JACK_GEO=True, pocket=True,
             top_blocks=2, side_count=6, neck_slots=5, plate=dict(rings=3, switch=True, dots=True),
             LOD1=dict(arc=(1, 5), feet=True, corner="e")),
    14: dict(SW=0.264, W=0.358, D=0.372, DS=0.72, SL=0.016, BEZ_D=0.0180, FR_TOP=0.025, FR_BOT=0.048, ZB=0.009,
             shell=0.086, collar=0.022, neck=0.032, cr=(0.68, 0.77), nk=(0.44, 0.60), K_LP=5, K_NECK=3,
             LPSEG=dict(lip_f=1, open=1, rim_o=1, corner=3, seam=0, c1=2, c2=2, cr=2, ncor=2),
             BTN_Z=0.0325, pmax=0.0026, FOOT_N=6, JACK_GEO=False, pocket=True,
             top_blocks=2, side_count=5, neck_slots=4, plate=dict(rings=2, switch=True, dots=True),
             LOD1=dict(arc=(2, 3), feet=False, corner="e")),     # 6-sided feet: every side is its own UV island
    10: dict(SW=0.188, W=0.268, D=0.292, DS=0.60, SL=0.013, BEZ_D=0.0145, FR_TOP=0.022, FR_BOT=0.036, ZB=0.008,
             shell=0.068, collar=0.018, neck=0.027, cr=(0.72, 0.80), nk=(0.48, 0.63), K_LP=4, K_NECK=2,
             LPSEG=dict(lip_f=1, open=1, rim_o=1, corner=3, seam=0, c1=1, c2=1, cr=2, ncor=2),
             BTN_Z=0.0256, pmax=0.0023, FOOT_N=6, JACK_GEO=False, pocket=False,
             top_blocks=1, side_count=4, neck_slots=3, plate=dict(rings=1, switch=False, dots=False),
             LOD1=dict(arc=(), feet=False, corner="e")),
    6: dict(SW=0.112, W=0.198, D=0.214, DS=0.50, SL=0.010, BEZ_D=0.0110, FR_TOP=0.016, FR_BOT=0.018, ZB=0.006,
            shell=0.052, collar=0.013, neck=0.020, cr=(0.78, 0.84), nk=(0.50, 0.66), K_LP=3, K_NECK=2,
            LPSEG=dict(lip_f=1, open=1, rim_o=0, corner=3, seam=0, c1=1, c2=1, cr=2, ncor=1),
            SXC=-0.019, rim=False, pmax=0.0065, FOOT_N=6, JACK_GEO=False, pocket=False,
            top_blocks=1, side_count=0, neck_slots=3, plate=dict(rings=0, switch=False, dots=False),
            LOD1=dict(arc=(), feet=False, corner="b")),
}


def controls(size, bz):
    """Front controls per size: fewer and simpler as the set gets smaller."""
    if size == 20:      # mono set: one grille on the left, the controls on the right
        return dict(
            GRILLES=[(-0.137, bz, 6, 0.0054, 0.165, 0.0024, 0.004)],
            IR=(0.000, bz, 0.028, 0.011, 0.0055),
            BUTTONS=[(0.046, bz, 0.016, 0.009, 0.0024), (0.069, bz, 0.016, 0.009, 0.0024),
                     (0.092, bz, 0.016, 0.009, 0.0024), (0.115, bz, 0.016, 0.009, 0.0024),
                     (0.160, bz, 0.028, 0.012, 0.0030)],
            LED=(0.190, bz, 0.0042), BADGE=(0.0805, bz + 0.0155, 0.026, 0.0048))
    if size == 14:
        return dict(
            GRILLES=[(-0.098, bz, 5, 0.0046, 0.110, 0.0021, 0.0035)],
            IR=(-0.012, bz, 0.022, 0.009, 0.0045),
            BUTTONS=[(0.030, bz, 0.0135, 0.0078, 0.0021), (0.049, bz, 0.0135, 0.0078, 0.0021),
                     (0.068, bz, 0.0135, 0.0078, 0.0021), (0.105, bz, 0.023, 0.0105, 0.0026)],
            LED=(0.130, bz, 0.0036), BADGE=(0.049, bz + 0.0125, 0.022, 0.0040))
    if size == 10:      # small monitor: no front speaker, two keys and power
        return dict(
            GRILLES=[], IR=None,
            BUTTONS=[(0.034, bz, 0.012, 0.0070, 0.0019), (0.051, bz, 0.012, 0.0070, 0.0019),
                     (0.082, bz, 0.019, 0.0095, 0.0023)],
            LED=(0.103, bz, 0.0032), BADGE=(-0.085, bz, 0.022, 0.0042))
    if size == 6:       # portable: control strip to the right of the tube, two knobs and a tiny speaker
        cx = 0.0706
        return dict(
            GRILLES=[(cx, 0.0400, 6, 0.0036, 0.034, 0.0017, 0.003)],
            IR=None, BUTTONS=[],
            KNOBS=[(cx, 0.1160, 0.0115, 0.0105, 0.0065), (cx, 0.0890, 0.0085, 0.0078, 0.0055)],   # cx, cz, r0, r1, protrusion
            LED=(cx - 0.0125, 0.0700, 0.0030), BADGE=None, SWITCH=(cx + 0.0050, 0.0700, 0.013, 0.0052))
    raise ValueError(size)


def derive(size):
    """Spec of a derived set.  Radii, fillets and slots follow DS (they shrink more slowly than the
    cabinet), the rear housing gets relatively bigger and less tapered as the tube gets smaller."""
    p = PRIMARY[size]
    d = p["DS"]
    e = d ** 0.8
    r4 = lambda v: round(v, 4)
    SW = p["SW"]
    SH = r4(0.75 * SW)
    SL = p["SL"]
    SXC = p.get("SXC", 0.0)
    HW_S = p["W"] / 2
    HW_F = r4(HW_S - 0.0025 * d)
    ZB = p["ZB"]
    ZT_F = r4(ZB + p["FR_BOT"] + SH + 2 * SL + p["FR_TOP"])
    ZT_S = r4(ZT_F + 0.0015 * d)
    YF = r4(-p["D"] / 2 + p["pmax"])
    YN = r4(p["D"] / 2)
    YB = r4(YN - p["neck"])
    YS = r4(YF + p["shell"])
    rim = p.get("rim", True)
    sp = dict(
        SIZE=size, TEX=1024 if size >= 20 else 512, AO_DIST=r4(0.30 * p["W"] / 0.612),
        YF=YF, YS=YS, YB=YB, YN=YN, HW_F=HW_F, HW_S=HW_S, ZB=ZB, ZT_F=ZT_F, ZT_S=ZT_S,
        RC=r4(0.018 * d), AF=r4(0.010 * d),
        SW=SW, SH=SH, SR=r4(0.022 * (SW / 0.48) ** 0.8), SXC=SXC,
        FR_TOP=p["FR_TOP"], SL=SL, BEZ_D=p["BEZ_D"],
        RIM_W=r4(0.009 * d) if rim else 0.0, RIM_H=r4(0.0022 * d) if rim else 0.0, OPN_R=r4(0.010 * d),
        GLASS_SAG=r4(0.010 * (SW / 0.48) ** 0.75), GW=max(r4(0.0032 * d), 0.0016), DS=d,
        K_LP=p["K_LP"], K_HP=20, K_NECK=p["K_NECK"], LPSEG=p["LPSEG"],
        CTRL_SEC=SEC_R if size == 6 else SEC_B, CHIN_SPLIT=size != 6,
        BTN_C=max(r4(0.0012 * d), 0.0008), KNOBS=[], KNOB_N=8, SWITCH=None,
    )
    # rear cover: collar, taper, flat rear face, neck housing
    CR_HW, CR_ZT = r4(p["cr"][0] * HW_S), r4(p["cr"][1] * ZT_S)
    NK_HW, NK_ZT = r4(p["nk"][0] * HW_S), r4(p["nk"][1] * ZT_S)
    sp.update(
        C1_HW=HW_F, C1_R=r4(0.022 * d), C1_Y=r4(YS + p["collar"]), C1_F=(r4(0.014 * d), r4(0.030 * d)),
        C2_HW=r4(CR_HW + 0.005 * d), C2_ZT=r4(CR_ZT + 0.006 * d), C2_R=r4(0.034 * d), C2_Y=r4(YB - 0.037 * d),
        C2_F=(r4(0.030 * d), r4(0.016 * d)),
        CR_HW=CR_HW, CR_ZT=CR_ZT, CR_R=r4(0.030 * d), CR_F=r4(0.012 * d),
        NECK=True, NKX=SXC, NK_HW=NK_HW, NK_ZT=NK_ZT, NK_R=r4(0.030 * d),
        NKC_HW=r4(NK_HW - 0.012 * d), NKC_ZT=r4(NK_ZT - 0.015 * d), NKC_R=r4(0.026 * d), NK_F=r4(0.010 * d),
    )
    sp.update(controls(size, p.get("BTN_Z", 0.0)))
    # feet
    rf = max(r4(0.021 * d), 0.008)
    sp.update(
        FEET=[(-r4(HW_S - 2.9 * rf), r4(YF + 2.1 * rf)), (r4(HW_S - 2.9 * rf), r4(YF + 2.1 * rf)),
              (-r4(sp["C2_HW"] - 2.15 * rf), r4(YB - 0.0722 * p["D"] / 0.4844)),
              (r4(sp["C2_HW"] - 2.15 * rf), r4(YB - 0.0722 * p["D"] / 0.4844))],
        FOOT_R=(rf, r4(rf * 0.905)), FOOT_N=p["FOOT_N"], FOOT_BEVEL=r4(0.0025 * d), FOOT_EMB=r4(0.004 * d),
        POCKET=(0.20, 0.72, 0.12, 0.23, r4(0.014 * d), 0.80) if p["pocket"] else None, POCKET_BEVEL=r4(0.0022 * d),
    )
    # ---- vents on the tapered cover
    hw_avg = (sp["C1_HW"] + sp["C2_HW"]) / 2
    l_top = math.hypot(sp["C2_Y"] - sp["C1_Y"], ZT_S - 0.0025 * d - sp["C2_ZT"]) - sp["C1_F"][1] - sp["C2_F"][0]
    l_side = math.hypot(sp["C2_Y"] - sp["C1_Y"], sp["C1_HW"] - sp["C2_HW"]) - sp["C1_F"][1] - sp["C2_F"][0]
    mg = max(r4(0.006 * d), 0.003)
    pt = r4(0.0110 * e)
    if p["top_blocks"] == 2:
        sp["TOP_VENTS"] = dict(xs=(-r4(0.35 * hw_avg), r4(0.35 * hw_avg)), shift=r4(-0.010 * d),
                               count=int(round(0.5 * hw_avg / pt)), pitch=pt, length=round(0.5 * l_top, 3),
                               width=r4(0.0048 * e), margin=mg)
    else:
        sp["TOP_VENTS"] = dict(xs=(0.0,), shift=r4(-0.006 * d), count=min(13, int(round(0.95 * hw_avg / pt))), pitch=pt,
                               length=round(0.5 * l_top, 3), width=r4(0.0048 * e), margin=mg)
    sp["SIDE_VENTS"] = dict(z=r4(0.56 * ZT_S), shift=r4(-0.012 * d), count=p["side_count"], pitch=r4(0.0105 * e),
                            length=round(0.40 * l_side, 3), width=r4(0.0046 * e), margin=mg) if p["side_count"] else None
    # ---- rear face
    pr, wr = r4(0.0098 * e), r4(0.0044 * e)
    lo, hi = NK_ZT + 0.008 * d, CR_ZT - 0.012 * d
    cnt = max(2, min(6, int((hi - lo - wr - 2 * mg) / pr) + 1))
    if CR_HW >= 0.12:
        sp["REAR_VENTS"] = dict(xs=(-r4(0.43 * CR_HW), r4(0.43 * CR_HW)), z=r4((lo + hi) / 2), count=cnt, pitch=pr,
                                length=round(0.60 * CR_HW, 3), width=wr, margin=mg)
    else:
        sp["REAR_VENTS"] = dict(xs=(SXC,), z=r4((lo + hi) / 2), count=cnt, pitch=pr, length=round(0.95 * CR_HW, 3),
                                width=wr, margin=mg)
    wx, wz0, wz1 = r4(CR_HW - 0.025 * d), r4(ZB + 0.030 * d), r4(CR_ZT - 0.026 * d)
    sp["REAR_WELLS"] = [(x, z) for x, z in ((-wx, wz0), (wx, wz0), (-wx, wz1), (wx, wz1))
                        if not (abs(x - SXC) < NK_HW + 0.004 and z < NK_ZT + 0.004)]     # not under the neck housing
    sp["WELL_R"] = r4(0.0055 * d ** 0.7)
    # connector column (right of the neck housing as seen from the front), label and inlet on the other side
    col_l, col_r = SXC + NK_HW, CR_HW
    col = col_r - col_l
    jx = r4((col_l + col_r) / 2)
    pl = p["plate"]
    q = 0.019
    rings = []
    for i in range(pl["rings"]):
        q = 0.054 + 0.023 * i
        rings.append(q)
    if not pl["rings"]:
        q = 0.027
    sw = None
    if pl["switch"]:
        q += 0.027
        sw = q
    ph = (q + 0.016 + (0.007 if pl["dots"] else 0.0)) * d
    zc = r4(p.get("plate_z", 0.327) * ZT_S)
    top = zc + ph / 2
    k6 = d ** 0.6
    if p["JACK_GEO"]:
        sp.update(JACK=(jx, r4(top - 0.019 * d)), JACK_GEO=True, JACK_R=r4(0.0055 * k6), JACK_P=r4(0.010 * k6))
        coax = None
    else:
        sp.update(JACK=None, JACK_GEO=False, JACK_R=0.0, JACK_P=0.0)
        coax = (r4(top - 0.019 * d), r4(0.0058 * k6), r4(0.0026 * k6))
    sp["PLATE"] = dict(x=jx, z=zc, w=r4(min(0.040 * d, 0.62 * col)), h=r4(ph),
                       rings=tuple(r4(top - r * d) for r in rings), ring_r=(r4(0.0062 * k6), r4(0.0036 * k6)),
                       switch=(r4(top - sw * d), r4(0.016 * d), r4(0.007 * d)) if sw else None,
                       dots=(r4(top - ph + 0.007 * d), r4(top - 0.007 * d)) if pl["dots"] else (), coax=coax)
    lw = r4(min(0.042 * d, 0.70 * col))
    if size == 6:       # the neck sits off-centre behind the tube: everything goes into the one wide column
        sp["PLATE"]["z"] = zc = 0.0520
        top = zc + ph / 2
        sp["PLATE"]["coax"] = (r4(top - 0.019 * d), coax[1], coax[2])
        sp["LABEL"] = (jx, 0.0890, lw, r4(1.5 * lw))
        sp["INLET"] = dict(x=r4(jx - 0.006), z=0.0290, w=0.016, h=0.011, pin=(0.0035, 0.0015, 0.0045))
    else:
        sp["LABEL"] = (-jx, r4(0.39 * ZT_S), lw, r4(min(2.0 * lw, 0.20 * ZT_S)))
        iw = r4(min(0.032 * d, 0.60 * col))
        sp["INLET"] = dict(x=-jx, z=r4(0.21 * ZT_S), w=iw, h=r4(0.75 * iw), pin=(r4(0.22 * iw), r4(0.094 * iw), r4(0.28 * iw)))
    # neck cap
    ct = sp["NKC_ZT"]
    sp["NECK_VENT"] = dict(z=r4(ct - 0.0624 * ct / 0.287), count=p["neck_slots"], pitch=pr,
                           length=round(1.11 * sp["NKC_HW"], 3), width=wr, margin=mg)
    sp["NECK_PLUG"] = (r4(0.418 * ct), r4(0.012 * d ** 0.7))
    sp["NECK_WELLS"] = [(-r4(0.722 * sp["NKC_HW"]), r4(ZB + 0.033 * d)), (r4(0.722 * sp["NKC_HW"]), r4(ZB + 0.033 * d))]
    l1 = p["LOD1"]
    sp["LOD1"] = dict(arc=l1["arc"], feet=l1["feet"],
                      rings=dict(lip_f="b", open="b", rim_o="x", corner=l1["corner"], seam="b", g0="x", g1="x",
                                 c1="b", c2="b", cr="b", nb="x", ncor="b", nend="x"))
    return sp


def spec_for(size):
    return spec25() if size == 25 else derive(size)


FRAMES = {}


def configure(sp):
    """Install a size table as the module-level design parameters used by the builders below."""
    g = globals()
    g.update(sp)
    g["SX0"], g["SX1"] = SXC - SW / 2, SXC + SW / 2
    g["SZ1"] = ZT_F - FR_TOP - SL
    g["SZ0"] = SZ1 - SH
    g["SZC"] = 0.5 * (SZ0 + SZ1)
    g["R_GLASS"] = ((SW / 2) ** 2 + (SH / 2) ** 2) / (2 * GLASS_SAG)
    g["Y_GLASS_C"] = YF - RIM_H + BEZ_D - 0.001 * DS            # y of the glass apex
    g["LIP_F"] = S(SX0, SX1, SZ0, SZ1, SR, YF - RIM_H + BEZ_D)
    g["CR_SPEC"] = S(-CR_HW, CR_HW, ZB + 0.0015 * DS, CR_ZT, CR_R, YB)
    g["IDX_TAPER"] = shell_nodes()[1]["c1"]     # tag of the straight band that follows the collar fillet
    FRAMES.clear()


def shell_nodes():
    d, q = DS, LPSEG
    out_f = S(-HW_F, HW_F, ZB, ZT_F, RC, YF)
    out_s = S(-HW_S, HW_S, ZB, ZT_S, RC, YS)
    lip_b = S(SX0, SX1, SZ0, SZ1, SR, LIP_F[5] + 0.014 * d)
    opn = S(SX0 - SL, SX1 + SL, SZ0 - SL, SZ1 + SL, SR + OPN_R, YF - RIM_H)
    c1 = S(-C1_HW, C1_HW, ZB + 0.0015 * d, ZT_S - 0.0025 * d, C1_R, C1_Y)
    c2 = S(-C2_HW, C2_HW, ZB + 0.0015 * d, C2_ZT, C2_R, C2_Y)
    N = [
        ("lip_b", Node(lip_b, "lip")),
        ("lip_f", Node(LIP_F, "slope", fa=0.0012 * d, fb=0.0016 * d, lp=q["lip_f"], hp=5, w=0.875)),
    ]
    if RIM_H > 0:
        N += [
            ("open", Node(opn, "rim", fa=0.0030 * d, fb=0.0030 * d, lp=q["open"], hp=6, w=0.92)),
            ("rim_o", Node(inset(opn, -RIM_W), "rim", fa=0.0012 * d, fb=0.0012 * d, lp=q["rim_o"], hp=4)),
            ("step", Node(inset(opn, -RIM_W - 0.0008 * d, RIM_H), "frame", fa=0.0005 * d, fb=0.0005 * d, lp=0, hp=3)),
        ]
    else:           # no raised surround: the mask slope meets the front frame directly
        N += [("open", Node(opn, "frame", fa=0.0030 * d, fb=0.0030 * d, lp=q["open"], hp=6, w=0.92))]
    N += [
        ("nf", Node(inset(out_f, AF), "frame")),
        ("corner", Node(out_f, "shell", fa=AF, fb=AF, lp=q["corner"], hp=14)),
        ("seam", Node(out_s, "groove", fa=0.0016 * d, fb=0.0016 * d, lp=q["seam"], hp=4)),
        ("g0", Node(inset(out_s, 0.0035 * d), "groove", fa=0.0005 * d, fb=0.0005 * d, lp=0, hp=3)),
        ("g1", Node(inset(out_s, 0.0035 * d, GW), "groove", fa=0.0005 * d, fb=0.0005 * d, lp=0, hp=3)),
        ("c0", Node(inset(out_s, 0.0015 * d, GW), "cover", fa=0.0008 * d, fb=0.0008 * d, lp=0, hp=4)),
        ("c1", Node(c1, "cover", fa=C1_F[0], fb=C1_F[1], lp=q["c1"], hp=10, w=0.96)),
        ("c2", Node(c2, "cover", fa=C2_F[0], fb=C2_F[1], lp=q["c2"], hp=10, w=0.96)),
        ("cr", Node(CR_SPEC, "back", fa=CR_F, fb=CR_F, lp=q["cr"], hp=12)),
        ("nb", Node(inset(CR_SPEC, CR_F), "back")),
    ]
    return [n for _, n in N], {k: i for i, (k, _) in enumerate(N)}


def neck_nodes():
    d = DS
    base = S(NKX - NK_HW, NKX + NK_HW, ZB + 0.0025 * d, NK_ZT, NK_R, YB - 0.004 * d)
    cor = S(NKX - NKC_HW, NKX + NKC_HW, ZB + 0.0025 * d, NKC_ZT, NKC_R, YN)
    N = [("nbase", Node(base, "neck")), ("ncor", Node(cor, "ncap", fa=NK_F, fb=NK_F, lp=LPSEG["ncor"], hp=10)),
         ("nend", Node(inset(cor, NK_F), "ncap"))]
    return [n for _, n in N], {k: i for i, (k, _) in enumerate(N)}


def glass_y(x, z):
    dx = x - SXC
    return Y_GLASS_C + (dx * dx + (z - SZC) ** 2) / (2 * R_GLASS)


# ----------------------------------------------------------------------------------------------
# bmesh builders
# ----------------------------------------------------------------------------------------------
def screen_outline(s, k, nl, ns, keep=None):
    x0, x1, z0, z1, r, _ = s
    corners = ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270))
    extra = (nl, ns, nl, ns)
    pts = []
    for ci, (cx, cz, a0) in enumerate(corners):
        arc = [(cx + r * math.cos(math.radians(a0 + 90.0 * j / k)), cz + r * math.sin(math.radians(a0 + 90.0 * j / k)))
               for j in range(k + 1)]
        pts += arc if keep is None else [arc[j] for j in range(k + 1) if ci * (k + 1) + j in keep]
        nx, nz, na = corners[(ci + 1) % 4]
        q = (nx + r * math.cos(math.radians(na)), nz + r * math.sin(math.radians(na)))
        for m in range(1, extra[ci] + 1):
            t = m / (extra[ci] + 1)
            pts.append((arc[-1][0] * (1 - t) + q[0] * t, arc[-1][1] * (1 - t) + q[1] * t))
    return pts


def build_screen(bm, k, scales=(1.0, 0.5), grow=0.0001, nl=3, ns=2, keep=None):
    """Convex picture-tube face; outline == mask opening (+0.1 mm so it tucks into the mask lip)."""
    ol = screen_outline(inset(LIP_F, -grow), k, nl, ns, keep)
    rings = []
    for sc in scales:
        ring = []
        for x, z in ol:
            xx, zz = SXC + (x - SXC) * sc, SZC + (z - SZC) * sc
            ring.append(bm.verts.new((xx, glass_y(xx, zz), zz)))
        rings.append(ring)
    c = bm.verts.new((SXC, glass_y(SXC, SZC), SZC))
    n = len(ol)
    for a in range(len(rings) - 1):
        O, I = rings[a], rings[a + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((I[i], O[i], O[j], I[j])).smooth = True
    I = rings[-1]
    for i in range(n):
        bm.faces.new((c, I[i], I[(i + 1) % n])).smooth = True


def screen_object(name, k, **kw):
    sbm = bmesh.new()
    build_screen(sbm, k, **kw)
    uvl = sbm.loops.layers.uv.new("UVMap")
    x0, z0 = SX0 - 0.0001, SZ0 - 0.0001
    wS, hS = SW + 0.0002, SH + 0.0002
    for f in sbm.faces:
        for l in f.loops:
            # glTF/three.js uv: u -> right, v -> up (v=0 at the picture bottom). Blender's exporter writes 1-v.
            l[uvl].uv = ((l.vert.co.x - x0) / wS, 1.0 - (l.vert.co.z - z0) / hS)
    screen = A.bm_to_object(sbm, name)
    sbm.free()
    A.triangulate(screen)
    nrm = []
    for v in screen.data.vertices:
        n = Vector(((v.co.x - SXC) / R_GLASS, -1.0, (v.co.z - SZC) / R_GLASS)).normalized()
        nrm.append(n[:])
    screen.data.normals_split_custom_set_from_vertices(nrm)
    return screen


def button_rect(bm, cx, cz, hw, hh, y):
    return [bm.verts.new((cx + sx * hw, y, cz + sz * hh)) for sx, sz in ((1, 1), (-1, 1), (-1, -1), (1, -1))]


def add_button(bm, L, cx, cz, w, h, p, c, part, hp):
    def rect(hw, hh, y):
        return button_rect(bm, cx, cz, hw, hh, y)

    base = rect(w / 2, h / 2, YF + 0.0008)
    if not hp:
        mid = rect(w / 2, h / 2, YF - p + c)
        top = rect(w / 2 - c, h / 2 - c, YF - p)
        for i in range(4):
            j = (i + 1) % 4
            tag_face(L, bm.faces.new((mid[i], base[i], base[j], mid[j])), "btn", part=part)
            tag_face(L, bm.faces.new((top[i], mid[i], mid[j], top[j])), "btn", part=part)
            bm.edges.get((mid[i], base[i])).seam = True
            bm.edges.get((top[i], mid[i])).seam = True
        tag_face(L, bm.faces.new(top), "btn", part=part)
    else:
        top = rect(w / 2, h / 2, YF - p)
        fs = []
        for i in range(4):
            j = (i + 1) % 4
            fs.append(bm.faces.new((top[i], base[i], base[j], top[j])))
        fs.append(bm.faces.new(top))
        for f in fs:
            tag_face(L, f, "btn", part=part)
        edges = set()
        for f in fs:
            for e in f.edges:
                if not (e.verts[0] in base and e.verts[1] in base):
                    edges.add(e)
        r = bmesh.ops.bevel(bm, geom=list(edges), offset=c * 1.15, offset_type="OFFSET", segments=4, profile=0.5,
                            affect="EDGES", clamp_overlap=True)
        for f in r["faces"]:
            tag_face(L, f, "btn", part=part)


def find_face(bm, L, band, ri):
    for f in bm.faces:
        if f[L["band"]] == band and f[L["ri"]] == ri:
            return f
    raise RuntimeError("face not found")


def add_pocket(bm, L, face, u0, u1, v0, v1, depth, shrink, part, hp, ref=None):
    """Recessed hand grip cut into a planar quad (verts: front-low, rear-low, rear-high, front-high).
    ref: corners of the LOD0 quad when `face` is the larger LOD1 quad, so both LODs get the same pocket."""
    vs = [l.vert for l in face.loops]
    P = [v.co.copy() for v in vs]
    n = face.normal.copy()
    if ref is not None:
        P = ref
        n2 = (P[1] - P[0]).cross(P[3] - P[0]).normalized()
        n = n2 if n2.dot(n) > 0 else -n2
    g, sec, band = GROUPS[face[L["grp"]]], face[L["sec"]], face[L["band"]]

    def bil(u, v):
        return (P[0] * (1 - u) + P[1] * u) * (1 - v) + (P[3] * (1 - u) + P[2] * u) * v

    pc = [bil(u0, v0), bil(u1, v0), bil(u1, v1), bil(u0, v1)]
    cen = sum(pc, Vector()) / 4
    p = [bm.verts.new(c) for c in pc]
    q = [bm.verts.new(cen + (c - cen) * shrink - n * depth) for c in pc]
    bm.faces.remove(face)
    for i in range(4):
        j = (i + 1) % 4
        tag_face(L, bm.faces.new((vs[i], vs[j], p[j], p[i])), g, sec, band, -1)
    new = []
    for i in range(4):
        j = (i + 1) % 4
        new.append(bm.faces.new((p[i], p[j], q[j], q[i])))
    new.append(bm.faces.new(q))
    for f in new:
        tag_face(L, f, "pocket", part=part)
    if hp:
        edges = set(e for f in new for e in f.edges)
        r = bmesh.ops.bevel(bm, geom=list(edges), offset=POCKET_BEVEL, offset_type="OFFSET", segments=4, profile=0.5,
                            affect="EDGES", clamp_overlap=True)
        for f in r["faces"]:
            tag_face(L, f, "pocket", part=part)


def split_control_strip(bm, L, k):
    """Split the chin (bottom strip of the front frame) at x = 0 so each half gets its own UV island."""
    fs = [f for f in bm.faces if GROUPS[f[L["grp"]]] == "frame" and f[L["ri"]] == 3 * k + 2]
    geom = set(fs)
    for f in fs:
        geom.update(f.edges)
        geom.update(f.verts)
    bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-6, plane_co=(0, 0, 0), plane_no=(1, 0, 0))
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        if GROUPS[f[L["grp"]]] == "frame" and f[L["sec"]] == SEC_B and f.calc_center_median().x > 0:
            f[L["part"]] = 5
    bm.normal_update()


def build_body(hp):
    """Returns (bm, L) for the body shell + parts.  hp=False: game mesh, hp=True: bake source."""
    bm, L = new_bm(hp)
    k = K_HP if hp else K_LP
    loft(bm, L, sample_profile(shell_nodes()[0], "hp" if hp else "lp"), k, part=0, cap="back")
    if NECK:
        loft(bm, L, sample_profile(neck_nodes()[0], "hp" if hp else "lp"), (12 if hp else K_NECK), part=1, cap="ncap")
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    if not hp and CHIN_SPLIT:
        split_control_strip(bm, L, k)
    # hand grips in the tapered cover sides
    fr = find_face(bm, L, IDX_TAPER, 4 * k + 3)
    fl = find_face(bm, L, IDX_TAPER, 2 * k + 1)
    if not hp:
        for key, f in (("top", find_face(bm, L, IDX_TAPER, k)), ("right", fr), ("left", fl)):
            FRAMES[key] = (f.calc_center_median(), f.normal.copy())
    if POCKET:
        u0, u1, v0, v1, dep, shr = POCKET
        add_pocket(bm, L, fr, u0, u1, v0, v1, dep, shr, 2, hp)
        add_pocket(bm, L, fl, u0, u1, 1.0 - v1, 1.0 - v0, dep, shr, 3, hp)
    part = 10
    for cx, cz, w, h, p in BUTTONS:
        add_button(bm, L, cx, cz, w, h, p, BTN_C, part, hp)
        part += 1
    for cx, cz, r0, r1, p in KNOBS:
        add_cyl(bm, L, "knob", (cx, YF + 0.0008, cz), (cx, YF - p, cz), r0, r1, 32 if hp else KNOB_N, part, hp, 0.0010)
        part += 1
    for cx, cy in FEET:
        add_cyl(bm, L, "foot", (cx, cy, ZB + FOOT_EMB), (cx, cy, 0.0), FOOT_R[0], FOOT_R[1], 32 if hp else FOOT_N, part, hp,
                FOOT_BEVEL)
        part += 1
    if JACK_GEO:
        add_cyl(bm, L, "jack", (JACK[0], YB - 0.002, JACK[1]), (JACK[0], YB + JACK_P, JACK[1]), JACK_R, JACK_R,
                24 if hp else 6, part, hp, 0.0008)
    bm.normal_update()
    return bm, L


def lod_rings(names, meta, rule):
    """Rings of the LOD0 profile that LOD1 keeps.  rule[node]: 'b' = only the ring where the UV group
    changes, 'e' = both fillet ends plus that ring, 'x' = drop; unlisted nodes are kept whole."""
    keep = []
    for r, srcs in enumerate(meta):
        ok = False
        for i, j, segs in srcs:
            mode = rule.get(names[i], "k")
            jb = int(math.ceil(segs / 2 - 0.5)) if segs else 0
            if mode == "k":
                ok = True
            elif mode == "b":
                ok = ok or j == jb
            elif mode == "e":
                ok = ok or j in (0, jb, segs)
        if ok:
            keep.append(r)
    return keep


def build_body_lod1():
    """LOD1: the LOD0 loft with most rings and corner points left out (see assetlib.loft_sub)."""
    bm, L = new_bm(False)
    L["uvsrc"] = bm.loops.layers.float_color.new("uvsrc")
    k = K_LP
    rule = LOD1["rings"]
    nodes, idx = shell_nodes()
    meta = []
    rings = sample_profile(nodes, "lp", meta)
    keep_r = lod_rings({i: n for n, i in idx.items()}, meta, rule)
    # the seam groove (two concave creases, three UV islands in LOD0) becomes one band that shows the groove floor
    ring_of = lambda name: next(r for r, srcs in enumerate(meta) if any(i == idx[name] for i, _, _ in srcs))
    band = max(a for a, r in enumerate(keep_r) if r < ring_of("g0"))
    assert keep_r[band + 1] == ring_of("c0")
    keep_p = A.keep_points(k, LOD1["arc"])
    V = A.loft_sub(bm, L, rings, k, keep_r, keep_p, part=0, cap="back", uvsrc={band: (ring_of("g0"), ring_of("g1"))})
    if POCKET:      # same hand grips as LOD0 (their UV space sits inside the cover island, so they cannot be skipped)
        bm.normal_update()
        ra = next(r for r, ring in enumerate(rings) if ring[2] == IDX_TAPER)
        a = max(q for q, r in enumerate(keep_r) if r <= ra)
        pa, pb = A.ring_points(rings[ra][0], k), A.ring_points(rings[ra + 1][0], k)
        u0, u1, v0, v1, dep, shr = POCKET
        for i, part, va, vb in ((4 * k + 3, 2, v0, v1), (2 * k + 1, 3, 1.0 - v1, 1.0 - v0)):
            e = keep_p.index(i)
            j = (e + 1) % len(keep_p)
            i2 = (i + 1) % (4 * (k + 1))
            assert keep_p[j] == i2
            face = bm.faces.get((V[a][e], V[a + 1][e], V[a + 1][j], V[a][j]))
            add_pocket(bm, L, face, u0, u1, va, vb, dep, shr, part, False,
                       ref=[Vector(pa[i]), Vector(pb[i]), Vector(pb[i2]), Vector(pa[i2])])
    if NECK:
        nodes, idx = neck_nodes()
        meta = []
        rings = sample_profile(nodes, "lp", meta)
        A.loft_sub(bm, L, rings, K_NECK, lod_rings({i: n for n, i in idx.items()}, meta, rule), A.keep_points(K_NECK),
                   part=1, cap="ncap")
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    if CHIN_SPLIT:
        split_control_strip(bm, L, k)
    part = 10
    for cx, cz, w, h, p in BUTTONS:                      # the key caps only
        tag_face(L, bm.faces.new(button_rect(bm, cx, cz, w / 2 - BTN_C, h / 2 - BTN_C, YF - p)), "btn", part=part)
        part += 1
    for cx, cz, r0, r1, p in KNOBS:
        A.add_cyl_sub(bm, L, "knob", (cx, YF + 0.0008, cz), (cx, YF - p, cz), r0, r1, KNOB_N, 2, part)
        part += 1
    for cx, cy in FEET:
        if LOD1["feet"]:
            A.add_cyl_sub(bm, L, "foot", (cx, cy, ZB + FOOT_EMB), (cx, cy, 0.0), FOOT_R[0], FOOT_R[1], FOOT_N, 2, part)
        part += 1
    bm.normal_update()
    return bm, L


# ----------------------------------------------------------------------------------------------
# High-poly floating details
# ----------------------------------------------------------------------------------------------
def build_floaters():
    F = Floaters()
    nf, tx = (0, -1, 0), (1, 0, 0)
    # --- control strip: speaker grille(s)
    for cx, cz, cnt, pitch, length, width, margin in GRILLES:
        F.vent((cx, YF, cz), nf, tx, cnt, pitch, length, width, margin=margin)
    # --- control strip: IR window, LED  (the gaps around the real buttons are painted in compose())
    if IR:
        cx, cz, w, h, r = IR
        F.panel((cx, YF, cz), nf, tx, w, h, r, 0.0006, "ir", dref=0.006)
    if LED:
        cx, cz, dia = LED
        F.tub((cx, YF, cz), nf, tx, dia, dia, dia / 2,
              [(-0.0008, 0, None), (0.0, 0, "dark"), (0.0003, -0.0004, "led"), (0.0010, 0.0004, "led")], "led", seg=6, dref=0.004)
    # blank badge plate (no logo, no text)
    if BADGE:
        cx, cz, w, h = BADGE
        F.tub((cx, YF, cz), nf, tx, w, h, 0.0008,
              [(-0.0006, 0, None), (0.0, 0, "accent"), (0.0004, 0.0006, "accent")], "accent", seg=2)
    if SWITCH:      # slide switch: dark slot with a small metal nub
        cx, cz, w, h = SWITCH
        F.tub((cx, YF, cz), nf, tx, w, h, 0.001,
              [(-0.0005, 0, None), (0.0, 0, "dark"), (0.0004, -0.0010, "dark")], "dark", seg=2, hover=0.0006, dref=0.0012)
        F.tub((cx + w * 0.18, YF, cz), nf, tx, w * 0.30, h * 0.70, 0.0005,
              [(0.0, 0, "accent"), (0.0003, 0.0008, "accent")], "accent", seg=2, hover=0.0006)
    for cx, cz, r0, r1, p in KNOBS:     # pointer line on each knob cap
        F.slot((cx, YF - p, cz + 0.45 * r1), nf, (0, 0, 1), 0.55 * r1, 0.0013)
    # --- top of the tapered cover: blocks of long vent slots
    c, n = FRAMES["top"]
    b = n.cross(Vector((1, 0, 0)))
    v = TOP_VENTS
    for x in v["xs"]:
        F.vent(Vector((x, c.y, c.z)) + b * v["shift"], n, b, v["count"], v["pitch"], v["length"], v["width"], v["margin"])
    # --- sides of the tapered cover: short louvre stacks
    v = SIDE_VENTS
    for side in ("right", "left") if v else ():
        c, n = FRAMES[side]
        t = Vector((-n.y, n.x, 0)).normalized()
        if t.y < 0:
            t = -t
        p = c + t * v["shift"]
        p.z = v["z"]
        F.vent(p, n, t, v["count"], v["pitch"], v["length"], v["width"], v["margin"])
    # --- rear face
    nb, tb = (0, 1, 0), (-1, 0, 0)
    v = REAR_VENTS
    for x in v["xs"]:
        F.vent((x, YB, v["z"]), nb, tb, v["count"], v["pitch"], v["length"], v["width"], v["margin"])
    for x, z in REAR_WELLS:
        F.well((x, YB, z), nb, tb, WELL_R)
    # connector plate with recessed jacks and a slide switch
    pl = PLATE
    jx = pl["x"]
    F.panel((jx, YB, pl["z"]), nb, tb, pl["w"], pl["h"], 0.004 * DS, 0.0012, "metal", hover=0.00025)
    for z in pl["rings"]:
        F.ring((jx, YB, z), nb, tb, pl["ring_r"][0], pl["ring_r"][1], "metal")
    if pl["coax"]:                              # antenna socket without geometry
        z, ro, ri = pl["coax"]
        F.ring((jx, YB, z), nb, tb, ro, ri, "accent")
    if pl["switch"]:
        z, w, h = pl["switch"]
        F.tub((jx, YB, z), nb, tb, w, h, 0.001,
              [(-0.0005, 0, "metal"), (0.0, 0, "metal"), (0.0004, -0.0012, "dark")], "dark", seg=2, hover=0.0006, dref=0.0012)
    for z in pl["dots"]:
        F.tub((jx, YB, z), nb, tb, 0.005, 0.005, 0.0025,
              [(-0.0004, 0, "metal"), (0.0, 0, "accent"), (0.0008, 0.0008, "accent")], "accent", seg=4, hover=0.0006)
    # rating label (blank) and mains inlet
    F.tub((LABEL[0], YB, LABEL[1]), nb, tb, LABEL[2], LABEL[3], 0.003 * DS,
          [(-0.0006, 0, None), (0.0, 0, "label"), (0.0003, 0.00015, "label")], "label", seg=3)
    il = INLET
    F.panel((il["x"], YB, il["z"]), nb, tb, il["w"], il["h"], 0.004 * DS, 0.0020, "dark", dref=0.002)
    for sx in (-1, 1):
        F.tub((il["x"] + sx * il["pin"][0], YB, il["z"]), nb, tb, il["pin"][1], il["pin"][2], 0.0008 * DS,
              [(0.0, 0, "accent"), (0.0003, 0.0012, "accent")], "accent", seg=2, hover=0.0006)
    # --- neck housing: a few slots, a service-hole plug and two screws
    if NECK:
        v = NECK_VENT
        F.vent((NKX, YN, v["z"]), nb, tb, v["count"], v["pitch"], v["length"], v["width"], v["margin"])
        z, r = NECK_PLUG
        F.tub((NKX, YN, z), nb, tb, 2 * r, 2 * r, r,
              [(-0.0010, 0, None), (0.0, 0, None), (0.0004, -0.0006, None), (0.0010, -0.0006, None), (0.0016, 0.0, None)],
              None, seg=8, dref=0.0015)
        for x, z in NECK_WELLS:
            F.well((NKX + x, YN, z), nb, tb, WELL_R)
    return F


# ----------------------------------------------------------------------------------------------
# UV island weights
# ----------------------------------------------------------------------------------------------
def island_weight(g, sec):
    if g == "frame":
        return 2.6 if sec == CTRL_SEC else 1.5
    if g in ("slope", "rim"):
        return 1.5
    if g == "lip":
        return 0.8
    if g in ("shell", "cover", "groove"):
        return 0.3 if sec == SEC_B else 1.0
    if g == "back":
        return 0.9
    if g in ("neck", "ncap"):
        return 0.8
    if g in ("btn", "knob"):
        return 2.6
    if g == "foot":
        return 0.45
    if g == "pocket":
        return 0.7
    return 1.0


# ----------------------------------------------------------------------------------------------
# Texture composition
# ----------------------------------------------------------------------------------------------
PALETTE = {
    # class: (sRGB 0..255, roughness, metallic)
    "black": {
        "body": ((30, 30, 32), 0.42, 0.0),          # front cabinet: satin black ABS
        "rear": ((25, 25, 26), 0.54, 0.0),          # rear cover: slightly more matte moulding
        "mask": ((17, 17, 18), 0.56, 0.0),
        "dark": ((3, 3, 3), 0.90, 0.0),
        "button": ((44, 44, 47), 0.32, 0.0),
        "ir": ((34, 7, 10), 0.16, 0.0),
        "led": ((150, 16, 12), 0.22, 0.0),
        "metal": ((138, 138, 132), 0.46, 0.6),
        "rubber": ((14, 14, 14), 0.90, 0.0),
        "label": ((176, 178, 178), 0.42, 0.5),
        "accent": ((158, 158, 154), 0.34, 0.80),
    },
    "silver": {
        "body": ((188, 190, 193), 0.38, 0.60),      # front cabinet: silver paint
        "rear": ((150, 152, 157), 0.47, 0.35),      # rear cover: grey-silver moulding
        "mask": ((19, 19, 21), 0.50, 0.0),
        "dark": ((4, 4, 4), 0.90, 0.0),
        "button": ((62, 64, 68), 0.36, 0.0),
        "ir": ((34, 7, 10), 0.16, 0.0),
        "led": ((150, 16, 12), 0.22, 0.0),
        "metal": ((138, 138, 132), 0.46, 0.6),
        "rubber": ((14, 14, 14), 0.90, 0.0),
        "label": ((226, 226, 220), 0.60, 0.0),
        "accent": ((158, 158, 154), 0.34, 0.80),
    },
}


def label_print(P, lab):
    """Unreadable 'greeked' print on the rating label: a header block and a few bars. No text."""
    lx = (P[..., 0] - LABEL[0]) / (LABEL[2] / 2)
    lz = (P[..., 2] - LABEL[1]) / (LABEL[3] / 2)
    ink = np.zeros(lab.shape)

    def box(x0, x1, z0, z1):
        ex, ez = 0.0006 / (LABEL[2] / 2), 0.0006 / (LABEL[3] / 2)
        return (smoothstep(x0 - ex, x0 + ex, lx) * (1 - smoothstep(x1 - ex, x1 + ex, lx)) *
                smoothstep(z0 - ez, z0 + ez, lz) * (1 - smoothstep(z1 - ez, z1 + ez, lz)))

    ink = np.maximum(ink, box(-0.78, 0.78, 0.60, 0.84))
    for i, ln in enumerate((0.95, 0.60, 0.80, 0.45, 0.88, 0.52)):
        zc = 0.40 - i * 0.20
        ink = np.maximum(ink, 0.8 * box(-0.78, -0.78 + 1.56 * ln, zc - 0.045, zc + 0.045))
    ink = np.maximum(ink, box(0.30, 0.78, -0.86, -0.62))
    return ink * lab


def compose(maps, variant):
    pal = PALETTE[variant]
    ids, ao, P, N, valid = maps["ids"], maps["ao"], maps["pos"], maps["nobj"], maps["valid"]
    w = dict(ids)
    body_all = 1.0 - np.clip(sum(ids.values()), 0, 1)
    w["rear"] = body_all * maps["rear"]
    w["body"] = body_all - w["rear"]
    alb = sum(w[c][..., None] * srgb2lin(pal[c][0]) for c in pal)
    rough = sum(w[c] * pal[c][1] for c in pal)
    metal = sum(w[c] * pal[c][2] for c in pal)
    body = body_all
    plastic = np.clip(body_all + w["mask"] + w["button"], 0, 1)

    lo = fbm(P, 9.0, 4, 3)                 # broad handling smudges
    mid = fbm(P, 60.0, 3, 11)
    fine = fbm(P, 900.0, 2, 5) - 0.5       # paint flake / moulding grain, tied to the surface not the texels
    up = np.clip(N[..., 2], 0, 1) ** 2
    cav = 1.0 - ao
    dust = np.clip(up * (0.35 + 0.65 * lo) + 0.6 * smoothstep(0.15, 0.6, cav) * (0.4 + 0.6 * mid), 0, 1) * plastic
    edge = maps["edge"] * plastic
    ink = label_print(P, ids["label"])

    if variant == "black":
        rough = rough + body * ((lo - 0.5) * 0.10 + (mid - 0.5) * 0.05 + fine * 0.05)
        alb = alb * (1 + body[..., None] * (lo[..., None] - 0.5) * 0.10)
        rough = rough - edge * 0.10                          # handling polish on edges
        alb = alb + edge[..., None] * 0.004
        dcol = srgb2lin((96, 90, 80))
        alb = alb + (dcol - alb) * (dust * 0.10)[..., None]
        rough = rough + dust * 0.22
    else:
        flake = fine * body
        rough = rough + body * ((lo - 0.5) * 0.06 + (mid - 0.5) * 0.05) + flake * 0.12
        metal = metal + flake * 0.20 + body * (mid - 0.5) * 0.06
        alb = alb * (1 + flake[..., None] * 0.08 + body[..., None] * (lo[..., None] - 0.5) * 0.05)
        wear = edge * smoothstep(0.45, 0.8, mid) * body       # paint rubbed thin on edges
        alb = alb * (1 - 0.22 * wear[..., None])
        metal = metal - 0.25 * wear
        rough = rough - edge * 0.05
        dcol = srgb2lin((84, 78, 68))
        alb = alb + (dcol - alb) * (dust * 0.16)[..., None]
        rough = rough + dust * 0.20
        metal = metal * (1 - 0.5 * dust)

    alb = alb * (1 - 0.82 * ink[..., None])
    rough = rough + 0.15 * ink
    metal = metal * (1 - ink)
    occ = np.clip(ao, 0, 1)
    alb = alb * (0.40 + 0.60 * occ ** 1.1)[..., None]        # bake part of the cavity shading into albedo
    base = lin2srgb(alb)
    orm = np.stack([occ, np.clip(rough, 0.04, 1.0), np.clip(metal, 0, 1)], axis=-1)
    bg = lin2srgb(srgb2lin(pal["body"][0]))
    base = np.where(valid[..., None], base, bg)
    orm = np.where(valid[..., None], orm, np.array((1.0, pal["body"][1], pal["body"][2])))
    return base, orm


def paint_button_gaps(maps):
    """Dark clearance gap + contact shadow around the real buttons / knobs, painted on the front plane."""
    P, N = maps["pos"], maps["nobj"]
    front = (N[..., 1] < -0.95) & (np.abs(P[..., 1] - YF) < 0.0008)
    gap = np.zeros((A.TEX, A.TEX))
    shadow = np.zeros((A.TEX, A.TEX))
    for cx, cz, w, h, p in BUTTONS:
        r = 0.0012
        qx = np.abs(P[..., 0] - cx) - (w / 2 + 0.0009 - r)
        qz = np.abs(P[..., 2] - cz) - (h / 2 + 0.0009 - r)
        sd = np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0) - r
        gap = np.maximum(gap, 1 - smoothstep(-0.0003, 0.0003, sd))
        shadow = np.maximum(shadow, np.exp(-np.maximum(sd, 0) / 0.0022))
    for cx, cz, r0, r1, p in KNOBS:
        sd = np.hypot(P[..., 0] - cx, P[..., 2] - cz) - (r0 + 0.0008)
        gap = np.maximum(gap, 1 - smoothstep(-0.0003, 0.0003, sd))
        shadow = np.maximum(shadow, np.exp(-np.maximum(sd, 0) / 0.0030))
    gap, shadow = gap * front, shadow * front
    maps["ids"]["dark"] = np.maximum(maps["ids"]["dark"], gap)
    maps["depth"] = np.maximum(maps["depth"], gap)
    maps["ao"] = maps["ao"] * (1 - 0.45 * shadow)


def pre_derive(maps):
    """Exact per-face classes of the low poly, then the painted gaps."""
    ids, a, b = maps["ids"], maps["lpa"], maps["lpb"]
    ids["mask"], ids["button"], ids["rubber"] = a[..., 0], a[..., 1], a[..., 2]
    ids["metal"] = np.maximum(ids["metal"], b[..., 0])
    maps["rear"] = b[..., 1]
    paint_button_gaps(maps)


# ----------------------------------------------------------------------------------------------
# One size, start to finish
# ----------------------------------------------------------------------------------------------
def build_size(size):
    sp = spec_for(size)
    configure(sp)
    tex = args.tex or sp["TEX"]
    name = "crt%d" % size
    sc = A.reset_scene()
    A.setup(NAME=name, TEX=tex, SS=max(1, 2048 // tex), GROUPS=GROUPS, NOSPLIT=NOSPLIT, CLASSES=CLASSES,
            LP_CLASS_A=LP_CLASS_A, LP_CLASS_B=LP_CLASS_B, island_weight=island_weight)
    TEXN = A.TEX

    # ---- low poly body
    bm, L = build_body(False)
    A.paint_lp_classes(bm, L)
    n_isl = A.mark_sharp_and_islands(bm, L)
    float_src = build_floaters() if args.stage == "full" else None
    body = A.bm_to_object(bm, "Body")
    bm.free()
    log("low poly: %d faces, %d islands" % (len(body.data.polygons), n_isl))

    # ---- screen
    screen = screen_object("Screen", K_LP, nl=SCREEN_SUB[size][0], ns=SCREEN_SUB[size][1])
    screen.data.materials.append(A.make_screen_material())

    if args.stage in ("full", "uv"):
        A.layout_uvs(body)
    if args.stage == "uv":
        return None

    # ---- LOD1 (built before LOD0 is triangulated: it copies UVs from the LOD0 atlas vertex for vertex)
    bm1, L1 = build_body_lod1()
    A.mark_sharp(bm1, L1)
    if args.stage == "full":
        table, igrp = A.uv_table(body)
        A.transfer_uvs(bm1, L1, table, igrp)
    body1 = A.bm_to_object(bm1, "Body_lod1")
    bm1.free()
    screen1 = screen_object("Screen_lod1", K_LP, scales=(1.0,), nl=0, ns=0, keep=A.keep_points(K_LP, LOD1["arc"]))
    screen1.data.materials.append(screen.data.materials[0])

    tris, tris1 = {}, {}
    for o, o_s, t in ((body, screen, tris), (body1, screen1, tris1)):
        A.triangulate(o)
        A.add_weighted_normals(o, keep_sharp=True, apply=True)
        t["Body"], t["Screen"] = A.tri_count(o), A.tri_count(o_s)
        t["total"] = t["Body"] + t["Screen"]
    log("triangles LOD0", tris, " LOD1", tris1, "(%.0f%%)" % (100 * tris1["total"] / tris["total"]))
    if tris["total"] > BUDGET[size]:
        log("WARNING: over budget %d > %d" % (tris["total"], BUDGET[size]))
        assert not BUDGET_STRICT, "triangle budget exceeded"

    tex_files = []
    files = {}
    if args.stage == "geo":
        mat = A.make_body_material(None, None, None)
        body.data.materials.append(mat)
        body1.data.materials.append(mat)
        A.export_as(os.path.join(OUT, name + "_geo.glb"), [(body, "Body"), (screen, "Screen")])
        A.export_as(os.path.join(OUT, name + "_geo_lod1.glb"), [(body1, "Body"), (screen1, "Screen")])
    else:
        # ---- high poly
        hbm, hL = build_body(True)
        for f in hbm.faces:
            set_cls(hL, f, None)
        hp = A.bm_to_object(hbm, "HP_body")
        hbm.free()
        A.add_weighted_normals(hp, keep_sharp=False, apply=True)
        fl = A.bm_to_object(float_src.bm, "HP_float")
        float_src.bm.free()
        gbm = bmesh.new()
        build_screen(gbm, K_HP, scales=(1.0, 0.8, 0.6, 0.4, 0.2), nl=12, ns=9)
        glass = A.bm_to_object(gbm, "HP_glass")
        gbm.free()
        log("high poly: body %d faces, floaters %d faces" % (len(hp.data.polygons), len(fl.data.polygons)))

        # ---- bake
        body1.hide_render = screen1.hide_render = True
        maps = A.bake_maps(body, [screen, body1, screen1], [hp], fl, [glass], args.ao_samples, AO_DIST, pre_derive)
        nrm_path = os.path.join(TEXDIR, name + "_normal.png")
        write_png(nrm_path, maps["normal"] * 0.5 + 0.5)
        tex_files.append("textures/%s_normal.png" % name)

        if args.debug:
            dbg = os.path.join(OUT, "debug")
            os.makedirs(dbg, exist_ok=True)
            ids = maps["ids"]
            write_png(os.path.join(dbg, name + "_ao.png"), np.repeat(maps["ao"][..., None], 3, -1))
            write_png(os.path.join(dbg, name + "_depth.png"), np.repeat(maps["depth"][..., None], 3, -1))
            write_png(os.path.join(dbg, name + "_edge.png"), np.repeat(maps["edge"][..., None], 3, -1))
            write_png(os.path.join(dbg, name + "_ids.png"),
                      np.stack([ids["mask"] + ids["metal"], ids["dark"] + ids["label"], ids["button"] + ids["ir"]], -1))

        # ---- compose + export both variants, both LODs
        for variant in ("black", "silver"):
            base, orm = compose(maps, variant)
            bp = os.path.join(TEXDIR, "%s_%s_baseColor.png" % (name, variant))
            op = os.path.join(TEXDIR, "%s_%s_orm.png" % (name, variant))
            write_png(bp, base)
            write_png(op, orm)
            tex_files += ["textures/%s_%s_baseColor.png" % (name, variant), "textures/%s_%s_orm.png" % (name, variant)]
            mat = A.make_body_material(bp, op, nrm_path)
            for o in (body, body1):
                if not o.data.materials:
                    o.data.materials.append(mat)
            files[variant] = {"lod0": "%s_%s.glb" % (name, variant), "lod1": "%s_%s_lod1.glb" % (name, variant)}
            A.export_as(os.path.join(OUT, files[variant]["lod0"]), [(body, "Body"), (screen, "Screen")])
            A.export_as(os.path.join(OUT, files[variant]["lod1"]), [(body1, "Body"), (screen1, "Screen")])

    # ---- metadata (glTF space: +Y up, front +Z)
    co = np.array([v.co[:] for v in body.data.vertices])
    lo, hi = co.min(0), co.max(0)
    meta = {
        "name": name,
        "description": "%d-inch CRT monitor/TV of the video-tower family, low-poly with baked normal/AO, "
                       "two colour variants, two LODs." % size,
        "units": "meters",
        "convention": {"up": "+Y", "front": "+Z", "origin": "bottom centre of the body footprint"},
        "dimensions": {"width": round(float(hi[0] - lo[0]), 4), "height": round(float(hi[2] - lo[2]), 4),
                       "depth": round(float(hi[1] - lo[1]), 4)},
        "bounds": {"min": [round(float(lo[0]), 4), round(float(lo[2]), 4), round(float(-hi[1]), 4)],
                   "max": [round(float(hi[0]), 4), round(float(hi[2]), 4), round(float(-lo[1]), 4)]},
        "screen": {
            "node": "Screen", "material": "Screen",
            "center": [round(SXC, 4), round(SZC, 4), round(-Y_GLASS_C, 4)],
            "width": SW, "height": SH, "aspect": "4:3",
            "diagonal_m": round(math.hypot(SW, SH), 4), "diagonal_inch": round(math.hypot(SW, SH) / 0.0254, 2),
            "normal": [0, 0, 1], "corner_radius": SR,
            "rect_min": [round(SX0, 4), round(SZ0, 4)], "rect_max": [round(SX1, 4), round(SZ1, 4)],
            "bulge": GLASS_SAG, "rim_z_at_corners": round(-(Y_GLASS_C + GLASS_SAG), 4),
            "uv_origin": "bottom-left", "uv_v_up_in_gltf": True,
            "uv": "TEXCOORD_0 as stored in the glb / three.js geometry.attributes.uv: u 0->1 = left->right (+X), "
                  "v 0->1 = bottom->top (+Y); the 0..1 square is exactly the visible picture rectangle",
        },
        "nodes": ["Body", "Screen"],
        "materials": ["Body", "Screen"],
        "triangles": tris,
        "triangles_lod1": tris1,
        "triangle_budget": BUDGET[size],
        "texture_size": [TEXN, TEXN],
        "textures": tex_files,
        "variants": files,
    }
    if args.stage == "full":
        with open(os.path.join(OUT, name + ".json"), "w") as fh:
            json.dump(meta, fh, indent=2)
    log("done", json.dumps(meta["dimensions"]), json.dumps(tris), json.dumps(tris1))
    return meta


# extra outline points on the long / short picture edges (they carry the tube bulge)
SCREEN_SUB = {25: (3, 2), 20: (3, 2), 14: (2, 1), 10: (2, 1), 6: (1, 1)}

for _size in [int(s) for s in args.sizes.split(",") if s.strip()]:
    build_size(_size)
