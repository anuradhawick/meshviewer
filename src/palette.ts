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

import { computed, token, type BoxShadowLayer } from "nsh";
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
  wire: token("border"),
  plane: "rgba(150,150,150,0.18)",
  planeEdge: "rgba(150,150,150,0.5)",
  axisX: "#e5534b",
  axisY: "#46a758",
  axisZ: "#5b8def",
  text: token("foreground"),
}));

// ---------------------------------------------------------------- shared looks
// The migrated controls (icon buttons, segmented chips, switch rows, the recents
// menu) take their looks from nsh-ui's tokens now; what remains here is for the
// parts still drawn by hand: the tab strip, tooltips, the colour picker, the
// context menu and the drop-zone feedback.

/** A tab in the strip: shaded while selected, a quieter shade on hover otherwise. */
export function tabLook(selected: boolean): string {
  return `rounded-(--radius) ${selected ? "bg-foreground/15" : "bg-foreground/5 hover:bg-foreground/10"}`;
}

/** Tooltips use the current theme's popover surface and matching text. */
export function tooltipLook(): { bubble: string; label: string } {
  return {
    bubble: "rounded-(--radius-control) bg-popover border border-border px-2 py-1 shadow-md",
    label: "text-xs text-popover-foreground",
  };
}

/** Colour editing uses the app's popover and field surfaces in both schemes. */
export function colorPickerLook(): {
  popup: string;
  trigger: string;
  thumb: string;
  field: string;
} {
  return {
    popup: "rounded-(--radius) bg-popover border border-border shadow-lg",
    trigger: "rounded-full p-1 hover:bg-foreground/10 focus-visible:bg-foreground/10",
    thumb: "size-4 rounded-full border-2 border-popover shadow-sm",
    field:
      "w-full bg-field border border-input rounded-(--radius-control) px-2 py-1 text-xs text-popover-foreground",
  };
}

/** Inset glow stays inside each destination, clear of the sidebar and toolbar. */
export function dropZoneLook(active: boolean): { frame: string; glow: BoxShadowLayer[] } {
  return {
    frame: `items-center justify-center rounded-(--radius) bg-primary/5 ${active ? "border-[3px] border-primary" : "border-2 border-primary/40"}`,
    glow: [
      {
        x: 0,
        y: 0,
        blur: active ? 24 : 12,
        spread: active ? 2 : 0,
        inset: true,
        color: `color-mix(in srgb, ${token("primary")} ${active ? 40 : 15}%, transparent)`,
      },
    ],
  };
}

/** Compact tab feedback: a distinct outline with a small, even inner glow. */
export function tabDropLook(active: boolean): { frame: string; glow: BoxShadowLayer[] } {
  return {
    frame: `rounded-(--radius) border-2 ${active ? "border-primary bg-primary/5" : "border-primary/40"}`,
    glow: [
      {
        x: 0,
        y: 0,
        blur: active ? 8 : 4,
        inset: true,
        color: `color-mix(in srgb, ${token("primary")} ${active ? 28 : 12}%, transparent)`,
      },
    ],
  };
}

/** A context menu's rows: the app's popover surface, one line per item. */
export function menuItemLook(): { popup: string; row: string } {
  return {
    popup: "rounded-(--radius) bg-popover border border-border shadow-lg p-1",
    row: "rounded-(--radius-control) px-3 py-1.5 hover:bg-foreground/10 focus:bg-foreground/10",
  };
}
