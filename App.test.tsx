import { expect, open, test } from "nsh/test";
import { MeshNative } from "mesh-native";
import { parseMesh } from "./src/mesh";
import { payloadToMesh } from "./src/io";
import { FIXTURES } from "./src/testFixtures";

// Parser unit tests, no UI involved.
test("parses the OBJ cube fixture", async () => {
  const mesh = parseMesh("cube.obj", FIXTURES["cube.obj"]);
  expect(mesh.positions.length / 3).toBe(8);
  expect(mesh.indices!.length / 3).toBe(12);
});

test("parses the binary STL cube fixture", async () => {
  const bytes = FIXTURES["cube.stl"];
  const mesh = parseMesh("cube.stl", bytes);
  expect(mesh.positions.length / 3).toBe(36); // triangle soup
  expect(mesh.normals!.length).toBe(108);
});

test("parses the ASCII PLY with vertex colours", async () => {
  const mesh = parseMesh("colors.ply", FIXTURES["colors.ply"]);
  expect(mesh.positions.length / 3).toBe(8);
  expect(mesh.colors!.length).toBe(24);
  expect(mesh.colors![0]).toBe(1); // red channel of the first vertex
  expect(mesh.indices!.length / 3).toBe(12);
});

test("parses the binary PLY with colours and normals", async () => {
  const mesh = parseMesh("colored_bin.ply", FIXTURES["colored_bin.ply"]);
  expect(mesh.positions.length / 3).toBe(8);
  expect(mesh.colors!.length).toBe(24);
  expect(mesh.normals!.length).toBe(24);
  expect(mesh.indices!.length / 3).toBe(12);
});

test("parses the GLB cube fixture", async () => {
  const mesh = parseMesh("cube.glb", FIXTURES["cube.glb"]);
  expect(mesh.positions.length / 3).toBe(8);
  expect(mesh.indices!.length / 3).toBe(12);
  expect(mesh.normals!.length).toBe(24); // computed from faces
});

test("parses the OFF cube fixture", async () => {
  const mesh = parseMesh("cube.off", FIXTURES["cube.off"]);
  expect(mesh.positions.length / 3).toBe(8);
  expect(mesh.indices!.length / 3).toBe(12);
});

// The native mesh-native parsers (the desktop's primary path) produce the same
// geometry as the TypeScript ones: same buffer shapes, same position values.
// Called through MeshNative directly (not parseMeshBytes, whose TS fallback
// would mask a broken native path).
test("native parsers agree with the TypeScript parsers", async () => {
  for (const name of ["cube.obj", "cube.stl", "colors.ply", "colored_bin.ply", "cube.glb", "cube.off"]) {
    const bytes = FIXTURES[name];
    const js = parseMesh(name, bytes);
    const native = payloadToMesh(name, await MeshNative.parse(name, bytes));
    expect(native.positions.length).toBe(js.positions.length);
    expect(native.indices?.length ?? 0).toBe(js.indices?.length ?? 0);
    expect(native.normals?.length ?? 0).toBe(js.normals?.length ?? 0);
    expect(native.colors?.length ?? 0).toBe(js.colors?.length ?? 0);
    for (let i = 0; i < js.positions.length; i++) {
      if (native.positions[i] !== js.positions[i]) {
        throw new Error(`${name}: position ${i} differs: native ${native.positions[i]} != ts ${js.positions[i]}`);
      }
    }
  }
});

test("rejects an unsupported file", () => {
  expect(() => parseMesh("notes.txt", new TextEncoder().encode("hello"))).toThrow("Unsupported");
});

// Drag and drop opens tabs; dropping the same file again switches to its tab.
test("opens a dropped mesh in a tab", async () => {
  const app = await open("./App.tsx", { platform: "linux" });
  // The home page is an empty tab: the invitation lives on the canvas, the
  // text tree shows the blank document's stats.
  expect(app.texts()).toContain("Empty");
  expect(app.texts()).toContain("0 vertices · 0 triangles");
  await app.dropFiles("dropzone", [fixturePath("cube.obj")]);
  await app.waitUntil(() => app.texts().includes("cube.obj"), { timeout: 3000 });
  expect(app.texts()).toContain("cube.obj");
  expect(app.texts()).toContain("8 vertices · 12 triangles");
  await app.dropFiles("id:dropzone", [fixturePath("cube.stl")]);
  expect(app.texts()).toContain("cube.stl");
  expect(app.texts()).toContain("36 vertices · 12 triangles");
});

// StatusBar messages are reactive: they render when the status signal changes (bug fixed 2026-12-21 —
// a body-const snapshot never updated because component bodies run once in Solid-model NSH).
test("status bar shows an error for an unsupported file", async () => {
  const app = await open("./App.tsx", { platform: "linux" });
  await app.dropFiles("dropzone", [fixturePath("notes.txt")]);
  await app.waitUntil(() => app.texts().some((t) => t.includes("Could not open notes.txt")), { timeout: 3000 });
});

test("status bar notices when an already-open file is dropped again", async () => {
  const app = await open("./App.tsx", { platform: "linux" });
  await app.dropFiles("dropzone", [fixturePath("cube.obj")]);
  await app.waitUntil(() => app.texts().includes("cube.obj"), { timeout: 3000 });
  await app.dropFiles("dropzone", [fixturePath("cube.obj")]);
  await app.waitUntil(() => app.texts().some((t) => t.includes("already open")), { timeout: 3000 });
});

function fixturePath(name: string): string {
  return `file:///tmp/meshfix/${name}`;
}