# flubber-goo

`goo.js`: the bouncing flubber blobs used across flubber.lol, drawn on the GPU.

- **WebGL rendering.** Each blob is one quad; a fragment shader draws the body (the favicon's
  shape, wobbling), its gradient, shine, glow, eyes and mouth as distance fields. Text
  (belly values, name tags, Zzz) is rasterized once per string into a texture and drawn as a quad.
  Falls back to Canvas 2D when WebGL is unavailable.
- **Built-in physics.** Gravity, walls, blob-on-blob bounces, squash on impact, stretch with speed,
  tap to hop, drag to fling. No planck.js needed.
- **Pauses itself** while the page is hidden or the window doesn't have focus (one still frame is
  drawn so the page never looks empty), and resumes when it comes back.
- **Respects `prefers-reduced-motion`**: no gravity, no wobble, slow drift.
- One file, no dependencies, no build step. The optional button effect lives in its own standalone file.

Used by:

| Site | Submodule |
|---|---|
| flubber.lol (`brandonrwin/www.flubber.lol`) | `public/assets`, also hosted at <https://flubber.lol/assets/> |
| vps.flubber.lol (`brandonrwin/vps.flubber.lol`) | `flubber-goo` (`site/goo.js` links into it) |
| printer.flubber.lol (`brandonrwin/printer.flubber.lol`) | `public/goo` |
| brandon.flubber.lol (`brandonrwin/brandon.flubber.lol`) | `goo` (`pull.js` only) |

Each site has this repo as a git submodule. After changing a library here, push `main`. Each site's
deploy script pulls the latest `main` and commits the new version before deploying.

## Pull to refresh

`pull.js`: pull down at the top of a page and a flubber falls out of the gap, bounces once and
drops off the screen; the refresh runs when you let go. Trackpad scroll-up works too.

```html
<script src="/goo/pull.js"></script>
<script>pullToRefresh(() => location.reload());</script>
```

`pullToRefresh(refresh, { enabled, scroller })`: `enabled()` is false while something covers the
page; `scroller()` returns the element that scrolls when it isn't the page. images.flubber.lol and
lcd.flubber.lol can't have this repo as a submodule, so `./sync-pull.sh` copies `pull.js` into them
(`--check` says whether the copies are current).

## Debugging speed

Add `?goo-debug` to any page that uses goo.js for an overlay with frames per second, time spent
in JS per frame, renderer, canvas size and GPU. `&goo-dpr=1` (or `1.5`) caps the resolution and
`&goo-glow=0` turns the glow off, to see what a slow device is struggling with.

## Usage

```html
<canvas id="stage" style="position:fixed;inset:0;width:100%;height:100%;touch-action:none"></canvas>
<script src="/goo.js"></script>
<script>
  const goo = Goo.create(document.getElementById("stage"));
  const b = goo.add({ x: 100, y: 100, r: 40, label: "disk", text: "81%", colors: "warn" });
  b.hop(200, -600);          // px/s
  b.text = "82%";            // properties are read every frame; change them freely
</script>
```

Open `demo.html` (any static server) to see every look.

### `Goo.create(canvas, options)`

| Option | Default | |
|---|---|---|
| `gravity` | `600` (0 with reduced motion) | px/s² |
| `pauseOnBlur` | `true` | Also pause when the window loses focus, until it gets it back (always pauses when hidden). A page that loads without focus still animates |
| `onFrame(dt, now)` | | Called every frame before physics, only while running. Good for idle hops. |
| `onResize(w, h)` | | After the canvas changes size |
| `font` | canvas's CSS `font-family` | For text and labels |
| `renderer` | `"auto"` | `"webgl"` or `"2d"` to force one |
| `reducedMotion` | from the media query | |

The world has `blobs`, `width`, `height`, `reduced`, `paused`, `renderer` (`"webgl"`/`"2d"`),
`add(opts)`, `remove(blob)`, `blobAt(x, y)`, `splash(x, y, { count, colors, scale })`,
`wake()` (redraw / resume if allowed), `resize()`, `destroy()`. The canvas gets `canvas.goo`.

### Hold for a description

```js
goo.add({
  label: "disk",
  description: async blob => {
    const response = await fetch("/disk-usage");
    if (!response.ok) throw Error("Disk usage unavailable");
    const { percent } = await response.json();
    return `<strong>Disk usage</strong><br>${Number(percent)}% full`;
  }
});
```

`description` defaults to null. Supply a function like `() => "<b>Hello</b>"` or
an async function returning **trusted HTML**. Escape any user-provided values.
A steady 240 ms press calls it once per grab. Mouse drags cancel the hold after 6 px. Touch allows 16 px of drift,
then restarts the hold when your finger settles. Release while moving to fling. Quick taps still run the normal tap action.
Release to read, then close with ×, Escape or an outside press. An empty
result closes the square. Late responses cannot reopen a dismissed square.

### Liquid button panel

Load `goo-panel.js` on its own. Place the wrapper near the right edge with room below.

```html
<div id="menu" style="position:fixed;right:1rem;top:1rem">
  <button type="button">Options</button>
  <div inert><label><input type="checkbox"> Sound effects</label></div>
</div>
<script src="goo-panel.js"></script>
<script>
  const menu = GooPanel(document.getElementById("menu"));
</script>
```

The button toggles its next sibling. Outside presses and Escape close it.
Use `menu.setOpen(true)`, `menu.isOpen()` and `menu.destroy()` for programmatic
control. Pass `{ manual: true }` as the second argument to handle all events
yourself, as the printer page does. Set `--goo-fill` and `--goo-ink` on the
wrapper for custom colors. The panel tracks changes in content height.

### Blob options (also live properties)

| Property | Default | |
|---|---|---|
| `x`, `y`, `vx`, `vy`, `r` | centre, 0, 0, 30 | px, px/s; `r` is the half-width |
| `colors` | `"ok"` | A palette name (`ok warn down soon sleep stale big`) or `[hi, mid, lo, glow]` CSS colours |
| `glow` | `1` | Glow size multiplier |
| `eyes` | `"open"` | `open` (blinks, looks where it's going), `angry` (open, with brows), `x`, `sleep`, `happy`, `none` |
| `eyeX`, `eyeY`, `eyeRx`, `eyeRy`, `shine`, `mouth` | `.28 -.36 .1 .14 false false` | Face layout, in units of `r`. `shine` adds eye highlights, `mouth` a smile (`"frown"` for a frown). |
| `text`, `textSize`, `textMax`, `textY`, `textColor` | `"" .46 1.35 .3 #0f1a0c` | Belly text, squashes with the blob |
| `label`, `labelSize`, `labelMin`, `labelColor`, `labelBg` | | Name tag over its head, never squashed, kept on screen |
| `zzz` | `false` | Floating Zzz |
| `href` | | Tap opens it (Cmd/Ctrl/middle-click: new tab); drag still flings |
| `onTap(event, blob)` | | Replaces the default hop. Return `false` to also skip `href`. |
| `draggable` | `true` (false with reduced motion) | |
| `anchor`, `stiffness`, `anchorDamping` | `null 60 5` | `{x, y}`: held there by a spring instead of falling |
| `fixed` | `false` | Immovable |
| `restitution`, `friction`, `damping` | `.85 .3 .05` | |
| `wobble` | `.012` | Idle wobble of the outline |

Methods: `hop(vx, vy, squash = 5)`, `poke(amount = 1)` (wobble + squash). Free-form `data`.
