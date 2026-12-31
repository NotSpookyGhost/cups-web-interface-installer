## CUPS Web UI 1.1.0

This cumulative release brings together the fork's native macOS application, full queue-management features, and streamlined USB Portable edition in one release.

### Native macOS application

- Double-click the installer to install the green-icon **CUPS Web UI** application; it attempts to open once as the signed-in user after interactive installation.
- Opens in its own native Mac window, with a private authenticated local server. It fixes the previous restart/shutdown issue and neither installs nor enables a background login service.
- Closing the last window or choosing Quit stops the app and its private server, not macOS printing. Saved CUPS queue defaults persist after the app exits.
- Keeps the native PPD file chooser, local Save As/export, system appearance integration, dialog handling, and accessibility improvements.

### Portable USB edition

- Standalone orange-icon application with no installation: open a local printer queue, configure defaults, deploy presets, and send a test print.
- Lightweight frontend and restricted Portable API remove the management dashboard, jobs, logs, diagnostics, driver management, hardware accessories and server settings. The printer list avoids enumerating jobs or auditing drivers.
- Click a queue directly to open its defaults, or use the separate Test print action. The compact layout keeps both included presets, Quick Setup and actions together. Saved presets expand in a bounded scrolling list.
- Quick Setup aligns paired labels and controls even when driver labels wrap. Small windows stack the settings for scrolling. Real warnings remain visible without shifting neighbouring fields.
- Automatically follows macOS appearance, including live switching between white light and neutral charcoal dark themes, with orange accents.
- Routine user-override explanations are removed. A small **Use queue default** action remains when the signed-in user's setting differs from the queue, including when the queue already has the desired value.
- Includes START-HERE.txt and the nine-step illustrated **CUPS-Portable-Quick-Guide.pdf** for Windows or macOS USB preparation, deployment, test printing and safe ejection. The guide screenshots show an earlier interface.

### Printer defaults and presets

- Dedicated Queue Defaults page in both editions, with five tabs: Quick Setup, Paper & Trays, Quality, Finishing and Advanced. The search and controls use the actual driver-provided choices; installable hardware accessories remain separate.
- Save writes selected changed settings and verifies readback. Cancel leaves the queue untouched. Deleted queues are rejected instead of recreating phantom queues.
- The installed edition saves queue defaults only and leaves existing per-user overrides and presets intact. Portable clears only conflicting signed-in user overrides for the settings being applied, including already-matching queue values used by presets or the explicit **Use queue default** action. It verifies both queue and effective user values; unrelated settings, accounts and preferences remain untouched.
- Two included quick-deploy presets: **Black & White · 1-Sided · Letter** and **Colour · 2-Sided · Letter**. Matches the destination driver's actual advertised choices, including Canon-style 2-sided Print Style labels. Explicit long-edge choices are preferred; if only unambiguous generic two-sided printing is available, binding stays unchanged. The Portable Apply button exposes this explanation on mouse hover or keyboard focus and the result reports it.
- Unsupported, short-edge-only or ambiguous combinations are blocked before any write. Actual readback failures and missing defaults remain visible.
- Create named presets from selected settings, export and import individual versioned JSON files, and deploy compatible presets with one click. Importing does not change a printer or overwrite a duplicate name; applying rechecks the target driver's supported options and verifies readback.
- Portable stores presets in **CUPS Web UI Presets.json** beside the app; the installed edition stores them in the local user's profile. The preset file contains only selected defaults, not printer names, addresses, jobs, logs, diagnostics, credentials or installable hardware options.

### Full installed edition

- Complete print-queue management adapted from upstream PaperCut changes through 0.2.0: user-facing names lead the sorted printer list with technical queue names underneath; clickable filters identify alerts, missing drivers, Rosetta requirements, diagnostics and paused queues.
- Redesigned Add and Duplicate Queue drawers with clearer naming, address handling, location, sharing settings and direct access to Default Options after queue creation or duplication.
- Custom and compressed PPD uploads use the selected driver when creating a queue, recheck uploads, accept readable vendor PPDs with minor conformance issues, and reject unsafe directives. Improved creation timeouts, duplicate-name protection, error feedback and incomplete-queue cleanup.
- Updated printer and print-job diagnostics, one-click stuck-job remediation, local log viewer and export, filtering, charts, and filter-aware ranked causes. Improvements to table tools and the light/dark interface.
- Bulk defaults for selected queues: preview driver-specific mappings for paper size, colour and sides; leave unsupported fields untouched and verify each write. Includes dialog session-key and long-lived event connection fixes.

### Downloads

- **CUPS-Web-UI-1.1.0-Release-Unsigned.pkg** — full installed edition.
- **CUPS-Web-UI-1.1.0-Portable-Unsigned.zip** — extract to a writable USB drive or local folder. Keep **CUPS Web UI Presets.json** beside the app when upgrading.
- **SHA256SUMS.txt** — verify the downloaded files.

Both packages are universal Intel and Apple Silicon builds for **macOS 14 or newer**. They are not Developer ID signed or notarized. CUPS permissions and driver compatibility still apply. A test job number confirms submission, not successful paper output. Windows can prepare the USB, but the application runs on macOS.

This fork retains its own native application and packaging workflow; it does not adopt the upstream shell installer or release workflow. Upstream PaperCut attribution and the MIT license are preserved, including adaptations from PR #42 and #43 and the event/dialog improvements.
