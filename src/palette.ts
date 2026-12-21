// The app's palette: one source of truth for theme colours and the shared
// look of repeated controls (the framework's base components own behaviour,
// never colours or sizes — every look lives here). Mirrors the pattern the
// nsh.dev element gallery uses: theme tokens plus small factories that return
// the class strings for a control's parts.
//
// Two audiences, one theme:
//  - `palette` feeds the canvas renderer (raw colours, no classes available);
//  - the look factories feed JSX class strings, on top of the framework's
//    own themed tokens (`bg-background`, `text-foreground`, `bg-primary`,
//    `bg-muted`, …), which follow `colorScheme()` for free.

import { computed, token } from "nsh";
import { type Palette } from "./render";

// ---------------------------------------------------------------- canvas palette

/**
 * The 3D viewport's colours for the current scheme. The surfaces and text read
 * the app's theme tokens (`theme.json`, the nsh.dev gallery's palette: a
 * graphite page with one citrus accent), so the viewport shades with the rest
 * of the app; the plate stays a neutral translucent and the axes keep their
 * red / green / blue convention (they name the axes, not the theme).
 */
export const palette = computed<Palette>(() => ({
  bg: token("background"),
  face: token("info"),
  wire: token("border"),
  plane: "rgba(150,150,150,0.18)",
  planeEdge: "rgba(150,150,150,0.5)",
  axisX: "#e5534b",
  axisY: "#46a758",
  axisZ: "#5b8def",
  text: token("foreground"),
}));

// ---------------------------------------------------------------- shared looks

/**
 * The switch look, as the framework's element gallery styles it: a padded
 * track whose height comes from the thumb, a round thumb that springs to the
 * trailing edge while checked and settles at once with reduced motion. The
 * track's padding is what keeps the thumb inside it, and the thumb's
 * `checked:translate-x-5` is what makes it move — a Switch has no look of its
 * own, so both have to be asked for.
 *
 * Proportions: track w-11 (44) with p-0.5 (2) leaves 40 inside; the thumb
 * size-5 (20) travels 44 - 2·2 - 20 = 20 = translate-x-5.
 */
export function switchLook(): { trackClass: string; thumbClass: string } {
  return {
    trackClass:
      "w-11 rounded-full bg-muted p-0.5 transition-colors checked:bg-primary disabled:bg-muted",
    thumbClass:
      "size-5 rounded-full bg-background shadow-sm transition-transform checked:translate-x-5",
  };
}

/** A small mutually exclusive choice (Segmented chips): filled while selected. */
export function chipLook(on: boolean): string {
  return on
    ? "rounded-(--radius) bg-primary px-2 py-1"
    : "rounded-(--radius) px-2 py-1 hover:bg-foreground/10";
}

/** A text button: quiet until hovered. */
export function btnLook(): string {
  return "rounded-(--radius) border border-foreground/20 px-3 py-1 hover:bg-foreground/10";
}

/** A labelled row whose trailing edge holds a control: hover fills, presses dim. */
export function rowLook(): string {
  return "flex-row items-center justify-between py-0.5";
}

/** A square icon button: the icon tinted with the theme's foreground, hover fills. */
export function iconBtnLook(): string {
  return "rounded-(--radius) p-1.5 hover:bg-foreground/10";
}

/** A tab in the strip: shaded while selected, a quieter shade on hover otherwise. */
export function tabLook(selected: boolean): string {
  return `rounded-(--radius) ${selected ? "bg-foreground/15" : "bg-foreground/5 hover:bg-foreground/10"}`;
}

/** The tooltip bubble and its label: inverted against the app's foreground, so it reads in both schemes. */
export function tooltipLook(): { bubble: string; label: string } {
  return { bubble: "rounded-(--radius) bg-foreground px-2 py-1", label: "text-xs text-background" };
}