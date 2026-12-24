## CUPS Web UI 1.0.9

- Streamlined orange portable edition: select local printer, change and verify queue defaults, create or deploy presets, send a test print.
- Separate compact frontend, built without the management dashboard, diagnostics, jobs, logs, driver screens or server settings. The portable API refuses these management operations, and printer list loading avoids job enumeration and driver audits.
- Preserves 1.0.8 quick-deploy presets (two built-in Letter profiles, compatible custom defaults, shared JSON import/export) and the USB sidecar file. The full green installed app retains all management features.
- Updated START-HERE.txt for Windows and Mac preparation and field workflow.

Universal Intel/Apple Silicon macOS 14+. Not Developer ID signed or notarized. Automated tests use simulated queues; physical USB/GUI/print output remains a field acceptance check.
