#!/usr/bin/env bash
# Envoie dans la release « plugins » seulement les fichiers qui ont changé : upload-zips.sh <dossier des ZIP>
# Remplacer un fichier le rend introuvable pendant une ou deux minutes, même si son contenu est identique.
set -euo pipefail

dir=$1
published=$(gh api "repos/$GH_REPO/releases/tags/plugins" --jq '.assets[] | "\(.name) \(.digest)"')

upload_changed() {
    local changed=() file hash
    for file in "$@"; do
        hash=$(sha256sum "$file" | cut -d " " -f 1)
        if ! grep -Fxq "$(basename "$file") sha256:$hash" <<< "$published"; then
            changed+=("$file")
        fi
    done

    if ((${#changed[@]})); then
        printf 'Changé : %s\n' "${changed[@]##*/}"
        gh release upload plugins "${changed[@]}" --clobber
    fi
}

upload_changed "$dir"/*.zip
# En dernier : les mises à jour ne sont annoncées qu'une fois les ZIP envoyés.
upload_changed "$dir/updates.json"
