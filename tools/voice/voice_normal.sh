#!/usr/bin/env bash
# Finition de la voix normale du tuteur : $1 entrée wav, $2 sortie ogg
# Rythme B (voyelles allongées de 10 %), clarté sur haut-parleur de téléphone, volume constant.
set -euo pipefail
TEMPO=${TEMPO:-0.9}; HPF=${HPF:-85}; PRES_DB=${PRES_DB:-1.5}; LUFS=${LUFS:--16}; OPUS_KBPS=${OPUS_KBPS:-20}
ffmpeg -loglevel error -y -i "$1" -af "aresample=24000,aformat=channel_layouts=mono,
  silenceremove=start_periods=1:start_threshold=-45dB,
  areverse,silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.12,areverse,
  rubberband=tempo=$TEMPO:formant=preserved:pitchq=quality:transients=crisp:detector=soft:window=long,
  afade=t=in:d=0.01,apad=pad_dur=0.15,
  highpass=f=$HPF,equalizer=f=4000:t=o:w=1:g=$PRES_DB,
  acompressor=threshold=-20dB:ratio=2:attack=8:release=160:knee=6,
  loudnorm=I=$LUFS:TP=-1.5:LRA=7" -ar 24000 -ac 1 -c:a libopus -b:a ${OPUS_KBPS}k -application voip "$2"
