# L'imposteur

Jeu de l'imposteur spécial animé, à jouer entre amis : https://hugomagrit.github.io/imposteur/

- `docs/` : le site (HTML, CSS et JavaScript, sans compilation)
  - `app.js` : accueil et jeu sur un seul téléphone ; `salle.js` : jeu en ligne ; `commun.js` : affichage partagé
  - `duel.js` : éléments d'écran du mode Duel
  - `donnees.js` : personnages, lieux, questions et adresses des images, générés depuis le coffre Obsidian
- `serveur/salles.sql` : base des salles en ligne (Supabase), à recoller dans SQL Editor à chaque changement
- `outils/generer.py` : lit `30-Ressources/Imposteur` dans le coffre, écrit `docs/donnees.js` et change le `?v=` des fichiers pour que les navigateurs prennent la nouvelle version
- `publier.bat` : régénère les données puis envoie tout sur GitHub, qui met le site à jour
- `tests/` : `node --test tests/regles.test.mjs`

Images des personnages : affichées depuis AniList et PokeAPI, sans copie ici ; elles appartiennent à leurs ayants droit.
Polices Dela Gothic One et Zen Kaku Gothic New, licence SIL OFL (`docs/fonts/LICENCE.txt`).
