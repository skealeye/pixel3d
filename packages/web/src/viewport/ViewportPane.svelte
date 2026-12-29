<script lang="ts">
  import { untrack } from 'svelte';
  import { DEFAULTS, cornerTouches, standOn, type Grid, type Settings } from '@pixel3d/core';
  import { app, pushUndo, setMeasure, setting, toast, ui } from '../state.svelte';
  import { pieceCount, piecesNote, removeStrays } from '../actions.svelte';
  import { previewShown } from '../perf';
  import { fmt, gridLabel, gridStep, toUnit } from '../units';
  import { Viewport } from './Viewport';
  import { ModelBuilder } from './modelBuilder';
  import { canPreview, loadShapes, previewOf } from './previewMesh';
  import { artFrame, handlesOf, modelToAnchor, type HandleKind } from './handles';
  import { keepHoles } from '../stand.svelte';
  import { Pace, TAP_PX, span, spanText, type Vec3 } from './measure';
  import { register } from '../hook';

  let main: HTMLElement;
  let canvas: HTMLCanvasElement;
  let resizer: HTMLDivElement;
  let vp: Viewport | undefined = $state();
  /** Size of what is shown, mm: the preview's until the core model arrives, then the model's. */
  let size = $state<{ x: number; y: number; z: number } | null>(null);
  let resizing = $state(false);
  /** Why the last core build failed; the preview stays up meanwhile. Cleared by the next model. */
  let buildError = $state<string | null>(null);
  /**
   * The last model's warnings (too thin to hollow out, Hollow built as Shell...). The thin-base magnet warning is
   * left out, and so are the stand's: the Magnets and Stand panels show them.
   */
  let warnings = $state<string[]>([]);

  const count = $derived(pieceCount());
  /** The size readout: the size in the display unit, then a note (one piece, a warning...). */
  const dims = $derived.by(() => {
    if (!size) return null;
    const u = unit;
    const note = buildError ? 'preview only, the model could not be built' : count > 1 ? piecesNote()!
      : app.settings.make === 'clicker' ? (ui.clkView === 'assembled' ? 'assembled, switch at rest' : 'cap and body') : 'one piece';
    return { size: `${fmt(toUnit(size.x, u), u)} × ${fmt(toUnit(size.y, u), u)} × ${fmt(toUnit(size.z, u), u)} ${u}`, note, warn: !!buildError || count > 1 };
  });
  /** A clicker's size as printed (cap beside body), whatever the view: what Export writes. */
  let printed = $state<{ x: number; y: number; z: number } | null>(null);
  // the Export summary repeats the readout; for a clicker it gives the printed parts' size, not the assembled view's
  $effect(() => {
    const u = unit, p = printed;
    if (dims && app.settings.make === 'clicker' && p && !buildError) ui.dims = `${fmt(toUnit(p.x, u), u)} × ${fmt(toUnit(p.y, u), u)} × ${fmt(toUnit(p.z, u), u)} ${u} cap and body, as printed`;
    else ui.dims = dims ? `${dims.size} ${dims.note}` : '';
  });
  const unit = $derived(app.settings.size.unit);

  /**
   * The Measure tool's points: none, the first, or both ends. In the model frame, so they stay on the model when it
   * is re-centred on the plate or turned to a new print orientation.
   */
  let ends = $state.raw<Vec3[]>([]);
  /** Where a click would land right now (the dot under the cursor), in the model frame. */
  let hover = $state.raw<Vec3 | null>(null);
  /** Bumped after every frame drawn while measuring: the dots, the line and the readout follow the camera. */
  let frames = $state(0);
  /** For the e2e checks: how many core models have been shown, and how many times the hover dot has been worked out. */
  let models = 0, picks = 0;
  const measured = $derived(ends.length === 2 ? span(ends[0]!, ends[1]!) : null);
  const readout = $derived(measured ? spanText(measured, unit) : null);
  /** What is laid over the canvas while measuring, in its pixels: the dots, the hover dot, the line and the readout's place. */
  const overlay = $derived.by(() => {
    void frames;
    const v = vp;
    if (!v || !ui.measure) return null;
    const at = ends.map((p) => v.screenOf(p)), h = hover ? v.screenOf(hover) : null;
    const line = at.length === 2 && at.every((p) => p.front) ? ([at[0]!, at[1]!] as const) : null;
    return { dots: at.filter((p) => p.front), hover: h?.front ? h : null, line, label: line && labelSpot(line[0], line[1]) };
  });
  /**
   * Where the readout goes (its top middle): under the lower end of the line, so it never sits on an end, or over the
   * upper end when there is no room below. Kept inside the view sideways.
   */
  function labelSpot(a: { x: number; y: number }, b: { x: number; y: number }) {
    const GAP = 14, TALL = 52, w = main.clientWidth, h = main.clientHeight;
    const below = Math.max(a.y, b.y) + GAP;
    return {
      x: Math.min(Math.max((a.x + b.x) / 2, 125), Math.max(125, w - 125)),
      y: below + TALL <= h - 8 ? below : Math.max(8, Math.min(a.y, b.y) - GAP - TALL),
    };
  }
  /** The model the points were on is gone or has changed: they would hang in the air. */
  function clearMeasure() {
    if (ends.length) ends = [];
    hover = null;
  }
  /** Bumped when the picture's content changes: with the build settings it names what a preview or a model was made from. */
  let gridVersion = 0;
  /** What the newest build was asked for, and what the view shows now ('' for nothing). */
  let asked = '', showing = '';
  /**
   * The view shows something else: a measurement belongs to what it was taken on, so it goes. A setting the fast
   * preview cannot show (a clicker, the inside, a keychain) leaves the old model up, and clickable, until the new one
   * is built: the measurement goes when that arrives, not when the setting changed. A model that replaces the preview
   * of the same thing is no change.
   */
  function nowShowing(what: string) {
    if (what === showing) return;
    showing = what;
    untrack(clearMeasure);
  }
  /**
   * Stray pixels (every piece but the largest) and corner-only contacts, for the note. Not on a clicker: its backing
   * bridges islands, and its own warning says whether the cap or the body is split.
   */
  const strays = $derived.by(() => {
    const g = app.grid;
    const parts = app.parts;
    if (!g || app.settings.make === 'clicker' || count < 2 || parts.length < 2) return null;
    return { n: parts.length, pixels: parts.slice(1).reduce((a, p) => a + p.length, 0), corners: cornerTouches(g) > 0 };
  });

  let builder: ModelBuilder | undefined;
  /** mm per pixel row, so the cut runs through the middle of a row. */
  let rowMm = 1;
  let lastSource: unknown;
  /** The grid of the newest build request: only the newest result is delivered, so it is the grid of any model that arrives. */
  let scheduled: Grid | null = null;
  /** The switch count of the newest build request, for the stand-in switches of a clicker. */
  let scheduledSwitches = 1;
  /** Frame the view when the next model arrives (a new image shown as a clicker, which has no fast preview). */
  let fitOnModel = false;
  /** What the view was last framed for: a flat model, or a clicker and its body shape. */
  let lastFraming: string | null = null;
  /** manifold's 2D tools are loaded on the page (previewMesh.ts `loadShapes`). */
  let shapesReady = $state(false);
  /** What the last preview and the last build were made from, so a change neither uses skips it. */
  let last: { grid: Grid | null; preview: string; build: string } = { grid: null, preview: '', build: '' };

  /** Equal content: a recompute makes a new grid object even when nothing in it changed. */
  function sameGrid(a: Grid | null, b: Grid) {
    if (!a) return false;
    if (a === b) return true;
    if (a.w !== b.w || a.h !== b.h || a.palette.length !== b.palette.length) return false;
    if (a.palette.some((p, i) => p.hex !== b.palette[i]!.hex || p.height !== b.palette[i]!.height)) return false;
    for (let k = 0; k < a.cells.length; k++) if (a.cells[k] !== b.cells[k]) return false;
    return true;
  }
  /** The settings the preview uses (previewMesh.ts). */
  const previewKey = (s: Settings) => JSON.stringify([s.size.width, s.size.height, s.size.keepAspect, s.pixelMm, s.base, s.sides, s.heights.h, s.smooth, s.outline]);
  /**
   * Core builds the model unrotated; the viewport turns it, and units are display-only. The export settings don't
   * change the model (One color is a material, set below), so changing them doesn't rebuild it. Export builds afresh.
   */
  const forBuild = (s: Settings): Settings => ({ ...s, rotation: [0, 0, 0], size: { ...s.size, unit: 'mm' }, export: DEFAULTS.export });

  $effect(() => {
    const v = new Viewport(canvas, main);
    v.fitNarrow = untrack(() => ui.phone);
    // the base and outline shapes of Smooth edges and Outline need manifold on the page too; until it loads, those
    // settings show the model only. Once it is in, show the preview for what is up now.
    loadShapes().then(() => { shapesReady = true; }, () => {});
    builder = new ModelBuilder(
      (model) => {
        v.setModel(model, { row: rowMm, switches: scheduledSwitches }); size = v.size; buildError = null;
        models++;
        nowShowing(asked);
        printed = model.clicker ? model.size : null;
        if (fitOnModel) { fitOnModel = false; v.fitView(); }
        warnings = model.warnings.filter((w) => !/ magnet needs about |[Ss]tand(?:'s)? (?:pegs|hole)/.test(w));
        if (scheduled) app.built = { grid: scheduled, pieces: model.pieces, make: model.clicker ? 'clicker' : 'model', counts: model.pieceCounts ?? null };
      },
      (message) => { buildError = message; toast(`Couldn't build the model: ${message}`); },
    );
    v.onRender = () => { if (ui.measure) frames++; };
    vp = v;
    const b = builder;
    const unregister = register({
      viewport: () => ({
        shown: v.shown, cut: ui.cut, grid: { ...ui.grid }, renders: v.renders, size: v.size, buildError, ...v.stats(), highlight: v.highlight(), xray: v.xrayInfo(),
        bounds: v.bounds(), ndc: v.boundsNdc(), handles: v.handleScreen(), gridStep: v.gridStep, clicker: v.clicker(), stand: v.standBox(), camera: v.cameraAt(), parts: v.partNames(),
        // the Measure tool: its points and hover dot in world space, and the distance, mm
        measure: { on: ui.measure, points: ends.map((p) => v.toWorld(p)), hover: hover && v.toWorld(hover), mm: measured?.mm ?? null, picks },
        models,
      }),
      /** Where a world-space point is on the page. */
      screenAt: (p: Vec3) => { const r = canvas.getBoundingClientRect(), s = v.screenOf(p, 'world'); return { x: r.left + s.x, y: r.top + s.y }; },
      failNextBuild: () => b.failNextBuild(),
    });
    return () => { unregister(); builder?.dispose(); v.dispose(); vp = builder = undefined; };
  });

  // the fast preview at once, then the core model (debounced, in a worker) replaces it. A change the preview
  // doesn't show (keychain, magnets, Inside) keeps the current model up until the new one arrives.
  $effect(() => {
    const grid = app.grid, settings = $state.snapshot(app.settings) as Settings, v = vp;
    void shapesReady;
    if (!v || !builder) return;
    if (!grid) { builder.cancel(); v.clear(); size = null; warnings = []; last = { grid: null, preview: '', build: '' }; nowShowing(''); return; }
    const same = sameGrid(last.grid, grid), fresh = app.source !== lastSource;
    const build = forBuild(settings), pk = previewKey(settings), bk = JSON.stringify(build);
    // what a preview or a model of this is made from. (Units and the print orientation are not part of the build.)
    if (!same) gridVersion++;
    const what = `${gridVersion}:${bk}`;
    last.grid = grid;
    const clicker = settings.make === 'clicker';
    // a clicker and a flat model are framed very differently, and a new body shape changes the clicker's size
    // (the mockup refits on Make and Body shape): frame the next model
    const framing = clicker ? `clicker:${settings.clicker.shape}` : 'model';
    if (framing !== lastFraming) { if (lastFraming !== null) fitOnModel = true; lastFraming = framing; }
    if (!same || fresh || pk !== last.preview || v.shown !== 'model') {
      last.preview = pk;
      if (clicker || !canPreview(settings)) {
        // the fast preview can't show a clicker (cap, body, switch seats), nor the base and outline shapes before
        // manifold has loaded on the page: what is shown stays until the model arrives
        const f = artFrame(grid, settings);
        if (!f) { v.clear(); size = null; builder.cancel(); last.build = ''; nowShowing(''); return; }
        rowMm = f.px.y;
      } else {
        const p = previewOf(grid, settings);
        rowMm = p?.px.y ?? 1;
        v.setPreview(p, standOn(settings));
        nowShowing(p ? what : '');
        previewShown();
        size = v.size;
        if (!p) { builder.cancel(); last.build = ''; return; }
      }
    }
    if (fresh) {
      lastSource = app.source;
      // a clicker is framed when its model arrives
      if (clicker || !canPreview(settings)) fitOnModel = true;
      else v.fitView();
    }
    if (!same || bk !== last.build || v.shown !== 'model') {
      scheduled = grid;
      scheduledSwitches = settings.clicker.switches;
      asked = what;
      last.build = bk;
      builder.schedule(grid, build);
    } else {
      // the same grid content: the model shown (or on its way) is still this grid's
      if (app.built && app.built.grid !== grid && sameGrid(app.built.grid, grid)) app.built = { ...app.built, grid };
      scheduled = grid;
    }
  });

  $effect(() => { vp?.setCut(ui.cut); });
  $effect(() => { const ex = app.settings.export; vp?.setMono(ex.mono ? ex.monoColor : null); });
  // R26: in Select mode the selected color shows on the model, the rest dimmed (not on the phone, whose Pick is a
  // painting tool: its picked color is the brush, not a highlight)
  $effect(() => {
    const sel = ui.sel, on = !ui.phone && ui.tool === 'select' && !!sel && !!app.grid?.palette.some((p) => p.hex === sel);
    vp?.setHighlight(on ? sel : null);
  });
  $effect(() => { vp?.setXray(ui.xray.on ? ui.xray.opacity : null); });
  $effect(() => { vp?.setGrid({ on: ui.grid.on, color: ui.grid.color, opacity: ui.grid.opacity, step: gridStep(unit) }); });
  $effect(() => {
    const r = app.settings.rotation, clicker = app.settings.make === 'clicker';
    if (!vp) return;
    // core ignores the rotation for a clicker: both parts print flat side down
    vp.setRotation(clicker ? [0, 0, 0] : [r[0], r[1], r[2]]);
    size = vp.size;
  });
  $effect(() => {
    const g = app.grid, s = $state.snapshot(app.settings) as Settings;
    vp?.setHandles(g && s.make !== 'clicker' ? handlesOf(g, s) : []);
  });
  $effect(() => {
    const view = ui.clkView;
    if (!vp) return;
    vp.setClickerView(view);
    size = vp.size;
    // the cap has moved
    untrack(clearMeasure);
  });
  $effect(() => { vp?.setCursor(ui.placing || ui.measure ? 'crosshair' : ''); });
  $effect(() => { if (!ui.measure) untrack(clearMeasure); });

  /** Model-frame point → anchor; a point on the back half is mirrored onto the front first. Shift snaps it to the half-pixel grid. */
  function anchorAt(x: number, y: number, object: string, snap: boolean) {
    const g = app.grid, v = vp;
    if (!g || !v) return null;
    if (object === 'back') x = v.frontMaxX() + v.backMinX() - x;
    return modelToAnchor(x, y, g, app.settings, snap);
  }

  /** The handle being dragged: one undo step, taken when it first moves. */
  let drag: { kind: HandleKind; i: number; moved: boolean } | null = null;
  /** Measure: where the press began. Released close by it is a click; further off it was a drag, which turns the view. */
  let tap: { x: number; y: number } | null = null;
  /** Measure: the newest pointer position waiting for its hover dot. The pick walks the whole model, so once a frame is plenty. */
  let aim: { x: number; y: number } | null = null;
  /** On the largest pictures one pick takes longer than a frame: it rests in between, so the page stays live. */
  const pace = new Pace();

  function hoverAt(e: PointerEvent) {
    // a held button is a drag: no dot while the view turns
    if (e.buttons) { hoverOff(); return; }
    const idle = !aim;
    aim = { x: e.clientX, y: e.clientY };
    if (idle) pickSoon();
  }
  /** Work the dot out on the next frame, or once the rest the last pick earned is over. */
  function pickSoon() {
    const wait = pace.wait(performance.now());
    if (wait > 0) { setTimeout(pickSoon, wait); return; }
    requestAnimationFrame(() => {
      const a = aim;
      aim = null;
      if (!a || !vp || !ui.measure) return;
      const t = performance.now();
      hover = vp.surfacePoint(a.x, a.y);
      pace.ran(t, performance.now());
      picks++;
    });
  }
  function hoverOff() { aim = null; hover = null; }

  /** Capture phase, so it runs before the orbit controls see the press. */
  function pointerDown(e: PointerEvent) {
    const v = vp;
    if (!v || !app.grid || e.button !== 0) return;
    if (ui.placing) {
      v.setOrbit(false);
      const hit = v.pick(e.clientX, e.clientY);
      const a = hit && hit.object !== 'stand' && anchorAt(hit.x, hit.y, hit.object, e.shiftKey);
      if (a) {
        const what = ui.placing;
        ui.placing = false;
        if (what === 'magnet') setting(() => app.settings.magnets.at.push(a));
        else if (typeof a === 'object') setting(() => { keepHoles(); app.settings.stand.at.push(a.fx); });
      }
      return;
    }
    // measuring: the press may turn the view (orbit stays on), and the handles keep still
    if (ui.measure) { tap = { x: e.clientX, y: e.clientY }; hoverOff(); return; }
    const h = v.handleAt(e.clientX, e.clientY);
    if (!h) return;
    drag = { ...h, moved: false };
    v.setHold(true);
    v.setCursor('grabbing');
    canvas.setPointerCapture(e.pointerId);
  }

  function pointerMove(e: PointerEvent) {
    const v = vp;
    if (!v) return;
    if (!drag) {
      if (ui.measure) hoverAt(e);
      else if (!ui.placing) v.setCursor(app.grid && v.handleAt(e.clientX, e.clientY) ? 'grab' : '');
      return;
    }
    const p = v.onTop(e.clientX, e.clientY);
    const a = p && anchorAt(p.x, p.y, 'main', e.shiftKey);
    if (!a) return;
    const s = app.settings;
    if (!drag.moved) { drag.moved = true; pushUndo(); }
    if (drag.kind === 'hole') s.keychain.hole.at = a;
    else if (drag.kind === 'stand') {
      keepHoles();
      if (typeof a === 'object' && drag.i < s.stand.at.length) s.stand.at[drag.i] = a.fx;
    } else if (drag.i < s.magnets.at.length) s.magnets.at[drag.i] = a;
  }

  function pointerUp(e: PointerEvent) {
    const v = vp;
    if (!v) return;
    if (drag) { drag = null; v.setHold(false); v.setCursor(''); }
    else v.setOrbit(true);
    const t = tap;
    tap = null;
    // Measure: a press let go where it began is a click. Esc or M meanwhile ended the tool, and a cancelled press is no click
    if (!t || !ui.measure || e.type !== 'pointerup' || Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_PX) return;
    const p = v.surfacePoint(e.clientX, e.clientY);
    // a click beside the model changes nothing; a third click starts the next measurement
    if (p) ends = ends.length === 2 ? [p] : [...ends, p];
  }

  function resizeDown(e: PointerEvent) { resizer.setPointerCapture(e.pointerId); resizing = true; }
  function resizeMove(e: PointerEvent) {
    if (!resizing) return;
    ui.left = Math.round(Math.min(Math.max(e.clientX, 260), innerWidth * 0.6));
    ui.wide = ui.left > 400;
  }
</script>

<main bind:this={main}>
  <canvas id="view" bind:this={canvas} onpointerdowncapture={pointerDown} onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={pointerUp}
    onpointerleave={hoverOff} onwheel={hoverOff}></canvas>
  <!-- not in the mockup: the Measure tool's dots, line and readout, laid over the canvas so they keep their size at any zoom -->
  {#if overlay}
    <svg class="measure" id="measure" aria-hidden="true">
      {#if overlay.line}
        {@const [a, b] = overlay.line}
        <line class="mhalo" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
        <line class="mline" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      {/if}
      {#if overlay.hover}<circle class="mhover" cx={overlay.hover.x} cy={overlay.hover.y} r="4" />{/if}
      {#each overlay.dots as d, i (i)}<circle class="mdot" cx={d.x} cy={d.y} r="4.5" />{/each}
    </svg>
    {#if overlay.label && readout}
      <div class="mlabel" id="measureLabel" role="status" style:left="{overlay.label.x}px" style:top="{overlay.label.y}px"><b>{readout.main}</b><span>{readout.split}</span></div>
    {/if}
  {/if}
  <div id="resizer" title="Drag to resize" role="separator" aria-orientation="vertical" class:drag={resizing} bind:this={resizer}
    onpointerdown={resizeDown} onpointermove={resizeMove} onpointerup={() => (resizing = false)} onpointercancel={() => (resizing = false)}></div>
  <div class="vtools">
    <button class="btn" id="resetView" onclick={() => vp?.fitView()}>Reset view</button>
    <div style="position:relative">
      <button class="btn" id="gridBtn" class:on={ui.popover === 'grid'} onclick={() => (ui.popover = ui.popover === 'grid' ? null : 'grid')}>Grid</button>
      <div class="pop" id="gridPop" class:open={ui.popover === 'grid'}>
        <label class="check"><input type="checkbox" id="gridOn" bind:checked={ui.grid.on}> Show grid</label>
        <div class="sl"><label for="gridColor">Color</label><input type="color" id="gridColor" bind:value={ui.grid.color} style="width:100%"><span></span></div>
        <div class="sl"><label for="gridOpacity">Opacity</label><input type="range" id="gridOpacity" min="0" max="100"
          value={Math.round(ui.grid.opacity * 100)} oninput={(e) => (ui.grid.opacity = +e.currentTarget.value / 100)}><span class="unit" id="gridOpacityV">{Math.round(ui.grid.opacity * 100)}%</span></div>
      </div>
    </div>
    <div style="position:relative">
      <button class="btn" id="xrayBtn" class:on={ui.xray.on} title="See through the model to what is inside" onclick={() => { ui.xray.on = !ui.xray.on; ui.popover = ui.xray.on ? 'xray' : null; }}>X-ray</button>
      <div class="pop" id="xrayPop" class:open={ui.popover === 'xray'}>
        <label class="check"><input type="checkbox" id="xrayOn" bind:checked={ui.xray.on}> See through</label>
        <div class="sl"><label for="xrayOpacity">Opacity</label><input type="range" id="xrayOpacity" min="5" max="90"
          value={Math.round(ui.xray.opacity * 100)} oninput={(e) => (ui.xray.opacity = +e.currentTarget.value / 100)}><span class="unit" id="xrayOpacityV">{Math.round(ui.xray.opacity * 100)}%</span></div>
      </div>
    </div>
    <button class="btn" id="cutBtn" class:on={ui.cut} title="Slice the model in half to see inside" onclick={() => (ui.cut = !ui.cut)}>Cut view</button>
    <button class="btn" id="measureBtn" class:on={ui.measure} disabled={!app.grid} title="Measure between two points on the model (M)" onclick={() => setMeasure(!ui.measure)}>Measure</button>
  </div>
  <div class="note" id="note" style:display={ui.cut || strays || warnings.length ? 'block' : 'none'}>
    {#each warnings as w, i (w)}{#if i}<br>{/if}<span class="warn">{w}</span>{/each}
    {#if warnings.length && ui.cut}<br>{/if}
    {#if ui.cut}<b>Cut view.</b> Gold is solid material. Empty space shows what is hollow.{/if}
    {#if strays}
      {#if ui.cut || warnings.length}<br>{/if}
      <span class="warn">{strays.n} separate pieces. {strays.pixels} stray pixel{strays.pixels > 1 ? 's' : ''} (outlined in red in the image) don't share an edge with the rest, so they would print as loose parts.{strays.corners ? " Pixels that touch only at a corner don't count as joined." : ''} Paint pixels to connect them, or remove them.</span><br><button class="btn small" id="removeStrays" onclick={removeStrays}>Remove strays</button>
    {/if}
  </div>
  <div class="mode" id="mode" style:display={ui.placing || ui.measure ? 'block' : 'none'}>{#if ui.measure}Click two points on the model to measure. A click near a corner snaps to it. Press Esc to stop.{:else if ui.placing === 'stand'}Click the model above where a peg should go. The hole snaps to the bottom edge. Press Esc to cancel.{:else}Click the model to place a magnet. Hold Shift to snap to the pixel grid. Press Esc to cancel.{/if}</div>
  {#if size && dims}
    <div class="dims" id="dims"><b>{dims.size}</b>&nbsp; <span class:warn={dims.warn}>{dims.note}</span></div>
  {/if}
  <!-- not in the mockup: the grid's scale, so mm and inches can be told apart -->
  {#if ui.grid.on}<div class="gridscale" id="gridScale">{gridLabel(unit)}</div>{/if}
</main>
