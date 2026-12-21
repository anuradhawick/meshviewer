import { type App, open, test } from "nsh/test";

async function snap(app: App, name: string): Promise<void> {
  try {
    await app.screenshot(name);
  } catch {
    // Headless runs draw no window; the steps themselves still execute.
  }
}

// Visual check on a real backend. Run with: DISPLAY=:99 nsh test shot.test.tsx --target linux
// Headless (plain `nsh test`) the screenshots are skipped but the steps still run.

test("captures the viewer", async () => {
  const app = await open("./App.tsx", { platform: "linux", width: 1100, height: 700 });
  await snap(app, "shot-empty.png");

  await app.dropFiles("id:dropzone", ["file:///tmp/meshfix/cube.obj"]);
  await app.wait(200);
  await snap(app, "shot-cube.png");

  // The theme toggle is an icon button: press it by its stable testID (its
  // label names the mode it switches to, so it changes with the scheme).
  const toggleTheme = () => app.press("id:theme-toggle");

  await toggleTheme();
  await app.wait(200);
  await snap(app, "shot-dark.png");

  await app.press("Wire");
  await app.wait(200);
  await snap(app, "shot-wire.png");

  await toggleTheme();
  await app.dropFiles("id:dropzone", ["file:///tmp/meshfix/colors.ply"]);
  await app.wait(200);
  await app.press("Vertex colours");
  await app.wait(200);
  await snap(app, "shot-vertex.png");

  await app.press("Solid + wire");
  await app.wait(200);
  await snap(app, "shot-both.png");
});