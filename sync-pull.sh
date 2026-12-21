#!/usr/bin/env bash
# Copy pull.js (pull down to refresh, with a flubber) into the apps that can't have this repo as
# a submodule: images.flubber.lol and lcd.flubber.lol are deployed by pushing their own code to
# the VPS. The sites with the submodule (printer, brandon) use it directly.
#
#   ./sync-pull.sh            copy it where it belongs (the apps are siblings of this folder's parent)
#   ./sync-pull.sh --check    exit 1 if a copy is out of date
#
# Then commit and deploy each app that changed.
set -euo pipefail
usage() { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
check=0
case "${1:-}" in "") ;; --check) check=1 ;; *) usage ;; esac
here=$(cd "$(dirname "$0")" && pwd)
status=0
for dest in "$here/../images.flubber.lol/site/pull.js" "$here/../lcd.flubber.lol/pull.js"; do
  [[ -d $(dirname "$dest") ]] || { echo "missing $(dirname "$dest")" >&2; exit 1; }
  if cmp -s "$here/pull.js" "$dest"; then echo "up to date: ${dest#"$here"/../}"; continue; fi
  if ((check)); then echo "out of date: ${dest#"$here"/../}"; status=1; else cp "$here/pull.js" "$dest"; echo "copied to ${dest#"$here"/../}"; fi
done
exit $status
