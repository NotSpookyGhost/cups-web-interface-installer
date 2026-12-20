# macOS on-demand installer

The installed and portable apps combine the Queue Defaults editor with a single native AppKit/WebKit window. There is no browser tab, background launch agent or login item. The launcher runs without root, and its bundled server listens on an automatically assigned loopback port. Closing the last window or using Quit requests shutdown. The launcher also owns a private socket that closes if the launcher is force-quit; the server stops when that socket closes.

The optional, one-time Installer launch is best effort. The postinstall helper only requests an app launch on the running startup volume when it detects a signed-in user, a GUI session and that user's Installer.app. It drops privileges before asking Launch Services to open the app. If skipped or unsuccessful, the install still completes and the app is available in Applications. No existing upstream LaunchAgent is registered, changed or removed.

## Build

Run `bash packaging/macos/build.sh` on a Mac with the Xcode Command Line Tools, Node 24/npm and the Go toolchain specified in go.mod. This builds universal installed and portable apps, an unsigned installer, a Portable ZIP and SHA-256 checksums. The build uses the C launcher and includes the postinstall helper for the one-time app launch. Sign with Developer ID and notarize before any broader rollout.

## Mac test checklist

1. Quit older copies. Install from USB using Installer and confirm the app opens once under the current user without opening a browser tab. Test a command-line installation separately; it should not open a window.
2. On a disposable queue, save a default, reopen the editor and confirm it persisted. Verify in a clean standard account's print dialog without a preset to check the queue-wide default.
3. Click the red close button. Confirm the app quits and its local server stops. Reopen it manually, then repeat with Command-Q and a Mac restart while the app is open. No force-quit prompt, auto-start or app-owned listener should remain after quit.
4. Test custom PPD and gzip PPD uploads, and export a mock log through the native Save As panel. Confirm the Portable app opens from USB, shows its orange icon and Portable title, quits fully and permits USB ejection.
5. Test both Mac architectures and a clean signed/notarized install before field rollout.

## Known-good historical installer

The [1.0.2 unsigned installer](https://github.com/NotSpookyGhost/cups-web-interface/releases/tag/v1.0.2) passed a Mac restart test and was kept byte for byte. SHA-256:

```
53731845635067bf2715b9dbfe7880f36d100b60458922604c977eda666f2056
```

That package uses the original browser workflow. Its exact C launcher source and provenance are preserved on [the 1.0.2 branch](https://github.com/NotSpookyGhost/cups-web-interface/tree/macos-on-demand-1.0.2/packaging/macos); the current build script does not reproduce it.
