## CUPS Web UI 1.0.8

- Two included presets: Black & White / 1-Sided / Letter and Colour / 2-Sided / Letter (long-edge), using recognized exact driver choices and refusing missing or ambiguous matches.
- Create named quick-deploy presets from selected printer default options.
- Export or import individual presets as versioned JSON files. Import does not modify the printer and refuses duplicate names.
- Apply a compatible preset with one click; the exact target driver's supported choices are rechecked before changes are sent and CUPS readback is verified.
- Portable presets are stored in `CUPS Web UI Presets.json` alongside the app, so an updated app can reuse them. The installed edition saves presets to the Mac user's profile.
- No queue names, printer addresses, jobs, diagnostics or hardware accessory settings are carried by the preset file. Credential-related options are excluded.
- The portable ZIP now includes **START-HERE.txt**, with Windows and Mac preparation and deployment instructions.

Both packages remain on-demand, universal Intel and Apple Silicon for macOS 14+. They are not Developer ID signed or notarized. Actual physical printer/USB testing is not part of the automated build. Keep your preset JSON when upgrading from this version.
