# Send to Orca

Send the active Chrome page to the Orca desktop from the extension's toolbar popup. The destination is saved in the Chrome profile. Choose **Open in current workspace**, **Global Bookmarks**, or the name of a Group or Project, then click **Send to Orca**. Chrome shares the page title and URL after that click.

## Install the release candidate

The native receiver supports macOS and Linux and requires Node.js 18 or later. Keep this folder in a stable location after extracting it from the fork source archive.

1. Open a compatible Orca desktop build.
2. In Chrome, open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select this folder's `extension` subfolder.
3. Register the native receiver from this folder.

   ```sh
   node install.mjs
   ```

The installer uses Chrome and Orca's default local application data directories. For separate app instances or Chrome for Testing, use the paths from Orca's Dev instance output and Chrome's `chrome://version` respectively. Pass Chrome's user data directory, which normally contains the profile directory `Default`.

```sh
node install.mjs --chrome-data "/path/to/chrome-user-data" --orca-data "/path/to/orca-user-data"
```

The installer writes a manifest and launcher named `com.thonra.orca_capture` in the selected Chrome data directory's `NativeMessagingHosts` folder. The manifest permits the extension ID derived from the public key in `extension/manifest.json`. The launcher contacts the selected Orca instance over its existing authenticated local runtime socket. Rerun installation after moving the source folder or to set a different Orca data directory.

If the extension says the receiver is unavailable, verify the installer paths and open the matching Orca build. A removed Group or Project requires a new destination. If Orca cannot confirm a request, check the destination before retrying. To uninstall, remove the extension from Chrome and delete the two files the installer created.

[Chrome activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Chrome native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
