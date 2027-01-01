# Classeur

Application web installable qui suit la valeur d'une collection de cartes Pokémon, Magic et One Piece. Aucune inscription, aucune étape de construction : des fichiers statiques.

- `calc.js` : calculs (valeur, plus-value, ventes, export), testés par `node --test tests/*.test.mjs`
- `sources.js` : TCGdex (Pokémon), Scryfall (Magic), OPTCG API (One Piece), Frankfurter (taux dollar/euro)
- `app.js` : interface et stockage (IndexedDB, sur l'appareil seulement)
- `sw.js` : ouverture hors ligne

Essayer en local : `python3 -m http.server` dans ce dossier, puis http://localhost:8000.

Police [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL OFL 1.1, `fonts/Archivo-OFL.txt`).
