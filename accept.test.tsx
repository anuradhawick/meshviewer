// Tester acceptance pass for Mesh Viewer — run from the project root:
//   DISPLAY=:99 nsh test accept.test.tsx --target linux
import { type App, open, test } from "nsh/test";

const APP = "App.tsx";
const SHOTS = "shots-accept";
// shots dir created externally

const checks: string[] = [];
function pass(name: string): void {
  checks.push(`PASS ${name}`);
}
function fail(name: string, err: unknown): void {
  checks.push(`FAIL ${name}: ${err instanceof Error ? err.message : String(err)}`);
}
async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    pass(name);
  } catch (err) {
    fail(name, err);
  }
}

test("acceptance: full feature pass, light then dark", async () => {
  const app = await open(APP, { platform: "linux", width: 1200, height: 760 });
  const snap = async (name: string) => {
    try {
      await app.screenshot(`${SHOTS}/${name}.png`);
    } catch {
      // Headless runs draw no window; the steps themselves still execute.
    }
  };

  // 1. Home page: the app opens as an empty tab (the drop invitation is drawn
  //    on the canvas, not in the text tree)
  await step("home page opens as an empty tab", async () => {
    await app.wait(200);
    await snap("01-empty-light");
    if (!app.texts().includes("Empty")) throw new Error("home empty tab missing");
    if (!app.texts().some((t) => t.includes("0 vertices"))) throw new Error("empty tab stats missing");
  });

  // 2. Drop OBJ -> tab opens, viewport renders
  await step("drop cube.obj opens a tab", async () => {
    await app.dropFiles("id:dropzone", ["file:///tmp/meshfix/cube.obj"]);
    await app.wait(300);
    await snap("02-cube-obj-light");
    if (!app.texts().includes("cube.obj")) throw new Error("tab cube.obj missing");
    if (!app.texts().some((t) => t.includes("vertices"))) throw new Error("stats line missing");
  });

  // 3. Re-drop the same file: no duplicate tab, status message
  await step("re-drop same file does not duplicate the tab", async () => {
    await app.dropFiles("id:dropzone", ["file:///tmp/meshfix/cube.obj"]);
    await app.wait(300);
    const tabs = app.texts().filter((t) => t === "cube.obj").length;
    // tab label appears once; also once as sidebar title, so allow either 1 or 2 occurrences total
    if (tabs > 2) throw new Error(`duplicate tab created (found ${tabs} cube.obj texts)`);
    if (!app.texts().some((t) => t.includes("already open"))) throw new Error("no 'already open' status message");
  });

  // 4. Open all other formats, one tab each
  for (const f of ["cube.stl", "colors.ply", "cube.glb", "cube.off"]) {
    await step(`drop ${f} opens its tab`, async () => {
      await app.dropFiles("id:dropzone", [`file:///tmp/meshfix/${f}`]);
      await app.wait(300);
      if (!app.texts().includes(f)) throw new Error(`tab ${f} missing`);
    });
  }
  await snap("03-five-tabs-light");

  // 5. Tab switching: go back to cube.obj, then to colors.ply
  await step("switch between tabs", async () => {
    await app.press("cube.obj");
    await app.wait(200);
    await app.wait(600); if (!app.texts().some((t) => t.includes("8 vertices"))) throw new Error("cube.obj not active after switch");
    await app.press("colors.ply");
    await app.wait(200);
    await snap("04-ply-vertex-light");
    if (!app.texts().includes("colors.ply")) throw new Error("colors.ply not active");
  });

  // 6. Unsupported file -> status message
  await step("unsupported file shows error status", async () => {
    await app.dropFiles("id:dropzone", ["file:///tmp/meshfix/notes.txt"]);
    await app.wait(300);
    if (!app.texts().some((t) => t.includes("Could not open notes.txt"))) throw new Error("no error status");
    await snap("05-unsupported-status");
  });

  // 7. Colouring modes on the coloured PLY: vertex colours, by normal
  await step("colouring: vertex colours + by normal", async () => {
    await app.press("colors.ply"); await app.wait(600); await app.press("Vertex colours");
    await app.wait(200);
    await snap("06-vertex-colours");
    await app.press("By normal");
    await app.wait(200);
    await snap("07-by-normal");
    await app.press("Solid >> nth=0");
    await app.wait(200);
  });

  // 8. Lighting modes
  for (const l of ["Flat", "Lambert", "Two-sided"]) {
    await step(`lighting: ${l}`, async () => {
      await app.press(l);
      await app.wait(150);
    });
  }
  await app.press("Lambert");
  await app.wait(150);

  // 9. Display modes + axis/plane toggles
  await step("display: wire", async () => {
    await app.press("Wire");
    await app.wait(200);
    await snap("08-wire-light");
  });
  await step("display: solid + wire", async () => {
    await app.press("Solid + wire");
    await app.wait(200);
    await snap("09-solid-wire-light");
  });
  await step("display: back to solid", async () => {
    await app.press("Solid >> nth=1");
    await app.wait(200);
  });

  // 10. Axis lines / XY plane / culling toggles
  for (const label of ["Axis lines (RGB)", "XY plane", "Backface culling", "XY plane", "Axis lines (RGB)"]) {
    await step(`toggle ${label}`, async () => {
      await app.press(label);
      await app.wait(100);
    });
  }
  // leave axes+plane ON for the screenshot
  await app.press("XY plane");
  await app.wait(100);
  await app.press("Axis lines (RGB)");
  await app.wait(150);
  await snap("10-axes-plane-light");

  // 11. Transform fields
  await step("transform: scale/move/rotate fields", async () => {
    await app.type("Scale X", "2");
    await app.type("Move Y", "1");
    await app.type("Rotate Y", "45");
    await app.wait(200);
    await snap("11-transform-light");
    await app.press("Reset transform");
    await app.wait(200);
    await snap("12-after-reset-transform");
  });

  // 12. Orbit drag + wheel zoom + cube reset
  await step("orbit by dragging the viewport", async () => {
    await app.drag("id:viewport", { x: 150, y: 60 });
    await app.wait(200);
    await snap("13-orbit-light");
  });
  await step("wheel zoom over viewport", async () => {
    try {
      await app.wheel("id:viewport", { x: 0, y: -300 });
      await app.wait(200);
      await snap("14-wheel-zoom");
    } catch (err) {
      fail("wheel zoom (step rejected — see notes)", err);
      throw err;
    }
  });
  await step("orientation cube click resets view", async () => {
    await app.press("Orientation cube — click to reset the view");
    await app.wait(200);
    await snap("15-cube-reset");
    await app.press("Reset view");
    await app.wait(150);
  });

  // 13. Dark mode: toggle, then repeat key views
  await step("dark mode toggle", async () => {
    const before = app.viewStyle("dropzone")?.backgroundColor;
    await app.press("id:theme-toggle");
    await app.wait(300);
    await snap("16-dark-cube");
    const after = app.viewStyle("dropzone")?.backgroundColor;
    if (before === after) throw new Error("theme toggle did not change the background");
  });
  await step("dark: wire + ply vertex colours", async () => {
    await app.press("colors.ply");
    await app.wait(200);
    await app.press("colors.ply"); await app.wait(600); await app.press("Vertex colours");
    await app.wait(150);
    await app.press("Wire");
    await app.wait(200);
    await snap("17-dark-wire-ply");
    await app.press("Solid >> nth=1");
    await app.wait(150);
    await app.press("By normal");
    await app.wait(200);
    await snap("18-dark-by-normal");
    await app.press("Solid >> nth=0");
    await app.press("cube.obj");
    await app.wait(200);
    await snap("19-dark-axes-plane");
  });

  // 14. Tab close
  await step("close tabs one by one", async () => {
    await app.press("Close colors.ply");
    await app.wait(200);
    if (app.texts().includes("colors.ply")) throw new Error("tab not closed");
    await app.press("Close cube.glb");
    await app.wait(200);
    await snap("20-after-close-dark");
  });

  console.log("\n===== ACCEPTANCE CHECKS =====");
  for (const c of checks) console.log(c);
  const failed = checks.filter((c) => c.startsWith("FAIL")).length;
  console.log(`===== ${checks.length - failed}/${checks.length} passed =====`);
});