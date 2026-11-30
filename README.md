# Plugins utilisateurs pour Vencord

Dix plugins à installer dans une copie de Vencord compilée depuis les sources.

| Dossier à copier dans src/userplugins | Nom dans Vencord | Fonction et dépendances |
| --- | --- | --- |
| [AutoWatch](AutoWatch/) | AutoWatch | Ouvre les partages d’écran des personnes sélectionnées dans ton salon vocal. La liste se règle depuis le menu d’un utilisateur. |
| [InRole](InRole/) | InRole | Affiche les membres d’un rôle depuis son menu ou avec la commande /inrole. La liste dépend des membres chargés par Discord et peut être incomplète. |
| [LastOnline](LastOnline/) | LastOnline | Indique la dernière présence observée dans les messages privés et les listes de membres. L’historique est local et dépend des présences reçues par le client. |
| [Lookup](Lookup/) | UserLookup | Ouvre une fiche d’activité depuis le menu utilisateur. Nécessite Discord Desktop avec Vencord et le service tiers BrixHub. Après ton accord, chaque recherche lui envoie ton adresse IP, l’identifiant Discord recherché et la rubrique choisie. D’autres clics peuvent lui envoyer l’identifiant d’un serveur ou le hash d’un avatar. Les médias Klipy, Tenor et Giphy demandent un accord séparé. Tu peux retirer ces accords dans la fiche. Un autre plugin ou script peut donner l’accord BrixHub à ta place. KLIPY_APP_KEY est facultative et sert aux GIF Klipy, qui reçoit alors cette clé. Laisse-la hors du dépôt. |
| [JoinSound](JoinSound/) | JoinSound | Joue automatiquement le son chargé dans la cassette de Voicemeeter dès que tu rejoins un salon vocal Discord. Nécessite Windows, Discord Desktop et Voicemeeter. Charge un fichier dans la cassette et active la sortie qui alimente le micro Discord, par exemple B1. |
| [FollowUser](FollowUser/) | FollowUser | Suit les changements de salon vocal d’une personne choisie via son menu. Le cœur de la barre du haut arrête le suivi. Les droits Discord continuent de s’appliquer. |
| [NotifyUserChanges](NotifyUserChanges/) | NotifyUserChanges | Suit les changements de présence, de profil, de pseudo, de vocal et d’activité des personnes sélectionnées. Inclut l’historique local, les styles et le composant de notifications animées. |
| [StreamPopout](StreamPopout/) | StreamPopout | Ouvre chaque partage d’écran ou caméra active dans sa propre fenêtre redimensionnable. Plusieurs fenêtres peuvent rester ouvertes. Pour une caméra, le bouton rouge ferme la fenêtre et la ramène dans l’appel sans la couper. La fenêtre se ferme automatiquement si la caméra est désactivée. |
| [StreamZoom](StreamZoom/) | StreamZoom | Étend le zoom des partages d’écran et des caméras actives à tout le lecteur, bandes noires comprises. Zoome avec la molette, puis fais glisser l’image pour la déplacer. À 1×, le cadrage reste normal. |
| [SpeakingColors](SpeakingColors/) | SpeakingColors | Personnalise les anneaux de parole et leur halo, avec une couleur commune et des exceptions par personne. Chaque emplacement est réglable séparément, y compris la photo de profil en bas à gauche. Le menu utilisateur donne accès au sélecteur de couleur et aux paramètres. Aucune dépendance supplémentaire. |

## Installation et activation

Sur Windows, [Vencord Manager](https://github.com/smehk/vencord-manager-downloads) facilite la compilation et l’application des plugins à Discord. Tu peux aussi suivre les étapes manuelles ci-dessous.

1. Prépare une copie de [Vencord depuis les sources](https://docs.vencord.dev/installing/) avec Git, Node.js et la version de pnpm indiquée dans le package.json de ton checkout.
2. Dans Vencord, crée le dossier src/userplugins si nécessaire. Copie directement chaque dossier souhaité depuis ce dépôt dans src/userplugins, sans ajouter de dossier intermédiaire. Par exemple, AutoWatch doit se trouver dans src/userplugins/AutoWatch/index.tsx.
3. Depuis la racine de Vencord, exécute les commandes suivantes.

       pnpm install --frozen-lockfile
       pnpm build
       pnpm inject

4. Dans l’installateur, sélectionne l’édition de Discord visée et applique Vencord. Redémarre Discord, ouvre **Paramètres → Vencord → Plugins**, puis active le plugin avec le nom indiqué dans le tableau.
5. Après une modification des sources, recompile avec pnpm build et redémarre Discord. Consulte le [guide officiel des plugins personnalisés](https://docs.vencord.dev/installing/custom-plugins/) pour les détails.

Les modules internes de Discord peuvent évoluer. Les plugins avec un module natif nécessitent le client de bureau compatible. La licence GPL et les notices d’attribution figurent dans les sources et les fichiers LICENSE.
