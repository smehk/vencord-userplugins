<h1 align="center">
  <img src=".github/readme/hero.svg" width="100%" alt="Plugins utilisateurs pour Vencord">
</h1>

**Français** · [English](README.en.md)

Des plugins à installer dans une copie de Vencord compilée depuis les sources. Tu peux passer directement à l’[installation](#installation-et-activation).

## Plugins

<table>
<tr>
<td width="30%"><img src=".github/readme/autowatch.svg" width="100%" alt="Un partage d’écran qui s’ouvre"></td>
<td>

### [AutoWatch](AutoWatch/)

Ouvre les partages d’écran des personnes sélectionnées dans ton salon vocal. La liste se règle depuis le menu d’un utilisateur.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/followuser.svg" width="100%" alt="Une personne suivie d’un salon vocal à l’autre"></td>
<td>

### [FollowUser](FollowUser/)

Suit les changements de salon vocal d’une personne choisie via son menu. Le cœur de la barre du haut arrête le suivi. Les droits Discord continuent de s’appliquer.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/inrole.svg" width="100%" alt="Un rôle relié à ses membres"></td>
<td>

### [InRole](InRole/)

Affiche les membres d’un rôle depuis son menu ou avec la commande `/inrole`. La liste dépend des membres chargés par Discord et peut être incomplète.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/joinsound.svg" width="100%" alt="Une cassette audio"></td>
<td>

### [JoinSound](JoinSound/)

Joue automatiquement le son chargé dans la cassette de Voicemeeter dès que tu rejoins un salon vocal Discord. Charge un fichier dans la cassette et active la sortie qui alimente le micro Discord, par exemple B1.

**Nécessite :** Windows, Discord Desktop et Voicemeeter.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/lastonline.svg" width="100%" alt="Un avatar hors ligne avec la mention « Vu il y a 12 min »"></td>
<td>

### [LastOnline](LastOnline/)

Indique la dernière présence observée dans les messages privés et les listes de membres. L’historique est local et dépend des présences reçues par le client.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/notifyuserchanges.svg" width="100%" alt="Une notification de changement de présence"></td>
<td>

### [NotifyUserChanges](NotifyUserChanges/)

Suit les changements de présence, de profil, de pseudo, de vocal et d’activité des personnes sélectionnées. Inclut l’historique local, les styles et le composant de notifications animées.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/speakingcolors.svg" width="100%" alt="Trois anneaux de parole de couleurs différentes"></td>
<td>

### [SpeakingColors](SpeakingColors/)

Personnalise les anneaux de parole et leur halo, avec une couleur commune et des exceptions par personne. Chaque emplacement est réglable séparément, y compris la photo de profil en bas à gauche. Le menu utilisateur donne accès au sélecteur de couleur et aux paramètres.

Aucune dépendance supplémentaire.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/streampopout.svg" width="100%" alt="Une caméra ouverte dans sa propre fenêtre"></td>
<td>

### [StreamPopout](StreamPopout/)

Ouvre chaque partage d’écran ou caméra active dans sa propre fenêtre redimensionnable. Plusieurs fenêtres peuvent rester ouvertes.

Pour une caméra, le bouton rouge ferme la fenêtre et la ramène dans l’appel sans la couper. La fenêtre se ferme automatiquement si la caméra est désactivée.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/streamzoom.svg" width="100%" alt="Une image agrandie deux fois"></td>
<td>

### [StreamZoom](StreamZoom/)

Étend le zoom des partages d’écran et des caméras actives à tout le lecteur, bandes noires comprises. Zoome avec la molette, puis fais glisser l’image pour la déplacer. À 1×, le cadrage reste normal.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/userlookup.svg" width="100%" alt="Une fiche de profil avec ses rubriques"></td>
<td>

### [UserLookup](Lookup/)

Ouvre une fiche d’activité depuis le menu utilisateur. Son dossier s’appelle `Lookup`.

**Nécessite :** Discord Desktop avec Vencord et le service tiers BrixHub.

</td>
</tr>
</table>

## Installation et activation

Sur Windows, [Vencord Manager](https://github.com/smehk/vencord-manager-downloads) facilite la compilation et l’application des plugins à Discord. Tu peux aussi suivre les étapes manuelles ci-dessous.

1. Prépare une copie de [Vencord depuis les sources](https://docs.vencord.dev/installing/) avec Git, Node.js et la version de pnpm indiquée dans le `package.json` de ton checkout.
2. Dans Vencord, crée le dossier `src/userplugins` si nécessaire. Copie directement chaque dossier souhaité depuis ce dépôt dans `src/userplugins`, sans ajouter de dossier intermédiaire. Par exemple, AutoWatch doit se trouver dans `src/userplugins/AutoWatch/index.tsx`.
3. Depuis la racine de Vencord, exécute les commandes suivantes.

   ```shell
   pnpm install --frozen-lockfile
   pnpm build
   pnpm inject
   ```

4. Dans l’installateur, sélectionne l’édition de Discord visée et applique Vencord. Redémarre Discord, ouvre **Paramètres → Vencord → Plugins**, puis active le plugin avec le nom indiqué dans la liste.
5. Après une modification des sources, recompile avec `pnpm build` et redémarre Discord. Consulte le [guide officiel des plugins personnalisés](https://docs.vencord.dev/installing/custom-plugins/) pour les détails.

## Compatibilité et licence

Les modules internes de Discord peuvent évoluer. Les plugins avec un module natif nécessitent le client de bureau compatible.

La licence GPL et les notices d’attribution figurent dans les sources et les fichiers LICENSE.
