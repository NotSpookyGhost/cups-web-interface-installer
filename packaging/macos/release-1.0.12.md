## CUPS Web UI 1.0.12

- Fixes included Colour / 2-Sided / Letter presets for drivers that expose 2-sided Printing as a Print Style choice rather than a combined duplex/edge option.
- Recognizes exact queue-advertised choice labels while sending the actual driver option value. An explicit long-edge choice is preferred. If the driver uses generic duplex without an unambiguous long-edge binding setting, binding is left unchanged and the preset displays a warning.
- Short-edge-only, unsupported or ambiguous combinations remain blocked before any write. Both editions retain readback verification; portable saves still clear only conflicting user overrides for selected settings.
- Includes the full macOS installer and streamlined USB portable edition. macOS 14+; Intel and Apple Silicon universal packages; unsigned, not notarized.

The README’s illustrated portable guide is retained.
