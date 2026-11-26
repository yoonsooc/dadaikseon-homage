# manifest.py -- writes manifest.json for every .glb of the family (plain Python 3, no Blender needed)
#
#   python3 manifest.py [dir]
#
# Triangle counts, bounds, node / material names and embedded texture sizes are read back from the .glb
# files themselves; picture rectangles and design dimensions come from the side-car .json each build
# script writes (crt<N>.json, lcd<N>.json, bot.json).

import hashlib
import json
import os
import struct
import sys
import time

D = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__)))


def load_glb(path):
    d = open(path, "rb").read()
    assert d[:4] == b"glTF"
    jl = struct.unpack("<I", d[12:16])[0]
    return json.loads(d[20:20 + jl]), d[20 + jl + 8:], len(d)


def png_size(b):
    return list(struct.unpack(">II", b[16:24])) if b[:8] == b"\x89PNG\r\n\x1a\n" else None


tex_by_hash = {}
tdir = os.path.join(D, "textures")
for n in sorted(os.listdir(tdir)):
    if n.endswith(".png"):
        b = open(os.path.join(tdir, n), "rb").read()
        tex_by_hash[hashlib.sha256(b).hexdigest()] = ("textures/" + n, len(b), png_size(b))


def inspect(path):
    j, b, nbytes = load_glb(path)
    tris, nodes = {}, []
    lo, hi = [1e9] * 3, [-1e9] * 3
    for node in j["nodes"]:
        if "mesh" not in node:
            continue
        assert not any(k in node for k in ("translation", "rotation", "scale", "matrix")), "node transform is not identity"
        nodes.append(node["name"])
        t = 0
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            t += j["accessors"][prim["indices"]]["count"] // 3
            acc = j["accessors"][prim["attributes"]["POSITION"]]
            lo = [min(a, c) for a, c in zip(lo, acc["min"])]
            hi = [max(a, c) for a, c in zip(hi, acc["max"])]
        tris[node["name"]] = t
    tris["total"] = sum(tris.values())

    def floats(acc_index):
        acc = j["accessors"][acc_index]
        bv = j["bufferViews"][acc["bufferView"]]
        n = {"VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
        flat = struct.unpack_from("<%df" % (acc["count"] * n), b, bv.get("byteOffset", 0) + acc.get("byteOffset", 0))
        return [flat[i:i + n] for i in range(0, len(flat), n)]

    # the Screen's UVs must run u -> +X and v -> +Y (up) over exactly 0..1
    sp = next(j["meshes"][n["mesh"]]["primitives"][0] for n in j["nodes"] if n.get("name") == "Screen")
    pos, uv = floats(sp["attributes"]["POSITION"]), floats(sp["attributes"]["TEXCOORD_0"])
    cov = lambda a, c: sum((p - sum(a) / len(a)) * (q - sum(c) / len(c)) for p, q in zip(a, c))
    screen_uv = {"u_min_max": [round(min(q[0] for q in uv), 4), round(max(q[0] for q in uv), 4)],
                 "v_min_max": [round(min(q[1] for q in uv), 4), round(max(q[1] for q in uv), 4)],
                 "u_increases_with_x": cov([p[0] for p in pos], [q[0] for q in uv]) > 0,
                 "v_increases_with_y": cov([p[1] for p in pos], [q[1] for q in uv]) > 0}
    assert screen_uv["u_increases_with_x"] and screen_uv["v_increases_with_y"], "Screen UVs are flipped in " + path

    def image(tex_index):
        img = j["images"][j["textures"][tex_index]["source"]]
        bv = j["bufferViews"][img["bufferView"]]
        raw = b[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
        hit = tex_by_hash.get(hashlib.sha256(raw).hexdigest())
        return {"file": hit[0] if hit else None, "bytes": len(raw), "size": png_size(raw),
                "identical_to_file": bool(hit)}

    textures = []
    for m in j.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        slots = [("baseColor", pbr.get("baseColorTexture")), ("normal", m.get("normalTexture")),
                 ("orm (occlusion R, roughness G, metallic B)", pbr.get("metallicRoughnessTexture")),
                 ("emissive", m.get("emissiveTexture"))]
        for role, slot in slots:
            if slot is not None:
                e = image(slot["index"])
                e["role"] = role
                e["material"] = m["name"]
                textures.append(e)
        if "occlusionTexture" in m and pbr.get("metallicRoughnessTexture"):
            assert m["occlusionTexture"]["index"] == pbr["metallicRoughnessTexture"]["index"], "occlusion is not packed in ORM"
    r = lambda v: [round(x, 4) for x in v]
    return {
        "glb_bytes": nbytes, "nodes": nodes, "materials": [m["name"] for m in j.get("materials", [])],
        "triangles": tris,
        "bounds": {"min": r(lo), "max": r(hi)},
        "dimensions": {"width": round(hi[0] - lo[0], 4), "height": round(hi[1] - lo[1], 4), "depth": round(hi[2] - lo[2], 4)},
        "textures": textures, "screen_uv": screen_uv, "has_tangents": all("TANGENT" in p["attributes"] for m in j["meshes"] for p in m["primitives"]),
    }


assets = []
for meta_name in sorted(n for n in os.listdir(D) if n.endswith(".json") and n != "manifest.json"):
    meta = json.load(open(os.path.join(D, meta_name)))
    name = meta["name"]
    kind = "crt" if name.startswith("crt") else "lcd" if name.startswith("lcd") else "bot"
    for color, lods in meta["variants"].items():
        for lod_name, fn in sorted(lods.items()):
            info = inspect(os.path.join(D, fn))
            lod = int(lod_name[3:])
            entry = {
                "file": fn, "kind": kind, "color": color, "lod": lod,
                "size_inch": int(name[3:]) if kind != "bot" else None,
                "triangles": info["triangles"], "triangle_budget": meta.get("triangle_budget") if lod == 0 else None,
                "dimensions": info["dimensions"], "bounds": info["bounds"],
                "screen": {k: meta["screen"][k] for k in ("node", "center", "width", "height", "aspect", "diagonal_inch", "normal",
                                                          "corner_radius", "bulge", "rect_min", "rect_max", "right", "up", "tilt_deg")
                           if k in meta["screen"]},
                "screen_uv_check": info["screen_uv"],
                "nodes": info["nodes"], "materials": info["materials"], "has_tangents": info["has_tangents"],
                "glb_bytes": info["glb_bytes"], "textures": info["textures"], "meta": meta_name,
            }
            if kind == "lcd":
                entry["replaces"] = meta["replaces"]
                entry["panel_inch"] = meta["screen"]["diagonal_inch"]
                entry["slot"] = meta["slot"]
            if kind == "bot":
                entry["ring"] = meta["ring"]
            if len(lods) > 1:
                entry["other_lod"] = lods["lod1" if lod == 0 else "lod0"]
                if lod == 1:
                    entry["lod1_ratio"] = round(info["triangles"]["total"] / meta["triangles"]["total"], 3)
            assets.append(entry)

order = {"crt": 0, "lcd": 1, "bot": 2}
assets.sort(key=lambda a: (order[a["kind"]], -(a["size_inch"] or 0), a["color"], a["lod"]))
unique = sorted(tex_by_hash.values())
manifest = {
    "name": "grid_system video-tower asset family",
    "generated": time.strftime("%Y-%m-%d"),
    "units": "meters",
    "convention": {"up": "+Y", "front": "+Z", "origin": "bottom centre of the footprint (bot: lowest point)",
                   "screen_uv": "u right, v up, 0..1 over the visible picture, as stored in the glb"},
    "totals": {
        "glb_files": len(assets), "glb_bytes": sum(a["glb_bytes"] for a in assets),
        "unique_png_files": len(unique), "unique_png_bytes": sum(u[1] for u in unique),
        "png_bytes_by_asset": {k: sum(u[1] for u in unique if os.path.basename(u[0]).startswith(k + "_"))
                               for k in sorted({os.path.basename(u[0]).split("_")[0] for u in unique})},
        "note": "every glb embeds its textures; LOD1 embeds the same PNG bytes as LOD0 and black/silver share the "
                "normal map, so unique_png_bytes is the real texture payload",
    },
    "textures": [{"file": u[0], "bytes": u[1], "size": u[2]} for u in unique],
    "assets": assets,
}
with open(os.path.join(D, "manifest.json"), "w") as fh:
    json.dump(manifest, fh, indent=2)
print("%d glb, %.2f MB glb total, %d unique png, %.2f MB png" % (
    len(assets), manifest["totals"]["glb_bytes"] / 1e6, len(unique), manifest["totals"]["unique_png_bytes"] / 1e6))
for a in assets:
    print("  %-26s %-4s %-7s lod%d tris %5d  %.3f x %.3f x %.3f  glb %7.0f KB  tex ok=%s" % (
        a["file"], a["kind"], a["color"], a["lod"], a["triangles"]["total"], a["dimensions"]["width"], a["dimensions"]["height"],
        a["dimensions"]["depth"], a["glb_bytes"] / 1e3, all(t["identical_to_file"] for t in a["textures"])))
