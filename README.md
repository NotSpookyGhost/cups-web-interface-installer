# CUPS webui

## What this fork changes

This fork adds an on-demand macOS app for managing CUPS print queues. Install it from a USB drive or local copy, change your defaults, then close it. No Terminal commands or login auto-start are required for the packaged app.

| Version | What changed | Installer |
| --- | --- | --- |
| **1.0.16** | Portable Quick Setup aligns paired labels and controls; override notices appear below their settings. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.16) |
| **1.0.15** | Portable preset cards stay on one line; binding details are available in a tooltip. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.15) |
| **1.0.14** | Compact portable workspace: click a queue for presets and Quick Setup, with saved presets in a collapsible list. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.14) |
| **1.0.13** | Portable ZIP includes the nine-page [illustrated guide](./docs/portable/CUPS-Portable-Quick-Guide.pdf) beside the app. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.13) |
| **1.0.12** | Supports driver-labelled 2-sided Print Style presets (including Canon-style queues); explicitly selects long-edge binding when offered, otherwise preserves binding and warns the user. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.12) |
| **1.0.11** | Portable applies queue defaults and clears conflicting user overrides for only the selected settings; manual and preset saves verify both. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.11) |
| **1.0.10** | Queue-only defaults, stale queue guard, verified bulk defaults (installed edition), event and dialog fixes. Portable remains focused on single-queue defaults, presets and test prints. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.10) |
| **1.0.9** | Lightweight standalone portable interface: printer list, default settings, shareable presets and test prints only. Full installed edition unchanged. Separate frontend and restricted portable API. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.9) |
| **1.0.8** | Quick-deploy presets for queue defaults, saved alongside the orange portable app or in the installed user profile. One-click application validates exact supported choices and verifies readback. The USB ZIP includes a Start Here guide for Windows and macOS. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.8) |
| **1.0.7** | Integrates PaperCut 0.2.0 queue names and issue filters, redesigned Add/Duplicate Queue drawers with location and sharing options, address and duplicate-name improvements, filter-aware diagnostic causes and version display. Keeps the dedicated Queue Defaults page, native on-demand app, green installed icon and orange USB Portable app. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.7) |
| **1.0.6** | Integrates PaperCut queue creation and PPD upload fixes, job and printer diagnostics, local log filtering/export, dark-mode and dialog improvements, and preserves the dedicated Queue Defaults page and on-demand native app. Includes an orange-icon Portable app for USB. | [Release assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.6) |
| **1.0.5** | Adds a white printer outline on a green app icon in Finder and the Dock. Includes the native window and on-demand behavior from 1.0.4. | [Download the unsigned 1.0.5 installer from release Assets](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/tag/v1.0.5) |
| **1.0.4** | Opens in its own Mac window instead of a browser tab. The graphical installer tries to open the app once as the signed-in user. Closing the last window or choosing Quit stops the app and its local web server, not macOS printing. The app uses a private local session and does not install or enable a login service. | Test build, not published as a GitHub release. See the [macOS build and test notes](./packaging/macos/README.md). |
| **1.0.3** | Replaces the long Default Options list with a dedicated **Queue Defaults** page: Quick Setup, Paper & Trays, Quality, Finishing, and Advanced. It uses driver-provided dropdowns and switches and includes option search. Save writes changed options and checks the result before returning to the queue list; Cancel returns without saving. Hardware accessories remain separate. Includes the restart fix. | [Download 1.0.3 from release Assets](https://github.com/NotSpookyGhost/cups-web-interface/releases/tag/v1.0.3) |
| **1.0.2** | Adds an on-demand Mac installer and fixes the app blocking restart or shutdown. This older build opens the interface in your browser. | [Download 1.0.2 from release Assets](https://github.com/NotSpookyGhost/cups-web-interface/releases/tag/v1.0.2) |

### Portable USB option

From 1.0.9, the portable app opens a simple local printer list with Default options and Test print actions. It uses a separate compact frontend and disables unrelated management APIs. Full queue management remains in the installed edition.

Extract the Portable ZIP to a writable USB drive (or a local folder). Open **CUPS Web UI Portable.app**, change printer options, close it, then eject the USB drive. Its orange icon and window title distinguish it from the installed green app. Both editions use the same CUPS defaults and run only while open; neither installs a login service. macOS 14+ and Intel/Apple Silicon are supported by the universal build. The packages are not Developer ID signed or notarized.

#### Portable walkthrough

[Download the v1.0.16 Portable ZIP](https://github.com/NotSpookyGhost/cups-web-interface-installer/releases/download/v1.0.16/CUPS-Web-UI-1.0.16-Portable-Unsigned.zip). Use Windows to prepare the USB drive and macOS to run the app. The screenshots show v1.0.11; preset compatibility depends on your printer driver.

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

### Quick-deploy presets

Open a queue's Default Options. Two included presets set Letter paper, monochrome one-sided or colour two-sided (only when all three recognized driver choices are supported). Duplex uses explicit long-edge settings where offered; if the driver exposes only a generic 2-sided Print Style and no unambiguous long-edge binding, it preserves binding (the portable preset’s Apply tooltip explains this, and the apply result reports it). Explicit short-edge-only and ambiguous mappings remain unsupported. Use **Export** and **Import preset** to share individual JSON presets; importing does not modify any queue or overwrite a duplicate name. To create your own, configure the desired values, use **Create preset**, choose which options to include, then save the named preset. Saving a preset does not modify the queue. On another queue, click **Apply preset** to set the defaults in one operation. The exact option keys and choices must exist on the destination driver; mismatches block application before any write. The app checks CUPS readback. Credentials and installable accessories are excluded. On the portable version, the preset file **CUPS Web UI Presets.json** lives beside the .app. Preserve that file when updating the app; no queue names, addresses, logs or jobs are stored. The installed app stores presets in the local user profile. See the [Start Here guide](./packaging/macos/START-HERE.txt) included in the ZIP for Windows and Mac USB preparation.

### Using the macOS app

1. Open the `.pkg` to install **CUPS Web UI** in Applications. These packages are for macOS 14 or later on Intel and Apple Silicon, and are unsigned and not notarized.
2. If the app does not open after installation, open it from **Finder → Applications → CUPS Web UI**.
3. Select a queue’s **More options → Default Options**, make your changes, and click **Save Defaults**. Saved preferences for the queue remain with CUPS after the app closes.
4. In 1.0.4 and newer, close the app window or choose **Quit CUPS Web UI**. In 1.0.2 or 1.0.3, quit the app itself; closing the browser tab alone does not quit it.

The packaged app does not remove any login service previously installed with the upstream tool. The original command-line workflow is documented below.

---

## About the upstream project

**Web interface for CUPS**: a modern, lightweight, single-binary replacement for the legacy CUPS web interface (`localhost:631`) on macOS.

![The CUPS webui dashboard in mock mode, showing the summary strip and the printers and queues table](./docs/screenshot.png)

Designed specifically to address UX barriers in macOS and UNIX environments:
- **Zero Configuration Access**: Bypasses the requirement to run `cupsctl WebInterface=yes` in Terminal.
- **Human-Centric UX**: Replaces technical abstractions (*PPDs*, *Classes*) with clear workflows (*Printers*, *Print Queues*, *Printer Pools*).
- **Modern Responsive Interface**: Clean dashboard that follows your Mac's light or dark appearance, built with Tailwind CSS and Lucide icons.
- **Queue Diagnostics & Stuck Job Remediation**: Identifies stuck print jobs and provides instant one-click cancellation.
- **Security-First**: Binds to loopback `127.0.0.1:6310` by default, and signs in only the macOS user who runs it. See [SECURITY.md](./SECURITY.md).

## Upstream command-line quick start (optional)

For a macOS install that does not require Terminal, use the release package above. For command-line use, run `make build-go` from the repository root to create `bin/cups-webui` for your machine. To build a universal macOS binary instead, install the [build prerequisites](#prerequisites), run `npm ci --prefix web`, then run `make build`.

### 1. Launch the Web Interface
Start the server and automatically open the interface in your browser:
```bash
./bin/cups-webui -open
```
The interface will be available at `http://127.0.0.1:6310`. Once the server is running, you can open (or bookmark) that address directly; no login step is needed for the user account that runs the server. Other accounts on the same Mac are not signed in.

This runs until you close the Terminal window. To keep it running and start it at every login, see step 2.

### 2. Start Automatically at Login (Optional; not needed for the installer)
Running the install command is all you need. It sets up cups-webui as a background service (a macOS LaunchAgent) that starts every time you log in and restarts if it stops. You don't need to enable anything else in the web interface.
```bash
# Install the service: it starts now and at every login
./bin/cups-webui launchagent install

# Or install it on a different port
./bin/cups-webui launchagent install -port 8631

# Check service status
./bin/cups-webui launchagent status

# Remove the service (it stops and no longer starts at login)
./bin/cups-webui launchagent uninstall
```

The install command copies the binary to `~/Library/Application Support/cups-webui/` and starts the service straight away. Open `http://127.0.0.1:6310` in your browser and bookmark it (or the port you chose with `-port`).

**Start when you log in** under **CUPS settings** does the same from your next login, without starting or stopping anything now. Running `./bin/cups-webui -open` on its own (step 1) does not start it at login.

The service starts when you log in, not when the Mac boots, and only for your user account.

### 3. Run in Mock Mode (For Testing / Demo)
Runs with simulated printers, queues, and diagnostic alerts without requiring active printer hardware:
```bash
./bin/cups-webui -mock -open
```

---

## Default Options

The **Default options** editor saves defaults to the queue's own driver file with `lpadmin -p <queue> -o <Option>=<Choice>`. These settings belong to the queue, rather than the current user, and a copied queue uses its copied driver-file defaults. The app checks the queue is still present before writing, reads its driver file back, and reports any unconfirmed value instead of treating user-level values as verification. CUPS does not offer an atomic check-and-modify, so concurrent external deletion during a save is still a limitation.

The installed edition leaves existing `~/.cups/lpoptions` values and saved print-dialog presets intact. Starting with 1.0.11, the portable edition removes only conflicting user overrides for settings you explicitly save or apply through a preset, after checking queue defaults. It verifies both the queue and the signed-in user’s effective CUPS values, and reports incomplete results rather than claiming success. Other user options, other accounts, print-dialog presets, and system-wide overrides are untouched. Use **Use queue default** on a conflicting field if the queue already has the desired value. Network clients may inherit some, not necessarily all, queue defaults. A real print is the final check.

### Bulk defaults (installed edition only)

Select queues by ticking individual rows or select all visible queues with the header checkbox, then choose **Set defaults**. The count includes any selected queues hidden by a search. Choose paper size, colour or sides; each row starts at **No change**. Review the displayed driver-specific mapping and skipped fields before applying. The dialog applies only supported fields, one queue at a time, revalidates the mapping before each write and reads the queue driver file back to report confirmed or unconfirmed fields. Absent or ambiguous driver mappings are skipped, not guessed. Existing individual queue presets, import/export, and test prints remain unchanged in both editions. The USB portable edition does not expose bulk management.

## Setting Printer Accessories Manually

A driver usually detects a printer's accessories (trays, stapler, hole punch, duplexer) only when the queue is added, and some drivers ask the printer over SNMP. When the queue points at an IPP server such as PaperCut Mobility Print, the Mac can't reach the printer, so those accessories stay "not installed" and features like stapling are unavailable.

The **Hardware Accessories** tab lists the queue's installable options, installed ones first, and marks values that differ from the driver's default as *Set manually* or, when they weren't set in this app, *Not the driver default*: CUPS doesn't record who set them. CUPS administrators can click **Edit accessories** (Advanced) to change them. Saving does the same as `lpadmin -p <queue> -o <Option>=<Choice>`: it updates only that queue's PPD, never the shared driver PPD. The app then reads the PPD back from CUPS and shows what was stored.

- These settings can't be checked against the printer. Confirm the printer has the hardware first. The warning is stronger when the queue doesn't point straight at the printer.
- The value itself is stored by CUPS in the queue's PPD. Who set it, when, and the value it replaced are notes kept by this app in `~/.cups-webui/accessory-overrides.json`. **Undo manual settings** puts the old values back.
- The notes belong to the macOS account running the service and stay on this Mac: another admin account, or a copy of the queue on another Mac, doesn't see them. "Set by" is that account's name, and the file can be edited by it, so treat the notes as a reminder, not an audit log. For a record of who changed a queue, see CUPS's own log (`/var/log/cups/access_log`).
- Notes are tied to the queue's CUPS identity (`printer-uuid`), so a queue deleted and re-created with the same name doesn't inherit them. Notes for deleted queues are removed. If the notes file is damaged or was written by a newer version of the app, the tab still shows the values from CUPS, but changes are refused until the file is fixed.
- If the queue's driver is replaced from the app, manual values are applied again.
- For drivers in a small built-in table (currently "Generic Universal Mono"), **Ask the device for suggestions** reads the device's IPP attributes and fills in the form. Nothing is saved until you confirm.
- The section isn't shown for driverless (AirPrint / IPP Everywhere) queues or for drivers without installable options.

---

## Duplicating a Print Queue

**Duplicate queue...** in a queue's menu creates a second queue with the same settings under a new name. The original queue is only read, never changed. Use it to set up another printer of the same model, or to try a change on a copy first.

CUPS can't rename a queue. To get the same result, duplicate the queue under the new name, check the copy, then delete the original.

The dialog fills in the original's address, split into address, protocol and port when it can be. Leave it to make a second queue for the same printer, or change it to point the copy at a different printer. An address left alone is copied exactly as CUPS has it. The driver and options still come from the original, so the other printer should be the same model. The copy's location and network sharing start as the original's and can be changed in the dialog.

| Copied | Not copied |
|---|---|
| Address, driver (PPD) with all default options and accessory values, description, location, sharing | Print jobs and job history |
| Paused state and its reason, accepting or rejecting jobs | Default-printer status (the original stays the default) |
| Error policy, operation policy, banner pages, quotas, allowed or denied users | Class membership |
| This app's notes about manually set accessories | A username or password saved in the address |

- CUPS doesn't reveal a username or password saved in a queue's address, so the app can't copy one or tell that it is there. If the original has one, type the full address in the dialog.
- The copy's driver file is compared with the original's, byte for byte. If they differ, the copy is removed and an error is shown. Every other setting CUPS reports is compared as well, and any that differ are listed so you can check them on the copy.
- A queue name can't contain spaces, but the description can, and the description is what people see when they print. The dialog starts the copy's description as the original's followed by "copy", and builds the queue name from it; change it so the two queues can be told apart. **Check default options** opens the copy's default options after it is created.
- CUPS lets several queues show the same description. Add print queue and Duplicate say so when the name you type is already shown by another queue, but don't stop you.
- CUPS ignores upper and lower case in queue names: `Office` and `office` are the same queue, so a name that differs only by case is refused.
- Classes can't be duplicated.

---

## Logs and Diagnostics

The **Logs & Diagnostics** tab reads CUPS's error log (`/var/log/cups/error_log`).

- **Period:** choose from the last hour to the last 30 days (24 hours by default). The error, warning and root-cause counts cover the whole period, whichever level tab is open.
- **Search and root causes** look through the whole period. The newest matches are listed first; a line that repeats shows once, with a count. The three most frequent causes at the chosen level are listed beside the chart, coloured by the level CUPS logged them at; search finds the rest by name.
- **Click a row** to see which printers and jobs it covers and the lines just before it. **Summary** folds each kind of line into one row for the whole period. **Hide lines like this** clears noise out of the way; click a bar in the chart to zoom in.
- **View Logs** on a printer, or **Logs** on a job, opens the tab narrowed to it. **Download** saves the matching lines with the CUPS and macOS versions, ready to send to someone.
- **CUPS log level** decides what CUPS records: Errors and warnings (the CUPS default), Info or Debug. **Change** opens it in CUPS settings.

CUPS keeps only the current log and the previous one (`error_log.O`), about 1 MB each by default. If they don't reach back as far as the chosen period, the chart is empty before the log starts, and a download notes where it starts.

## CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `-port` | `6310` | Port to listen on |
| `-host` | `127.0.0.1` | Host interface to bind to. Only loopback is supported |
| `-mock` | `false` | Run with simulated CUPS mock data |
| `-open` | `false` | Automatically open default browser on launch |

Subcommands:
- `cups-webui open` – Open the running server in your default browser using its session link
- `cups-webui launchagent [install|uninstall|status]` – Manage the macOS background LaunchAgent service
- `cups-webui version` – Show the version

---

## Building from Source

If you would like to build or modify the project yourself:

Before changing the interface, read [DESIGN.md](DESIGN.md): the wording, layout and colour rules the pages follow.

### Prerequisites
- [Go](https://go.dev/) (1.26+)
- [Node.js](https://nodejs.org/) (24+) and `npm` for frontend or package builds

The Go code uses only the standard library, so `go.mod` lists no dependencies and there is no `go.sum` file.

### Build Steps
```bash
# Install frontend dependencies and build the universal macOS binary (requires Xcode Command Line Tools):
npm ci --prefix web
make build

# Or compile only the native Go binary for your current machine architecture:
make build-go

# Or build the frontend independently:
cd web && npm ci && npm run build
```

The fork builds its own on-demand installer and portable ZIP using [the macOS packaging workflow](./packaging/macos/README.md), rather than the upstream launch-at-login shell installer.

### Running Tests
Run the Go test suite:
```bash
make test
```

`make test` leaves this Mac's CUPS alone. `make test-live` also runs the tests that change it: they add and delete a test queue, and set the default printer and a printer option, then set them back. The default printer is also set as the account's own default (`lpoptions -d`).

---

## Architecture

- **Backend (`cmd/cups-webui/main.go`, `internal/api/`, `internal/cups/`)**: Pure Go, standard library only, using `net/http` and the native CUPS command-line tools (`lpstat`, `lpadmin`, `lpoptions`, `cancel`, `cupsctl`, `cupsdisable`, `cupsenable`, `cupsaccept`, `cupsreject`, `ipptool`), plus `sw_vers` for the macOS version. The tools are run with a fixed English locale, because the app reads the text they print and they would otherwise print it in the Mac's system language.
- **Frontend (`web/`)**: React 19 + TypeScript + Tailwind CSS v4 SPA, compiled directly into `internal/web/dist` and embedded into the Go binary with `go:embed`.
- **Packaging**: Single executable (`./bin/cups-webui`) with zero runtime dependencies.

---

## Security

The security model is described in [SECURITY.md](./SECURITY.md). Please report suspected vulnerabilities through <https://www.papercut.com/contact/security/> and not as public issues.

## License

MIT. See [LICENSE](./LICENSE). Bundled fonts are covered by their own licences; see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## About This Project

CUPS WebUI (`cups-webui`) is an open-source project actively maintained by [PaperCut Software](https://www.papercut.com/), makers of print management software. It was built after Apple decided to remove the built-in CUPS Web Interface (`localhost:631`) in macOS 27 Golden Gate. Although admins can still use commands like `lpadmin` and `lpstat` to manage print queues and default settings, `cups-webui` offers a much easier way to manage them.

