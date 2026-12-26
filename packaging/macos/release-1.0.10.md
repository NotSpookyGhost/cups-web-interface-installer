## CUPS Web UI 1.0.10

### Both editions
- Save defaults to the selected CUPS queue only. Leave existing per-user overrides and presets intact; verify against the actual queue driver file.
- Refuse saves against queues that were already removed, rather than creating phantom queues.
- Keep portable preset storage on USB, JSON sharing, built-in presets, and test prints.

### Installed edition
- Select multiple queues and apply paper size, colour and sides using each driver’s supported options. Preview mappings, leave unsupported fields untouched, and verify each write.
- Fix dialog session keys and long-lived event connections.

macOS 14+; Universal Apple Silicon/Intel. The packages are unsigned and not notarized. Windows can prepare the USB; it runs on macOS.

Adapted from PaperCutSoftware/cups-web-interface PR #42 and #43 plus the event and dialog fixes; upstream attribution and MIT license preserved.
