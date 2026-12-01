#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077

fail() {
  printf '::error::%s\n' "$1" >&2
  exit 1
}

require_values() {
  local name value missing=0
  for name in "$@"; do
    value=${!name:-}
    if [[ -z ${value//[[:space:]]/} ]]; then
      printf '::error::Configure %s in the fork-release environment.\n' "$name" >&2
      missing=1
    fi
  done
  [[ "$missing" == 0 ]] || exit 1
}

verify_team_id() {
  [[ ${APPLE_TEAM_ID:-} =~ ^[A-Z0-9]{10}$ ]] || fail 'APPLE_TEAM_ID must be a 10-character Apple Developer Team ID.'
}

verify_notary_inputs() {
  require_values APPLE_API_KEY_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER
  [[ "$APPLE_API_KEY_ID" =~ ^[A-Za-z0-9]{10,}$ ]] || fail 'APPLE_API_KEY_ID must be an App Store Connect API Key ID.'
  [[ "$APPLE_API_ISSUER" =~ ^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$ ]] ||
    fail 'APPLE_API_ISSUER must be the App Store Connect Team API issuer UUID.'
}

verify_developer_id() {
  local target=$1 details requirement runtime_flags='flags=0x[[:xdigit:]]+\(([^)]*,)?runtime[,)]'
  shift
  # Apple TN3127 distinguishes Developer ID Application from other Apple certificates.
  requirement="anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$APPLE_TEAM_ID\""
  codesign --verify --strict -R "=$requirement" "$@" "$target"
  details=$(codesign --display --verbose=4 "$target" 2>&1)
  [[ "$details" == *$'\nTimestamp='* ]] || fail "Missing secure signature timestamp for $target"
  if [[ "$target" == *.app ]]; then
    [[ "$details" =~ $runtime_flags ]] ||
      fail "Missing hardened runtime for $target"
  fi
}

cleanup() {
  if [[ -n ${keychain:-} ]] && ! security delete-keychain "$keychain" >/dev/null 2>&1; then
    printf '::warning::Could not delete the temporary signing keychain via security. Removing its directory.\n' >&2
  fi
  rm -rf "$private_dir"
}

make_private_dir() {
  private_dir=$(mktemp -d "${RUNNER_TEMP:?}/fork-mac-signing.XXXXXX")
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

package_and_sign() {
  require_values CSC_LINK CSC_KEY_PASSWORD
  make_private_dir
  if ! printf '%s' "$CSC_LINK" | base64 -D > "$private_dir/identity.p12" 2>/dev/null; then
    fail 'CSC_LINK must contain the base64-encoded Developer ID Application .p12.'
  fi
  unset CSC_LINK

  local keychain_password identities identity
  local -a matches
  keychain="$private_dir/signing.keychain-db"
  keychain_password=$(openssl rand -hex 32)
  security create-keychain -p "$keychain_password" "$keychain"
  security unlock-keychain -p "$keychain_password" "$keychain" >/dev/null
  security set-keychain-settings -lut 7200 "$keychain"
  if ! security import "$private_dir/identity.p12" -f pkcs12 -k "$keychain" -P "$CSC_KEY_PASSWORD" -T /usr/bin/codesign >/dev/null 2>&1; then
    fail 'Could not import the Developer ID .p12. Check CSC_LINK, CSC_KEY_PASSWORD, and the exported private key.'
  fi
  rm -f "$private_dir/identity.p12"
  unset CSC_KEY_PASSWORD
  security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" >/dev/null
  unset keychain_password

  identities=$(security find-identity -v -p codesigning "$keychain")
  # Limit selection to one usable Developer ID Application identity from this team in this keychain.
  matches=()
  while IFS= read -r identity; do
    matches+=("$identity")
  done < <(printf '%s\n' "$identities" | awk -v team="$APPLE_TEAM_ID" '
    $3 == "\"Developer" && $4 == "ID" && $5 == "Application:" && $NF == "(" team ")\"" {print toupper($2)}
  ')
  [[ ${#matches[@]} == 1 && ${matches[0]} =~ ^[A-F0-9]{40}$ ]] ||
    fail 'The .p12 must contain one valid Developer ID Application identity for APPLE_TEAM_ID. Check the team, private key, and certificate expiration.'

  CSC_KEYCHAIN="$keychain" CSC_NAME="${matches[0]}" pnpm exec electron-builder \
    --config config/electron-builder.config.cjs --mac dmg --arm64 --publish never \
    --config.directories.output="$RUNNER_TEMP/fork-release-build"
  verify_developer_id "$RUNNER_TEMP/fork-release-build/mac-arm64/Orca.app" --deep
  codesign --sign "${matches[0]}" --keychain "$keychain" --timestamp "$dmg"
  verify_developer_id "$dmg"
}

notarize() {
  verify_notary_inputs
  verify_developer_id "$dmg"
  make_private_dir
  local api_key="$private_dir/AuthKey.p8" id status
  if ! printf '%s' "$APPLE_API_KEY_BASE64" | base64 -D > "$api_key" 2>/dev/null ||
    ! openssl pkey -in "$api_key" -passin pass: -noout >/dev/null 2>&1; then
    fail 'APPLE_API_KEY_BASE64 must contain the base64-encoded App Store Connect Team API .p8.'
  fi
  unset APPLE_API_KEY_BASE64
  local -a auth=(--key "$api_key" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER")
  unset APPLE_API_KEY_ID APPLE_API_ISSUER
  if ! xcrun notarytool submit "$dmg" "${auth[@]}" --output-format json > "$private_dir/submission.json" 2>/dev/null; then
    fail 'Apple submission failed. Check the Team API key, issuer, access, and Apple service status. Check notarytool history before retrying.'
  fi
  id=$(plutil -extract id raw -o - "$private_dir/submission.json" 2>/dev/null) ||
    fail 'Apple did not return a notarization submission ID. Check notarytool history before retrying.'
  [[ "$id" =~ ^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$ ]] ||
    fail 'Apple did not return a valid notarization submission ID.'
  printf 'Apple notarization submission %s\n' "$id"
  if ! xcrun notarytool wait "$id" "${auth[@]}" --timeout 30m --output-format json > "$private_dir/result.json" 2>/dev/null; then
    fail "Apple notarization check failed for $id. Check notarytool info and log before retrying."
  fi
  status=$(plutil -extract status raw -o - "$private_dir/result.json" 2>/dev/null) ||
    fail "Apple did not return a status for submission $id. Check notarytool info and log."
  [[ "$status" == Accepted ]] || fail "Apple did not accept submission $id. Check notarytool info and log."
  rm -f "$api_key"

  xcrun stapler staple "$dmg"
}

case ${1:-} in
  preflight)
    require_values CSC_LINK CSC_KEY_PASSWORD APPLE_TEAM_ID APPLE_API_KEY_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER
    verify_team_id
    verify_notary_inputs
    ;;
  package|notarize|verify-dmg|verify-app)
    verify_team_id
    dmg="${RUNNER_TEMP:?}/fork-release-build/orca-macos-arm64.dmg"
    case "$1" in
      package) package_and_sign ;;
      notarize) notarize ;;
      verify-dmg)
        xcrun stapler validate "$dmg"
        verify_developer_id "$dmg"
        spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg"
        ;;
      verify-app)
        verify_developer_id "${2:?}" --deep
        spctl --assess --type execute --verbose=2 "$2"
        ;;
    esac
    ;;
  *) fail 'Expected preflight, package, notarize, verify-dmg, or verify-app.' ;;
esac
