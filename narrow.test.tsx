import { open, test } from "nsh/test";
const APP = "App.tsx";
test("narrow window tab strip", async () => {
  const app = await open(APP, { platform: "linux", width: 620, height: 700 });
  await app.wait(300);
  await app.dropFiles("id:dropzone", [
    "file:///tmp/meshfix/cube.obj","file:///tmp/meshfix/cube.stl","file:///tmp/meshfix/colors.ply",
    "file:///tmp/meshfix/cube.glb","file:///tmp/meshfix/cube.off",
  ]);
  await app.wait(600);
  try {
    await app.screenshot("shots-probe/narrow-5tabs.png");
  } catch {
    // Headless runs draw no window; the steps themselves still execute.
  }
  console.log("texts:", JSON.stringify(app.texts().slice(0, 12)));
});
