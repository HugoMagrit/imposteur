# L'imposteur

Jeu de l'imposteur spécial animé, à jouer entre amis : https://hugomagrit.github.io/imposteur/

- `docs/` : le jeu (HTML, CSS et JavaScript, sans compilation)
- `docs/donnees.js` : personnages, lieux et questions, générés depuis le coffre Obsidian
- `outils/generer.py` : lit `30-Ressources/Imposteur` dans le coffre et écrit `docs/donnees.js`
- `publier.bat` : régénère les données puis envoie tout sur GitHub, qui met le site à jour
- `tests/` : `node --test tests/regles.test.mjs`

Polices Dela Gothic One et Zen Kaku Gothic New, licence SIL OFL (`docs/fonts/LICENCE.txt`).
