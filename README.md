# L'imposteur

Jeu de l'imposteur, avec ou sans animé, à jouer entre amis, de 2 à 20 : https://hugomagrit.github.io/imposteur/

- Version animé : Personnage, Lieu et Plus fort que.
- Version sans animé : Mot secret (mêmes règles que Personnage) et Lieu, avec leurs propres listes. Dans le code, ce sont les modes `mot` et `endroit` ; le serveur les voit comme `personnage` et `lieu`.

| Joueurs | Personnage, Mot secret et Lieu | Plus fort que |
| --- | --- | --- |
| 2 | Pas d'imposteur : même carte ou deux cartes proches, une fois sur deux. À la fin, chacun dit s'il pense que c'est la même et peut deviner celle de l'autre. | Le premier qui tombe sur le personnage de l'autre gagne. |
| 3 à 6 | 1 imposteur | On choisit un personnage, tous ceux qui sont encore cachés disent si le leur est plus fort ou moins fort. Tomber sur celui de quelqu'un : 1 point. La manche s'arrête quand il n'en reste qu'un de caché : 1 point aussi. |
| 7 à 11 | 2 imposteurs | comme à 3 |
| 12 à 16 | 3 imposteurs | comme à 3 |
| 17 à 20 | 4 imposteurs | comme à 3 |

En ligne, dès 5 joueurs, on écrit par petits groupes : un tour compte 4 étapes au plus. Les mots d'un groupe s'affichent ensemble.
Si quelqu'un part, la manche continue tant qu'elle reste jouable.

- `docs/` : le site (HTML, CSS et JavaScript, sans compilation)
  - `app.js` : accueil et jeu sur un seul téléphone ; `salle.js` : jeu en ligne ; `commun.js` : affichage partagé
  - `regles.js` : règles selon le nombre de joueurs ; `duel.js` : éléments d'écran du mode « Plus fort que »
  - `donnees.js` : personnages, mots, lieux, questions et adresses des images, générés depuis le coffre Obsidian
- `serveur/salles.sql` : base des salles en ligne (Supabase), à recoller en entier dans SQL Editor à chaque changement, avant de publier. Le site et la base vérifient qu'ils vont ensemble (`PROTO`).
- `outils/generer.py` : lit `30-Ressources/Imposteur` dans le coffre, écrit `docs/donnees.js` et change le `?v=` des fichiers pour que les navigateurs prennent la nouvelle version
- `publier.bat` : régénère les données puis envoie tout sur GitHub, qui met le site à jour
- `tests/` : `node --test tests/regles.test.mjs`

Images des personnages : affichées depuis AniList et PokeAPI, sans copie ici ; elles appartiennent à leurs ayants droit.
Polices Dela Gothic One et Zen Kaku Gothic New, licence SIL OFL (`docs/fonts/LICENCE.txt`).
