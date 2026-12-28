# Measure tool (two-point measure in the 3D preview)

Requested 2026-12-27: "add a ruler (in and mm) to measure for prints". Asked what to measure, the owner chose the
two-point measure over edge rulers and over rulers on the 2D picture, and then: "pc only, build it".

## Why

The preview already shows the overall size (`#dims`) and a 10 mm / 0.5 in grid. Neither says how big one part of the
model is: a hole, a gap, a step, the clicker body's wall. That is what has to fit when it is printed.

## Goals

- Click two spots on the model in the PC preview and read the distance between them, in mm and inches at once.
- Exact numbers for real features: a click near a corner of the model lands on that corner.
- A diagonal click still gives the straight width, height and thickness: the readout splits the distance by direction.

## Not in this version

- The phone layout: its 3D tab has no buttons by design, and corners are hard to hit with a finger. (Owner: "pc only".)
- Edge rulers along the model, and rulers on the 2D picture (the two options not chosen).
- Measuring on the gold face of Cut view. That face is not part of the model's surface, so a click on it measures
  what lies behind it. Clicks never land on the half that Cut view has removed.
- Keeping a measurement across a reload, or more than one measurement at a time.

## Must not happen

- A measurement that silently no longer matches the model: when the model's shape changes, the measurement clears.
- Measuring getting in the way of turning the model: a drag still orbits and places nothing.
- An undo step, or anything saved, from measuring. It is a view, like Grid, X-ray and Cut view.

## Approaches

1. **Pick on the 3D model (chosen).** A ray from the click into the scene; the hit point, pulled to the nearest model
   corner when one is close on screen. Measures anything visible: height steps, the outline, the clicker's parts.
   Reuses the raycaster that magnet placing has.
2. Pick on the 2D picture: pixel count times pixel size. Simpler, but blind to outline, smoothing, heights and the
   clicker body, which are what matter for fit.
3. Flat-only measure in the preview: only the distance across the plate. Cannot measure heights.

The owner approved 1 with the design below.

## Design (as approved)

- **Button** `Measure` after Cut view in the preview's toolbar; shortcut **M**; Esc or the button turns it off.
  Only with a model up. Turning it on leaves magnet placing, and starting magnet placing turns it off.
- **Clicks.** First click on the model: a dot. Second click: a line and the readout. Third click: a new measurement
  starts there. A press that moves more than a few pixels is a drag: it orbits and places nothing. A click beside the
  model does nothing.
- **Snapping.** A click within 12 px on screen of a corner of the model lands on that corner; otherwise it stays where
  it hit the surface. A dot follows the cursor to show where the point will land.
- **Readout** at the middle of the line, both units, the chosen unit first, then the split in the chosen unit:
  `12.0 mm · 0.47 in` / `width 12.0 · height 0.0 · thickness 0.0 mm`. Width, height and thickness are the model's own
  directions (the picture's width and height, and through it), whatever the print orientation.
- **Hint** in the mode bar while it is on: `Click two points on the model to measure. A click near a corner snaps to it. Press Esc to stop.`
- **It clears** when the model's shape changes (the picture, any setting that rebuilds the model, the clicker's
  Assembled / Apart view) and when Measure is turned off. It stays through a unit change (the readout follows), a
  print-orientation change (the points turn with the model), X-ray, Grid and Cut view.
- **Cut view:** clicks and snapping only see the half that is shown.
- The points are kept in the model's own frame, so they stay on the model when it is re-centred on the plate.

## Calls left to the builder (made, for the owner to check)

- Dots, line and readout are drawn over the canvas (SVG and a label), not as 3D objects: a constant size on screen at
  any zoom, always visible through the model, and nothing added to the scene that could count toward the model's size.
- Measure is disabled until a model is up, and switches itself off if the window becomes phone-sized.
- While the clicker's press preview moves the cap, points on the cap stay where the cap rests.
