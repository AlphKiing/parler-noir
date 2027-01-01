#!/bin/bash
# Fabrique l'APK sans Android Studio (Ubuntu) :
#   apt-get install -y --no-install-recommends aapt apksigner zipalign dalvik-exchange
#   KS=cle.keystore KS_PASS=... ./build.sh android-all.jar sortie.apk
# android-all.jar : org.robolectric:android-all:14-robolectric-10818077 (Maven Central).
# Garder la même clé d'une version à l'autre, sinon Android refuse la mise à jour.
set -euo pipefail
cd "$(dirname "$0")"; SDK=$(realpath "$1"); OUT=$(realpath -m "$2"); KS=$(realpath "$KS"); export KS_PASS
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir "$T/gen" "$T/cls"
aapt package -f -m -J "$T/gen" -M AndroidManifest.xml -S res -I "$SDK" -F "$T/a.apk"
javac -nowarn -Xlint:-options --release 8 -cp "$SDK" -d "$T/cls" $(find src "$T/gen" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$T/classes.dex" "$T/cls"
(cd "$T" && aapt add a.apk classes.dex >/dev/null)
zipalign -f -p 4 "$T/a.apk" "$OUT"
apksigner sign --ks "$KS" --ks-pass env:KS_PASS --key-pass env:KS_PASS --min-sdk-version 26 "$OUT"
apksigner verify --min-sdk-version 26 "$OUT"
