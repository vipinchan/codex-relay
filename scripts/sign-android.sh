#!/usr/bin/env bash
set -euo pipefail

unsigned_apk=$1
signed_apk=$2
script_dir=$(cd -- "$(dirname -- "$0")" && pwd)
apksigner="$ANDROID_HOME/build-tools/36.0.0/apksigner"
node "$script_dir/android-build.mjs" validate

umask 077
keystore_dir=$(mktemp -d)
trap 'rm -rf -- "$keystore_dir"' EXIT
keystore="$keystore_dir/signing.jks"

if [[ $CODEX_RELAY_RELEASE_CHANNEL == preview ]]; then
  ANDROID_RELEASE_KEY_ALIAS=preview
  export ANDROID_RELEASE_STORE_PASSWORD
  ANDROID_RELEASE_STORE_PASSWORD=$(openssl rand -hex 24)
  export ANDROID_RELEASE_KEY_PASSWORD="$ANDROID_RELEASE_STORE_PASSWORD"
  keytool -genkeypair -noprompt -storetype PKCS12 -keystore "$keystore" \
    -storepass:env ANDROID_RELEASE_STORE_PASSWORD -alias "$ANDROID_RELEASE_KEY_ALIAS" \
    -dname "CN=Codex Relay Preview" -keyalg RSA -keysize 2048 -validity 365
else
  for name in ANDROID_RELEASE_KEYSTORE_BASE64 ANDROID_RELEASE_STORE_PASSWORD \
    ANDROID_RELEASE_KEY_ALIAS ANDROID_RELEASE_KEY_PASSWORD ANDROID_RELEASE_CERT_SHA256; do
    if [[ -z ${!name:-} ]]; then
      echo "::error::Missing android-release secret $name" >&2
      exit 1
    fi
  done
  node "$script_dir/android-build.mjs" validate-fingerprint
  printf '%s' "$ANDROID_RELEASE_KEYSTORE_BASE64" | base64 --decode > "$keystore"
  unset ANDROID_RELEASE_KEYSTORE_BASE64
fi

"$apksigner" sign --ks "$keystore" --ks-key-alias "$ANDROID_RELEASE_KEY_ALIAS" \
  --ks-pass env:ANDROID_RELEASE_STORE_PASSWORD --key-pass env:ANDROID_RELEASE_KEY_PASSWORD \
  --v4-signing-enabled false --out "$keystore_dir/signed.apk" "$unsigned_apk"
rm -f -- "$keystore"
unset ANDROID_RELEASE_STORE_PASSWORD ANDROID_RELEASE_KEY_PASSWORD ANDROID_RELEASE_KEY_ALIAS
node "$script_dir/android-build.mjs" verify-signed "$keystore_dir/signed.apk"
mkdir -p -- "$(dirname -- "$signed_apk")"
mv -- "$keystore_dir/signed.apk" "$signed_apk"
