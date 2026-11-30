#!/usr/bin/env bash
# Crée un ZIP par plugin à partir du dernier commit : build-zips.sh <dossier de sortie>
set -euo pipefail

out=$1
mkdir -p "$out"

for dir in */; do
    name=${dir%/}
    [[ -f "$name/index.ts" || -f "$name/index.tsx" ]] || continue

    # La licence accompagne chaque plugin, sauf s'il a déjà la sienne.
    license=()
    [[ -f "$name/LICENSE" ]] || license=(--add-file=LICENSE)

    git archive --format=zip --prefix="$name/" "${license[@]}" --output="$out/$name.zip" "HEAD:$name"
    echo "$name.zip"
done
