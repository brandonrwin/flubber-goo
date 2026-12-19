#!/usr/bin/env bash
# Copy goo.js into the sites that vendor it, when they're checked out next to this repo.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
for dest in ../www.flubber.lol/public ../vps.flubber.lol/site; do
  dir="$here/$dest"
  if [ -d "$dir" ]; then cp "$here/goo.js" "$dir/goo.js"; echo "copied to $dest/goo.js"
  else echo "skipped $dest (not checked out)"; fi
done

printer="$here/../printer.flubber.lol/public"
if [ -d "$printer" ]; then cp "$here/goo-panel.js" "$printer/goo-panel.js"; fi
