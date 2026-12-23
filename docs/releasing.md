# Releasing

A release is a tag on `main`. The [Release workflow](../.github/workflows/release.yml) does the rest.

## Steps

1. Merge everything the release needs into `main`.
2. Tag the tip of `main` and push the tag to the public repo (`PaperCutSoftware/cups-web-interface`). Here its remote is `origin`; use the name your clone gives it:

   ```bash
   git switch main && git pull
   git tag -a v0.2.1 -m "cups-webui 0.2.1"
   git push origin v0.2.1
   ```

   Tag the tip, not an older commit. The pull request in step 3 is based on `main`, so if `main` had UI changes after the tag, merging it would commit a bundle built from older UI source.

   A version with a suffix, such as `v0.3.0-beta.1`, is published as a pre-release. A pre-release doesn't become the latest release, so the install script and `releases/latest/download/...` keep pointing at the previous one.

3. The workflow:
   - builds the UI and the universal binary from a clean checkout, with the version from the tag, and runs the tests;
   - publishes a GitHub Release with `cups-webui-macos.zip` (the binary, `LICENSE` and `THIRD_PARTY_NOTICES.md`) and `cups-webui-macos.zip.sha256`;
   - opens a pull request, `build: the 0.2.1 binary and UI bundle`, that commits the same binary and bundle to `bin/cups-webui` and `internal/web/dist`.
4. Merge that pull request. `raw/main/bin/cups-webui`, which the PaperCut website links to, then serves the new version.

To try a build without publishing it, run the workflow by hand (**Actions › Release › Run workflow**). It builds and tests, and keeps the zip as a workflow artifact, versioned `dev-<commit>`.

## The version

`internal/version.Version` is `dev` in source. Release builds set it from the tag, and `make build VERSION=0.2.1` does the same locally. Don't edit it by hand.

Release binaries are built with `-buildvcs=false`, so `go version -m` shows no commit. The version names the tag, and the tag names the commit.

## Installing

[`install.sh`](../install.sh) downloads a release, checks its checksum and installs it per user with `cups-webui launchagent install`. `run` runs it from a temporary folder without installing, and `uninstall` removes it. Files that `curl` downloads aren't quarantined, so the script works with an un-notarized binary. A zip downloaded in a browser is quarantined until the binary is signed and notarized.
