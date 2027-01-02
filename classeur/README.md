# Classeur

Application web installable qui suit la valeur d'une collection de cartes Pokémon, Magic et One Piece. Aucune inscription, aucune étape de construction : des fichiers statiques.

- `calc.js` : calculs (valeur, plus-value, ventes, export), testés par `node --test tests/*.test.mjs`
- `sources.js` : TCGdex (Pokémon), Scryfall (Magic), OPTCG API (One Piece), Frankfurter (taux dollar/euro)
- `app.js` : interface et stockage (IndexedDB, sur l'appareil seulement)
- `scanner.js`, `scan-worker.js`, `vision.js` : scan par l'appareil photo. L'illustration est comparée à une base d'empreintes (`scan/*.bin`), puis le numéro imprimé est lu avec Tesseract (`scan/ocr/`) pour départager les éditions. Aucune photo ne quitte l'appareil.
- `tools/index.mjs` : ajoute les nouvelles cartes à la base d'empreintes (`npm install --no-save sharp && node tools/index.mjs`). Lancé chaque lundi par `.github/workflows/classeur-scan.yml`, aussi lançable à la main dans l'onglet Actions.
- `android/` : enveloppe Android (APK) qui affiche l'appli en ligne, fabriquée par `android/build.sh`. La clé de signature n'est pas dans le dépôt.
- `sw.js` : ouverture hors ligne

Essayer en local : `python3 -m http.server` dans ce dossier, puis http://localhost:8000.

Police [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL OFL 1.1, `fonts/Archivo-OFL.txt`).

Lecture du numéro : [Tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 (Apache 2.0, `scan/ocr/LICENSE.txt`).

## Calculs de revente

Tous les taux se règlent dans « Gérer » (`CFG` dans `calc.js` pour les valeurs de départ).

- Cote = prix de la source × décote d'état. Un prix manuel n'est jamais modifié.
- Lot : une carte au-dessus du seuil compte à l'unité (cote − décote vente rapide − commission − frais par vente), les autres au prix du vrac. Prix maximum = net ÷ (1 + marge visée).
- Les cartes sans cote ne comptent pas dans le total et sont signalées.
- Lien Cardmarket : fiche exacte pour Pokémon et Magic quand la source donne l'identifiant, sinon recherche.

## Extensions

Tri par numéro, rareté ou prix, filtres par rareté et par cartes possédées ou manquantes (`arrange` et `rarities` dans `calc.js`). Pour Pokémon, la rareté vient d'une demande groupée et les prix sont chargés carte par carte, seulement au premier tri par prix.

## Dernières ventes

`tools/ventes.mjs` lit chaque nuit le guide de prix public de Cardmarket et note, pour chaque carte Magic et Pokémon, le prix moyen des trois derniers jours de vente (`recordSale` dans `calc.js`). Le journal est rangé par tranches de 1000 identifiants. Il n'est pas encore hébergé : il faut lancer l'outil chaque nuit sur un serveur, puis mettre l'adresse du dossier dans `LOG` (`sources.js`). D'ici là, le bloc des ventes est masqué. Cardmarket ne publie ni le détail des ventes ni l'historique : les dates commencent au premier passage.

« Coût pour la finir » additionne la cote des cartes manquantes (`completion`), sur toutes les versions ou sur le set de base (`mainCards`), en foil, non foil ou dans la finition la moins chère (`inFinish`). Les derniers résultats sont gardés sur l'appareil, hors de la sauvegarde.

## Cartes numérotées

Chaque carte peut porter son numéro d'exemplaire (`sn`, `sof`), son certificat et jusqu'à 6 photos. Les photos sont réduites à 1600 px et rangées dans IndexedDB sous `photo:<id>`, à part de la collection ; la sauvegarde JSON les contient. Une carte qui a un numéro, un certificat ou des photos n'est jamais regroupée avec une autre. Ces informations suivent la carte dans l'historique des ventes.

## Cote

Pokémon : valeur du milieu entre le dernier jour de vente Cardmarket et les moyennes sur 7 et 30 jours (`salesPrice`), la tendance en secours. Magic : tendance Cardmarket, tant que le journal des ventes n’est pas hébergé. Le prix du 1er vendeur est affiché sans compter dans la valeur : il mélange états et langues.

## Serveur personnel (facultatif)

`serveur/install.sh` installe sur un VPS Debian ou Ubuntu : Caddy (HTTPS automatique), Node et `serveur/server.mjs`. Il donne une adresse et un code à saisir dans « Gérer > Mon serveur ». Relancer la même commande met le serveur à jour et garde le code et les données.

- Collection : `sync.js` réunit les appareils avec `merge3` (calc.js), à partir du dernier état commun. Le serveur refuse une écriture faite sur une version dépassée et garde une copie par jour, 60 au plus, dans `/var/lib/classeur/copies`.
- Photos : envoyées une fois, récupérées à la demande par les autres appareils.
- Ventes : `tools/ventes.mjs` tourne chaque nuit (`classeur-ventes.timer`). Les prix Magic prennent alors la même cote que Pokémon.
- Ventes eBay, TCGplayer, Goldin, Fanatics Collect, Pristine Auction, MySlabs et Alt (qui rassemble aussi Heritage, PWCC…) : `serveur/ventes-web.mjs` interroge CompSniper à la demande. La clé se saisit sur le serveur avec `classeur-cle` et n'en sort pas. Chaque réponse est gardée dans `/var/lib/classeur/web` et resservie sans consommer de recherche. Ces ventes sont affichées, mais n'entrent pas dans la cote.
- Tri des ventes : `doubt()` dans `calc.js` lit le titre (numéro, édition, version, finition, note, langue). Les ventes douteuses sont rangées à part, avec la raison, et n'entrent pas dans le prix manuel proposé s'il y a des ventes sûres.
