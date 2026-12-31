# CUPS Web UI for macOS

Set printer defaults, apply presets and print a test page. Both editions run on demand. Closing the app stops its local server, not macOS printing.

## Download 1.1.0

| Edition | Best for | Download |
| --- | --- | --- |
| **Portable** | Configuring one printer at a time from a USB drive. No installation. | [Portable ZIP](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/download/v1.1.0/CUPS-Web-UI-1.1.0-Portable-Unsigned.zip) |
| **Installed** | Managing multiple queues, setting bulk defaults and diagnosing print jobs. | [Mac installer](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/download/v1.1.0/CUPS-Web-UI-1.1.0-Release-Unsigned.pkg) |

**macOS 14 or later · Intel and Apple Silicon.** Both packages are unsigned and not notarized.

[Release notes](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.1.0) · [SHA-256 checksums](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/download/v1.1.0/SHA256SUMS.txt) · [Illustrated PDF guide](./docs/portable/CUPS-Portable-Quick-Guide.pdf)

## Portable quick start

1. Extract the ZIP on Windows or macOS. Copy the entire **CUPS Web UI Portable.app** to a writable USB drive. If you're upgrading, keep `CUPS Web UI Presets.json` beside the app.
2. On the Mac, open the app from the drive and click the printer you want to configure.
3. Click **Apply** beside a preset, or change the settings manually and click **Save Defaults**. Wait for confirmation.
4. Click **Test print** and check the output. Quit the app, then eject the drive.

Portable follows the Mac's light or dark appearance. It clears conflicting settings for the signed-in user only for the options you apply. If the queue already has the right value, choose **Use queue default** and save.

## Portable walkthrough

Click any screenshot to enlarge it. These images show an earlier version. In 1.1.0, clicking the printer row opens its settings directly.

<table>
  <tr>
    <td width="50%" valign="top"><a href="./docs/portable/step-01.png"><img src="./docs/portable/step-01.png" alt="Extract the ZIP file." width="100%"></a><br><strong>1.</strong> Extract the ZIP file.</td>
    <td width="50%" valign="top"><a href="./docs/portable/step-02.png"><img src="./docs/portable/step-02.png" alt="Open the extracted folder." width="100%"></a><br><strong>2.</strong> Open the extracted folder.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="./docs/portable/step-03.png"><img src="./docs/portable/step-03.png" alt="Copy the .app folder." width="100%"></a><br><strong>3.</strong> Copy the .app folder.</td>
    <td width="50%" valign="top"><a href="./docs/portable/step-04.png"><img src="./docs/portable/step-04.png" alt="Paste it onto the USB drive and eject it." width="100%"></a><br><strong>4.</strong> Paste it onto the USB drive and eject it.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="./docs/portable/step-05.png"><img src="./docs/portable/step-05.png" alt="Open the app on the Mac." width="100%"></a><br><strong>5.</strong> Open the app on the Mac.</td>
    <td width="50%" valign="top"><a href="./docs/portable/step-06.png"><img src="./docs/portable/step-06.png" alt="Select Default options for your printer." width="100%"></a><br><strong>6.</strong> Select Default options for your printer.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="./docs/portable/step-07.png"><img src="./docs/portable/step-07.png" alt="Apply Black &amp; White · 1-Sided · Letter." width="100%"></a><br><strong>7.</strong> Apply Black &amp; White · 1-Sided · Letter.</td>
    <td width="50%" valign="top"><a href="./docs/portable/step-08.png"><img src="./docs/portable/step-08.png" alt="Check the defaults and send a test print." width="100%"></a><br><strong>8.</strong> Check the defaults and send a test print.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="./docs/portable/step-09.png"><img src="./docs/portable/step-09.png" alt="Close the app and eject the USB drive." width="100%"></a><br><strong>9.</strong> Close the app and eject the USB drive.</td>
    <td width="50%" valign="top"><strong>Print check</strong><br>Apply preset saves the defaults. A job number confirms submission, not paper output. To check one-sided printing, print two Letter pages with colour using the queue defaults. Expect two sheets with grey output and blank backs.</td>
  </tr>
</table>

## Installed edition

Open the installer, then launch **CUPS Web UI** from Applications. For one printer, choose **More options → Default Options**. For several, select the queues and choose **Set defaults**. Review the supported settings before applying them.

The installed edition changes queue defaults without removing personal overrides.

These screenshots show simulated printers and jobs in version 1.1.0. Click any image to enlarge it.

<table>
  <tr>
    <td width="50%" valign="top"><a href="./docs/installed/queues.png"><img src="./docs/installed/queues.png" alt="Printer dashboard" width="100%"></a><br><strong>Printer dashboard</strong></td>
    <td width="50%" valign="top"><a href="./docs/installed/defaults.png"><img src="./docs/installed/defaults.png" alt="Queue defaults" width="100%"></a><br><strong>Queue defaults</strong></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="./docs/installed/bulk.png"><img src="./docs/installed/bulk.png" alt="Bulk changes" width="100%"></a><br><strong>Bulk changes</strong></td>
    <td width="50%" valign="top"><a href="./docs/installed/diagnostics.png"><img src="./docs/installed/diagnostics.png" alt="Logs and diagnostics" width="100%"></a><br><strong>Logs and diagnostics</strong></td>
  </tr>
</table>

## Reference

- [Presets and driver compatibility](./REFERENCE.md#quick-deploy-presets)
- [Queue defaults and bulk changes](./REFERENCE.md#default-options)
- [Diagnostics and logs](./REFERENCE.md#logs-and-diagnostics)
- [Command line, builds and tests](./REFERENCE.md#cli-options)
- [Security](./SECURITY.md) · [MIT licence](./LICENSE) · [Third-party notices](./THIRD_PARTY_NOTICES.md)

Based on [PaperCut Software’s CUPS Web UI](https://github.com/PaperCutSoftware/cups-web-interface).
