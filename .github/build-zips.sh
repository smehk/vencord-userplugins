#!/usr/bin/env bash
# Crée un ZIP par plugin et updates.json à partir du dernier commit : build-zips.sh <dossier de sortie>
set -euo pipefail

out=$1
repo=smehk/vencord-userplugins
mkdir -p "$out"

# Les dates d'un ZIP dépendent du fuseau horaire.
export TZ=UTC

# Le numéro de version est le nombre de commits du dossier : il faut tout l'historique.
if [[ $(git rev-parse --is-shallow-repository) == true ]]; then
    echo "L'historique Git est incomplet." >&2
    exit 1
fi

first=
manifest=
for dir in */; do
    name=${dir%/}
    [[ -f "$name/index.ts" || -f "$name/index.tsx" ]] || continue

    # Plugin Manager utilise son propre système de mise à jour.
    if [[ "$name" != PluginManager ]]; then
        # Tous les plugins doivent avoir la même copie du système de mise à jour.
        first=${first:-$name}
        for file in updater.ts updaterNative.ts; do
            if ! cmp -s "$first/$file" "$name/$file"; then
                echo "$name/$file manque ou diffère de $first/$file." >&2
                exit 1
            fi
        done
    fi

    # La licence accompagne chaque plugin, sauf s'il a déjà la sienne.
    license=()
    [[ -f "$name/LICENSE" ]] || license=(--add-file=LICENSE)

    version=$(git rev-list --count HEAD -- "$name")
    # Avec une date fixe, le ZIP d'un plugin inchangé reste identique d'une publication à l'autre.
    date=$(git log -1 --format=%cI -- "$name")
    git archive --format=zip --mtime="$date" "${license[@]}" \
        --add-virtual-file="version.json:{\"source\":\"$repo/$name\",\"version\":$version}" \
        --output="$out/$name.zip" "HEAD:$name"

    hash=$(sha256sum "$out/$name.zip" | cut -d " " -f 1)
    manifest+="${manifest:+,}\"$name\":{\"version\":$version,\"sha256\":\"$hash\"}"
    echo "$name.zip (version $version)"
done

echo "{$manifest}" > "$out/updates.json"
