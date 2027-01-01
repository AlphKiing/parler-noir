# Classeur

Application web installable qui suit la valeur d'une collection de cartes Pokémon, Magic et One Piece. Aucune inscription, aucune étape de construction : des fichiers statiques.

- `calc.js` : calculs (valeur, plus-value, ventes, export), testés par `node --test tests/*.test.mjs`
- `sources.js` : TCGdex (Pokémon), Scryfall (Magic), OPTCG API (One Piece), Frankfurter (taux dollar/euro)
- `app.js` : interface et stockage (IndexedDB, sur l'appareil seulement)
- `scanner.js`, `scan-worker.js`, `vision.js` : scan par l'appareil photo. L'illustration est comparée à une base d'empreintes (`scan/*.bin`), puis le numéro imprimé est lu avec Tesseract (`scan/ocr/`) pour départager les éditions. Aucune photo ne quitte l'appareil.
- `tools/index.mjs` : ajoute les nouvelles cartes à la base d'empreintes (`npm install --no-save sharp && node tools/index.mjs`), à relancer après chaque sortie d'extension
- `sw.js` : ouverture hors ligne

Essayer en local : `python3 -m http.server` dans ce dossier, puis http://localhost:8000.

Police [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL OFL 1.1, `fonts/Archivo-OFL.txt`).

Lecture du numéro : [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 (Apache 2.0, `scan/ocr/LICENSE.txt`).
