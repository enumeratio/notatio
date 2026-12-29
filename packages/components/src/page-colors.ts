// The page's colors for a drawing that is not styled by CSS: a canvas or a shader is handed numbers. The CSS a
// box holds (`var(--notatio-fg, currentColor)`, a `color-mix()`) is read where this can (`resolveColor`), and
// what it cannot read the browser resolves, through an element of the page so its variables apply.

import { type ColorEnvironment, resolveColor, type Rgba } from "@notatio/frontend/core";

/** What a color depends on, read where `host` stands. */
function environmentOf(host: Element): ColorEnvironment {
  const style = getComputedStyle(host);
  return { variable: (name) => style.getPropertyValue(name), current: style.color };
}

let probe: CanvasRenderingContext2D | undefined;

/** A color the browser resolves: set on a child of `host` (so its variables apply), then drawn to read it as pixels. */
function browserColor(host: Element, css: string): Rgba {
  const span = document.createElement("span");
  span.style.color = css;
  host.append(span);
  const computed = getComputedStyle(span).color;
  span.remove();
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  probe.canvas.width = 1;
  probe.canvas.height = 1;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = computed;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

/** The bytes of `palette`'s colors as `host` shows them: four per entry, straight (not premultiplied) RGBA. */
export function paletteBytes(palette: readonly string[], host: Element): Uint8Array {
  const env = environmentOf(host);
  const out = new Uint8Array(palette.length * 4);
  palette.forEach((css, k) => {
    const [r, g, b, a] = resolveColor(css, env) ?? browserColor(host, css);
    out.set([Math.round(r), Math.round(g), Math.round(b), Math.round(a * 255)], 4 * k);
  });
  return out;
}

/** `colors` as `host` shows them, each `#rrggbb`: what a shader's ramp is filled from. */
export function pageHex(colors: readonly string[], host: Element): string[] {
  const bytes = paletteBytes(colors, host);
  const pair = (byte: number): string => byte.toString(16).padStart(2, "0");
  return colors.map((_, k) => `#${pair(bytes[4 * k]!)}${pair(bytes[4 * k + 1]!)}${pair(bytes[4 * k + 2]!)}`);
}

const watchers = new Set<() => void>();
let observing = false;

/** Colors are baked into what is drawn, so a page that changes theme needs the drawing made again. */
function startObserving(): void {
  if (observing) return;
  observing = true;
  let pending = false;
  const notify = (): void => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      for (const watcher of watchers) watcher();
    });
  };
  // The theme is a class or a data attribute on the root (or the body), or the system's own.
  new MutationObserver(notify).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style", "data-theme", "data-bs-theme"],
  });
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener("change", notify);
}

/** Call `callback` when the page's colors change; returns the unsubscribe. */
export function watchPageColors(callback: () => void): () => void {
  startObserving();
  watchers.add(callback);
  return () => watchers.delete(callback);
}
