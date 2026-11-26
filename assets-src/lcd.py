# lcd.py -- flat-panel retrofit modules for the 10-inch and 6-inch CRT slots of the video tower
#
#   blender -b --factory-startup -P lcd.py -- --out <dir> [--sizes 10,6]
#
# In the 2019-2022 restoration the small sets at the top of the tower were replaced by LCDs.  Each
# module here occupies exactly the bounding box of the CRT it replaces (same origin, width, height and
# depth, picture centre at the same height), but it is built the way a panel-mount display is: a thin
# dark-bezel panel bolted to an aluminium mounting plate that stands on a sled with two gussets, the
# driver box hanging off the back and nothing but air where the tube used to be.
#
# Writes lcd<N>.glb (nodes Body + Screen), textures/lcd<N>_{baseColor,normal,orm}.png, lcd<N>.json.
# Blender space while building: X right, Z up, the panel faces -Y.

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
from assetlib import (S, Node, sample_profile, new_bm, loft, add_box, add_prism, set_cls, Floaters, log,
                      SEC_B, smoothstep, fbm, vnoise, srgb2lin, lin2srgb, write_png)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
ap.add_argument("--sizes", default="10,6")
ap.add_argument("--stage", default="full", choices=["geo", "full"])
ap.add_argument("--tex", type=int, default=512)
ap.add_argument("--ao-samples", type=int, default=160)
args = ap.parse_args(argv)
OUT = os.path.abspath(args.out)
TEXDIR = os.path.join(OUT, "textures")
os.makedirs(TEXDIR, exist_ok=True)

# slot = outer box of the CRT being replaced (crt_family.py), scz = height of its picture centre;
# AW x AH = active area of a stock 4:3 industrial panel that fits the slot (12.1" and 6.5")
SLOTS = {
    10: dict(W=0.268, H=0.2339, D=0.292, scz=0.1275, AW=0.2458, AH=0.1843, inch=12.1, bz=0.0110, chin=0.0170,
             PT=0.012, TT=0.010, TB=0.003, d=1.0),
    6: dict(W=0.198, H=0.1447, D=0.214, scz=0.0760, AW=0.1325, AH=0.0994, inch=6.5, bz=0.0090, chin=0.0140,
            PT=0.010, TT=0.008, TB=0.0025, d=0.8),
}
BUDGET = 400
GROUPS = ["pside", "pfront", "plip", "tray", "box", "gusset", "base"]
NOSPLIT = {"tray", "box", "gusset", "base"}
CLASSES = ["dark", "led", "label", "accent", "button", "port"]
LP_CLASS_A = {"pside": 0, "pfront": 0, "plip": 0, "box": 1, "tray": 2, "gusset": 2, "base": 2}   # bezel, box, plate
K_LP, K_HP = 2, 8


def configure(size):
    g = globals()
    g.update(SLOTS[size])
    g["YF"] = -D / 2                                   # panel front
    g["YT0"], g["YT1"] = YF + PT, YF + PT + TT        # mounting plate (a shallow tray): front / back
    g["PW"], g["PH"] = AW + 2 * bz, AH + bz + chin
    g["AZ0"], g["AZ1"] = scz - AH / 2, scz + AH / 2    # active area, centred on the CRT's picture centre height
    g["PZ0"], g["PZ1"] = AZ0 - chin, AZ1 + bz
    assert PZ0 > TB + 0.002 and PZ1 < H - 0.001 and PW <= W + 1e-9, "panel does not fit the slot"
    g["BOX"] = ((-0.30 * W, YT1, scz - 0.24 * H), (0.30 * W, YT1 + 0.028 * d, scz + 0.20 * H))
    g["GX"] = W / 2                                     # outer face of the side cheeks (flush with the slot)
    g["GT"] = 0.004 * d                                 # cheek / rail thickness
    g["RH"] = 0.014 * d                                 # height of the sled's side rails and rear upstand
    g["GY"] = YT1 + 0.60 * (D / 2 - YT1)                # where the cheek's slope lands on the rail
    g["GZ"] = TB + 0.80 * (H - TB)                      # cheek height
    g["TL"] = 0.020 * d                                 # flat top of the cheek
    g["LIP"] = 0.0015


def panel_nodes():
    rc = 0.0035 * d
    back = S(-PW / 2, PW / 2, PZ0, PZ1, rc, YT0)
    edge = S(-PW / 2, PW / 2, PZ0, PZ1, rc, YF)
    opn = S(-AW / 2 - 0.0008, AW / 2 + 0.0008, AZ0 - 0.0008, AZ1 + 0.0008, 0.0016, YF)
    lip = S(-AW / 2, AW / 2, AZ0, AZ1, 0.0010, YF + LIP)
    return [Node(back, "pside"),
            Node(edge, "pfront", fa=0.0022 * d, fb=0.0022 * d, lp=1, hp=6),
            Node(opn, "plip", fa=0.0004, fb=0.0004, lp=0, hp=3),
            Node(lip, "plip")]


def build_body(hp):
    bm, L = new_bm(hp)
    loft(bm, L, sample_profile(panel_nodes(), "hp" if hp else "lp"), K_HP if hp else K_LP, part=0)
    bv = 0.0007
    add_box(bm, L, "tray", (-W / 2, YT0, TB), (W / 2, YT1, H), 1, hp, bv)
    add_box(bm, L, "box", BOX[0], BOX[1], 2, hp, 0.0012, skip=("y-",))
    for sx, part in ((-1, 3), (1, 4)):      # cheek = gusset + side rail of the sled, one folded plate
        x0, x1 = sorted((sx * GX, sx * (GX - GT)))
        add_prism(bm, L, "gusset", [(YT1, TB), (D / 2, TB), (D / 2, TB + RH), (GY, TB + RH), (YT1 + TL, GZ), (YT1, GZ)],
                  x0, x1, part, hp, 0.0005)
    add_box(bm, L, "base", (-W / 2, YF + 0.004, 0.0), (W / 2, D / 2, TB), 5, hp, bv)
    add_box(bm, L, "base", (-GX + GT, D / 2 - GT, TB), (GX - GT, D / 2, TB + RH), 6, hp, 0.0005, skip=("z-", "x-", "x+"))
    bm.normal_update()
    return bm, L


def screen_object():
    bm = bmesh.new()
    y = YF + LIP - 0.0002
    vs = [bm.verts.new((x, y, z)) for x, z in ((-AW / 2, AZ0), (AW / 2, AZ0), (AW / 2, AZ1), (-AW / 2, AZ1))]
    f = bm.faces.new(vs)
    uvl = bm.loops.layers.uv.new("UVMap")
    for l in f.loops:       # glTF uv: u right, v up; Blender's exporter writes 1 - v
        l[uvl].uv = ((l.vert.co.x + AW / 2) / AW, 1.0 - (l.vert.co.z - AZ0) / AH)
    ob = A.bm_to_object(bm, "Screen")
    bm.free()
    A.triangulate(ob)
    return ob


def build_floaters():
    F = Floaters()
    nf, tx = (0, -1, 0), (1, 0, 0)
    nb, tb = (0, 1, 0), (-1, 0, 0)
    zc = PZ0 + chin / 2
    # --- bezel chin: power LED and a row of tact switches (no logo)
    F.tub((0.44 * PW, YF, zc), nf, tx, 0.0030, 0.0030, 0.0015,
          [(-0.0006, 0, None), (0.0, 0, "dark"), (0.0003, -0.0003, "led"), (0.0008, 0.0002, "led")], "led", seg=6, dref=0.004)
    nbt = 4 if PW > 0.2 else 3
    for i in range(nbt):
        F.panel((0.44 * PW - 0.012 - (i + 1) * 0.0105 * d, YF, zc), nf, tx, 0.0062 * d, 0.0034 * d, 0.0008, 0.0005, "button",
                dref=0.004)
    # --- mounting plate, front: screws wherever the plate shows around the panel, slotted holes in wide ears
    ear = (W - PW) / 2
    sx_ = W / 2 - max(0.0065, ear / 2)
    for x in (-sx_, sx_):
        for z in (TB + 0.0085, H - 0.0085) if ear > 0.012 else (TB + (PZ0 - TB) / 2,):
            F.tub((x if ear > 0.012 else x * 0.86, YT0, z), nf, tx, 0.0052, 0.0052, 0.0026,
                  [(-0.0005, 0, None), (0.0, 0, "accent"), (0.0006, 0.0007, "accent")], "accent", seg=5, hover=0.0005)
        if ear > 0.012:
            F.slot((x, YT0, scz), nf, (0, 0, 1), 0.34 * H, 0.0042)
    # --- mounting plate, back: four studs around the driver box
    for x in (-0.40 * W, 0.40 * W):
        for z in (scz - 0.30 * H, scz + 0.30 * H):
            F.tub((x, YT1, z), nb, tb, 0.006, 0.006, 0.003,
                  [(-0.0005, 0, None), (0.0, 0, "accent"), (0.0006, 0.0009, "accent")], "accent", seg=5, hover=0.0005)
    # --- driver box: vent block, blank rating label, signal / power ports, cover screws
    yb = BOX[1][1]
    bw, bz0, bz1 = BOX[1][0] - BOX[0][0], BOX[0][2], BOX[1][2]
    bh = bz1 - bz0
    pitch = 0.0052 * d
    F.vent((-0.22 * bw, yb, bz0 + 0.66 * bh), nb, tb, max(3, int(0.42 * bh / pitch)), pitch, 0.36 * bw, 0.0023 * d,
           0.003)
    F.tub((0.24 * bw, yb, bz0 + 0.66 * bh), nb, tb, 0.30 * bw, 0.40 * bh, 0.002,
          [(-0.0006, 0, None), (0.0, 0, "label"), (0.0003, 0.00015, "label")], "label", seg=3)
    g["LABEL"] = (0.24 * bw, bz0 + 0.66 * bh, 0.30 * bw, 0.40 * bh)
    for x, w, cls in ((-0.26 * bw, 0.26 * bw, "port"), (0.10 * bw, 0.16 * bw, "dark"), (0.32 * bw, 0.10 * bw, "dark")):
        F.panel((x, yb, bz0 + 0.20 * bh), nb, tb, w, 0.105 * bh + 0.004, 0.0015, 0.0018, cls, dref=0.002)
    for sx in (-1, 1):
        for z in (bz0 + 0.006, bz1 - 0.006):
            F.well((sx * (bw / 2 - 0.006), yb, z), nb, tb, 0.0026)
    # --- gussets: a flanged lightening pocket; sled: two fixing slots and screws
    for sx in (-1, 1):
        c = Vector((sx * GX, YT1 + 0.30 * (GY - YT1), TB + 0.30 * (GZ - TB)))
        F.panel(c, (sx, 0, 0), (0, 1, 0), 0.34 * (GY - YT1), 0.34 * (GZ - TB), 0.004, 0.0012, None, dref=0.004)
    nz = (0, 0, 1)
    for sx in (-1, 1):
        F.slot((sx * 0.28 * W, YT1 + 0.62 * (D / 2 - YT1), TB), nz, (0, 1, 0), 0.20 * D, 0.0050)
        for y in (YT1 + 0.22 * (D / 2 - YT1), D / 2 - 0.010):
            F.tub((sx * 0.10 * W, y, TB), nz, tx, 0.0056, 0.0056, 0.0028,
                  [(-0.0005, 0, None), (0.0, 0, "accent"), (0.0006, 0.0007, "accent")], "accent", seg=5, hover=0.0005)
    return F


g = globals()


def island_weight(grp, sec):
    if grp == "pfront":
        return 2.4 if sec == SEC_B else 1.9
    if grp == "plip":
        return 1.6
    if grp == "base":
        return 0.6
    if grp == "gusset":
        return 0.9
    return 1.0


PALETTE = {
    # class: (sRGB 0..255, roughness, metallic)
    "plate": ((176, 179, 183), 0.40, 0.90),      # clear-anodised aluminium plate, sled and gussets
    "bezel": ((16, 17, 19), 0.46, 0.0),          # panel bezel: dark textured plastic
    "box": ((58, 60, 64), 0.52, 0.55),           # driver box: dark zinc-plated steel
    "dark": ((3, 3, 3), 0.90, 0.0),
    "led": ((40, 215, 120), 0.25, 0.0),
    "label": ((228, 228, 222), 0.60, 0.0),
    "accent": ((152, 152, 148), 0.34, 0.85),
    "button": ((34, 35, 38), 0.38, 0.0),
    "port": ((30, 52, 120), 0.50, 0.0),
}


def label_print(P, lab):
    """Greeked print: bars only, nothing readable."""
    lx = (P[..., 0] - LABEL[0]) / (LABEL[2] / 2)
    lz = (P[..., 2] - LABEL[1]) / (LABEL[3] / 2)
    ink = np.zeros(lab.shape)

    def box(x0, x1, z0, z1):
        ex, ez = 0.0005 / (LABEL[2] / 2), 0.0005 / (LABEL[3] / 2)
        return (smoothstep(x0 - ex, x0 + ex, lx) * (1 - smoothstep(x1 - ex, x1 + ex, lx)) *
                smoothstep(z0 - ez, z0 + ez, lz) * (1 - smoothstep(z1 - ez, z1 + ez, lz)))

    ink = np.maximum(ink, box(-0.80, -0.30, 0.45, 0.80))
    for i, ln in enumerate((0.90, 0.55, 0.75)):
        zc = 0.15 - i * 0.30
        ink = np.maximum(ink, 0.8 * box(-0.80, -0.80 + 1.6 * ln, zc - 0.08, zc + 0.08))
    return ink * lab


def pre_derive(maps):
    a = maps["lpa"]
    maps["bezel"], maps["boxm"] = a[..., 0], a[..., 1]


def compose(maps):
    pal = PALETTE
    ids, ao, P, N, valid = maps["ids"], maps["ao"], maps["pos"], maps["nobj"], maps["valid"]
    w = dict(ids)
    rest = 1.0 - np.clip(sum(ids.values()), 0, 1)
    w["bezel"] = rest * maps["bezel"]
    w["box"] = rest * maps["boxm"]
    w["plate"] = rest - w["bezel"] - w["box"]
    alb = sum(w[c][..., None] * srgb2lin(pal[c][0]) for c in pal)
    rough = sum(w[c] * pal[c][1] for c in pal)
    metal = sum(w[c] * pal[c][2] for c in pal)

    lo = fbm(P, 11.0, 4, 3)
    mid = fbm(P, 70.0, 3, 11)
    fine = fbm(P, 900.0, 2, 5) - 0.5
    grain = vnoise(P * np.array((14.0, 14.0, 1500.0)), 1.0, 23) - 0.5      # horizontal brushing of the sheet metal
    up = np.clip(N[..., 2], 0, 1) ** 2
    cav = 1.0 - ao
    edge = maps["edge"]
    plate, bezel, box = w["plate"], w["bezel"], w["box"]
    dust = np.clip(up * (0.30 + 0.70 * lo) + 0.5 * smoothstep(0.15, 0.6, cav) * (0.4 + 0.6 * mid), 0, 1) * (plate + bezel + box)

    rough = rough + plate * (grain * 0.16 + (lo - 0.5) * 0.08) + box * ((mid - 0.5) * 0.10 + fine * 0.06)
    alb = alb * (1 + plate[..., None] * (grain[..., None] * 0.10 + (lo[..., None] - 0.5) * 0.05)
                 + box[..., None] * (mid[..., None] - 0.5) * 0.14)
    rough = rough + bezel * (fine * 0.10 + (lo - 0.5) * 0.06) - edge * (bezel + box) * 0.08
    alb = alb + (edge * (bezel + box))[..., None] * 0.006
    dcol = srgb2lin((88, 82, 72))
    alb = alb + (dcol - alb) * (dust * 0.12)[..., None]
    rough = rough + dust * 0.18
    metal = metal * (1 - 0.45 * dust)

    ink = label_print(P, ids["label"])
    alb = alb * (1 - 0.82 * ink[..., None])
    occ = np.clip(ao, 0, 1)
    alb = alb * (0.40 + 0.60 * occ ** 1.1)[..., None]        # same cavity share in albedo as the CRT family
    base = lin2srgb(alb)
    orm = np.stack([occ, np.clip(rough, 0.04, 1.0), np.clip(metal, 0, 1)], axis=-1)
    base = np.where(valid[..., None], base, lin2srgb(srgb2lin(pal["plate"][0])))
    orm = np.where(valid[..., None], orm, np.array((1.0, pal["plate"][1], pal["plate"][2])))
    return base, orm


def build(size):
    configure(size)
    name = "lcd%d" % size
    sc = A.reset_scene()
    A.setup(NAME=name, TEX=args.tex, SS=max(1, 2048 // args.tex), GROUPS=GROUPS, NOSPLIT=NOSPLIT, CLASSES=CLASSES,
            LP_CLASS_A=LP_CLASS_A, LP_CLASS_B={}, island_weight=island_weight)
    bm, L = build_body(False)
    A.paint_lp_classes(bm, L)
    n_isl = A.mark_sharp_and_islands(bm, L)
    body = A.bm_to_object(bm, "Body")
    bm.free()
    screen = screen_object()
    screen.data.materials.append(A.make_screen_material((0.006, 0.007, 0.010, 1), 0.06))   # unlit LCD: blue-black, glossy
    if args.stage == "full":
        A.layout_uvs(body)
    A.triangulate(body)
    A.add_weighted_normals(body, keep_sharp=True, apply=True)
    tris = {"Body": A.tri_count(body), "Screen": A.tri_count(screen)}
    tris["total"] = tris["Body"] + tris["Screen"]
    log("low poly: %d islands, triangles %s" % (n_isl, tris))
    assert tris["total"] <= BUDGET, "triangle budget exceeded"

    tex_files = []
    if args.stage == "geo":
        body.data.materials.append(A.make_body_material(None, None, None))
        A.export_as(os.path.join(OUT, name + "_geo.glb"), [(body, "Body"), (screen, "Screen")])
    else:
        hbm, hL = build_body(True)
        for f in hbm.faces:
            set_cls(hL, f, None)
        hp = A.bm_to_object(hbm, "HP_body")
        hbm.free()
        A.add_weighted_normals(hp, keep_sharp=False, apply=True)
        F = build_floaters()
        fl = A.bm_to_object(F.bm, "HP_float")
        F.bm.free()
        A.add_weighted_normals(fl, keep_sharp=False, apply=True)     # large recessed floors stay flat instead of pillowing
        gbm = bmesh.new()
        gbm.faces.new([gbm.verts.new((x, YF + LIP - 0.0002, z)) for x, z in
                       ((-AW / 2 - 0.002, AZ0 - 0.002), (AW / 2 + 0.002, AZ0 - 0.002), (AW / 2 + 0.002, AZ1 + 0.002),
                        (-AW / 2 - 0.002, AZ1 + 0.002))])
        glass = A.bm_to_object(gbm, "HP_glass")
        gbm.free()
        maps = A.bake_maps(body, [screen], [hp], fl, [glass], args.ao_samples, 0.30 * W / 0.612, pre_derive)
        nrm_path = os.path.join(TEXDIR, name + "_normal.png")
        write_png(nrm_path, maps["normal"] * 0.5 + 0.5)
        base, orm = compose(maps)
        bp, op = os.path.join(TEXDIR, name + "_baseColor.png"), os.path.join(TEXDIR, name + "_orm.png")
        write_png(bp, base)
        write_png(op, orm)
        tex_files = ["textures/%s_%s.png" % (name, t) for t in ("normal", "baseColor", "orm")]
        body.data.materials.append(A.make_body_material(bp, op, nrm_path))
        A.export_as(os.path.join(OUT, name + ".glb"), [(body, "Body"), (screen, "Screen")])

    co = np.array([v.co[:] for v in body.data.vertices])
    lo, hi = co.min(0), co.max(0)
    meta = {
        "name": name,
        "description": "LCD retrofit module for the %d-inch CRT slot: %.1f-inch 4:3 panel on an aluminium mounting "
                       "plate and sled, same bounding box and origin as crt%d." % (size, inch, size),
        "units": "meters",
        "convention": {"up": "+Y", "front": "+Z", "origin": "bottom centre of the slot footprint"},
        "replaces": "crt%d" % size,
        "slot": {"width": W, "height": H, "depth": D},
        "dimensions": {"width": round(float(hi[0] - lo[0]), 4), "height": round(float(hi[2] - lo[2]), 4),
                       "depth": round(float(hi[1] - lo[1]), 4)},
        "bounds": {"min": [round(float(lo[0]), 4), round(float(lo[2]), 4), round(float(-hi[1]), 4)],
                   "max": [round(float(hi[0]), 4), round(float(hi[2]), 4), round(float(-lo[1]), 4)]},
        "screen": {
            "node": "Screen", "material": "Screen",
            "center": [0.0, round(scz, 4), round(-(YF + LIP - 0.0002), 4)],
            "width": AW, "height": AH, "aspect": "4:3",
            "diagonal_m": round(math.hypot(AW, AH), 4), "diagonal_inch": round(math.hypot(AW, AH) / 0.0254, 2),
            "normal": [0, 0, 1], "corner_radius": 0.0,
            "rect_min": [round(-AW / 2, 4), round(AZ0, 4)], "rect_max": [round(AW / 2, 4), round(AZ1, 4)],
            "bulge": 0.0, "uv_origin": "bottom-left", "uv_v_up_in_gltf": True,
            "uv": "TEXCOORD_0 as stored in the glb: u 0->1 = left->right (+X), v 0->1 = bottom->top (+Y); "
                  "the 0..1 square is exactly the active area",
        },
        "nodes": ["Body", "Screen"], "materials": ["Body", "Screen"],
        "triangles": tris, "triangle_budget": BUDGET,
        "texture_size": [A.TEX, A.TEX], "textures": tex_files,
        "variants": {"default": {"lod0": name + ".glb"}},
    }
    if args.stage == "full":
        with open(os.path.join(OUT, name + ".json"), "w") as fh:
            json.dump(meta, fh, indent=2)
    log("done", json.dumps(meta["dimensions"]), json.dumps(tris))


for _s in [int(v) for v in args.sizes.split(",") if v.strip()]:
    build(_s)
