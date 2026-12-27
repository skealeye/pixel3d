# Erase Color Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fifth drawing tool, Erase color: a click on a pixel empties every pixel of that color in the whole picture, as one undo step, on PC and phone.

**Architecture:** A pure helper in `brush.ts` lists the cells that hold the clicked color. A new action sends them to `addEdits` as empty `paint` edits (the path Fill and Erase already use), so undo, redo, crop, resize and the phone's autosave need no change. `SourceCanvas` runs the action when the press is released, so the first finger of a pinch erases nothing.

**Tech Stack:** Svelte 5 runes, vitest (`packages/web/test/*.test.ts`), Playwright e2e (`packages/web/test/e2e`).

**Spec:** `docs/superpowers/specs/2026-12-26-erase-color-design.md`

## Global Constraints

- No change under `packages/core`.
- The tool's value in `ui.tool` is `'eraseColor'`; its button label is `Erase color`, placed after Erase and before Fill.
- The note reads `Erased 214 pixels of #ffffff.` (`Erased 1 pixel of #ffffff.` for one).
- PC shortcut: `X`.
- Every existing test passes untouched.
- Version 0.2.66 (`package.json`, `package-lock.json`); commit subjects start `v0.2.66:`.

## Review Focus

- A two-finger pinch on the phone while Erase color is on must zoom and erase nothing.
- A click on an empty pixel or beside the picture: no undo step, no note.
- Erasing the only color of a drawing leaves an empty canvas with no errors.
- Undo then redo: the color comes back, then goes again.
- The phone's tool row still fits a 390 px wide screen with the extra button.

---

### Task 1: The cells of one color

**Files:**
- Modify: `packages/web/src/brush.ts`
- Test: `packages/web/test/brush.test.ts`

**Interfaces:**
- Produces: `colorCells(cells: ArrayLike<number>, w: number, h: number, x: number, y: number): { x: number; y: number }[]` — every cell holding the same color as (x, y), joined or not; `[]` when (x, y) is outside the grid or empty (-1).

- [x] **Step 1: Failing tests** in `describe('colorCells')`, on the 3 × 3 grid `[0, 1, -1, 1, 0, -1, -1, -1, 0]`: from (0, 0) it returns `0,0`, `1,1`, `2,2` (not joined); from (2, 0), an empty cell, `[]`; from (3, 0), outside, `[]`.
- [x] **Step 2:** `npx vitest run packages/web/test/brush.test.ts` fails on the missing export.
- [x] **Step 3:** Implement `colorCells`.
- [x] **Step 4:** The same command passes.
- [x] **Step 5:** Commit `v0.2.66: colorCells, the cells of one color`.

### Task 2: The Erase color tool, PC and phone

**Files:**
- Modify: `packages/web/src/state.svelte.ts` (`ui.tool` gains `'eraseColor'`), `packages/web/src/actions.svelte.ts`, `packages/web/src/panels/SourceCanvas.svelte`, `packages/web/src/panels/PixelEditor.svelte`, `packages/web/src/phone/DrawTab.svelte`, `packages/web/src/App.svelte` (the X key), `packages/web/src/app.css` (cursor `.t-eraseColor`, phone tool row), `README.md`, `package.json`, `package-lock.json`
- Test: `packages/web/test/e2e/editor.spec.ts`, `packages/web/test/e2e/phone.spec.ts`

**Interfaces:**
- Consumes: `colorCells` (Task 1), `addEdits`, `toast`.
- Produces: `eraseColor(x: number, y: number): number` in `actions.svelte.ts` — empties every pixel of the color at cell (x, y) as one undo step, shows the note, returns how many were erased (0 changes nothing).
- Buttons: `#editor [data-tool=eraseColor]`, `#phTool-eraseColor`.

- [ ] **Step 1: Failing e2e tests.**
  - `editor.spec.ts`, "Erase color empties every pixel of the clicked color in one undo step": load the potion, open the editor, press `x` (the button is on), click cell (7, 9) (`#7a4fd6`). Then `#7a4fd6` is not in the palette, `opaque` dropped by n > 1, `#edNote` reads `Erased n pixels of #7a4fd6.`, undo count is +1. A click on the empty cell (1, 8) adds no undo step. Ctrl+Z brings back all 130 cells and the color; Ctrl+Y removes them again. Choosing an Image color chip switches to Paint.
  - `phone.spec.ts`, "Erase color empties every pixel of the tapped color, joined or not": paint red at (2, 2) and (10, 10), blue at (5, 5); tap `#phTool-eraseColor`, tap (2, 2): `opaque` is 1, one filled slot, one undo step; tap (5, 5): `opaque` is 0 with no errors; undo twice gives 3.
  - `phone.spec.ts`, "a pinch with Erase color on erases nothing": paint two cells, choose the tool, pinch with two fingers starting on a painted cell: zoom is above 1 and `opaque` is unchanged.
  - `phone.spec.ts`, "the tool row fits the screen": no button of `#phToolRow` reaches past the viewport's right edge.
- [ ] **Step 2:** `npx playwright test -c packages/web editor phone -g "Erase color|tool row"` fails on the missing button.
- [ ] **Step 3:** Implement `eraseColor`, the tool value, both buttons, the X key and the cursor. In `SourceCanvas`, a press with the tool on is remembered and the action runs on release (not on a cancelled pointer, not once a second finger has landed).
- [ ] **Step 4:** Lay out the phone tool row for six buttons; check it by eye at 390 × 844.
- [ ] **Step 5:** README: add Erase color and its shortcut to the Pixel editor paragraph and the tool to the Phone sketchpad one. Bump the version to 0.2.66.
- [ ] **Step 6:** `npm test`, `npm run typecheck` and `npm run test:e2e` all pass.
- [ ] **Step 7:** Commit `v0.2.66: Erase color tool (PC and phone)`.
