# Stand for art with an uneven bottom

Approved in conversation 2026-12-29 (option: holes in the bottom edge).

**Why:** art whose lowest edge is uneven (one foot higher than the other) can't stand up. **Goal:** flat slots in the
model's bottom edge and a separate stand whose pegs line up with them. **Not included:** clickers, the
phone layout, an "assembled" view. (Two halves were left out at first and added in v0.2.75 at the user's request.)

## Approaches
- **Bottom edge (picked):** pegs come straight up and nothing shows from the front; limited by the model's thickness.
- **Back:** pegs out of an upright support. Suits thin models and round pegs, but takes more plastic and shows through gaps.

## Behaviour
- **Settings** `stand`: `on`, `at` (holes as fractions across the art; empty = placed automatically), `fit` (gap per
  side, 0.15 mm), `depth` (25 mm), `thickness` (3 mm), `color`.
- **Automatic holes:** two, either side of the art's center of mass, on low and roomy parts of the bottom edge.
- **A hole** snaps to the lowest pixel of its column and shifts sideways so it stays inside the art. The slot is up to
  5 mm wide and 6 mm deep, centered in the thickness with 0.8 mm of model in front and behind.
- **Two halves:** the slot is centered on the glue plane, so each half has half of it as an open groove in its glue face,
  with 0.8 mm of model left behind the groove. The stand fits the glued model.
- **The stand:** a rounded slab. The art's lowest point rests on it. Under a higher foot the peg stands on a post as
  thick as the art, kept clear of the art around it. It prints flat, 8 mm beside the model, whatever the model's orientation.
- **Panel** (after Magnets): on/off, Add a hole (click the model), Automatic, a list with remove, Peg gap, Depth,
  Thickness, Color. Holes are dragged sideways on the model.
- **Warnings:** pegs that could snap (model under 4 mm thick), a model too thin for any peg, a hole with no room.
- **Export:** the stand is its own object (`_stand.stl`, its own 3MF object and filament). The size readout stays the art's.
