#!/usr/bin/env bash
# ============================================================================
#  Voix du tuteur « Nazgûl » (inspirée de L'Ombre de la Guerre)
#  Spectrale, grave, glaciale... et 100 % intelligible.
#
#  Usage :  ./nazgul_fx.sh entree.wav sortie.ogg
#           ./nazgul_fx.sh entree.wav sortie.wav
#  Lot   :  for f in voix/*.wav; do ./nazgul_fx.sh "$f" "naz/$(basename "${f%.wav}").ogg"; done
#
#  Prérequis : ffmpeg compilé avec librubberband et libopus (ffmpeg -filters | grep rubberband).
#  Traitement hors ligne : les fichiers produits sont livrés tels quels dans l'appli.
# ============================================================================
set -euo pipefail

IN="$1"; OUT="$2"

# ---------------------------------------------------------------- DOSAGES ---
SR=${SR:-24000}              # fréquence d'échantillonnage de travail (Hz)

# 1. Hauteur et timbre
PITCH_ST=${PITCH_ST:--1.5}         # demi-tons (-1 à -2 conseillé). Les formants sont conservés.
TEMPO=${TEMPO:-1.0}             # 1.0 = rythme d'origine ; 0.9 = 10 % plus lent (voyelles allongées)

# 2. Nappe spectrale (réverbe inversée)
GHOST_DB=${GHOST_DB:--23}          # niveau de la nappe sous la voix (-22 à -25 dB conseillé)
GHOST_RT=${GHOST_RT:-2.6}          # longueur de la réverbe utilisée pour la nappe (s)
GHOST_LP=${GHOST_LP:-3200}         # la nappe est filtrée pour rester sombre (Hz)
PRE_MS=${PRE_MS:-450}            # place laissée avant la voix pour que la nappe « monte » (ms)

# 3. Réverbe « ruelle humide » (hall sombre)
ROOM_RT=${ROOM_RT:-1.35}          # durée de la réverbe (1.2 à 1.5 s)
ROOM_WET=${ROOM_WET:-0.15}         # part de réverbe dans le mélange (0.15 = 15 % au maximum)
ROOM_LP=${ROOM_LP:-4500}          # réverbe sombre : aigus coupés au-dessus de (Hz)
ROOM_PREDELAY=${ROOM_PREDELAY:-18}      # pré-délai (ms) : sépare la voix de sa réverbe, plus net

# 4. Clarté pédagogique
HPF=${HPF:-85}                # passe-haut (Hz)
PRES_F=${PRES_F:-4000}           # présence des consonnes (Hz)
PRES_DB=${PRES_DB:-2.5}           # boost de présence (+2 à +3 dB)
COMP_THR=${COMP_THR:--20}          # compression douce : seuil (dB)
COMP_RATIO=${COMP_RATIO:-2.5}        # rapport
LUFS=${LUFS:--16}              # volume final (LUFS, -16 = bien audible sur mobile)
TAIL=${TAIL:-0.5}              # silence gardé après la voix pour la queue de réverbe (s)
OPUS_KBPS=${OPUS_KBPS:-24}          # débit si la sortie est en .ogg
# ----------------------------------------------------------------------------

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
PR=$(awk -v s="$PITCH_ST" 'BEGIN{printf "%.5f", 2^(s/12)}')        # rapport de hauteur
GHOST_LIN=$(awk -v d="$GHOST_DB" 'BEGIN{printf "%.5f", 10^(d/20)}') # dB -> gain linéaire

# Réponses impulsionnelles synthétiques : bruit filtré sombre + décroissance exponentielle.
ir () { # $1 durée, $2 coupe-haut, $3 pré-délai ms, $4 fichier
  ffmpeg -loglevel error -y -f lavfi -i "anoisesrc=d=$1:c=pink:r=$SR:a=0.8:s=7" \
    -af "lowpass=f=$2,lowpass=f=$2,highpass=f=120,afade=t=out:st=0:d=$1:curve=exp,adelay=$3,afade=t=in:d=0.004" \
    -ac 1 "$4"
}
ir "$ROOM_RT"  "$ROOM_LP"  "$ROOM_PREDELAY" "$TMP/room.wav"
ir "$GHOST_RT" "$GHOST_LP" 0                "$TMP/ghost.wav"

# Si TEMPO = 1, rubberband ne fait que la hauteur.
RB="rubberband=pitch=$PR:tempo=$TEMPO:formant=preserved:pitchq=quality:transients=crisp:detector=soft:window=long"

# Étape 1 : voix nettoyée, plus grave (formants conservés), avec la place pour la nappe et la queue
ffmpeg -loglevel error -y -i "$IN" -af "aresample=$SR,aformat=channel_layouts=mono,
  silenceremove=start_periods=1:start_threshold=-45dB,
  areverse,silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.08,areverse,
  $RB,adelay=$PRE_MS,apad=pad_dur=$TAIL" -ar $SR -ac 1 "$TMP/voice.wav"

# Étape 2a : réverbe « ruelle » (100 % wet, dosée au mixage)
ffmpeg -loglevel error -y -i "$TMP/voice.wav" -i "$TMP/room.wav" -filter_complex \
  "[0:a][1:a]afir=dry=0:wet=1:gtype=gn,lowpass=f=$ROOM_LP" -ar $SR -ac 1 "$TMP/roomwet.wav"

# Étape 2b : nappe spectrale = voix inversée -> réverbe longue -> remise à l'endroit
ffmpeg -loglevel error -y -i "$TMP/voice.wav" -af areverse -ar $SR "$TMP/rev.wav"
ffmpeg -loglevel error -y -i "$TMP/rev.wav" -i "$TMP/ghost.wav" -filter_complex \
  "[0:a][1:a]afir=dry=0:wet=1:gtype=gn,areverse,lowpass=f=$GHOST_LP,highpass=f=200" -ar $SR -ac 1 "$TMP/ghostwet.wav"

# Étape 3 : mélange, puis clarté (passe-haut, présence, compression douce, volume constant)
ffmpeg -loglevel error -y -i "$TMP/voice.wav" -i "$TMP/roomwet.wav" -i "$TMP/ghostwet.wav" -filter_complex "
  [1:a]volume=$ROOM_WET[r];[2:a]volume=$GHOST_LIN[g];
  [0:a][r][g]amix=inputs=3:normalize=0:duration=first,
    highpass=f=$HPF,
    equalizer=f=$PRES_F:t=o:w=1:g=$PRES_DB,
    acompressor=threshold=${COMP_THR}dB:ratio=$COMP_RATIO:attack=8:release=160:knee=6:makeup=1,
    loudnorm=I=$LUFS:TP=-1.5:LRA=7,
    alimiter=limit=0.95" -ar $SR -ac 1 "$TMP/out.wav"

case "$OUT" in
  *.ogg|*.opus) ffmpeg -loglevel error -y -i "$TMP/out.wav" -c:a libopus -b:a ${OPUS_KBPS}k "$OUT" ;;
  *)            cp "$TMP/out.wav" "$OUT" ;;
esac
