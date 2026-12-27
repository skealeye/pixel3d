# Erase color — design

## Why

Erase clears one pixel (or one brush square) at a time. Removing a whole color that way is slow. The user wants to pick a color from the picture and erase every pixel of it at once.

## What it does

- A new tool, **Erase color**, between Erase and Fill in the Pixel Editor (PC) and in the phone's Draw tab.
- A click or tap on a pixel empties every pixel of that color, anywhere in the picture. The brush size is ignored. A click on an empty pixel, or outside the picture, does nothing.
- One click is one undo step.
- The color leaves Image colors and frees its slot, as it does when its last pixel is erased by hand (core already prunes unused colors).
- A note says what happened, e.g. `Erased 214 pixels of #ffffff.`, because some of them may be off screen when zoomed in.
- Its own cursor icon. Shortcut on PC: **X**.
- Choosing a color (chip, favorite, wheel) while Erase color is on goes back to Paint, as it does from Erase.

## Goals, non-goals, anti-goal

- Goal: remove a color from the whole picture in one click, undoable in one step.
- Non-goals: erasing only the joined patch (Fill-style), a tolerance for near colors, the viewer's colors list (its Delete still repaints with the nearest color).
- Anti-goal: an erase the user cannot see or undo. Hence the note and the single undo step.

## Approaches

1. **A tool that writes paint edits (chosen).** The click collects every cell holding the clicked color and sends them through `paintCells` as empties, exactly as Fill sends its region. No change to core; undo, redo, crop, resize and the phone's autosave treat it like any other erasing.
2. **A new core edit `{ kind: 'erase', hex }`.** One compact edit instead of many, but it changes core and would erase different pixels if the palette changes later (a color merged or reduced). Not worth it for this.
3. **Shift+click on Erase, or a button on the color chips.** Shift+click is hidden and does not work on a phone; a chip button is not picking from the picture, which is what was asked.

The user approved approach 1 as described to them: built the same way as Fill, through the existing paint and undo path.

## My calls (change any)

- The name "Erase color", its place after Erase, the X shortcut, and the wording of the note.
- The phone gets it too; its tool row may wrap to fit the extra button.

## Left to the builder

The cursor icon, the phone row's layout, tests (a unit test for the cell collection, e2e for the tool on PC and phone), version bump to v0.2.66 and the README.
