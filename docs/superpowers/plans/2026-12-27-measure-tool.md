# Measure tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Measure tool in the PC 3D preview: click two points on the model, read the distance in mm and inches.

**Architecture:** Pure helpers (distance, text, nearest corner) in `packages/web/src/viewport/measure.ts`. `Viewport`
gains a surface pick that snaps to model corners and a model-point-to-screen projection. `ViewportPane.svelte` holds
the points (model frame), handles the clicks and draws an SVG overlay and a label that follow every drawn frame.
`ui.measure` is view-only state.

**Tech Stack:** Svelte 5 runes, TypeScript, three.js, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-measure-tool-design.md`

## Global Constraints

- PC layout only. No undo step, nothing saved: `ui` state only.
- Inches are display-only (`units.ts`): mm to 0.1, inches to 0.01.
- Version 0.2.68; commit subjects start `v0.2.68:`.
- Exact copy: button `Measure`; hint `Click two points on the model to measure. A click near a corner snaps to it. Press Esc to stop.`;
  readout `12.0 mm · 0.47 in` and `width 12.0 · height 0.0 · thickness 0.0 mm` (chosen unit first / in the chosen unit).
- Snap reach 12 px on screen; a press that moves more than 4 px is a drag.

## Review Focus

Each has a test in Task 2.

- A drag (orbit) with Measure on places no point.
- Cut view: a click where the removed half was places no point.
- The fast preview (instanced boxes, shown while a build fails): a corner click still snaps.
- A setting that rebuilds the model clears the measurement; a unit change keeps it and reformats.
- Esc during a press, and the window going phone-sized, leave no point and no overlay.

---

### Task 1: Measuring helpers

**Files:** Create `packages/web/src/viewport/measure.ts`; Test `packages/web/test/measure.test.ts`

**Interfaces — Produces:**
- `type Vec3 = [number, number, number]`, `SNAP_PX = 12`, `TAP_PX = 4`
- `span(a: Vec3, b: Vec3): { mm: number; x: number; y: number; z: number }` (straight distance and absolute parts)
- `spanText(s, unit: Unit): { main: string; split: string }`
- `snapReach` and `nearestVertex` (snapping by distance in space) were replaced after the review by:
  `cornersNear(pos, world, clip, w, h, at, reach, keep, out: Near[])` (corners drawn within `reach` px of a spot),
  `pickOrder(found, limit): Near[]` (nearest drawn first, nearer the camera on a tie, shared corners once),
  `SNAP_TRIES = 6`, and `Pace` (rest four times as long as a pick took)

- [x] **Step 1:** Write `measure.test.ts`: span of (0,0,0)–(3,4,12) is 13 with parts 3, 4, 12 and of swapped ends the same;
  spanText in mm `13.0 mm · 0.51 in` / `width 3.0 · height 4.0 · thickness 12.0 mm`, in inches `0.51 in · 13.0 mm` /
  `width 0.12 · height 0.16 · thickness 0.47 in`; snapReach(100, 90, 1000, 10) is 2; nearestVertex picks the nearest
  of several, applies the matrix (translation and scale), returns null at or beyond reach, and skips what `keep` rejects.
- [x] **Step 2:** Run `npx vitest run packages/web/test/measure.test.ts`. Expected: fails, module missing.
- [x] **Step 3:** Implement `measure.ts`.
- [x] **Step 4:** Run it again. Expected: all pass.
- [x] **Step 5:** Commit.

### Task 2: Measure in the preview

**Files:** Modify `packages/web/src/state.svelte.ts`, `viewport/Viewport.ts`, `viewport/ViewportPane.svelte`,
`App.svelte`, `panels/MagnetsPanel.svelte`, `app.css`; Test `packages/web/test/e2e/measure.spec.ts`

**Interfaces — Consumes:** Task 1. **Produces:**
- `ui.measure: boolean`
- `Viewport.surfacePoint(clientX, clientY, snapPx = SNAP_PX): Vec3 | null` (model frame; the shown half only in Cut view)
- `Viewport.screenOf(p: Vec3, frame: 'model' | 'world' = 'model'): { x: number; y: number; front: boolean }` (canvas px)
- `Viewport.toWorld(p: Vec3): Vec3`, `Viewport.onRender: (() => void) | null`
- Test hook: `viewport().measure = { on, points: Vec3[] (world), hover: Vec3 | null (world), mm: number | null }`,
  `screenAt(world: Vec3): { x, y }` (page px)
- DOM: `#measureBtn`, `#mode` (hint), `#measure` (svg: `.mdot`, `.mline`, `.mhover`), `#measureLabel`

- [x] **Step 1:** Write `measure.spec.ts` on a generated opaque 4 × 3 px image (bounds corners are model corners):
  1. button and hint: off by default, `#measureBtn` disabled with no image; on shows the hint and the `on` class; M toggles; Esc turns it off
  2. two clicks 0.5 mm inside two top corners measure the full width: points equal the corners, readout
     `40.0 mm · 1.57 in` / `width 40.0 · height 0.0 · thickness 0.0 mm`, two `.mdot` and one `.mline`
  3. a click on the middle of a pixel stays where it hit (not snapped); a third click starts a new measurement
  4. a top corner to the bottom corner under it reads the thickness
  5. the hover dot shows the corner the click would land on
  6. a drag orbits and places nothing; Esc during a press places nothing
  7. inches: the readout leads with inches and the split is in inches; the measurement stays
  8. a setting that rebuilds the model clears it; the dots follow the model when the view turns (same mm, new screen places)
  9. Cut view: a click where the removed half was places nothing
  10. the fast preview (build failed): a corner click snaps
  11. a print-orientation change keeps the measurement and its numbers
  12. placing a magnet turns Measure off; a phone-sized window turns it off and shows no overlay
  13. after the review: 9 px from a corner snaps from any side and from just off the model; no corner inside a hollow
      model; X-ray picks an inside corner; a measurement on the old model goes when the new one comes up; one on the
      fast preview stays when the model replaces it; the hint lets clicks through
- [x] **Step 2:** Run `npx playwright test -c packages/web measure`. Expected: every test fails (no `#measureBtn`).
- [x] **Step 3:** Implement: `ui.measure`; the three `Viewport` methods and `onRender`; the pane's points, click and hover
  handling, overlay, label, hint, hook; M and Esc in `App.svelte`; `MagnetsPanel` turns it off; styles.
- [x] **Step 4:** Run the measure tests, then `npm test`, `npm run typecheck`, `npm run test:e2e`. Expected: all pass.
- [x] **Step 5:** Commit.

### Task 3: README and version

**Files:** Modify `README.md`, `package.json`, `package-lock.json`

- [x] **Step 1:** README: one short paragraph on Measure where the preview's tools are described.
- [x] **Step 2:** Version 0.2.68 in `package.json` and both places at the top of `package-lock.json`.
- [x] **Step 3:** Run `npm test` and `npm run typecheck`. Expected: pass. Commit.
