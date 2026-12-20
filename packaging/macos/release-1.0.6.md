## New in 1.0.6

- Integrated PaperCut's updated printer and print-job diagnostics, local log viewer with filtering, charts and log export.
- Custom PPD and compressed PPD uploads now supply the selected driver when creating a queue. Rechecks uploads, accepts readable vendor PPDs with minor conformance issues, and rejects unsafe directives.
- Improved queue-creation timeout, duplicate-name protection, error feedback and incomplete-queue cleanup.
- Updated dialog handling, light/dark appearance, table tools and accessibility.
- Preserves the fork's dedicated tabbed Queue Defaults page, Save/Cancel navigation, native on-demand app, shutdown fix, one-time GUI installer launch and no background login service.
- Green icon: installed edition. Orange icon and Portable window title: standalone USB edition with no installation.

## Downloads

- **CUPS-Web-UI-1.0.6-Release-Unsigned.pkg** — installed app.
- **CUPS-Web-UI-1.0.6-Portable-Unsigned.zip** — extract, open the app from USB or a local folder, adjust defaults, quit and eject.
- **SHA256SUMS.txt** — package checksums.

Both editions are universal (Intel and Apple Silicon), macOS 14+. These are unsigned and unnotarized test packages, not a Developer ID release. CUPS permissions still apply; log export is local and explicit.

Automated tests cover the Go backend, queue-default grouping/save logic and a simulated desktop session (authorization, save/readback, disabled auto-start and shutdown). Test the actual macOS window, PPD file picker, log export, shutdown and USB launch on a disposable queue before customer deployment.
