#!/usr/bin/env python3
"""Regenerate the GLB and OFF cube fixtures.

Run from the project root:  python3 fixtures/gen.py
"""
import json, os, struct

os.makedirs("fixtures", exist_ok=True)

# ---- cube.glb: GLB 2.0, 8 vertices, 12 triangles (same cube as cube.obj)
verts = [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]
faces = [(0,2,1),(0,3,2),(1,2,6),(1,6,5),(3,7,6),(3,6,2),(0,1,5),(0,5,4),(5,6,7),(5,7,4),(4,7,3),(4,3,0)]
pos = struct.pack("<%df" % (len(verts)*3), *[c for v in verts for c in v])
idx = struct.pack("<%dI" % (len(faces)*3), *[i for f in faces for i in f])
doc = {
    "asset": {"version": "2.0", "generator": "meshviewer fixtures"},
    "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "cube"}],
    "meshes": [{"name": "cube", "primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
    "buffers": [{"byteLength": len(pos) + len(idx)}],
    "bufferViews": [
        {"buffer": 0, "byteOffset": 0, "byteLength": len(pos), "target": 34962},
        {"buffer": 0, "byteOffset": len(pos), "byteLength": len(idx), "target": 34963},
    ],
    "accessors": [
        {"bufferView": 0, "byteOffset": 0, "componentType": 5126, "count": len(verts), "type": "VEC3",
         "min": [-1,-1,-1], "max": [1,1,1]},
        {"bufferView": 1, "byteOffset": 0, "componentType": 5125, "count": len(faces)*3, "type": "SCALAR"},
    ],
}
js = json.dumps(doc, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
bin_chunk = pos + idx
glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_chunk))
glb += struct.pack("<II", len(js), 0x4E4F534A) + js
glb += struct.pack("<II", len(bin_chunk), 0x004E4942) + bin_chunk
open("fixtures/cube.glb", "wb").write(glb)

# ---- cube.off: plain OFF, same cube
off_lines = ["OFF", f"{len(verts)} {len(faces)} 0"]
off_lines += [f"{x} {y} {z}" for x, y, z in verts]
off_lines += [f"3 {a} {b} {c}" for a, b, c in faces]
open("fixtures/cube.off", "w").write("\n".join(off_lines) + "\n")

print("wrote fixtures/cube.glb and fixtures/cube.off")
