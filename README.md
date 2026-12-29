# <img src="docs/images/logo.png" alt="" width="48" align="absmiddle"> pixel3d

[![Support on Ko-fi](https://img.shields.io/badge/Support-Ko--fi-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/seankealey)

**Use it in your browser: https://skealeye.github.io/pixel3d/**

![A 16x16 potion sprite as a 3D-print model in pixel3d, with heights set by brightness](docs/images/example.png)

Turns pixel art into 3D-print models (3MF or STL, plus OBJ and FBX for other 3D tools): one raised block per pixel, optional base, keychain loop or hole, and magnet pockets. Colors become separate parts so a multi-color printer can print them.

## Try it

A sample sprite to load into the app: [`examples/potion.png`](examples/potion.png), a 16×16 pixel-art potion drawn at 4× (pixel3d detects the upscale). The screenshot above is this image.

<p><img src="examples/potion.png" alt="Sample potion sprite" width="128" style="image-rendering: pixelated"></p>

The site keeps a copy of itself in your browser, so it also works offline. When a new version is out, the page takes
it by itself the next time you open it and says "Updated to version …". If you have already started working, it asks
first: "A new version is ready." with **Reload**.

## Stand for art that won't stand up

Turn on **Stand** and the model gets flat holes in its bottom edge, plus a separate base with pegs that line up with them. Art with an uneven bottom, such as a character with one foot higher than the other, gets a taller peg under the higher foot. Two holes are placed for you; drag a blue marker sideways to move one, or press **Add a hole** and click the model. **Peg gap** sets how tight the pegs are. The base prints flat beside the model, and an STL export gives it its own file (`name_stand.stl`). Make the model at least 4 mm thick so the pegs don't snap. With **Two halves**, each half gets half of every hole as a groove in its glue face: glue them together, keeping glue out of the grooves, and the pegs fit between them. Clickers can't have a stand.

## Measure before you print

The 3D view shows the model's overall size, and **Measure** (or the **M** key) measures between any two points on it: click two spots on the model and the distance shows in mm and inches, with its split into width, height and thickness. A click near a corner of the model lands on the corner, so a hole, a gap or a step reads exactly. Dragging still turns the view. On the PC layout only.

## Pixel editor

Click **Edit pixels** to open the Pixel Editor over the app. It paints, erases and picks colors with square brushes (1×1, 2×2, 3×3, 5×5) and has a color wheel: Pick a pixel and the wheel shows its color, and moving the wheel recolors every pixel of it; press **New color** to make a different one instead. A color joins the image with the first pixel you paint in it and leaves when its last pixel is gone. Beside the wheel are the image's own colors, 16 common colors and up to 12 favorites that stay in your browser. With no image open, Edit pixels starts a **blank canvas** (16×16 up to 128×128, resizable later) so you can draw from scratch. The **Fill** tool floods the joined area you click with the brush color, in one undo step. **Erase color** empties every pixel of the color you click, anywhere in the picture, also in one undo step. Shortcuts: **B** paint, **E** erase, **X** erase color, **F** fill, **I** pick, **[** and **]** change the brush. In the image view beside it, a click on a pixel picks its color. **Save PNG** in the top bar saves the picture, edits included, as a pixel-art PNG (one pixel per cell).

## Phone sketchpad

On a phone, the page opens a drawing screen instead: a blank canvas with paint, erase, erase color, fill and pick tools, brush sizes, your colors, and pinch to zoom. Your drawing is kept in the browser, so a reload or a closed tab doesn't lose it. The **3D** tab lets you peek at your drawing as a model, and **Save PNG** keeps the drawing as a pixel-art image. Open that PNG in pixel3d on a PC to carry on and make the print.

## Mechanical clickers

Switch Make to **Clicker** and your art becomes a working fidget clicker: a key cap that clicks on a mechanical keyboard switch (MX-compatible). It prints as two parts, the cap with your pixel art on top and a body that holds the switch. Pick the body shape (outline, circle or square), border, cap height and fit gap, use 1 to 3 switches (each with X and Y sliders to move it off the automatic spot, so the click lands where people press), and preview it apart as printed or assembled, with a Press button to push the cap down. You supply the switch (an MX-style one); the sockets are carved for you.

## Run the app on this PC

`npm run dev:web` and open the address it prints: http://localhost:518/ on Windows, http://localhost:5173/ elsewhere.
Or, on Windows, make a desktop shortcut that does both with one double-click (no console window; the server keeps
running in the background until you sign out):

```
powershell -ExecutionPolicy Bypass -File scripts/make-shortcut.ps1
```

Why 518: Windows keeps blocks of ports from 1024 up for itself, different after each restart, and nothing can listen
inside one. It never takes ports below 1024. Up to v0.2.68 the address was http://localhost:5180/; the browser keeps
favorite colors per address, so ones saved there do not show under the new one.

## Match filaments and count spools

Double-click `tools/filament-matcher.html`: one file, no install, works offline. Drop in a 3MF or a picture and it lists the
closest Bambu Lab filaments for each color, what you already have, and links to buy the rest. My filaments keeps your spool
counts, where each spool is, and other brands. It saves in the browser you open it in; use Back up to keep a copy in a file.
After a Bambu Studio update, `node tools/update-filaments.mjs` refreshes the filament list from it.
To make a material's Buy links open the exact color, save its Bambu store page (Ctrl+S) and drop the file on the tool.

## Commands

Build the CLI once with `npm install && npm run build:cli` (output: `packages/cli/dist/px3d.mjs`).

```
px3d convert <files|globs|dirs...> --out|-o <dir> [--preset p.json] [--format stl|3mf|obj|fbx] [--set key=value ...]
px3d serve [--port 7300] [--host 127.0.0.1] [--debug]   # HTTP API for scripts
px3d mcp                                                 # MCP server for Claude, over stdio
px3d --version
px3d --help
```

## Use with Claude (MCP)

`px3d mcp` gives Claude four tools: `convert_image`, `convert_folder`, `inspect_image` (palette for writing color rules) and `list_presets`. Relative paths resolve against the folder Claude starts the server in.

Claude Code:

```
claude mcp add px3d -- px3d mcp
```

Claude Desktop (`px3d` may not be on PATH, so call the built bundle with node). Add this to `claude_desktop_config.json`, using the absolute path to your checkout:

```json
{
  "mcpServers": {
    "px3d": {
      "command": "node",
      "args": ["C:/path/to/pixel3d/packages/cli/dist/px3d.mjs", "mcp"]
    }
  }
}
```

## Support

pixel3d is free. If it makes your day a little better, you can
[buy me a coffee on Ko-fi](https://ko-fi.com/seankealey). ♥

## License

pixel3d is © 2026 seankealey and licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE).

- Free for any noncommercial use: personal projects, hobby printing, study, schools, charities.
- Selling the app or its code, or using them in a commercial product, isn't allowed.
- The models you make with pixel3d are yours.

The open-source libraries pixel3d includes keep their own licenses; see [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt) (also linked as Credits in the app footer).
