## CUPS Web UI 1.0.7

This release integrates the useful application changes through upstream PaperCut 0.2.0 while preserving this fork’s standalone on-demand workflow.

- Printer list leads with the name users see, sorts by that name, and shows the technical queue name underneath.
- Clickable issue filters highlight queues with alerts, missing drivers, Rosetta requirements, diagnostics or paused status.
- Redesigned Add and Duplicate Queue drawers, with clearer naming, address handling, location and sharing settings.
- Check Default Options for a newly created or duplicated queue opens the fork’s dedicated tabbed Queue Defaults page.
- Improved log charts and filter-aware ranked causes, plus local log export.
- Retains local private session authentication, native PPD chooser and log Save As, no automatic login startup, and complete application/server shutdown when the window closes.

## Downloads
- **CUPS-Web-UI-1.0.7-Release-Unsigned.pkg** — installed green-icon application (opens once after interactive installation when possible).
- **CUPS-Web-UI-1.0.7-Portable-Unsigned.zip** — extract and open the orange-icon CUPS Web UI Portable.app from USB or a local folder. Close before ejecting.
- **SHA256SUMS.txt** — verify the downloads.

Both packages are universal Intel/Apple Silicon builds for macOS 14 or newer. They are not Developer ID signed or notarized. The upstream release shell installer and release workflow are intentionally not adopted; this fork maintains its own package builds. Existing CUPS queue settings persist after the app exits.
