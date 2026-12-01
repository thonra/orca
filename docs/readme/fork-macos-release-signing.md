# Sign a fork macOS release

Fork Release distributes an Apple Silicon DMG through GitHub Releases. The `developer-id` option signs the app and bundled code with hardened runtime, signs the assembled DMG, and submits the DMG to Apple once. After acceptance, the workflow staples the DMG and copies its app to a writable directory for the CLI smoke check. It staples the accepted submission's nested app ticket to that copy, creates the updater ZIP, and independently verifies the extracted app's ticket, signing team, code hash, architecture, bundle ID, and source commit. It generates `latest-mac.yml` and `SHA256SUMS` from the final assets and uploads them with the DMG, ZIP, and source archive to a draft for manual publication. [Apple distribution packaging](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution) · [electron-builder 26 signing](https://www.electron.build/v26/docs/features/code-signing/)

## Update compatibility

- Install the first updater-enabled Developer ID build from its DMG. Fork 0.9.1 and ad hoc builds use DMG replacement. Keep the Developer ID Team and bundle identifier `com.stablyai.orca` across releases so ShipIt can verify and replace the installed app while retaining its profile.
- Give each release a higher fork `X.Y.Z`. The updater compares that version and reads only the validated manifest and arm64 ZIP for a published `f-X.Y.Z-<12 hex>` tag in `thonra/orca`. A partially uploaded or invalid update is retried without switching release repositories. The ZIP download cache uses `thonra-orca-updater`.
- Electron package metadata, bundle marketing version, plugin engine, CLI, and daemon retain the embedded upstream compatibility version. The Electron-backed MacUpdater adapter supplies the fork version for update ordering. The local electron-updater patch enables its normal HTTP executor for this adapter. Review that patch when updating the dependency.
- Developer ID in-app updates are for the interactive desktop app. Headless `orca serve` uses manual DMG replacement, including supervised servers with a team force-update policy. The serve supervisor verifies the embedded upstream version across restart.
- In the desktop app, local automatic-update and delay settings apply, along with team stable-channel, force-update, and delay settings. A team RC channel or minimum version requires an upstream release policy and blocks the fork check. Fork builds use stable checks without upstream nudges, emergency floors, pinned builds, or local build switching.

## Set up the owner's Apple account

1. On a Mac you control, use Keychain Access to create a certificate signing request (CSR). As the Apple Developer Program Account Holder, use that CSR to issue a **Developer ID Application** certificate. Import the downloaded `.cer` on the same Mac so it pairs with the CSR's private key. In **My Certificates**, select that signing identity and export it as a password-protected `.p12`. [Create a CSR](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/) · [Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) · [Export a signing identity](https://developer.apple.com/documentation/xcode/sharing-your-teams-signing-certificates)
2. In App Store Connect, go to **Users and Access → Integrations → App Store Connect API → Team Keys**. Have the Account Holder request API access if needed. Generate a dedicated **Team** key for notarization with the minimum access your team needs. Download the private `.p8` when the key is created and record its **Key ID** and the **Issuer ID**. Individual API keys cannot use `notarytool`. [Apple API key setup](https://developer.apple.com/documentation/AppStoreConnectAPI/creating-api-keys-for-app-store-connect-api)
3. Copy the 10-character **Team ID** from **Membership details** in the Apple Developer account that issued the signing certificate. The Team ID and App Store Connect Issuer ID are separate values. [Find your Team ID](https://developer.apple.com/help/glossary/team-id/)

## Configure the GitHub Environment

In `thonra/orca`, open **Settings → Environments → fork-release**. Keep its deployment branch rule limited to the branch `main`. Add these values under **Environment secrets** and **Environment variables**. Keep the private key files and export password in your credential store. [GitHub Environment settings](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

| Where    | Name                   | Value                                                     |
| -------- | ---------------------- | --------------------------------------------------------- |
| Secret   | `CSC_LINK`             | Single-line base64 of the Developer ID Application `.p12` |
| Secret   | `CSC_KEY_PASSWORD`     | Password set when exporting the `.p12`                    |
| Secret   | `APPLE_API_KEY_BASE64` | Single-line base64 of the Team API key `.p8`              |
| Secret   | `APPLE_API_KEY_ID`     | Team API key's Key ID                                     |
| Secret   | `APPLE_API_ISSUER`     | App Store Connect Issuer ID UUID                          |
| Variable | `APPLE_TEAM_ID`        | Apple Developer Team ID                                   |

On the Mac holding the files, `base64 -i DeveloperID.p12 | tr -d '\n' | pbcopy` copies the encoded identity without printing it. Do the same for `AuthKey_<KEY_ID>.p8` and clear the clipboard after entering the secrets. Keep these values out of repository-wide secrets, chat, and release notes. The signing job imports the `.p12` into a temporary keychain and passes that keychain to electron-builder. The separate notarization step uses a temporary `.p8` file. Both steps clean up their temporary files.

## Rehearse before publishing

1. Once this workflow is on fork `main`, run **Fork Release** with a fresh version, `create_draft=true`, and `macos_signing=developer-id`. Use the resulting draft for a rehearsal and leave it unpublished while you verify it. The source-only run with `create_draft=false` stays credential-free. [Run Fork Release](https://github.com/thonra/orca/actions/workflows/fork-release.yml)
2. Confirm the workflow passed and the draft targets the exact commit in its notes. Download the draft assets together on an Apple Silicon test Mac. In the download directory, run the checks below with the actual DMG name. The signature details should show a Developer ID Application authority, the expected Team ID, and a secure timestamp.

   ```sh
   dmg='f-<version>-<upstream-short-sha>-macos-arm64.dmg'
   shasum -a 256 -c SHA256SUMS
   xcrun stapler validate "$dmg"
   codesign --verify --strict "$dmg"
   codesign --display --verbose=4 "$dmg"
   spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg"
   ```

3. Install the downloaded app on the test Mac and launch it normally. Check `codesign --verify --deep --strict /Applications/Orca.app` and `spctl --assess --type execute --verbose=2 /Applications/Orca.app`. Exercise a terminal session. An existing installation may ask again for Keychain or privacy permissions when its signing team changes. Publish only after reviewing the target commit, assets, release notes, and rehearsal results. [Apple distribution testing](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution)

4. Rehearse an in-place update with two updater-enabled versions signed by the same Team on an isolated Mac. The normal update check sees published releases. Use a controlled feed fixture for unpublished assets. Install the older DMG, download the newer update, restart through Orca, and confirm the fork version advanced and the same profile reopened. DMG smoke tests and draft artifact checks cover the bundle through extraction. ShipIt staging, replacement, and relaunch require the signed pair.

The older local arm64 fallback produced an explicitly ad hoc release when hosted qualification had no runner. A Developer ID run requires the Actions-built, signed and stapled DMG. If hosted arm64 qualification is unavailable, wait for or retry the hosted job. For an intentional legacy release, the `ad-hoc` option records its signing status in the draft notes. [Previous local build provenance](https://github.com/thonra/orca/releases/tag/f-0.9.0-51f7e1121301)

## Troubleshoot a failed draft build

- **Missing settings or identity import failed.** Check the environment names, single-line base64, export password, and whether the `.p12` has both the certificate and its private key. A certificate must match `APPLE_TEAM_ID` and be valid at signing time. Issue a new Developer ID Application identity when the current one expires and replace both `.p12` secrets. [Developer ID expiration](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/)
- **Developer ID probe failed.** The runner tests the imported identity on a temporary Mach-O before packaging. Check the reported stage for keychain search-list or private key access, certificate chain, or timestamp service failures. If the runner lacks the Apple Developer ID G2 intermediate, the workflow fetches Apple's pinned public certificate and verifies it with system trust before importing it into the temporary keychain. [Apple code signing certificates](https://developer.apple.com/documentation/technotes/tn3161-inside-code-signing-certificates/) · [Apple PKI](https://www.apple.com/certificateauthority/)
- **Apple authentication or service failure.** Check the Team key, the corresponding Key ID and issuer, revocation, and Apple service status. For an ambiguous submission failure, use `xcrun notarytool history` with the same Team API credentials from your Mac before retrying. [Apple Developer system status](https://developer.apple.com/system-status/) · [Apple notarytool workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)
- **Submission rejected or still processing.** The installer job allows 80 minutes. Fork Release waits for at most 60 minutes and stops polling around minute 70 of the job to leave time for status lookup, stapling, and verification. The notarization step records the submission ID in its log and run summary. If the wait yields no terminal status, the workflow looks up that same submission once. Only `Accepted` permits stapling. If Apple returns `Invalid` or `Rejected`, the workflow prints available signing issues. A timeout can leave the submission processing at Apple. [Apple notarization troubleshooting](https://developer.apple.com/documentation/security/resolving-common-notarization-issues)

To query an existing submission, run **Fork Notary Status** on fork `main` with its UUID. The workflow uses the existing `fork-release` Team API key and reports the ID and Apple status in the **Look up Apple notarization status** step. The query only reads status. For a complete rejection log, use `xcrun notarytool log <submission-id>` with the same Team API credentials. [Run Fork Notary Status](https://github.com/thonra/orca/actions/workflows/fork-notary-status.yml)
