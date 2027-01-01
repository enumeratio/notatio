import type { Box } from "@notatio/boxes";
import {
  argumentNames,
  barBoxOfSettings,
  COLOR_KIND,
  type Clock,
  complexSurfaceBox,
  complexSurfaceOptionsOf,
  curveBox,
  curveOptionsOf,
  debug,
  drawsOnGpu,
  evalGridGPU,
  functionOptionsOf,
  getGpu,
  type Gpu,
  Graphics3dRenderer,
  histogramBoxOfSettings,
  lineBoxOfSettings,
  listBoxOfSettings,
  MAX_SURFACE_SAMPLES,
  onGpuLost,
  Orbit,
  pointBoxOfSettings,
  ORBIT_HINT,
  pageClock,
  primitivesBoxOfSettings,
  graphics3dChromeOf,
  graphics3dFrame,
  graphics3dHome,
  graphics3dSvg,
  gridAxis,
  type Scene,
  sceneOfBox,
  surfacePlanOf,
  thinGrid,
  thinIndices,
  thinSurface,
  type Triple,
} from "@notatio/frontend/core";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { complexRegionOfSettings, sampleComplexSettings } from "./complex-surface.ts";
import { pointsOfJson } from "./curve-points.ts";
import { paletteBytes, watchPageColors } from "./page-colors.ts";
import { compilePlotText, numericValueOf, plotFunctions } from "./plot-kernel.ts";
import { ensureStyles } from "./styles.ts";

const log = debug("graphics-3d-box");

/** Degrees the view turns per tick of the spin. */
const SPIN_STEP = 1.5;
const SPIN_INTERVAL_MS = 50;

type Settings = Readonly<Record<string, string>>;

/** The most device pixels a figure's canvas is across: past it the browser's own scaling is as good as more samples. */
const MAX_BACKING_WIDTH = 2048;

/** How far from the viewport (CSS pixels) a figure still holds its geometry on the GPU. */
const RESIDENT_MARGIN = 600;

/** How long the painter's drawing stands after the context is lost, before the GPU is asked for a new one. */
const RESTORE_DELAY_MS = 400;

/** The mark a build of the figure's box leaves on the page's timeline: a test counts them, to tell a turn from a resample. */
export const BUILD_MARK = "notatio:graphics-3d-build";

const on = (v: string | undefined): boolean => v !== undefined && v !== "" && v !== "false";

/**
 * `<graphics-3d-box value="Plot3D(Sin(x) * Cos(y), (x, -3, 3), (y, -3, 3))">` -- a figure in space, the
 * `Graphics3DBox` its expression lowers to. The element holds the expression (options and all, as a
 * 2-D plot does), the page's kernel samples it, and the samples lower to boxes. A box with faces is drawn by the WebGL backend (a depth
 * buffer and lighting, on the page's shared context, copied to a canvas between two SVG layers of chrome) where the page has one;
 * every other box, Node and print are drawn by `graphics3dSvg`. `data-backend` says which, `data-frames` counts the canvas's frames.
 * Drag rotates (`ViewPoint` is where it starts), ⌘/Ctrl + wheel or a pinch zooms (`Zoom`), double-click returns to
 * the first view, and the ⟳ button under the figure starts and stops its turning (`Spin -> True` starts it turning, and a drag stops it). Its wildcards (`_k`) are a surrounding Manipulate's controls, and moving one
 * samples the compiled code again. A head reads only the options its record declares, `Zoom`, `Spin` and `Caption`
 * being ours on each; another name is reported.
 *
 * - `Plot3D(f, (x, a, b), (y, c, d))`: a surface, `f` a list for several on one scale. Hover reads
 *   out a sample. `Gpu -> True` (or a grid size) evaluates the grid in a WebGL2 shader, falling back
 *   to the CPU; `Spin -> True` turns the view on its own; `PlotPoints` is the grid per side.
 *   `PlotLegends -> True` draws a height key; `PlotLabel` titles it.
 * - `ContourPlot3D(f == g, (x, a, b), (y, c, d), (z, e, g))` is the surface where the equation holds (a function, where
 *   it is 0), meshed on the CPU from a `PlotPoints` grid; `Contours` lists other levels.
 * - `RegionPlot3D(pred, (x, a, b), (y, c, d), (z, e, g))` is the surface of the region where the inequalities hold,
 *   closed by its faces on the box's walls, meshed on the CPU from a `PlotPoints` grid.
 * - `ComplexPlot3D(f, (z, a + b i, c + d i))` is |f| as a surface over the rectangle, each face colored by arg f on
 *   the `ColorFunction` gradient (default `phase`, the hue wheel). The grid is sampled in a WebGL2 shader through
 *   the portrait's complex lowering, falling back to the CPU (the base package's evaluator, or the engine's own
 *   numeric evaluation for a head it lacks); `Gpu -> False` forces the CPU, a number sets the GPU grid. `Samples`
 *   sets the CPU's, and `MaxHeight` cuts |f| where a pole would flatten the rest; its view is `Azimuth` and
 *   `Elevation`, in degrees.
 *   `RegionFunction -> pred` keeps it to where a predicate of the point and the value holds, as the portrait's does.
 * - `ListPlot3D(grid)` is a mesh of a height grid, or of scattered `[x, y, z]` points the Delaunay triangles of
 *   their `(x, y)`; `Wireframe -> True` outlines only. `ListPointPlot3D(points)` is a scatter (`Size`, `DepthCue`).
 * - `BarChart3D(matrix)` is bars, one row of a flat list; `BarSpacing`, `PlotRange`, `ChartLabels`.
 * - `Graphics3D(Line(points), Closed -> True)` is a curve in space, `points` an expression the page
 *   evaluates (`KnotCurve(TorusKnot(2, 3))`). The nearer strand passes in front of the farther,
 *   color runs along the parameter, `Torus -> (2, 1)` draws the tube it lies on, `Clock -> True`
 *   sends a marker along it with the page's clock (`Phase -> 0.3` pins it), `Caption` sets a caption.
 *
 * Color is a gradient (`ColorFunction -> "Magma"`, default `viridis`; `sinebow` for a curve); several
 * surfaces are told apart by color instead.
 */
export class Graphics3DBoxElement extends LitElement {
  static properties = {
    /** The expression, in Epsil. */
    value: { type: String },
    /** A curve's points, already evaluated, in place of the expression's. */
    points: { attribute: false },
    /** A box to draw as it stands, in place of the expression. */
    box: { attribute: false },
    /** Values for the wildcards in `value`, set by a surrounding Manipulate. */
    bindings: { attribute: false },
    /** The view, which dragging changes; the expression's `Azimuth`, `Elevation` and `Zoom` start it. */
    azimuth: { type: Number },
    elevation: { type: Number },
    zoom: { type: Number },
    _svg: { state: true },
    _under: { state: true },
    _over: { state: true },
    _caption: { state: true },
    _hover: { state: true },
    _error: { state: true },
  };

  declare value: string;
  declare points: readonly Triple[] | undefined;
  declare box: Box | undefined;
  declare bindings: Readonly<Record<string, number>> | undefined;
  declare azimuth: number;
  declare elevation: number;
  declare zoom: number;
  declare _svg: string;
  declare _under: string;
  declare _over: string;
  declare _caption: string;
  declare _hover: [number, number] | undefined;
  declare _error: string;

  #orbit = new Orbit(this);
  #generation = 0;
  #figure: Box | undefined;
  #settings: Settings = {};
  #usedGpu = false;
  /** Rebuilds the figure from a grid thinned to `MAX_SURFACE_SAMPLES`, when the GPU sampled it finer: what the painter draws. */
  #coarse: (() => Box | undefined) | undefined;
  #coarseFigure: Box | undefined;
  #spinTimer: ReturnType<typeof setInterval> | undefined;
  #clock: Clock = pageClock();
  #unwatch: (() => void) | undefined;
  #phase = 0;
  #curve: readonly Triple[] = [];
  #homed = false;
  /** What draws the figure: the painter's SVG, or the WebGL backend's canvas between two SVG layers of chrome. */
  #mode: "painter" | "webgl" = "painter";
  #gpu: Gpu | undefined;
  #scene: Scene | undefined;
  #renderer: Graphics3dRenderer | undefined;
  #canvas: HTMLCanvasElement | undefined;
  #painted = "";
  #frames = 0;
  #near = true;
  #sight: IntersectionObserver | undefined;
  #resize: ResizeObserver | undefined;
  #unlost: (() => void) | undefined;
  #untheme: (() => void) | undefined;
  #restore: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.value = "";
    this.points = undefined;
    this.box = undefined;
    this.bindings = undefined;
    this.azimuth = 45;
    this.elevation = 15;
    this.zoom = 1;
    this._svg = "";
    this._under = "";
    this._over = "";
    this._caption = "";
    this._hover = undefined;
    this._error = "";
    ensureStyles();
  }

  protected override createRenderRoot(): HTMLElement {
    return this;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.#onVisibility);
    this.#unlost = onGpuLost((gl) => this.#onLost(gl));
    this.#untheme = watchPageColors(() => this.#recolor());
    if (typeof IntersectionObserver === "function") {
      this.#sight = new IntersectionObserver(
        (records) => {
          this.#near = records.at(-1)?.isIntersecting ?? true;
          this.#resident();
        },
        { rootMargin: `${RESIDENT_MARGIN}px` },
      );
      this.#sight.observe(this);
    }
    this.#near = this.#sight === undefined;
    // Re-attached (a worksheet reparents its panes): what was running runs again.
    if (this.#spinWanted) this.#spin(true);
    if (this.#figure !== undefined) this.#watchClock();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener("visibilitychange", this.#onVisibility);
    // An expression still being sampled must not come back and start a timer on a detached element.
    this.#generation++;
    this.#stopSpin();
    this.#unwatch?.();
    this.#unwatch = undefined;
    this.#unlost?.();
    this.#untheme?.();
    this.#sight?.disconnect();
    this.#resize?.disconnect();
    this.#sight = this.#resize = this.#unlost = this.#untheme = undefined;
    clearTimeout(this.#restore);
    this.#restore = undefined;
    // What the figure holds on the GPU goes with its element; a re-attached one uploads again.
    this.#free();
  }

  /** A hidden tab does not turn the figure: the interval would redraw what no one sees. */
  #onVisibility = (): void => {
    if (document.visibilityState === "hidden") this.#stopSpin();
    else if (this.#spinWanted) this.#spin(true);
  };

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("value") || changed.has("points") || changed.has("box") || changed.has("bindings")) {
      // A new expression has a new first view; a Manipulate moving a control keeps the one the reader turned to.
      if (changed.has("value") || changed.has("points") || changed.has("box")) this.#homed = false;
      void this.#recompute();
    } else if (changed.has("azimuth") || changed.has("elevation") || changed.has("zoom") || changed.has("_hover")) {
      this.#draw();
    }
  }

  /** The box the expression lowers to: sampled where it must be, lowered whole where it holds its data. */
  async #build(generation: number): Promise<Box | undefined> {
    this.#coarse = this.#coarseFigure = undefined;
    if (this.box !== undefined) return this.box;
    const text = this.value.trim();
    if (!text) return undefined;
    const { graphics3dOfText, figureIssuesOf } = await import("@notatio/frontend/symbols");
    const figure = graphics3dOfText(text);
    if (generation !== this.#generation) return undefined;
    if (figure === undefined) {
      const unread = figureIssuesOf(text, "space");
      this.setAttribute("data-option-issues", unread.join("; "));
      throw new Error(unread[0]);
    }
    this.removeAttribute("data-option-issues");
    this.#settings = figure.settings;
    const head = Array.isArray(figure.json) ? String(figure.json[0]) : "";
    // A host that has evaluated the curve already hands over its points, so they are not evaluated twice.
    if (this.points !== undefined && this.points.length >= 2) {
      this.#curve = this.points;
      return this.#curveBox();
    }
    switch (head) {
      case "ListPlot3D":
        return this.#list(figure.settings, generation);
      case "ListPointPlot3D":
        return pointBoxOfSettings(figure.settings);
      case "ListLinePlot3D":
        return lineBoxOfSettings(figure.settings);
      case "BarChart3D":
        return barBoxOfSettings(figure.settings);
      case "Histogram3D":
        return histogramBoxOfSettings(figure.settings);
      case "Graphics3D":
        return primitivesBoxOfSettings(figure.settings) ?? this.#evaluateCurve(figure.settings, generation);
      case "ComplexPlot3D":
        return this.#complex(figure.settings, generation);
      default:
        return this.#surface(head, figure.settings, generation);
    }
  }

  async #recompute(): Promise<void> {
    const generation = ++this.#generation;
    try {
      const figure = await this.#build(generation);
      if (generation !== this.#generation) return;
      this._error = "";
      this.#figure = figure;
      // The element's id rides along: a page holds other figures, and a reader of the marks counts one's own.
      performance.mark(BUILD_MARK, { detail: { id: this.id } });
      await this.#choose(figure, generation);
      if (generation !== this.#generation) return;
      if (figure !== undefined && !this.#homed) {
        // The expression's own view is where the view starts, and where a double-click returns to.
        const home = graphics3dHome(figure);
        this.azimuth = home.azimuth;
        this.elevation = home.elevation;
        this.zoom = home.zoom;
        this.#orbit.rehome();
        this.#homed = true;
        if (on(this.#settings["spin"])) this.#spin(true);
      }
      this._caption = this.#settings["caption"] ?? "";
      this.#draw();
    } catch (error) {
      if (generation !== this.#generation) return;
      log("could not draw", this.value, error);
      this.#figure = undefined;
      this._svg = "";
      this._error = error instanceof Error ? error.message : String(error);
    }
  }

  /**
   * A height field, parametric surface or space curve: the surface plan's expressions compiled and sampled on
   * the CPU or, with `Gpu -> n`, on the GPU; the plan draws them (`surfacePlanOf`).
   */
  async #surface(head: string, settings: Settings, generation: number): Promise<Box | undefined> {
    const plan = surfacePlanOf(head, settings);
    const raw = plan.sources[0]?.trim();
    if (!raw) return undefined;
    // The surface's components, then each function-valued option's.
    const [loaded, ...options] = await Promise.all(
      plan.sources.map((text, k) =>
        plotFunctions(text.trim(), { each: true, ...(k === 0 && plan.interval && { interval: true }) }),
      ),
    );
    if (loaded === undefined || generation !== this.#generation) return undefined;
    const bindings = this.bindings;
    // The interval runtime comes on demand: a page loads no engine up front.
    const intervalRuntime = plan.interval
      ? await import("@cortex-js/compute-engine/interval").then((m) => m.createIntervalRuntime())
      : undefined;
    let sampled: { us: number[]; vs: number[]; grids: number[][][] } | undefined;
    if (plan.gpu !== undefined) {
      const [u, v] = plan.variables(loaded);
      const [us, vs] = [
        gridAxis(plan.domains[0][0], plan.domains[0][1], plan.gpu),
        gridAxis(plan.domains[1][0], plan.domains[1][1], plan.gpu),
      ];
      const scope = loaded.scope();
      Object.assign(scope, bindings);
      const bound: Record<string, number> = {};
      for (const name of loaded.plot.unknowns)
        if (name.startsWith("_") && typeof scope[name] === "number") bound[name] = scope[name];
      const glsl = await compilePlotText(raw, { target: "glsl", vars: [u, v], each: true, bindings: bound });
      if (generation !== this.#generation) return undefined;
      const results = await Promise.all(
        glsl.items.map((item) => (item.code ? evalGridGPU(item.code, us, vs) : Promise.resolve(undefined))),
      );
      if (results.length > 0 && results.every((g): g is number[][] => g !== undefined))
        sampled = { us, vs, grids: results };
    }
    this.#usedGpu = sampled !== undefined;
    const drawn = plan.draw([loaded, ...options], {
      ...(bindings && { bindings }),
      ...(sampled && { sampled }),
      ...(intervalRuntime && { intervalRuntime }),
    });
    if ("unbound" in drawn) throw new Error(`no value for ${drawn.unbound.join(", ")}`);
    if ("failed" in drawn) throw new Error(drawn.failed);
    if ("empty" in drawn) throw new Error(drawn.empty);
    if (sampled !== undefined && sampled.us.length > MAX_SURFACE_SAMPLES) {
      const { us, vs, grids } = sampled;
      const [cols, rows] = [thinIndices(us.length), thinIndices(vs.length)];
      const thin = {
        us: cols.map((i) => us[i]!),
        vs: rows.map((j) => vs[j]!),
        grids: grids.map((grid) => thinGrid(grid, rows, cols)),
      };
      this.#coarse = () => {
        const coarse = plan.draw([loaded, ...options], {
          ...(bindings && { bindings }),
          sampled: thin,
          ...(intervalRuntime && { intervalRuntime }),
        });
        return "box" in coarse ? coarse.box : undefined;
      };
    }
    return drawn.box;
  }

  /** A grid of heights: its `ColorFunction` and `MeshFunctions` are compiled and read at its nodes, when it has them. */
  async #list(settings: Settings, generation: number): Promise<Box | undefined> {
    const plan = functionOptionsOf(settings);
    const loaded = await Promise.all(plan.sources.map((text) => plotFunctions(text.trim(), { each: true })));
    if (generation !== this.#generation) return undefined;
    const read = plan.read(loaded, argumentNames("ListPlot3D"), this.bindings);
    if ("unbound" in read) throw new Error(`no value for ${read.unbound.join(", ")}`);
    return listBoxOfSettings(settings, read);
  }

  /**
   * |f| over a rectangle of the plane, each face colored by arg f or by `ColorFunction`: sampled on the GPU where
   * it can be, else on the CPU. A `RegionFunction` trims it; one that is not read is said on the element, and
   * the surface drawn whole.
   */
  async #complex(settings: Settings, generation: number): Promise<Box | undefined> {
    const sampled = await sampleComplexSettings(settings, this.bindings);
    if (generation !== this.#generation || sampled === undefined) return undefined;
    this.#usedGpu = sampled.gpu;
    const options = complexSurfaceOptionsOf(settings);
    // The region is of the complex point and value, read apart from the functions of the eight real arguments.
    const plan = functionOptionsOf(settings, COLOR_KIND);
    const [region, ...loaded] = await Promise.all([
      complexRegionOfSettings(settings, this.bindings),
      ...plan.sources.map((text) => plotFunctions(text.trim(), { each: true })),
    ]);
    if (generation !== this.#generation) return undefined;
    if (region.issues.length > 0) this.setAttribute("data-option-issues", region.issues.join("; "));
    const read = plan.read(loaded, argumentNames("ComplexPlot3D"), this.bindings);
    if ("unbound" in read) throw new Error(`no value for ${read.unbound.join(", ")}`);
    const { surface } = sampled;
    if (surface.xs.length > MAX_SURFACE_SAMPLES || surface.ys.length > MAX_SURFACE_SAMPLES)
      this.#coarse = () => complexSurfaceBox(thinSurface(surface), options, read.colorFunction, region.margin);
    return complexSurfaceBox(surface, options, read.colorFunction, region.margin);
  }

  /** A curve: its expression evaluated to a list of points. */
  async #evaluateCurve(settings: Settings, generation: number): Promise<Box | undefined> {
    const source = settings["value"]?.trim();
    if (!source) return undefined;
    const points = pointsOfJson(await numericValueOf(source));
    if (generation !== this.#generation) return undefined;
    if (points.length < 2) throw new Error(`not a list of points: ${source}`);
    this.#curve = points;
    // Only a figure that asked for a marker watches the clock: an animated dot on every knot on a
    // site is not what a page that wanted none asked for.
    this.#watchClock();
    return this.#curveBox();
  }

  /** Follow the page's clock, for a curve whose marker is not pinned by `Phase`. */
  #watchClock(): void {
    this.#unwatch?.();
    this.#unwatch = undefined;
    if (!this.isConnected || !on(this.#settings["clock"]) || Number.isFinite(Number(this.#settings["phase"]))) return;
    this.#unwatch = this.#clock.watch((tick) => {
      this.#phase = tick.phase;
      this.#figure = this.#curveBox();
      this.#draw();
    });
  }

  #curveBox(): Box {
    const pinned = Number(this.#settings["phase"]);
    return curveBox(this.#curve, {
      ...curveOptionsOf(this.#settings),
      marker:
        Number.isFinite(pinned) && this.#settings["phase"] !== undefined
          ? pinned
          : on(this.#settings["clock"])
            ? this.#phase
            : undefined,
    });
  }

  #draw(): void {
    if (this.#figure === undefined) return;
    const view = { azimuth: Number(this.azimuth), elevation: Number(this.elevation), zoom: Number(this.zoom) };
    this.setAttribute("data-backend", this.#mode);
    if (this.#mode === "painter") {
      // A grid the GPU sampled finer than the painter takes is thinned first.
      const figure =
        this.#coarse === undefined ? this.#figure : (this.#coarseFigure ??= this.#coarse() ?? this.#figure);
      this._svg = graphics3dSvg(figure, { ...view, ...(this._hover && { hover: this._hover }) });
      this.requestUpdate();
      return;
    }
    // The chrome is projected by the frame the canvas is drawn from.
    const frame = graphics3dFrame(this.#figure, view);
    if (frame === undefined) return;
    const chrome = graphics3dChromeOf(frame, this._hover);
    this._under = chrome.under;
    this._over = chrome.over;
    this.requestUpdate();
  }

  /**
   * Which backend draws `figure`: the WebGL one where the page has a context and the box is one it draws
   * (`drawsOnGpu`), else the painter. The scene is built here, once; the geometry goes to the GPU while the
   * figure is near the viewport (`#resident`).
   */
  async #choose(figure: Box | undefined, generation: number): Promise<void> {
    this.#free();
    this.#scene = undefined;
    this.removeAttribute("data-triangles");
    this.#mode = "painter";
    if (figure === undefined || !drawsOnGpu(figure)) return;
    const gpu = await getGpu();
    if (generation !== this.#generation || gpu === null) return;
    const scene = sceneOfBox(figure);
    if (scene === undefined) return;
    this.#gpu = gpu;
    this.#scene = scene;
    this.setAttribute("data-triangles", String(scene.indices.length / 3));
    this.#mode = "webgl";
    this.#resident();
  }

  /** Hold the geometry on the GPU while the figure is near the viewport, and free it when it is not. */
  #resident(): void {
    if (this.#mode !== "webgl") return;
    if (!this.#near || !this.isConnected) {
      this.#free();
      return;
    }
    if (this.#renderer === undefined && this.#gpu !== undefined && this.#scene !== undefined) {
      const renderer = new Graphics3dRenderer(this.#gpu);
      if (!renderer.upload(this.#scene)) {
        // A context that was lost while this element was away is one to ask for again; a program that does not compile is not.
        if (this.#gpu.gl.isContextLost()) this.#onLost(this.#gpu.gl);
        else this.#toPainter();
        return;
      }
      this.#renderer = renderer;
      this.#painted = "";
      renderer.setPalette(paletteBytes(this.#scene.palette, this));
    }
    this.requestUpdate();
  }

  /** Give the geometry back to the GPU. */
  #free(): void {
    this.#renderer?.dispose();
    this.#renderer = undefined;
    this.#painted = "";
  }

  /** The page's colors changed: the palette is read again, and the frame drawn again. */
  #recolor(): void {
    if (this.#renderer === undefined || this.#scene === undefined) return;
    this.#renderer.setPalette(paletteBytes(this.#scene.palette, this));
    this.#painted = "";
    this.requestUpdate();
  }

  /** The painter draws the figure from here on. */
  #toPainter(): void {
    this.#free();
    this.#mode = "painter";
    this.#draw();
  }

  /** The shared context was lost: the painter draws the figure until the page has a context again. */
  #onLost(gl: WebGL2RenderingContext): void {
    if (this.#mode !== "webgl" || this.#gpu?.gl !== gl) return;
    this.#renderer = undefined;
    this.#gpu = undefined;
    this.#toPainter();
    clearTimeout(this.#restore);
    this.#restore = setTimeout(() => void this.#restoreGpu(), RESTORE_DELAY_MS);
  }

  /** Ask the page for a context again, and draw on it when it comes. */
  async #restoreGpu(): Promise<void> {
    this.#restore = undefined;
    const figure = this.#figure;
    if (!this.isConnected || figure === undefined) return;
    const generation = this.#generation;
    await this.#choose(figure, generation);
    if (generation === this.#generation) this.#draw();
  }

  /**
   * Draw the canvas for the current view: sized to the stage in device pixels, drawn by the backend and
   * copied in the same call. Nothing is drawn again for the same view, size and colors.
   */
  #paint(): void {
    if (this.#mode !== "webgl" || this.#renderer === undefined || this.#figure === undefined || !this.#near) return;
    const stage = this.querySelector(".graphics-3d-box-stage");
    const canvas = this.#canvas;
    if (!(stage instanceof HTMLElement) || canvas === undefined || !canvas.isConnected) return;
    this.#resize ??= new ResizeObserver(() => this.#paint());
    this.#resize.observe(stage);
    const rect = stage.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const view = { azimuth: Number(this.azimuth), elevation: Number(this.elevation), zoom: Number(this.zoom) };
    const frame = graphics3dFrame(this.#figure, view);
    if (frame === undefined) return;
    const scale = Math.min(globalThis.devicePixelRatio || 1, MAX_BACKING_WIDTH / rect.width);
    const width = Math.max(1, Math.round(rect.width * scale));
    const height = Math.max(1, Math.round((width * frame.height) / frame.width));
    const key = `${view.azimuth}|${view.elevation}|${view.zoom}|${width}x${height}`;
    if (key === this.#painted) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    canvas.style.height = `${(frame.height / frame.fullHeight) * 100}%`;
    const target = canvas.getContext("2d");
    if (target !== null && this.#renderer.render(target, frame, scale)) {
      this.#painted = key;
      // The count of frames the canvas has had: what a reader of the page (a story, a contact sheet) waits on.
      this.setAttribute("data-frames", String(++this.#frames));
      return;
    }
    // The context went away under the draw: the painter takes over until a new one comes.
    if (this.#gpu !== undefined) this.#onLost(this.#gpu.gl);
  }

  protected override updated(): void {
    this.#paint();
  }

  /** Whether the figure is meant to be turning, which a hidden tab or a detached element only suspends. */
  #spinWanted = false;

  #spin(running: boolean): void {
    this.#spinWanted = running;
    if (running && !this.#spinTimer && this.isConnected && document.visibilityState !== "hidden") {
      this.#spinTimer = setInterval(() => {
        this.azimuth = (Number(this.azimuth) + SPIN_STEP) % 360;
      }, SPIN_INTERVAL_MS);
    } else if (!running) this.#stopSpin();
    this.requestUpdate();
  }

  #stopSpin(): void {
    if (this.#spinTimer) clearInterval(this.#spinTimer);
    this.#spinTimer = undefined;
  }

  // Map a pointer event to the viewBox coordinates of the figure's SVG.
  #toViewBox(e: PointerEvent): [number, number] | undefined {
    const svg = this.querySelector("svg");
    if (!svg) return undefined;
    const rect = svg.getBoundingClientRect();
    const [, , vw, vh] = (svg.getAttribute("viewBox") ?? "0 0 360 260").split(" ").map(Number);
    return [((e.clientX - rect.left) / (rect.width || 1)) * vw!, ((e.clientY - rect.top) / (rect.height || 1)) * vh!];
  }

  // A hand on the view takes it: the turning stops as if by its button. Setting `azimuth` from outside is not a drag.
  #onPointerDown = (e: PointerEvent): void => {
    this.#orbit.onPointerDown(e);
    if (this.#orbit.dragging && this.#spinWanted) this.#spin(false);
  };

  #onPointerMove = (e: PointerEvent): void => {
    this.#orbit.onPointerMove(e);
    // Not dragging: read out the nearest sample under the pointer.
    if (!this.#orbit.dragging) this._hover = this.#toViewBox(e);
  };

  /** The spin's button and the GPU's badge. Every figure drawn here is a view that turns, so each has the button. */
  #toolbar(): unknown {
    if (this.#figure === undefined) return nothing;
    return html`<div class="notatio-toolbar">
      <button
        type="button"
        class="notatio-spin ${this.#spinWanted ? "is-on" : ""}"
        aria-pressed=${this.#spinWanted ? "true" : "false"}
        title="auto-rotate"
        aria-label="auto-rotate"
        @click=${() => this.#spin(!this.#spinWanted)}
      >
        ⟳
      </button>
      ${this.#usedGpu ? html`<span class="graphics-3d-box-badge" title="grid evaluated on the GPU">GPU</span>` : nothing}
    </div>`;
  }

  /** The figure as the WebGL backend draws it: the box's back edges, the canvas, then its labels. */
  #stage(): unknown {
    this.#canvas ??= document.createElement("canvas");
    this.#canvas.className = "graphics-3d-box-canvas";
    this.#canvas.setAttribute("aria-hidden", "true");
    return html`<span class="graphics-3d-box-stage"
      >${unsafeHTML(this._under)}${this.#canvas}${unsafeHTML(this._over)}</span
    >`;
  }

  protected override render(): unknown {
    const view = html`<span
      class="graphics-3d-box-view"
      @pointerdown=${this.#onPointerDown}
      @pointermove=${this.#onPointerMove}
      @pointerup=${this.#orbit.onPointerUp}
      @pointercancel=${this.#orbit.onPointerUp}
      @pointerleave=${() => (this._hover = undefined)}
      @dblclick=${this.#orbit.onDblClick}
      @wheel=${this.#orbit.onWheel}
      tabindex="0"
      title=${ORBIT_HINT}
      >${
        this._error
          ? html`<span class="notatio-error">${this._error}</span>`
          : this.#mode === "webgl"
            ? this.#stage()
            : unsafeHTML(this._svg)
      }</span
    >`;
    // A caption stands in for the toolbar, but not for the one control that stops a figure set turning.
    if (this._caption)
      return html`<figure class="graphics-3d-box-figure">
        ${view}${on(this.#settings["spin"]) ? this.#toolbar() : nothing}
        <figcaption>${this._caption}</figcaption>
      </figure>`;
    return html`${view}${this.#toolbar()}`;
  }
}

if (!customElements.get("graphics-3d-box")) {
  customElements.define("graphics-3d-box", Graphics3DBoxElement);
}
