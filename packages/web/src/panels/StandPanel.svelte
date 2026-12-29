<script lang="ts">
  import { standPegs, standWarnings } from '@pixel3d/core';
  import { app, live, setting, ui } from '../state.svelte';
  import { keepHoles } from '../stand.svelte';
  import { fmt, fromUnit, toUnit, type Unit } from '../units';
  import { colorInput } from './color';
  import Favorites from './Favorites.svelte';
  import Slider from './Slider.svelte';

  /**
   * Stand (user request 2026-12-28): a separate base whose pegs fit holes in the art's bottom edge, for art that can't
   * stand on its own. Not in the mockup; laid out like the Magnets section.
   */
  const stand = $derived(app.settings.stand);
  const halves = $derived(app.settings.sides.mode === 'halves');
  const u = $derived<Unit>(app.settings.size.unit);
  const pegs = $derived(app.grid ? standPegs(app.grid, app.settings) : []);
  const warnings = $derived(standWarnings(pegs, app.settings));
  const length = (key: 'depth' | 'thickness', min: number, max: number) =>
    live(() => toUnit(stand[key], u), (v) => (stand[key] = Math.min(max, Math.max(min, fromUnit(v, u)))));
  const depth = length('depth', 10, 80), thickness = length('thickness', 1.5, 10);
  const fit = live(() => stand.fit, (v) => (stand.fit = v));
  const color = colorInput((hex) => (stand.color = hex));
  const step = $derived(u === 'in' ? 0.01 : 0.5);

  function add() {
    if (!app.grid) { ui.placing = false; return; }
    ui.placing = ui.placing === 'stand' ? false : 'stand';
    if (ui.placing) ui.measure = false;
  }
</script>

<section>
  <h2>Stand <input type="checkbox" id="standOn" aria-label="Stand" checked={stand.on} style="margin-left:auto"
    onchange={(e) => { const on = e.currentTarget.checked; if (!on && ui.placing === 'stand') ui.placing = false; setting(() => (stand.on = on)); }}></h2>
  {#if stand.on && !halves}
    <div id="standRows">
      <div class="row" style="margin-top:0"><button class="btn" id="addPeg" class:on={ui.placing === 'stand'} disabled={!app.grid || pegs.length >= 8} onclick={add}>Add a hole</button><button
        class="btn" id="autoPegs" disabled={!stand.at.length} title="Place the holes automatically" onclick={() => setting(() => (stand.at = []))}>Automatic</button></div>
      <ul class="maglist" id="pegList">
        {#each pegs as _, i (i)}
          <li>Hole {i + 1}{#if pegs.length > 1}<button class="del" title="Remove" aria-label="Remove hole {i + 1}"
            onclick={() => setting(() => { keepHoles(); stand.at.splice(i, 1); })}>×</button>{/if}</li>
        {/each}
      </ul>
      <Slider id="standFit" label="Peg gap" min={0.05} max={0.5} step={0.01} value={stand.fit} unit="mm" format={(v) => v.toFixed(2)} {...fit} />
      <Slider id="standD" label="Depth" min={toUnit(10, u)} max={toUnit(80, u)} {step} value={toUnit(stand.depth, u)} unit={u} format={(v) => fmt(v, u)} {...depth} />
      <Slider id="standT" label="Thickness" min={toUnit(1.5, u)} max={toUnit(10, u)} {step} value={toUnit(stand.thickness, u)} unit={u} format={(v) => fmt(v, u)} {...thickness} />
      <div class="row"><label for="standColor">Color</label><input type="color" id="standColor" value={stand.color} {...color}></div>
      <Favorites id="standFavs" value={stand.color} pick={(hex) => setting(() => (stand.color = hex))} />
    </div>
  {/if}
  <p class="hint" id="standHint">
    {#if stand.on && halves}<span class="warn">Two halves can't have a stand. Pick another option under Sides.</span>
    {:else if stand.on && warnings.length}{#each warnings as w (w)}<span class="warn">{w}</span> {/each}
    {:else if stand.on}Drag a blue marker sideways to move its hole; the peg follows. A larger gap makes the pegs looser.
    {:else}A separate base with pegs, for art that can't stand up by itself.{/if}
  </p>
</section>
