#!/usr/bin/env bash
# Sign the Recipe Rally release AAB with the release keystore.
#
# jarsigner will prompt for the keystore password (typed, not echoed).
# The password is never written to any file by this script — it lives only
# in your password manager (see files/play-store-setup-guide.md §2).
#
# Usage: ./android/sign-aab.sh   (run from ported-app/)
set -euo pipefail
cd "$(dirname "$0")"

AAB="app/build/outputs/bundle/release/app-release.aab"
KEYSTORE="recipe-rally-release.jks"
ALIAS="recipe-rally"

if [ ! -f "$AAB" ]; then
  echo "AAB not found: $AAB — run ./gradlew bundleRelease first."
  exit 1
fi
if [ ! -f "$KEYSTORE" ]; then
  echo "Keystore not found: $KEYSTORE — create it per the setup guide section 2a."
  exit 1
fi

jarsigner -verbose -sigalg SHA256withRSA -digestalg SHA-256 \
  -keystore "$KEYSTORE" "$AAB" "$ALIAS"

jarsigner -verify "$AAB" && echo "Signed and verified: $AAB"
