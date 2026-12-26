# Parler Noir — leçons

Application web installable (PWA) pour apprendre le Parler Noir de Tolkien et le néo-Parler Noir (dialecte Nûrlâm), avec des leçons courtes, de l'XP, des vies et une série de jours. Elle fonctionne hors ligne après le premier chargement.

## Installer sur un téléphone

- **Android (Chrome)** : ouvre le site, puis menu ⋮ → « Installer l'application » (ou « Ajouter à l'écran d'accueil »).
- **iPhone (Safari)** : ouvre le site, bouton Partager → « Sur l'écran d'accueil ».

## Contenu

- Unités « Canon » : vocabulaire attesté dans les textes de Tolkien.
- Unités Nûrlâm et dictionnaire complet (2 098 mots, `words.json`) : vocabulaire et grammaire du dialecte Nûrlâm de la Black Speech School — source : https://blackspeech.de/new/index.php?page=dictionary. Traductions françaises faites à partir des définitions anglaises.
- Phrases d'exemple des unités du dictionnaire (`phrases.json`) : fabriquées automatiquement à partir des règles de grammaire du Nûrlâm (`tools/make_phrases.py`), pas tirées des textes de la Black Speech School.
- Traducteur (`tr.json`, `tools/make_tr.py`) : traduction mot à mot avec la grammaire de base du Nûrlâm. Il s'appuie sur :
  - [Lexique 3.83](http://www.lexique.org) (CC BY-SA 4.0) pour les conjugaisons, le genre et le pluriel des mots français ;
  - le dictionnaire français-anglais [FreeDict fra-eng](https://github.com/freedict/fd-dictionaries) (GPL 2) et le dictionnaire des synonymes français de LibreOffice par Frédéric Labbé (LGPL 2.1), pour retrouver des équivalents approximatifs aux mots absents du dictionnaire. Ces équivalents sont marqués « ≈ » dans l'appli.
  - un pont relu à la main (`tools/bridge_fr_en.txt`, `tools/make_bridge.py`) : environ 1 800 mots français courants, chacun associé au mot du dictionnaire le plus proche ;
  - des mots construits (`tools/bridge_build.txt`, `tools/make_build.py`) à partir de racines officielles et des suffixes du Nûrlâm (-urm, -al, -amb, -ûrz, -arz, -niz, nar-, mots composés). Ils ne sont **pas officiels** et l'appli les présente comme tels. Les mots modernes (taxi, téléphone…) restent [entre crochets].

- Écriture tengwar : police [Alcarin Tengwar](https://github.com/Tosche/Alcarin-Tengwar) de Toshi Omagari (SIL Open Font License 1.1, texte dans `fonts/AlcarinTengwar-OFL.txt`). La transcription de l'appli est simplifiée, dans l'esprit de l'inscription de l'Anneau.
- Voix : fichiers `voice/` générés avec [XTTS-v2](https://huggingface.co/coqui/XTTS-v2) (Coqui, licence Coqui Public Model License, usage non commercial) à partir d'une voix humaine, avec l'accord de son auteur. Deux rythmes (dossiers `n`/`nc`, `z`/`zc`). La voix « Nazgûl » ajoute le traitement de `tools/voice/nazgul_fx.sh` (hauteur −1,5 demi-ton, nappe de réverbe inversée, réverbe sombre courte, égalisation et compression) ; la voix « orque » est un effet appliqué en direct.
- Sons : entièrement synthétisés dans le navigateur (Web Audio), aucun fichier sonore.

Projet de fans non officiel, sans lien avec la Black Speech School ni avec les ayants droit de Tolkien.
