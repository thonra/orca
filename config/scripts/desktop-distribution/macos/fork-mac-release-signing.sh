#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
uuid_pattern='^[[:xdigit:]]{8}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{4}-[[:xdigit:]]{12}$'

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
  [[ "$APPLE_API_ISSUER" =~ $uuid_pattern ]] ||
    fail 'APPLE_API_ISSUER must be the App Store Connect Team API issuer UUID.'
}

verify_developer_id() {
  local target=$1 hardened_runtime=$2 details requirement runtime_flags='flags=0x[[:xdigit:]]+\(([^)]*,)?runtime[,)]'
  shift 2
  # Apple TN3127 distinguishes Developer ID Application from other Apple certificates.
  requirement="anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$APPLE_TEAM_ID\""
  codesign --verify --strict -R "=$requirement" "$@" "$target" ||
    fail "Invalid Developer ID signature for $target"
  details=$(codesign --display --verbose=4 "$target" 2>&1) ||
    fail "Could not read the signature for $target"
  [[ "$details" == *$'\nTimestamp='* ]] || fail "Missing secure signature timestamp for $target"
  if [[ "$hardened_runtime" == true ]]; then
    [[ "$details" =~ $runtime_flags ]] ||
      fail "Missing hardened runtime for $target"
  fi
}

cleanup() {
  local status=$? cleanup_failed=0
  if [[ -n ${keychain:-} ]] && ! security delete-keychain "$keychain" >/dev/null 2>&1; then
    printf '::error::Could not delete the temporary signing keychain via security.\n' >&2
    cleanup_failed=1
  fi
  if [[ ${restore_keychains:-} == 1 ]] &&
    ! security list-keychains -d user -s ${original_keychains[@]+"${original_keychains[@]}"} >/dev/null 2>&1; then
    printf '::error::Could not restore the runner keychain search list.\n' >&2
    cleanup_failed=1
  fi
  if ! rm -rf "$private_dir"; then
    printf '::error::Could not remove the temporary signing directory.\n' >&2
    cleanup_failed=1
  fi
  if [[ "$status" == 0 ]]; then
    status=$cleanup_failed
  fi
  exit "$status"
}

make_private_dir() {
  private_dir=$(mktemp -d "${RUNNER_TEMP:?}/fork-mac-signing.XXXXXX")
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

save_keychain_search_list() {
  local entry entries quoted_path='^[[:space:]]*"(.+)"[[:space:]]*$'
  entries=$(security list-keychains -d user 2>/dev/null) ||
    fail 'Could not read the runner keychain search list.'
  original_keychains=()
  while IFS= read -r entry; do
    if [[ -n "$entry" ]]; then
      [[ "$entry" =~ $quoted_path ]] || fail 'Unexpected runner keychain search list format.'
      original_keychains+=("${BASH_REMATCH[1]}")
    fi
  done < <(printf '%s\n' "$entries")
  restore_keychains=1
}

ensure_developer_id_intermediate() {
  local certificate="$private_dir/DeveloperIDG2CA.cer"
  local fingerprint=f16cd3c54c7f83cea4bf1a3e6a0819c8aaa8e4a1528fd144715f350643d2df3a
  if security find-certificate -a -Z -c 'Developer ID Certification Authority' 2>/dev/null |
    awk -v expected="$fingerprint" '$1 == "SHA-256" && $2 == "hash:" && tolower($3) == expected { found = 1 } END { exit !found }'; then
    return
  fi

  # Apple PKI publishes this intermediate. System anchors still determine trust.
  curl --proto '=https' --tlsv1.2 -fsS --connect-timeout 10 --max-time 30 \
    https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer -o "$certificate" ||
    fail 'Could not download the Apple Developer ID G2 intermediate.'
  printf '%s  %s\n' "$fingerprint" "$certificate" | shasum -a 256 -c >/dev/null 2>&1 ||
    fail 'The Apple Developer ID G2 intermediate did not match its pinned SHA-256.'
  security verify-cert -q -c "$certificate" -p basic >/dev/null 2>&1 ||
    fail 'The system could not validate the Apple Developer ID G2 intermediate.'
  security import "$certificate" -t cert -f x509 -k "$keychain" >/dev/null 2>&1 ||
    fail 'Could not import the Apple Developer ID G2 intermediate into the temporary keychain.'
}

probe_signing_identity() {
  local identity=$1 probe="$private_dir/signing-probe" log="$private_dir/probe.log"
  cp /usr/bin/true "$probe"
  # Match the standalone helper signing options used by afterPack.
  if ! codesign --force --sign "$identity" --keychain "$keychain" --options runtime --timestamp "$probe" > "$log" 2>&1; then
    if grep -qi 'timestamp' "$log"; then
      fail 'Developer ID probe failed to obtain a secure timestamp. Check the Apple timestamp service.'
    elif grep -qi 'build chain' "$log"; then
      fail 'Developer ID probe could not build the signing certificate chain.'
    elif grep -Eqi 'could not be found in the keychain|interaction is not allowed|errSecInternalComponent' "$log"; then
      fail 'Developer ID probe could not use the signing identity. Check the keychain search list, private key access, and certificate chain.'
    fi
    fail 'Developer ID probe failed while signing the scratch Mach-O.'
  fi
  if ! (verify_developer_id "$probe" true) > "$log" 2>&1; then
    fail 'Developer ID probe signature failed verification. Check the team, certificate chain, hardened runtime, and secure timestamp.'
  fi
  printf '%s\n' 'Developer ID probe passed signature, team, hardened runtime, and timestamp verification.'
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
  save_keychain_search_list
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
  security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" >/dev/null 2>&1 ||
    fail 'Could not authorize Apple code signing tools to use the temporary private key.'
  unset keychain_password

  # codesign uses the search list to construct the chain even with --keychain.
  security list-keychains -d user -s "$keychain" ${original_keychains[@]+"${original_keychains[@]}"} >/dev/null 2>&1 ||
    fail 'Could not add the temporary signing keychain to the runner search list.'
  ensure_developer_id_intermediate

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

  probe_signing_identity "${matches[0]}"
  CSC_KEYCHAIN="$keychain" CSC_NAME="${matches[0]}" pnpm exec electron-builder \
    --config config/electron-builder.config.cjs --mac dmg --arm64 --publish never \
    --config.directories.output="$RUNNER_TEMP/fork-release-build"
  verify_developer_id "$RUNNER_TEMP/fork-release-build/mac-arm64/Orca.app" true --deep
  codesign --sign "${matches[0]}" --keychain "$keychain" --timestamp "$dmg"
  verify_developer_id "$dmg" false
}

prepare_notary_auth() {
  verify_notary_inputs
  make_private_dir
  local api_key="$private_dir/AuthKey.p8"
  if ! printf '%s' "$APPLE_API_KEY_BASE64" | base64 -D > "$api_key" 2>/dev/null ||
    ! openssl pkey -in "$api_key" -passin pass: -noout >/dev/null 2>&1; then
    fail 'APPLE_API_KEY_BASE64 must contain the base64-encoded App Store Connect Team API .p8.'
  fi
  unset APPLE_API_KEY_BASE64
  notary_auth=(--key "$api_key" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER")
  unset APPLE_API_KEY_ID APPLE_API_ISSUER
  notarytool=$(xcrun --find notarytool 2>/dev/null) || fail 'Could not locate Xcode notarytool.'
}

run_notarytool() {
  local seconds=$1
  shift
  # Bound the process as well as notarytool's polling window.
  /usr/bin/perl -e 'alarm shift; exec @ARGV or exit 127' "$seconds" "$notarytool" "$@" "${notary_auth[@]}"
}

read_notary_status() {
  jq -ers --arg id "$1" '
    select(length == 1) | .[0] |
    select((.id | ascii_downcase) == ($id | ascii_downcase)) | .status |
    select(. == "Accepted" or . == "In Progress" or . == "Invalid" or . == "Rejected")
  ' "$2" 2>/dev/null
}

query_notary_status() {
  local id=$1 status error_log="$private_dir/info.stderr"
  if ! run_notarytool 60 info "$id" --output-format json > "$private_dir/info.json" 2> "$error_log"; then
    if grep -Eqi 'unauthori[sz]ed|forbidden|invalid credentials|HTTP.*40[13]' "$error_log"; then
      fail "Apple status lookup failed for $id due to authorization. Check the Team API key and access to this submission."
    elif grep -Eqi 'timed? ?out|network|connection|resolve host' "$error_log"; then
      fail "Apple status lookup failed for $id due to a network error. The Apple verdict is unknown."
    fi
    fail "Could not query Apple status for $id. The Apple verdict is unknown."
  fi
  status=$(read_notary_status "$id" "$private_dir/info.json") ||
    fail "Apple returned an unrecognized status response for $id. The Apple verdict is unknown."
  printf '%s\n' "$status"
}

report_notary_rejection() {
  local id=$1 log="$private_dir/notary-log.json"
  if run_notarytool 60 log "$id" > "$log" 2>/dev/null &&
    jq -ce '
      def clipped: if type == "string" then .[0:512] else null end;
      {statusCode: (if (.statusCode | type) == "number" then .statusCode else null end),
       statusSummary: (.statusSummary | clipped),
       issues: [(.issues // [])[:20][] | {severity: (.severity | clipped), path: (.path | clipped), message: (.message | clipped)}]}
    ' "$log" 2>/dev/null; then
    return
  fi
  printf '%s\n' "::warning::Apple rejection details were unavailable for $id. Use notarytool log with the same submission ID."
}

notary_status() {
  local id=$1 status
  [[ "$id" =~ $uuid_pattern ]] || fail 'The Apple notarization submission ID must be a UUID.'
  prepare_notary_auth
  status=$(query_notary_status "$id") || exit 1
  jq -cn --arg id "$id" --arg status "$status" '{id: $id, status: $status}'
}

notarize() {
  local id status wait_seconds
  [[ ${NOTARY_WAIT_UNTIL:-} =~ ^[1-9][0-9]{9}$ ]] ||
    fail 'The Lambda release did not supply a valid notarization deadline.'
  verify_developer_id "$dmg" false
  prepare_notary_auth
  wait_seconds=$((NOTARY_WAIT_UNTIL - $(date +%s)))
  (( wait_seconds > 0 )) || fail 'The notarization budget elapsed before submission.'
  if ! run_notarytool "$wait_seconds" submit "$dmg" --output-format json > "$private_dir/submission.json" 2>/dev/null; then
    fail 'Apple submission failed. Check the Team API key, issuer, access, and Apple service status. Check notarytool history before retrying.'
  fi
  id=$(plutil -extract id raw -o - "$private_dir/submission.json" 2>/dev/null) ||
    fail 'Apple did not return a notarization submission ID. Check notarytool history before retrying.'
  [[ "$id" =~ $uuid_pattern ]] ||
    fail 'Apple did not return a valid notarization submission ID.'
  printf 'Apple notarization submission %s\n' "$id"
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
    printf 'Apple notarization submission `%s`\n' "$id" >> "$GITHUB_STEP_SUMMARY"
  fi

  wait_seconds=$((NOTARY_WAIT_UNTIL - $(date +%s)))
  if (( wait_seconds > 3600 )); then wait_seconds=3600; fi
  status=
  if (( wait_seconds > 0 )); then
    if ! run_notarytool "$((wait_seconds + 10))" wait "$id" --timeout "${wait_seconds}s" --output-format json > "$private_dir/result.json" 2>/dev/null; then
      printf 'Notarytool wait ended with an error for %s. Checking the Apple status.\n' "$id"
    fi
    status=$(read_notary_status "$id" "$private_dir/result.json") || status=
  fi
  if [[ -z "$status" || "$status" == 'In Progress' ]]; then
    status=$(query_notary_status "$id") || exit 1
  fi
  printf 'Apple notarization status for %s: %s\n' "$id" "$status"
  case "$status" in
    Accepted) ;;
    Invalid|Rejected)
      report_notary_rejection "$id"
      fail "Apple returned $status for submission $id."
      ;;
    'In Progress') fail "Apple is still processing submission $id. Use Lambda Notary Status to check it later." ;;
  esac
  rm -f "$private_dir/AuthKey.p8"

  xcrun stapler staple "$dmg"
}

case ${1:-} in
  preflight)
    require_values CSC_LINK CSC_KEY_PASSWORD APPLE_TEAM_ID APPLE_API_KEY_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER
    verify_team_id
    verify_notary_inputs
    ;;
  status) notary_status "${2:-}" ;;
  package|notarize|verify-dmg|verify-app)
    verify_team_id
    dmg="${RUNNER_TEMP:?}/fork-release-build/orca-macos-arm64.dmg"
    case "$1" in
      package) package_and_sign ;;
      notarize) notarize ;;
      verify-dmg)
        xcrun stapler validate "$dmg"
        verify_developer_id "$dmg" false
        spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg"
        ;;
      verify-app)
        verify_developer_id "${2:?}" true --deep
        spctl --assess --type execute --verbose=2 "$2"
        ;;
    esac
    ;;
  *) fail 'Expected preflight, package, notarize, status, verify-dmg, or verify-app.' ;;
esac
