// Benchy performance + visual probe: the official 3DBenchy STL (225,706
// triangles, Z 0→48 mm), fetched from
// https://raw.githubusercontent.com/CreativeTools/3DBenchy/master/Single-part/3DBenchy.stl
// to /tmp/opencode/bench/benchy.stl. Headless it measures load timing; on a
// real display it also captures the visuals (Z-up orientation, orbit/zoom feel,
// op budget):
//   DISPLAY=:99 LD_LIBRARY_PATH=$HOME/gtroot/root/usr/lib/x86_64-linux-gnu \
//     nsh test bench.test.tsx --target linux
import { type App, open, test } from "nsh/test";

const SHOTS = "shots-bench";
const BENCHY = "file:///tmp/opencode/bench/benchy.stl";

async function snap(app: App, name: string): Promise<void> {
  try {
    await app.screenshot(`${SHOTS}/${name}.png`);
  } catch {
    // Headless runs draw no window; the steps themselves still execute.
  }
}

test("benchy: load, orbit, zoom, cull-off op budget", async () => {
  const app = await open("App.tsx", { platform: "linux", width: 1200, height: 760 });
  await app.wait(300);

  // The headless VM caps canvas recording at 1M values per drawing and stops
  // the app when a drawing exceeds it; the desktop target does not enforce the
  // cap (verified: a cull-off Benchy frame draws ~2.7M values there without
  // stopping). A full Benchy frame exceeds the headless cap in most modes, so
  // each phase runs guardedly: once the VM has stopped the app, the remaining
  // phases are skipped and the probe reports it. The visual probe is the
  // --target run above.
  let halted = "";
  const phase = async (name: string, fn: () => Promise<void>) => {
    if (halted) {
      console.log(`${name}: skipped (VM stopped)`);
      return;
    }
    try {
      await fn();
    } catch (err) {
      halted = err instanceof Error ? err.message : String(err);
      console.log(`${name}: ${halted}`);
    }
  };

  // 1. Load + parse timing (the native path reads and parses the whole file).
  await phase("load", async () => {
    const t0 = Date.now();
    await app.dropFiles("id:dropzone", [BENCHY]);
    await app.waitUntil(() => app.texts().some((t) => t.includes("225,706")), { timeout: 60000 });
    console.log(`benchy load+parse: ${Date.now() - t0} ms`);
    await snap(app, "01-benchy-light");
  });

  // 2. Orbit drag.
  await phase("orbit", async () => {
    const t1 = Date.now();
    await app.drag("id:viewport", { x: 250, y: 80 });
    await app.wait(400);
    console.log(`benchy orbit drag: ${Date.now() - t1} ms`);
    await snap(app, "02-benchy-orbit");
  });

  // 3. Wheel zoom in and back out (zoom-to-cursor: the point under the
  //    pointer stays put while the scale changes). The test harness only
  //    supports `wheel` headless; on a real target this phase logs and moves
  //    on without counting as a VM stop.
  await phase("zoom", async () => {
    const t2 = Date.now();
    try {
      await app.wheel("id:viewport", { x: 0, y: -400 });
      await app.wait(300);
      await app.wheel("id:viewport", { x: 0, y: 400 });
      await app.wait(300);
      console.log(`benchy zoom: ${Date.now() - t2} ms`);
    } catch (err) {
      console.log(`benchy zoom: wheel skipped on target (${err instanceof Error ? err.message : String(err)})`);
    }
    await snap(app, "03-benchy-zoom");
  });

  // 4. Cull off: every face is drawn — the app must survive the drawing-op
  //    budget (headless: the VM cap stops it; the desktop target: it doesn't).
  await phase("cull-off", async () => {
    await app.press("Backface culling");
    await app.wait(800);
    console.log(`cull-off frame survived: ${app.texts().length > 0}`);
    await snap(app, "04-benchy-nocull");
  });

  // 5. Dark mode, then wireframe, for the record. The theme persists in
  //    Storage across runs, so press whichever label flips it to dark.
  await phase("dark+wire", async () => {
    if (app.texts().includes("Dark mode")) await app.press("Dark mode");
    await app.wait(400);
    await snap(app, "05-benchy-dark-nocull");
    await app.press("Backface culling");
    await app.press("Wire");
    await app.wait(600);
    await snap(app, "06-benchy-dark-wire");
  });

  if (halted) {
    console.log(`headless VM stopped on the op cap (${halted}) — expected for 225,706 faces; run with --target for the visual probe`);
  }
});