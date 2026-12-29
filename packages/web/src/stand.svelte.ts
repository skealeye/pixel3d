import { pegFractions, standPegs, type Settings } from '@pixel3d/core';
import { app } from './state.svelte';

/** Automatic stand holes become the user's own, where they are now, before one is moved, added or removed. */
export function keepHoles() {
  const g = app.grid, s = app.settings;
  if (g && !s.stand.at.length) s.stand.at = pegFractions(standPegs(g, $state.snapshot(s) as Settings), g, s);
}
