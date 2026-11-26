# assetlib.py -- shared machinery for the grid_system asset family (Blender 5.3, no add-ons needed)
#
# Everything here was lifted out of crt25.py unchanged so that the 25-inch set still builds bit-for-bit
# the same way; the scripts next to this file (crt_family.py, lcd.py, bot.py) only describe shapes,
# detail placement and colours.
#
#   low-poly  : lofted rounded-rect rings sampled from a filleted profile + small parts
#   high-poly : the same profile sampled densely + floating detail geometry (slots, wells, plates)
#   bake      : Cycles high->low normal / AO / id / depth, low-poly position + object normal
#   textures  : numpy composition, PNG written without any external library
#
# Blender space while building: X right, Z up, the front faces -Y.  Exported glTF: +Y up, front +Z.

import json
import math
import os
import struct
import sys
import time
import zlib
from collections import defaultdict

import bmesh
import bpy
import numpy as np
from mathutils import Vector

T0 = time.time()

# ---- per-asset configuration, replaced through setup() -------------------------------------------
NAME = "asset"
TEX, SS = 1024, 2                               # texture size, bake supersampling
CAGE_B, CAGE_F = 0.0012, 0.0040                 # bake ray offsets: body pass / floating-detail pass
GROUPS, GI, NOSPLIT = [], {}, set()             # face groups, name -> index, groups that ignore sectors
CLASSES = []                                    # material classes carried by the floating details (<= 9)
LP_CLASS_A, LP_CLASS_B = {}, {}                 # group -> channel of the two exact low-poly class maps
POS_LO = np.array((-0.40, -0.30, -0.05))        # bounds used to encode the baked position map
POS_HI = np.array((0.40, 0.30, 0.60))
SEC_R, SEC_T, SEC_L, SEC_B = 0, 1, 2, 3


def island_weight(g, sec):
    return 1.0


def setup(**kw):
    """Set the per-asset configuration (texture size, groups, classes, island weights ...)."""
    g = globals()
    for k, v in kw.items():
        assert k in g, "unknown setting " + k
        g[k] = v
    g["GI"] = {n: i for i, n in enumerate(g["GROUPS"])}
    del AREAS[:]


def log(*a):
    print("[%s %6.1fs]" % (NAME, time.time() - T0), *a, flush=True)


def S(x0, x1, z0, z1, r, y):
    return np.array([x0, x1, z0, z1, r, y], dtype=float)


def inset(s, d, dy=0.0):
    return S(s[0] + d, s[1] - d, s[2] + d, s[3] - d, max(s[4] - d, 0.0015), s[5] + dy)


class Node:
    """Profile node: ring spec, group of the segment that follows, optional conic fillet."""

    def __init__(self, s, grp, fa=0.0, fb=0.0, lp=0, hp=0, w=0.7071):
        self.s, self.grp, self.fa, self.fb, self.lp, self.hp, self.w = s, grp, fa, fb, lp, hp, w


def leglen(a, b):
    d = b - a
    return math.sqrt(d[5] ** 2 + max(abs(d[0]), abs(d[1]), abs(d[2]), abs(d[3])) ** 2)


def sample_profile(nodes, mode, meta=None):
    """-> list of (spec, group of the band that follows, tag = node index for straight bands else -1).
    meta (optional list) receives, per ring, the [(node index, fillet step, fillet segments)] it came from."""
    out = []

    def push(s, grp, tag, src):
        if out and np.abs(out[-1][0] - s).max() < 1e-7:
            out[-1] = (out[-1][0], grp, tag)
            if meta is not None:
                meta[-1].append(src)
        else:
            out.append((s.copy(), grp, tag))
            if meta is not None:
                meta.append([src])

    n = len(nodes)
    for i, nd in enumerate(nodes):
        segs = nd.lp if mode == "lp" else nd.hp
        if i == 0 or i == n - 1 or segs == 0:
            push(nd.s, nd.grp, i, (i, 0, 0))
            continue
        a, b, c = nodes[i - 1].s, nd.s, nodes[i + 1].s
        ta = min(1.0, nd.fa / leglen(a, b))
        tb = min(1.0, nd.fb / leglen(b, c))
        a1, c1 = b + (a - b) * ta, b + (c - b) * tb
        pg = nodes[i - 1].grp
        for j in range(segs + 1):
            t = j / segs
            w0, w1, w2 = (1 - t) ** 2, 2 * nd.w * t * (1 - t), t * t
            p = (w0 * a1 + w1 * b + w2 * c1) / (w0 + w1 + w2)
            if j == segs:
                push(p, nd.grp, i, (i, j, segs))
            else:
                push(p, pg if (j + 0.5) < segs / 2 else nd.grp, -1, (i, j, segs))
    return out


def ring_points(s, k):
    x0, x1, z0, z1, r, y = s
    pts = []
    for cx, cz, a0 in ((x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180), (x1 - r, z0 + r, 270)):
        for j in range(k + 1):
            a = math.radians(a0 + 90.0 * j / k)
            pts.append((cx + r * math.cos(a), y, cz + r * math.sin(a)))
    return pts


def edge_sector(i, k):
    c, idx = divmod(i, k + 1)
    if idx == k:
        return (SEC_T, SEC_L, SEC_B, SEC_R)[c]
    a = (c * 90 + 90.0 * (idx + 0.5) / k) % 360
    if 45 <= a <= 135:
        return SEC_T
    if 225 <= a <= 315:
        return SEC_B
    if 135 < a < 225:
        return SEC_L
    return SEC_R


# ----------------------------------------------------------------------------------------------
# bmesh builders
# ----------------------------------------------------------------------------------------------
def new_bm(hp):
    bm = bmesh.new()
    L = {n: bm.faces.layers.int.new(n) for n in ("grp", "sec", "band", "ri", "part", "hard", "isl")}
    if hp:
        for n in ("id_a", "id_b", "id_c", "depth"):          # depth: R = logical depth 0..1, G = floater hit mask
            L[n] = bm.loops.layers.float_color.new(n)
    else:
        for n in ("lpid_a", "lpid_b"):                       # exact per-face classes of the low poly
            L[n] = bm.loops.layers.float_color.new(n)
    return bm, L


def tag_face(L, f, grp, sec=-1, band=-2, ri=-1, part=0, hard=0):
    f[L["grp"]], f[L["sec"]], f[L["band"]], f[L["ri"]], f[L["part"]], f[L["hard"]] = GI[grp], sec, band, ri, part, hard
    f.smooth = True


def loft(bm, L, rings, k, part=0, cap=None):
    n = 4 * (k + 1)
    V = [[bm.verts.new(p) for p in ring_points(s, k)] for (s, _, _) in rings]
    for a in range(len(V) - 1):
        A, B = V[a], V[a + 1]
        g, tag = rings[a][1], rings[a][2]
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((A[i], B[i], B[j], A[j]))
            tag_face(L, f, g, edge_sector(i, k), tag, i, part)
    if cap:
        f = bm.faces.new(tuple(reversed(V[-1])))
        tag_face(L, f, cap, -1, -2, -1, part)
    return V


def add_cyl(bm, L, grp, c0, c1, r0, r1, n, part, hp, bevel=0.0, axis="z"):
    """Capped cylinder from c0 (embedded end, open) to c1 (free end, capped)."""
    c0, c1 = Vector(c0), Vector(c1)
    ax = (c1 - c0).normalized()
    u = Vector((1, 0, 0)) if abs(ax.x) < 0.9 else Vector((0, 1, 0))
    u = (u - ax * u.dot(ax)).normalized()
    v = ax.cross(u)
    A = [bm.verts.new(c0 + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * r0) for i in range(n)]
    B = [bm.verts.new(c1 + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * r1) for i in range(n)]
    fs = []
    for i in range(n):
        j = (i + 1) % n
        fs.append(bm.faces.new((A[i], A[j], B[j], B[i])))
    cap = bm.faces.new(B)
    fs.append(cap)
    for f in fs:
        tag_face(L, f, grp, part=part, hard=1)
    bm.edges.get((A[0], B[0])).seam = True
    if hp and bevel > 0:
        r = bmesh.ops.bevel(bm, geom=list(cap.edges), offset=bevel, offset_type="OFFSET", segments=4, profile=0.5,
                            affect="EDGES", clamp_overlap=True)
        for f in r["faces"]:
            tag_face(L, f, grp, part=part, hard=1)


# ----------------------------------------------------------------------------------------------
# High-poly floating details
# ----------------------------------------------------------------------------------------------
def set_cls(L, f, cls, depths=None, hit=0.0):
    c = CLASSES.index(cls) if cls else -1
    for lp in f.loops:
        for pi, name in enumerate(("id_a", "id_b", "id_c")):
            col = [0.0, 0.0, 0.0, 1.0]
            if c >= 0 and c // 3 == pi:
                col[c % 3] = 1.0
            lp[L[name]] = col
        d = depths.get(lp.vert, 0.0) if depths else 0.0
        lp[L["depth"]] = (d, hit, 0.0, 1.0)


def rr_outline(length, width, r, seg):
    r = max(min(r, length / 2 - 1e-6, width / 2 - 1e-6), 1e-6)
    pts = []
    for cx, cy, a0 in ((length / 2 - r, width / 2 - r, 0), (-length / 2 + r, width / 2 - r, 90),
                       (-length / 2 + r, -width / 2 + r, 180), (length / 2 - r, -width / 2 + r, 270)):
        for j in range(seg + 1):
            a = math.radians(a0 + 90.0 * j / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


class Floaters:
    """Detail shells hovering a fraction of a millimetre above the high-poly surface."""

    def __init__(self):
        self.bm, self.L = new_bm(True)

    def tub(self, c, n, t, length, width, r, levels, floor, seg=6, hover=0.00025, dref=0.003, d0=0.0):
        """levels: [(inward offset, height, class of the band that follows)], floor: class of the cap."""
        bm, L = self.bm, self.L
        n = Vector(n).normalized()
        t = Vector(t)
        t = (t - n * t.dot(n)).normalized()
        b = n.cross(t)
        c = Vector(c)
        depths = {}
        rings = []
        lift = hover - min(0.0, min(h for _, h, _ in levels))   # the whole shell floats above the surface
        assert lift + max(h for _, h, _ in levels) < CAGE_F - 0.0004
        for off, h, _ in levels:
            ring = []
            for x, y in rr_outline(length - 2 * off, width - 2 * off, r - off, seg):
                v = bm.verts.new(c + t * x + b * y + n * (h + lift))
                depths[v] = min(1.0, max(d0, -h / dref))
                ring.append(v)
            rings.append(ring)
        m = len(rings[0])
        for a in range(len(rings) - 1):
            R0, R1 = rings[a], rings[a + 1]
            for i in range(m):
                j = (i + 1) % m
                f = bm.faces.new((R0[i], R0[j], R1[j], R1[i]))
                f.smooth = True
                set_cls(L, f, levels[a][2], depths, 1.0)
        f = bm.faces.new(rings[-1])
        f.smooth = True
        set_cls(L, f, floor, depths, 1.0)

    def slot(self, c, n, t, length, width, base=None, cls="dark", d0=0.0):
        self.tub(c, n, t, length, width, width / 2,
                 [(-0.0010, 0, base), (-0.0001, 0, base), (0.0003, -0.0005, cls), (0.0006, -0.0020, cls)], cls,
                 hover=0.0006, dref=0.002, d0=d0)

    def vent(self, c, n, along, count, pitch, length, width, margin=0.006):
        """Slightly inset panel carrying a block of parallel slots."""
        n, along, c = Vector(n).normalized(), Vector(along).normalized(), Vector(c)
        across = n.cross(along)
        self.panel(c, n, along, length + 2 * margin, (count - 1) * pitch + width + 2 * margin, 0.004, 0.0008, None,
                   dref=0.004)
        for i in range(count):
            self.slot(c + across * ((i - (count - 1) / 2) * pitch), n, along, length, width, d0=0.2)

    def well(self, c, n, t, radius, base=None, cls="dark"):
        self.tub(c, n, t, 2 * radius, 2 * radius, radius,
                 [(-0.0012, 0, base), (-0.0001, 0, base), (0.0005, -0.0006, base), (0.0020, -0.0020, cls)], cls, seg=8,
                 dref=0.002)

    def panel(self, c, n, t, length, width, r, depth, cls, base=None, hover=0.00025, dref=0.004):
        """Shallow recessed plate (window / connector plate / label)."""
        self.tub(c, n, t, length, width, r,
                 [(-0.0010, 0, base), (-0.0001, 0, base), (0.0003, -depth * 0.5, base), (0.0006, -depth, cls)], cls,
                 hover=hover, dref=dref)

    def ring(self, c, n, t, r_out, r_in, cls, hole_cls="dark", hover=0.0006):
        """Raised collar with a dark hole (recessed RCA style jack)."""
        hgt, hole = 0.0012, 0.0010
        self.tub(c, n, t, 2 * r_out, 2 * r_out, r_out,
                 [(-0.0006, 0, cls), (0.0, 0, cls), (0.0004, hgt, cls), (r_out - r_in - 0.0003, hgt, cls),
                  (r_out - r_in + 0.0002, hgt - 0.0005, hole_cls), (r_out - r_in + 0.0005, -hole, hole_cls)],
                 hole_cls, seg=8, hover=hover, dref=0.001)


# ----------------------------------------------------------------------------------------------
# Scene helpers
# ----------------------------------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    return sc


def bm_to_object(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def activate(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def add_weighted_normals(ob, keep_sharp=True, apply=True):
    activate(ob)
    m = ob.modifiers.new("WN", "WEIGHTED_NORMAL")
    m.mode = "FACE_AREA"
    m.weight = 100
    m.keep_sharp = keep_sharp
    if apply:
        bpy.ops.object.modifier_apply(modifier=m.name)


def tri_count(ob):
    me = ob.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


# ----------------------------------------------------------------------------------------------
# UV layout for the low-poly body
# ----------------------------------------------------------------------------------------------
def paint_lp_classes(bm, L):
    for f in bm.faces:
        g = GROUPS[f[L["grp"]]]
        for name, table in (("lpid_a", LP_CLASS_A), ("lpid_b", LP_CLASS_B)):
            col = [0.0, 0.0, 0.0, 1.0]
            if g in table:
                col[table[g]] = 1.0
            for l in f.loops:
                l[L[name]] = col


def mark_sharp_and_islands(bm, L):
    """Sharp = tight concave creases (and creases of 'hard' parts); islands = group/sector patches."""
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        ang = e.calc_face_angle_signed(0.0)
        hard = e.link_faces[0][L["hard"]] or e.link_faces[1][L["hard"]]
        if ang < -math.radians(50) or (hard and abs(ang) > math.radians(50)):
            e.smooth = False

    def key(f):
        g = GROUPS[f[L["grp"]]]
        return (g, -1 if g in NOSPLIT else f[L["sec"]], f[L["part"]])

    parent = {f: f for f in bm.faces}

    def find(a):
        while parent[a] is not a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for e in bm.edges:
        if len(e.link_faces) == 2 and e.smooth and not e.seam:
            a, b = e.link_faces
            if key(a) == key(b):
                ra, rb = find(a), find(b)
                if ra is not rb:
                    parent[ra] = rb
    ids = {}
    for f in bm.faces:
        r = find(f)
        f[L["isl"]] = ids.setdefault(r, len(ids))
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.seam = e.link_faces[0][L["isl"]] != e.link_faces[1][L["isl"]]
    return len(ids)


AREAS = []
PACK_G, PACK_PAD = 512, 2          # occupancy grid resolution, island padding in grid cells


def _raster(tris, sc):
    """Conservative occupancy mask of an island (tris: n x 3 x 2 in island units) at sc cells/unit."""
    t = tris * sc
    mn = t.reshape(-1, 2).min(0)
    t = t - mn + PACK_PAD + 0.5
    mx = t.reshape(-1, 2).max(0)
    w, h = int(math.ceil(mx[0] + PACK_PAD + 0.5)), int(math.ceil(mx[1] + PACK_PAD + 0.5))
    m = np.zeros((h, w), bool)
    for a, b, c in t:
        x0, x1 = int(math.floor(min(a[0], b[0], c[0]))), int(math.ceil(max(a[0], b[0], c[0])))
        y0, y1 = int(math.floor(min(a[1], b[1], c[1]))), int(math.ceil(max(a[1], b[1], c[1])))
        xs = np.arange(x0 * 2, x1 * 2 + 1) * 0.5 + 0.25
        ys = np.arange(y0 * 2, y1 * 2 + 1) * 0.5 + 0.25
        X, Y = np.meshgrid(xs, ys)
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-12:
            continue
        u = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / d
        v = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / d
        inside = (u >= -0.02) & (v >= -0.02) & (u + v <= 1.02)
        iy, ix = np.nonzero(inside)
        m[np.clip(np.floor(ys[iy]).astype(int), 0, h - 1), np.clip(np.floor(xs[ix]).astype(int), 0, w - 1)] = True
    for _ in range(PACK_PAD):                   # dilate
        d = m.copy()
        d[1:, :] |= m[:-1, :]
        d[:-1, :] |= m[1:, :]
        d[:, 1:] |= m[:, :-1]
        d[:, :-1] |= m[:, 1:]
        d[1:, 1:] |= m[:-1, :-1]
        d[:-1, :-1] |= m[1:, 1:]
        d[1:, :-1] |= m[:-1, 1:]
        d[:-1, 1:] |= m[1:, :-1]
        m = d
    return m, mn - (PACK_PAD + 0.5)


def _try_pack(isl_tris, order, sc):
    G = PACK_G
    occ = np.zeros((G, G))
    out = {}
    for i in order:
        m, off = _raster(isl_tris[i], sc)
        focc = np.fft.rfft2(occ)
        best = None
        for k in range(4):
            mk = np.rot90(m, k)
            h, w = mk.shape
            if h > G or w > G:
                continue
            pad = np.zeros((G, G))
            pad[:h, :w] = mk
            corr = np.fft.irfft2(focc * np.conj(np.fft.rfft2(pad)), s=(G, G))[:G - h + 1, :G - w + 1]
            free = corr < 0.5
            rows = np.nonzero(free.any(axis=1))[0]
            if len(rows) == 0:
                continue
            py = int(rows[0])
            px = int(np.nonzero(free[py])[0][0])
            score = (py + h, px)
            if best is None or score < best[0]:
                best = (score, k, py, px, mk)
        if best is None:
            return None
        _, k, py, px, mk = best
        h, w = mk.shape
        occ[py:py + h, px:px + w] = np.maximum(occ[py:py + h, px:px + w], mk)
        out[i] = (k, px, py, off, m.shape)
    return out


def pack_islands(islands, uvl):
    """Bitmap packer (FFT overlap test, 4 cardinal rotations, bottom-left fill, binary search on scale)."""
    isl_tris = []
    for faces in islands:
        tr = []
        for f in faces:
            uv = [np.array(l[uvl].uv[:]) for l in f.loops]
            for j in range(1, len(uv) - 1):
                tr.append((uv[0], uv[j], uv[j + 1]))
        isl_tris.append(np.array(tr))
    def tri_area(t):
        e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
        return float(np.abs(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]).sum() / 2)

    areas = [tri_area(t) for t in isl_tris]
    area = sum(areas)
    ext = [np.ptp(t.reshape(-1, 2), axis=0) for t in isl_tris]
    n = len(islands)
    orders = {
        "area": sorted(range(n), key=lambda i: -areas[i]),
        "bbox": sorted(range(n), key=lambda i: -ext[i][0] * ext[i][1]),
        "short": sorted(range(n), key=lambda i: (-min(ext[i]), -max(ext[i]))),
        "long": sorted(range(n), key=lambda i: (-max(ext[i]), -min(ext[i]))),
    }
    best = None
    for name, order in orders.items():
        lo, hi = PACK_G * math.sqrt(0.40 / area), PACK_G * math.sqrt(0.92 / area)
        if best is not None:
            lo = best[0]                               # only interested in beating the current best
            if _try_pack(isl_tris, order, lo * 1.004) is None:
                continue
        for _ in range(8):
            mid = 0.5 * (lo + hi)
            r = _try_pack(isl_tris, order, mid)
            if r is None:
                hi = mid
            else:
                lo = mid
                if best is None or mid > best[0]:
                    best = (mid, r, name)
    sc, res, name = best
    log("pack: order=%s coverage=%.1f%%" % (name, 100 * area * sc * sc / PACK_G ** 2))
    for i, faces in enumerate(islands):
        k, px, py, off, (h, w) = res[i]
        for f in faces:
            for l in f.loops:
                x, y = np.array(l[uvl].uv[:]) * sc - off
                ww, hh = w, h
                for _ in range(k):                     # same transform as np.rot90 on the mask
                    x, y = y, ww - x
                    ww, hh = hh, ww
                l[uvl].uv = ((x + px) / PACK_G, (y + py) / PACK_G)


def layout_uvs(ob):
    me = ob.data
    activate(ob)
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", fill_holes=False, correct_aspect=True, margin=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.active
    isl = bm.faces.layers.int["isl"]
    grp = bm.faces.layers.int["grp"]
    sec = bm.faces.layers.int["sec"]
    groups = defaultdict(list)
    for f in bm.faces:
        groups[f[isl]].append(f)
    for iid, faces in groups.items():
        P, UV = [], []
        a3 = auv = 0.0
        nsum = Vector()
        for f in faces:
            a3 += f.calc_area()
            nsum += f.normal * f.calc_area()
            uv = [l[uvl].uv for l in f.loops]
            auv += abs(sum(uv[i].x * uv[(i + 1) % len(uv)].y - uv[(i + 1) % len(uv)].x * uv[i].y for i in range(len(uv)))) / 2
            for l in f.loops:
                P.append(l.vert.co[:])
                UV.append(l[uvl].uv[:])
        n = nsum.normalized()
        g = GROUPS[faces[0][grp]]
        w = island_weight(g, faces[0][sec])
        P, UV = np.array(P), np.array(UV)
        if auv < 1e-10:           # degenerate unwrap -> planar projection
            t = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))
            t = (t - n * t.dot(n)).normalized()
            b = n.cross(t)
            UV = np.c_[P @ np.array(t), P @ np.array(b)]
            k = 0
            for f in faces:
                for l in f.loops:
                    l[uvl].uv = UV[k]
                    k += 1
            auv = a3
        X = np.linalg.lstsq(np.c_[P, np.ones(len(P))], UV, rcond=None)[0]
        A = X[:3].T
        ref = np.array((0, 1, 0)) if abs(n.z) > 0.7 else np.array((0, 0, 1))
        d = A @ ref
        rot = math.pi / 2 - math.atan2(d[1], d[0])
        s = math.sqrt(a3 / auv) * w
        AREAS.append((a3, w))
        cr, sr = math.cos(rot) * s, math.sin(rot) * s
        for f in faces:
            for l in f.loops:
                u, v = l[uvl].uv
                l[uvl].uv = (cr * u - sr * v, sr * u + cr * v)
    pack_islands(list(groups.values()), uvl)
    bm.to_mesh(me)
    bm.free()

    # report texel density
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.active
    a3 = auv = 0.0
    lo, hi = [9, 9], [-9, -9]
    for f in bm.faces:
        a3 += f.calc_area()
        uv = [l[uvl].uv for l in f.loops]
        auv += abs(sum(uv[i].x * uv[(i + 1) % len(uv)].y - uv[(i + 1) % len(uv)].x * uv[i].y for i in range(len(uv)))) / 2
        for q in uv:
            lo = [min(lo[0], q.x), min(lo[1], q.y)]
            hi = [max(hi[0], q.x), max(hi[1], q.y)]
    bm.free()
    base = math.sqrt(auv / sum(a * w * w for a, w in AREAS)) * TEX
    log("UV: islands=%d coverage=%.1f%% bounds=(%.3f,%.3f)-(%.3f,%.3f) base density=%.0f px/m (%.2f mm/texel)" %
        (len(groups), 100 * auv, lo[0], lo[1], hi[0], hi[1], base, 1000 / base))
    return auv


def triangulate(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="FIXED", ngon_method="BEAUTY")
    bm.to_mesh(ob.data)
    bm.free()


# ----------------------------------------------------------------------------------------------
# Baking
# ----------------------------------------------------------------------------------------------
def clear_nodes(mat):
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return nt, bsdf


def make_hp_material():
    mat = bpy.data.materials.new("HP")
    nt, bsdf = clear_nodes(mat)
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.name = "Attr"
    attr.attribute_name = "id_a"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0
    bsdf.inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1)
    return mat


def make_lp_bake_material():
    mat = bpy.data.materials.new("LPBake")
    nt, bsdf = clear_nodes(mat)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.name = "BakeTarget"
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sub = nt.nodes.new("ShaderNodeVectorMath")
    sub.operation = "SUBTRACT"
    sub.inputs[1].default_value = tuple(POS_LO)
    mul = nt.nodes.new("ShaderNodeVectorMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = tuple(1.0 / (POS_HI - POS_LO))
    nt.links.new(geo.outputs["Position"], sub.inputs[0])
    nt.links.new(sub.outputs[0], mul.inputs[0])
    mul.name = "PosOut"
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.name = "Attr"
    attr.attribute_name = "lpid_a"
    nt.links.new(mul.outputs[0], bsdf.inputs["Emission Color"])
    bsdf.name = "BSDF"
    bsdf.inputs["Emission Strength"].default_value = 1.0
    bsdf.inputs["Base Color"].default_value = (0.5, 0.5, 0.5, 1)
    return mat


def lp_emit_source(mat, attr_name):
    nt = mat.node_tree
    bsdf = nt.nodes["BSDF"]
    for l in list(bsdf.inputs["Emission Color"].links):
        nt.links.remove(l)
    if attr_name is None:
        nt.links.new(nt.nodes["PosOut"].outputs[0], bsdf.inputs["Emission Color"])
    else:
        nt.nodes["Attr"].attribute_name = attr_name
        nt.links.new(nt.nodes["Attr"].outputs["Color"], bsdf.inputs["Emission Color"])


def new_image(name):
    img = bpy.data.images.new(name, TEX * SS, TEX * SS, alpha=True, float_buffer=True, is_data=True)
    img.colorspace_settings.name = "Non-Color"
    return img


def img_np(img):
    a = np.empty(TEX * SS * TEX * SS * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(TEX, SS, TEX, SS, 4).mean(axis=(1, 3), dtype=np.float64)


def bake(lp, lp_mat, srcs, name, btype, samples, space="TANGENT", margin=16, floaters=False):
    sc = bpy.context.scene
    sc.cycles.samples = samples
    img = new_image(name)
    node = lp_mat.node_tree.nodes["BakeTarget"]
    node.image = img
    node.select = True
    lp_mat.node_tree.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for o in srcs:
        o.select_set(True)
    lp.select_set(True)
    bpy.context.view_layer.objects.active = lp
    kw = dict(type=btype, margin=margin * SS, margin_type="EXTEND", use_clear=True, target="IMAGE_TEXTURES",
              save_mode="INTERNAL")
    if floaters:      # floating details only: short rays, no margin, texels without a hit stay cleared
        kw.update(use_selected_to_active=True, use_cage=False, cage_extrusion=CAGE_F,
                  max_ray_distance=CAGE_F + 0.0015, margin=0)
    elif srcs:
        kw.update(use_selected_to_active=True, use_cage=True, cage_extrusion=CAGE_B, max_ray_distance=0.0)
    else:
        kw.update(use_selected_to_active=False)
    if btype == "NORMAL":
        kw["normal_space"] = space
    t = time.time()
    bpy.ops.object.bake(**kw)
    arr = img_np(img)
    bpy.data.images.remove(img)
    log("bake %-8s %-7s %4d spp  %.1fs" % (name, btype, samples, time.time() - t))
    return arr


# ----------------------------------------------------------------------------------------------
# PNG / numpy helpers
# ----------------------------------------------------------------------------------------------
def write_png(path, arr):
    """arr: HxWx3 float 0..1 with row 0 = bottom (Blender convention).  Lossless 8-bit RGB; the row
    filtering is whichever of adaptive / none / Paeth deflates smallest."""
    a = (np.clip(arr[::-1], 0, 1) * 255.0 + 0.5).astype(np.uint8)
    h, w, _ = a.shape
    x = a.astype(np.int16)
    left, up, ul = np.zeros_like(x), np.zeros_like(x), np.zeros_like(x)
    left[:, 1:] = x[:, :-1]
    up[1:] = x[:-1]
    ul[1:, 1:] = x[:-1, :-1]
    pp = left + up - ul
    pa, pb, pc = np.abs(pp - left), np.abs(pp - up), np.abs(pp - ul)
    paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, up, ul))
    cand = [(k & 255).astype(np.uint8).reshape(h, w * 3)                       # PNG filters 0..4
            for k in (x, x - left, x - up, x - ((left + up) >> 1), x - paeth)]
    cost = np.stack([np.abs(k.astype(np.int8).astype(np.int32)).sum(1) for k in cand])
    best = cost.argmin(0)                                          # per-row minimum-sum-of-abs heuristic
    rows = np.empty((h, 1 + w * 3), np.uint8)
    rows[:, 0] = best
    for fi in range(5):
        rows[best == fi, 1:] = cand[fi][best == fi]
    trials = [rows.tobytes()]
    for fi in (0, 4):                                              # all-None and all-Paeth sometimes win
        trials.append(np.concatenate([np.full((h, 1), fi, np.uint8), cand[fi]], axis=1).tobytes())
    packed = min((zlib.compress(t, 9) for t in trials), key=len)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) +
                 chunk(b"IDAT", packed) + chunk(b"IEND", b""))


def srgb2lin(c):
    c = np.asarray(c, dtype=float) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def blur(a, r):
    """Separable box blur applied twice (approximately gaussian)."""
    if r < 1:
        return a
    out = a
    for _ in range(2):
        for ax in (0, 1):
            c = np.cumsum(np.concatenate([np.zeros_like(np.take(out, [0], axis=ax)), out], axis=ax), axis=ax)
            n = out.shape[ax]
            hi = np.clip(np.arange(n) + r + 1, 0, n)
            lo = np.clip(np.arange(n) - r, 0, n)
            out = (np.take(c, hi, axis=ax) - np.take(c, lo, axis=ax)) / (hi - lo).reshape([-1 if i == ax else 1 for i in range(out.ndim)])
    return out


def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(374761393) + iy.astype(np.uint64) * np.uint64(668265263) +
         iz.astype(np.uint64) * np.uint64(2246822519) + np.uint64(seed * 3266489917 + 12345)) & np.uint64(0xFFFFFFFF)
    h = ((h ^ (h >> np.uint64(13))) * np.uint64(1274126177)) & np.uint64(0xFFFFFFFF)
    h = h ^ (h >> np.uint64(16))
    return (h & np.uint64(0xFFFF)).astype(np.float64) / 65535.0


def vnoise(P, freq, seed):
    q = P * freq + 1000.0
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                wgt = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + wgt * _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return out


def fbm(P, freq, octaves, seed):
    out, amp, tot = 0.0, 1.0, 0.0
    for o in range(octaves):
        out = out + amp * vnoise(P, freq * 2 ** o, seed + o * 17)
        tot += amp
        amp *= 0.5
    return out / tot


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------------------------
# Export materials
# ----------------------------------------------------------------------------------------------
def load_img(path, srgb):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "sRGB" if srgb else "Non-Color"
    return img


def make_body_material(base_path, orm_path, nrm_path, emis_path=None, name="Body"):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_backface_culling = True
    nt, bsdf = clear_nodes(mat)
    if base_path is None:
        bsdf.inputs["Base Color"].default_value = (0.35, 0.35, 0.36, 1)
        bsdf.inputs["Roughness"].default_value = 0.45
        return mat
    tb = nt.nodes.new("ShaderNodeTexImage")
    tb.image = load_img(base_path, True)
    to = nt.nodes.new("ShaderNodeTexImage")
    to.image = load_img(orm_path, False)
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = load_img(nrm_path, False)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tb.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(to.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    grp = bpy.data.node_groups.get("glTF Material Output")
    if grp is None:
        grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        grp.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    gn = nt.nodes.new("ShaderNodeGroup")
    gn.node_tree = grp
    nt.links.new(sep.outputs["Red"], gn.inputs["Occlusion"])
    if emis_path:
        te = nt.nodes.new("ShaderNodeTexImage")
        te.image = load_img(emis_path, True)
        nt.links.new(te.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def make_screen_material(color=(0.016, 0.021, 0.019, 1), rough=0.10):
    mat = bpy.data.materials.new("Screen")
    nt, bsdf = clear_nodes(mat)
    bsdf.inputs["Base Color"].default_value = color                        # default: unpowered grey-green phosphor behind glass
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    mat.use_backface_culling = True
    return mat


def export_glb(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_render = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_apply=False, export_tangents=True, export_normals=True, export_texcoords=True,
                              export_materials="EXPORT", export_image_format="AUTO", export_vertex_color="NONE",
                              export_cameras=False, export_animations=False, export_extras=False)
    log("wrote", path, "%.2f MB" % (os.path.getsize(path) / 1e6))




# ----------------------------------------------------------------------------------------------
# Hard-edged primitives (low poly: plain, high poly: every edge bevelled)
# ----------------------------------------------------------------------------------------------
_BOX_FACES = {"x-": ((0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)), "x+": ((1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)),
              "y-": ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)), "y+": ((0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)),
              "z-": ((0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)), "z+": ((0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1))}


def _bevel_new(bm, L, fs, grp, part, bevel, hard=1):
    edges = set(e for f in fs for e in f.edges if len(e.link_faces) == 2)
    if bevel > 0 and edges:
        r = bmesh.ops.bevel(bm, geom=list(edges), offset=bevel, offset_type="OFFSET", segments=3, profile=0.5,
                            affect="EDGES", clamp_overlap=True)
        for f in r["faces"]:
            tag_face(L, f, grp, part=part, hard=hard)


def add_box(bm, L, grp, lo, hi, part, hp, bevel=0.0008, skip=(), M=None):
    """Axis-aligned box lo..hi (optionally transformed by M); skip lists faces to leave out ('y+', 'z-' ...)."""
    c = (lo, hi)
    P = {}
    for i in (0, 1):
        for j in (0, 1):
            for k in (0, 1):
                v = Vector((c[i][0], c[j][1], c[k][2]))
                P[(i, j, k)] = bm.verts.new(M @ v if M else v)
    fs = []
    for key, quad in _BOX_FACES.items():
        if key not in skip:
            f = bm.faces.new([P[q] for q in quad])
            tag_face(L, f, grp, part=part, hard=1)
            fs.append(f)
    if hp:
        _bevel_new(bm, L, fs, grp, part, bevel)
    return fs


def add_prism(bm, L, grp, poly, x0, x1, part, hp, bevel=0.0008, M=None):
    """Convex polygon given as (y, z) points (counter-clockwise seen from +x), extruded from x0 to x1."""
    def mk(x):
        return [bm.verts.new((M @ Vector((x, y, z))) if M else (x, y, z)) for y, z in poly]
    A_, B_ = mk(x0), mk(x1)
    n = len(poly)
    fs = [bm.faces.new(tuple(reversed(A_))), bm.faces.new(B_)]
    for i in range(n):
        j = (i + 1) % n
        fs.append(bm.faces.new((A_[i], A_[j], B_[j], B_[i])))
    for f in fs:
        tag_face(L, f, grp, part=part, hard=1)
    if hp:
        _bevel_new(bm, L, fs, grp, part, bevel)
    return fs


# ----------------------------------------------------------------------------------------------
# Coarser LODs that reuse the full-resolution UV atlas
# ----------------------------------------------------------------------------------------------
def keep_points(k, extra=()):
    """Ring-point indices a coarser LOD keeps: both ends of every corner arc, the points where the UV
    sector changes, and the arc steps listed in `extra`."""
    n = 4 * (k + 1)
    keep = []
    for i in range(n):
        idx = i % (k + 1)
        if idx in (0, k) or idx in extra or edge_sector((i - 1) % n, k) != edge_sector(i, k):
            keep.append(i)
    return keep


def loft_sub(bm, L, rings, k, keep_r, keep_p, part=0, cap=None, check_sectors=True, uvsrc=None):
    """loft() over a subset of the rings / ring points of the full-resolution loft, so that every vertex
    coincides with a full-resolution vertex and every face stays inside one full-resolution UV island.
    uvsrc {band index: (ring a, ring b)} makes a band borrow the UVs of two other full-resolution rings
    (needs the loop layer L["uvsrc"]): used where the full mesh has a crease the coarse band bridges."""
    n = 4 * (k + 1)
    V = []
    for a in keep_r:
        pts = ring_points(rings[a][0], k)
        V.append([bm.verts.new(pts[i]) for i in keep_p])
    m = len(keep_p)
    for a in range(len(keep_r) - 1):
        A_, B_ = V[a], V[a + 1]
        g = rings[keep_r[a]][1]
        assert all(rings[q][1] == g for q in range(keep_r[a], keep_r[a + 1])), "LOD band crosses a group boundary"
        tag = rings[keep_r[a]][2] if keep_r[a + 1] == keep_r[a] + 1 else -1
        for e in range(m):
            j = (e + 1) % m
            i0, i1 = keep_p[e], (keep_p[j] if j else n)
            secs = {edge_sector(q, k) for q in range(i0, i1)}
            assert len(secs) == 1 or g in NOSPLIT or not check_sectors, "LOD face crosses a sector boundary"
            f = bm.faces.new((A_[e], B_[e], B_[j], A_[j]))
            tag_face(L, f, g, edge_sector(i0, k), tag, i0, part)
            if uvsrc and a in uvsrc:
                pa, pb = ring_points(rings[uvsrc[a][0]][0], k), ring_points(rings[uvsrc[a][1]][0], k)
                for l, q in zip(f.loops, (pa[i0], pb[i0], pb[keep_p[j]], pa[keep_p[j]])):
                    l[L["uvsrc"]] = (q[0], q[1], q[2], 2.0)      # w = 2 marks an override
    if cap:
        f = bm.faces.new(tuple(reversed(V[-1])))
        tag_face(L, f, cap, -1, -2, -1, part)
    return V


def add_cyl_sub(bm, L, grp, c0, c1, r0, r1, n, step, part):
    """add_cyl() keeping every `step`-th side vertex (low-poly only)."""
    c0, c1 = Vector(c0), Vector(c1)
    ax = (c1 - c0).normalized()
    u = Vector((1, 0, 0)) if abs(ax.x) < 0.9 else Vector((0, 1, 0))
    u = (u - ax * u.dot(ax)).normalized()
    v = ax.cross(u)
    ii = list(range(0, n, step))
    A_ = [bm.verts.new(c0 + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * r0) for i in ii]
    B_ = [bm.verts.new(c1 + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * r1) for i in ii]
    m = len(ii)
    for i in range(m):
        j = (i + 1) % m
        tag_face(L, bm.faces.new((A_[i], A_[j], B_[j], B_[i])), grp, part=part, hard=1)
    tag_face(L, bm.faces.new(B_), grp, part=part, hard=1)


def _pkey(co):
    return (round(co[0], 5), round(co[1], 5), round(co[2], 5))


def _plookup(table, co):
    """Tolerant position lookup (neighbouring 10 micron cells as well)."""
    k = _pkey(co)
    if k in table:
        return table[k]
    for dx in (0.0, -1e-5, 1e-5):
        for dy in (0.0, -1e-5, 1e-5):
            for dz in (0.0, -1e-5, 1e-5):
                k2 = (round(k[0] + dx, 5), round(k[1] + dy, 5), round(k[2] + dz, 5))
                if k2 in table:
                    return table[k2]
    return None


def uv_table(ob):
    """position -> [(island, u, v)] for every face corner of a UV-mapped mesh, and island -> group index."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    uvl = bm.loops.layers.uv.active
    isl, grp = bm.faces.layers.int["isl"], bm.faces.layers.int["grp"]
    table = defaultdict(list)
    igrp = {}
    for f in bm.faces:
        g0, n0 = igrp.get(f[isl], (f[grp], Vector()))
        igrp[f[isl]] = (g0, n0 + f.normal * f.calc_area())
        for l in f.loops:
            item = (f[isl], round(l[uvl].uv.x, 7), round(l[uvl].uv.y, 7))
            if item not in table[_pkey(l.vert.co)]:
                table[_pkey(l.vert.co)].append(item)
    bm.free()
    return table, igrp


def transfer_uvs(bm, L, table, igrp):
    """Copy UVs onto a mesh whose vertices are a subset of the mapped mesh's vertices (see loft_sub).
    igrp: island -> (group, area-weighted normal sum), used to tell apart islands that share all corners."""
    uvl = bm.loops.layers.uv.new("UVMap")
    src = L.get("uvsrc")
    bm.normal_update()
    for f in bm.faces:
        per = []
        for l in f.loops:
            co = l[src][:3] if src is not None and l[src][3] > 1.5 else l.vert.co
            items = _plookup(table, co)
            assert items, "LOD vertex is not a vertex of the full-resolution mesh"
            per.append(items)
        cands = set.intersection(*[{i[0] for i in items} for items in per])
        if len(cands) > 1:
            same = {c for c in cands if igrp[c][0] == f[L["grp"]]}
            cands = same or cands
        assert len(cands) >= 1, "no common UV island for a LOD face (group %s)" % GROUPS[f[L["grp"]]]
        isl = max(cands, key=lambda c: f.normal.dot(igrp[c][1]) / max(igrp[c][1].length, 1e-12))
        opts = [[(u, v) for (i, u, v) in items if i == isl] for items in per]
        fixed = [o[0] for o in opts if len(o) == 1] or [opts[0][0]]
        ref = (sum(q[0] for q in fixed) / len(fixed), sum(q[1] for q in fixed) / len(fixed))
        for l, o in zip(f.loops, opts):                 # a seam inside the island: take the nearer copy
            l[uvl].uv = min(o, key=lambda q: (q[0] - ref[0]) ** 2 + (q[1] - ref[1]) ** 2)


def mark_sharp(bm, L):
    """The sharp-edge half of mark_sharp_and_islands(), for meshes whose UVs come from elsewhere."""
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        ang = e.calc_face_angle_signed(0.0)
        hard = e.link_faces[0][L["hard"]] or e.link_faces[1][L["hard"]]
        if ang < -math.radians(50) or (hard and abs(ang) > math.radians(50)):
            e.smooth = False


def export_as(path, pairs):
    """export_glb() with explicit node names: pairs = [(object, node name), ...]."""
    saved = []
    for o in bpy.data.objects:
        saved.append((o, o.name, o.data.name if o.data else None))
        o.name = "tmp_" + o.name
        if o.data:
            o.data.name = "tmp_" + o.data.name
    for o, nm in pairs:
        o.name = nm
        o.data.name = nm
    export_glb(path, [o for o, _ in pairs])
    for o, _ in pairs:
        o.name = "tmp2_" + o.name
        o.data.name = "tmp2_" + o.data.name
    for o, nm, dn in saved:
        o.name = nm
        if dn:
            o.data.name = dn


# ----------------------------------------------------------------------------------------------
# The whole bake sequence
# ----------------------------------------------------------------------------------------------
def bake_maps(body, hide, hps, fl, occluders, ao_samples, ao_dist=0.30, pre_derive=None):
    """Bake everything the texture composition needs for the low-poly `body`.

    hide       objects that must not take part (the game-mesh screen ...)
    hps        high-poly bake sources;  fl: the floating-detail object;  occluders: AO-only helpers (glass)
    pre_derive called with the raw maps before cavity / edge maps are derived (paint extra ids here)
    Returns maps: ao, depth, hit, ids{class}, lpa, lpb, pos, nobj, valid, edge, normal (tangent space, -1..1).
    """
    sc = bpy.context.scene
    hp_mat = make_hp_material()
    for o in list(hps) + [fl] + list(occluders):
        o.data.materials.append(hp_mat)
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    world = bpy.data.worlds.new("W")
    sc.world = world
    world.light_settings.distance = ao_dist
    for o in hide:
        o.hide_render = True
    lp_mat = make_lp_bake_material()
    body.data.materials.append(lp_mat)
    attr = hp_mat.node_tree.nodes["Attr"]

    maps = {}
    fl.hide_render = True
    nrm_b = bake(body, lp_mat, hps, "normal", "NORMAL", 8)[..., :3] * 2 - 1
    maps["ao"] = bake(body, lp_mat, hps, "ao", "AO", ao_samples)[..., 0]
    for o in occluders:
        o.hide_render = True
    ids = {c: np.zeros((TEX, TEX)) for c in CLASSES}
    # floating details (separate pass with short rays so nothing else can be hit)
    fl.hide_render = False
    for o in hps:
        o.hide_render = True
    attr.attribute_name = "depth"
    a = bake(body, lp_mat, [fl], "f_depth", "EMIT", 4, floaters=True)
    maps["depth"], hit = np.clip(a[..., 0], 0, 1), np.clip(a[..., 1], 0, 1)
    nrm_f = bake(body, lp_mat, [fl], "f_normal", "NORMAL", 8, floaters=True)[..., :3]
    # texels without a hit keep the bake's clear colour (flat normal): remove that share, keep hit * n
    clear = np.round(nrm_f[hit < 1e-4].mean(axis=0), 3)
    nrm_f = (nrm_f - (1 - hit[..., None]) * clear) * 2 - hit[..., None]
    for pi, name in enumerate(("id_a", "id_b", "id_c")):
        if pi * 3 >= len(CLASSES):
            break
        attr.attribute_name = name
        a = bake(body, lp_mat, [fl], "f_" + name, "EMIT", 4, floaters=True)
        for ci in range(3):
            if pi * 3 + ci < len(CLASSES):
                c = CLASSES[pi * 3 + ci]
                ids[c] = np.clip(np.maximum(ids[c], a[..., ci]), 0, 1)
    for o in hps:
        o.hide_render = False
    # exact per-face classes of the low poly itself
    lp_emit_source(lp_mat, "lpid_a")
    maps["lpa"] = np.clip(bake(body, lp_mat, [], "lpid_a", "EMIT", 1), 0, 1)
    lp_emit_source(lp_mat, "lpid_b")
    maps["lpb"] = np.clip(bake(body, lp_mat, [], "lpid_b", "EMIT", 1), 0, 1)
    lp_emit_source(lp_mat, None)
    maps["ids"] = ids
    pos = bake(body, lp_mat, [], "pos", "EMIT", 1)
    maps["valid"] = pos[..., 3] > 0.5
    maps["pos"] = pos[..., :3] * (POS_HI - POS_LO) + POS_LO
    nobj = bake(body, lp_mat, [], "nobj", "NORMAL", 1, space="OBJECT")[..., :3] * 2 - 1
    maps["nobj"] = nobj / np.maximum(np.linalg.norm(nobj, axis=-1, keepdims=True), 1e-6)
    maps["hit"] = hit
    log("valid texels: %.1f%%  floater texels: %.2f%%" % (100 * maps["valid"].mean(), 100 * hit.mean()))

    # ---- derived maps
    if pre_derive:
        pre_derive(maps)
    d = maps["depth"]
    halo = blur(d, 2)
    maps["ao"] = np.clip(maps["ao"], 0, 1) * (1 - 0.92 * smoothstep(0.02, 0.75, d)) * (1 - 0.35 * np.clip(halo - d, 0, 1))
    N = maps["nobj"]
    e = np.zeros((TEX, TEX))
    for ax in (0, 1):
        for sh in (1, -1):
            e = np.maximum(e, np.linalg.norm(N - np.roll(N, sh, axis=ax), axis=-1))
    e = np.where(maps["valid"], e, 0)
    e[np.linalg.norm(maps["pos"] - np.roll(maps["pos"], 1, axis=0), axis=-1) > 0.01] = 0
    e[np.linalg.norm(maps["pos"] - np.roll(maps["pos"], 1, axis=1), axis=-1) > 0.01] = 0
    maps["edge"] = np.clip(blur(smoothstep(0.03, 0.20, e), 1) * 1.6, 0, 1)

    nrm = nrm_b * (1 - hit[..., None]) + nrm_f          # coverage-weighted blend of body and floater normals
    nrm[..., 2] = np.maximum(nrm[..., 2], 0.05)
    nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-6)
    maps["normal"] = np.where(maps["valid"][..., None], nrm, np.array((0.0, 0.0, 1.0)))
    body.data.materials.clear()
    return maps
