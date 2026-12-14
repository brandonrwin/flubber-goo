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
- One file, no dependencies, no build step. About 30 KB unminified.

Used by:

| Site | Copy |
|---|---|
| flubber.lol (`brandonrwin/www.flubber.lol`) | `public/goo.js` |
| vps.flubber.lol (`brandonrwin/vps.flubber.lol`) | `site/goo.js` |
| printer.flubber.lol (`brandonrwin/printer.flubber.lol`) | `public/goo.js` |

The sites vendor a copy (they're plain static files, and vps.flubber.lol's CSP only allows
same-origin scripts). After changing `goo.js` here, run `./sync.sh` to copy it into sibling
checkouts, then commit and deploy each site.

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

### Blob options (also live properties)

| Property | Default | |
|---|---|---|
| `x`, `y`, `vx`, `vy`, `r` | centre, 0, 0, 30 | px, px/s; `r` is the half-width |
| `colors` | `"ok"` | A palette name (`ok warn down soon sleep stale big`) or `[hi, mid, lo, glow]` CSS colours |
| `glow` | `1` | Glow size multiplier |
| `eyes` | `"open"` | `open` (blinks, looks where it's going), `x`, `sleep`, `happy`, `none` |
| `eyeX`, `eyeY`, `eyeRx`, `eyeRy`, `shine`, `mouth` | `.28 -.36 .1 .14 false false` | Face layout, in units of `r`. `shine` adds eye highlights, `mouth` a smile. |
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
