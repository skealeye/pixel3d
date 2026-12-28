# Filament matcher (v0.2.71)

**Why:** match a model's colors to filaments, know which are on hand, and get to the page that sells the rest.

- One file, `tools/filament-matcher.html`: opens from disk, no install, no network. Not part of the published site.
- **Match:** colors from a 3MF (Bambu/Orca project, else materials), a picture, or typed. Closest 3 or 5 by CIEDE2000, over the
  chosen materials plus whatever is on hand. "Mine first" lifts a filament on hand only when it is close (under 6).
  Gradients, see-through and support filaments are listed but not suggested.
- **Inventory:** spool count (no grams: the user's choice), location, notes, other brands. Kept in localStorage; backup file.
- **List:** Bambu Studio's own table, written into the page by `tools/update-filaments.mjs`.
- **Buy links:** the color's own page (`products/<page>?id=<store number>`) where the number is known, else the material's page,
  else a web search. The numbers were read from the store's own product pages on 2026-12-28, one page every 25 s or so (it
  rate-limits faster reading). A saved store page dropped on the tool updates them. A link pasted by the user wins.

**Considered:** a tab inside pixel3d (rejected: asked for standalone); a small server with a file on disk (more to run).
