#!/bin/sh
# Install, run or remove cups-webui, the web interface for CUPS on macOS.
#
#   curl -fsSL https://github.com/PaperCutSoftware/cups-web-interface/raw/main/install.sh | sh
#   curl -fsSL https://github.com/PaperCutSoftware/cups-web-interface/raw/main/install.sh | sh -s run
#   curl -fsSL https://github.com/PaperCutSoftware/cups-web-interface/raw/main/install.sh | sh -s uninstall
#
#   install [--port N]  (the default) Install or upgrade to the latest release. It
#                       starts now and at every login, and opens in the browser.
#                       An upgrade keeps the port it was installed with.
#   run [--port N]      Download the latest release to a temporary folder and run
#                       it until you press Ctrl-C. Nothing is installed.
#   uninstall           Stop it and remove it, its LaunchAgent and its logs. Asks
#                       before removing the notes behind "Undo manual settings".
#
# Set CUPS_WEBUI_VERSION=v0.2.0 to use that release instead of the latest.
#
# Everything is per user and needs no sudo. Downloads are checked against the
# release's SHA-256 checksum.

set -eu

REPO="PaperCutSoftware/cups-web-interface"
ASSET="cups-webui-macos.zip"
LABEL="com.papercut.cups-webui"
DEFAULT_PORT=6310

APP_DIR="$HOME/Library/Application Support/cups-webui"
INSTALLED_BIN="$APP_DIR/cups-webui"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs"
DATA_DIR="$HOME/.cups-webui"

tmp=""

say() { printf '%s\n' "$*"; }
die() { printf 'cups-webui: %s\n' "$*" >&2; exit 1; }

usage() {
	cat <<EOF
Install, run or remove cups-webui, the web interface for CUPS on macOS.

  curl -fsSL https://github.com/$REPO/raw/main/install.sh | sh -s <command>

  install [--port N]  (the default) Install or upgrade to the latest release. It
                      starts now and at every login, and opens in the browser.
                      An upgrade keeps the port it was installed with.
  run [--port N]      Download the latest release to a temporary folder and run
                      it until you press Ctrl-C. Nothing is installed.
  uninstall           Stop it and remove it, its LaunchAgent and its logs. Asks
                      before removing the notes behind "Undo manual settings".

Set CUPS_WEBUI_VERSION=v0.2.0 to use that release instead of the latest.
EOF
}

cleanup() {
	if [ -n "$tmp" ]; then rm -rf "$tmp"; fi
}

# download fetches the release zip and its checksum, checks one against the
# other, unzips it and sets $bin to the binary inside.
download() {
	if [ -n "${CUPS_WEBUI_VERSION:-}" ]; then
		case "$CUPS_WEBUI_VERSION" in
			v[0-9]*) ;;
			*) die "CUPS_WEBUI_VERSION should be a release tag such as v0.2.0, not '$CUPS_WEBUI_VERSION'" ;;
		esac
		base="https://github.com/$REPO/releases/download/$CUPS_WEBUI_VERSION"
		what="$CUPS_WEBUI_VERSION"
	else
		base="https://github.com/$REPO/releases/latest/download"
		what="the latest release"
	fi

	tmp="$(mktemp -d "${TMPDIR:-/tmp}/cups-webui.XXXXXX")"
	say "Downloading $what of cups-webui..."
	curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/$ASSET" "$base/$ASSET" ||
		die "couldn't download $base/$ASSET"
	curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/$ASSET.sha256" "$base/$ASSET.sha256" ||
		die "couldn't download $base/$ASSET.sha256"

	expected="$(awk '{print $1}' "$tmp/$ASSET.sha256")"
	actual="$(shasum -a 256 "$tmp/$ASSET" | awk '{print $1}')"
	[ -n "$expected" ] && [ "$expected" = "$actual" ] ||
		die "the download doesn't match its checksum, so it wasn't used. Try again."

	unzip -q "$tmp/$ASSET" -d "$tmp" || die "couldn't unzip $ASSET"
	bin="$tmp/cups-webui/cups-webui"
	[ -x "$bin" ] || die "$ASSET doesn't contain cups-webui/cups-webui"
	say "Got $("$bin" version)."
}

# installed_port prints the port the installed LaunchAgent listens on, if any.
installed_port() {
	[ -f "$PLIST" ] || return 0
	port="$(/usr/libexec/PlistBuddy -c 'Print :ProgramArguments:3' "$PLIST" 2>/dev/null || true)"
	case "$port" in
		''|*[!0-9]*) ;;
		*) printf '%s\n' "$port" ;;
	esac
}

# is_up reports whether something answers HTTP on port $1.
is_up() {
	curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$1/"
}

# wait_until_up waits up to 10 seconds for the server on port $1 to answer.
wait_until_up() {
	i=0
	while [ "$i" -lt 20 ]; do
		if is_up "$1"; then return 0; fi
		sleep 0.5
		i=$((i + 1))
	done
	return 1
}

cmd_install() {
	port="${1:-}"
	if [ -z "$port" ]; then port="$(installed_port)"; fi
	if [ -z "$port" ]; then port="$DEFAULT_PORT"; fi

	download
	"$bin" launchagent install -port "$port"

	if wait_until_up "$port"; then
		"$INSTALLED_BIN" open -port "$port" >/dev/null 2>&1 || true
		say ""
		say "cups-webui is running at http://127.0.0.1:$port and starts at every login."
	else
		say ""
		say "cups-webui is installed but didn't answer on port $port yet."
		say "Check $LOG_DIR/$LABEL.stderr.log, or run: \"$INSTALLED_BIN\" launchagent status"
	fi
	say "To upgrade, run the same command again. To remove it:"
	say "  curl -fsSL https://github.com/$REPO/raw/main/install.sh | sh -s uninstall"
}

cmd_run() {
	port="${1:-$DEFAULT_PORT}"

	service_port="$(installed_port)"
	if [ -n "$service_port" ] && [ -x "$INSTALLED_BIN" ] && is_up "$service_port"; then
		say "cups-webui is already installed and running. Opening it."
		"$INSTALLED_BIN" open -port "$service_port"
		return 0
	fi

	download
	say "Running cups-webui until you press Ctrl-C. Nothing is installed."
	# Not exec, so the temporary folder is removed when it stops.
	"$bin" -open -port "$port" || true
}

cmd_uninstall() {
	if [ -f "$PLIST" ]; then
		if [ -x "$INSTALLED_BIN" ]; then
			"$INSTALLED_BIN" launchagent uninstall || true
		else
			launchctl unload "$PLIST" 2>/dev/null || true
		fi
		rm -f "$PLIST"
	fi
	# "Start at login" turned off in the app removes the LaunchAgent but keeps
	# the binary, so remove that whether or not there was a LaunchAgent. Only
	# the files the app writes: anything else in the folder is left alone.
	rm -f "$INSTALLED_BIN" "$INSTALLED_BIN.tmp"
	rmdir "$APP_DIR" 2>/dev/null || true
	rm -f "$LOG_DIR/$LABEL.stdout.log" "$LOG_DIR/$LABEL.stderr.log"
	rm -f "$DATA_DIR/session.json"

	notes="$DATA_DIR/accessory-overrides.json"
	if [ -f "$notes" ]; then
		answer=""
		# stdin is this script when it's piped into sh, so ask on the terminal.
		# Try the terminal in a subshell: a failed redirect on exec itself would
		# end the whole script in dash.
		if (exec </dev/tty) 2>/dev/null; then
			printf '%s' "Also remove the notes behind \"Undo manual settings\" ($notes)? [y/N] " >/dev/tty
			read -r answer </dev/tty || answer=""
		fi
		case "$answer" in
			[yY]*) rm -f "$notes"; say "Removed $notes." ;;
			*) say "Kept $notes. Delete it yourself if you don't need it." ;;
		esac
	fi
	# The app locks the notes with a file beside them; it goes once they do.
	if [ ! -f "$notes" ]; then rm -f "$notes.lock"; fi
	rmdir "$DATA_DIR" 2>/dev/null || true

	say "cups-webui is removed. Printer settings you changed with it stay in CUPS."
}

main() {
	[ "$(uname -s)" = Darwin ] || die "cups-webui runs on macOS only."
	trap cleanup EXIT
	trap 'exit 130' INT TERM

	action="${1:-install}"
	if [ $# -gt 0 ]; then shift; fi
	port=""
	while [ $# -gt 0 ]; do
		case "$1" in
			--port|-port)
				[ $# -ge 2 ] || die "$1 needs a port number"
				port="$2"; shift 2 ;;
			*) die "unknown option '$1'" ;;
		esac
	done
	if [ -n "$port" ]; then
		case "$port" in
			''|*[!0-9]*) die "'$port' isn't a port number" ;;
		esac
		[ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "'$port' isn't a port number from 1 to 65535"
	fi

	case "$action" in
		install) cmd_install "$port" ;;
		run) cmd_run "$port" ;;
		uninstall)
			[ -z "$port" ] || die "uninstall doesn't take --port"
			cmd_uninstall ;;
		-h|--help|help) usage ;;
		*) die "unknown command '$action'. Use install, run or uninstall." ;;
	esac
}

# Everything above only defines functions, so a download cut short runs nothing.
main "$@"
