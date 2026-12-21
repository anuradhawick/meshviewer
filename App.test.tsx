import { expect, open, test } from "nsh/test";
import { parseMesh } from "./src/mesh";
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

test("rejects an unsupported file", () => {
  expect(() => parseMesh("notes.txt", new TextEncoder().encode("hello"))).toThrow("Unsupported");
});

// Drag and drop opens tabs; dropping the same file again switches to its tab.
test("opens a dropped mesh in a tab", async () => {
  const app = await open("./App.tsx", { platform: "linux" });
  expect(app.texts()).toContain("Drop a mesh file here to open it");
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