// Probe: tab switch latency + Vertex colours chip on coloured PLY + picker-dedupe consistency
import { type App, open, test } from "nsh/test";

const APP = "App.tsx";
const SHOTS = "shots-probe";

async function snap(app: App, name: string): Promise<void> {
  try {
    await app.screenshot(name);
  } catch {
    // Headless runs draw no window; the steps themselves still execute.
  }
}

test("probe tab switching and colouring chip", async () => {
  const app = await open(APP, { platform: "linux", width: 1200, height: 760 });
  await app.wait(300);

  await app.dropFiles("id:dropzone", [
    "file:///tmp/meshfix/cube.obj",
    "file:///tmp/meshfix/cube.stl",
    "file:///tmp/meshfix/colors.ply",
    "file:///tmp/meshfix/cube.glb",
    "file:///tmp/meshfix/cube.off",
  ]);
  await app.wait(500);

  // how long does a tab switch take to update the sidebar stats?
  const t0 = Date.now();
  await app.press("cube.obj");
  let firstSeen = -1;
  for (let i = 0; i < 20; i++) {
    await app.wait(50);
    if (app.texts().some((t) => t.includes("8 vertices"))) { firstSeen = Date.now() - t0; break; }
  }
  console.log(`cube.obj switch latency: ${firstSeen} ms`);

  await app.press("colors.ply");
  await app.wait(500);
  const hasVC = app.texts().includes("Vertex colours");
  console.log(`colors.ply active: ${app.texts().includes("colors.ply")}, Vertex colours chip: ${hasVC}`);
  if (hasVC) {
    await app.press("Vertex colours");
    await app.wait(300);
    await snap(app, `${SHOTS}/ply-vertex.png`);
    await app.press("By normal");
    await app.wait(300);
    await snap(app, `${SHOTS}/ply-bynormal.png`);
  }

  // tab labels overlapping at narrow width? (round-1 bug: 6 tabs @ 620px)
  // The theme toggle is an icon button: press it by its stable testID (its
  // label names the mode it switches to, so it changes with the scheme).
  await app.press("id:theme-toggle");
  await app.wait(300);
  await snap(app, `${SHOTS}/dark-5tabs.png`);
});