package macos

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"text/template"
	"time"
)

const (
	LaunchAgentLabel = "com.papercut.cups-webui"

	// statusTimeout bounds the launchctl call that checks whether the service
	// is running, so a stuck launchctl can't hang a status request.
	statusTimeout = 5 * time.Second
)

// LaunchAgentStatus describes the state of the macOS LaunchAgent.
type LaunchAgentStatus struct {
	Supported    bool   `json:"supported"`
	Installed    bool   `json:"installed"`
	Running      bool   `json:"running"`
	PlistPath    string `json:"plist_path"`
	Executable   string `json:"executable"`
	StatusDetail string `json:"status_detail"`
}

// PlistData holds template parameters for the launchd agent plist.
type PlistData struct {
	Label      string
	BinaryPath string
	WorkingDir string
	Port       int
	Host       string
	StdOutPath string
	StdErrPath string
}

const plistTemplate = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{{.Label}}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{{.BinaryPath}}</string>
        <string>serve</string>
        <string>-port</string>
        <string>{{.Port}}</string>
        <string>-host</string>
        <string>{{.Host}}</string>
    </array>
    <key>WorkingDirectory</key>
    <string>{{.WorkingDir}}</string>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>{{.StdOutPath}}</string>
    <key>StandardErrorPath</key>
    <string>{{.StdErrPath}}</string>
</dict>
</plist>
`

// GetPlistPath returns the standard user LaunchAgent path for CUPS webui.
func GetPlistPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("unable to determine user home directory: %w", err)
	}
	return filepath.Join(home, "Library", "LaunchAgents", fmt.Sprintf("%s.plist", LaunchAgentLabel)), nil
}

// GetInstalledBinaryPath returns the standard persistent user binary path:
// ~/Library/Application Support/cups-webui/cups-webui
func GetInstalledBinaryPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("unable to determine user home directory: %w", err)
	}
	return filepath.Join(home, "Library", "Application Support", "cups-webui", "cups-webui"), nil
}

// GeneratePlist creates the XML string for the launch agent.
func GeneratePlist(binaryPath string, port int, host string) (string, error) {
	if port <= 0 || port > 65535 {
		port = 6310
	}
	if host != "127.0.0.1" && host != "localhost" && host != "::1" && host != "[::1]" {
		host = "127.0.0.1"
	}

	home, err := os.UserHomeDir()
	if err != nil {
		home = "/tmp"
	}

	logsDir := filepath.Join(home, "Library", "Logs")
	_ = os.MkdirAll(logsDir, 0755)

	data := PlistData{
		Label:      LaunchAgentLabel,
		BinaryPath: binaryPath,
		WorkingDir: filepath.Dir(binaryPath),
		Port:       port,
		Host:       host,
		StdOutPath: filepath.Join(logsDir, fmt.Sprintf("%s.stdout.log", LaunchAgentLabel)),
		StdErrPath: filepath.Join(logsDir, fmt.Sprintf("%s.stderr.log", LaunchAgentLabel)),
	}

	tmpl, err := template.New("launchagent").Parse(plistTemplate)
	if err != nil {
		return "", err
	}

	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, data); err != nil {
		return "", err
	}

	return buf.String(), nil
}

// Install writes the LaunchAgent plist and loads it via launchctl.
func Install(binaryPath string, port int, host string) error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("macOS LaunchAgent is only supported on macOS (darwin)")
	}

	absBinary, err := filepath.Abs(binaryPath)
	if err != nil {
		absBinary = binaryPath
	}

	plistPath, err := GetPlistPath()
	if err != nil {
		return err
	}

	// Unload any previous running instance before replacing the binary on disk
	_ = exec.Command("launchctl", "unload", plistPath).Run()

	if _, err := writeAgent(absBinary, port, host); err != nil {
		return err
	}

	// Load the newly installed LaunchAgent
	cmd := exec.Command("launchctl", "load", plistPath)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("launchctl load failed: %v (output: %s)", err, string(out))
	}

	// On modern macOS, ensure the service is immediately spawned
	uid := os.Getuid()
	_ = exec.Command("launchctl", "kickstart", "-k", fmt.Sprintf("gui/%d/%s", uid, LaunchAgentLabel)).Run()
	_ = exec.Command("launchctl", "start", LaunchAgentLabel).Run()

	return nil
}

// stageBinary copies binaryPath to ~/Library/Application Support/cups-webui/cups-webui
// and returns the path launchd should run. Running it from there:
//  1. keeps launchd out of ~/Documents or ~/Downloads, avoiding macOS TCC permission dialogs;
//  2. lets the service outlive the build or download folder it came from;
//  3. writing to a temp file and renaming (a new inode) avoids macOS arm64's vnode
//     code-signature cache killing the process (SIGKILL) on upgrade.
//
// If the Application Support path can't be worked out, binaryPath is used as is.
func stageBinary(absBinary string) (string, error) {
	targetBinary, err := GetInstalledBinaryPath()
	if err != nil {
		return absBinary, nil
	}
	if filepath.Clean(absBinary) == filepath.Clean(targetBinary) {
		return targetBinary, nil
	}
	if err := os.MkdirAll(filepath.Dir(targetBinary), 0755); err != nil {
		return "", fmt.Errorf("failed to create application support directory: %w", err)
	}
	data, err := os.ReadFile(absBinary)
	if err != nil {
		return "", fmt.Errorf("failed to read source binary %s: %w", absBinary, err)
	}
	tmpBinary := targetBinary + ".tmp"
	_ = os.Remove(tmpBinary)
	if err := os.WriteFile(tmpBinary, data, 0755); err != nil {
		return "", fmt.Errorf("failed to stage binary to %s: %w", tmpBinary, err)
	}
	_ = os.Remove(targetBinary)
	if err := os.Rename(tmpBinary, targetBinary); err != nil {
		_ = os.Remove(tmpBinary)
		return "", fmt.Errorf("failed to replace installed binary at %s: %w", targetBinary, err)
	}
	return targetBinary, nil
}

// writeAgent stages the binary and writes the LaunchAgent plist that runs it,
// without loading it. It returns the plist's path.
func writeAgent(absBinary string, port int, host string) (string, error) {
	plistPath, err := GetPlistPath()
	if err != nil {
		return "", err
	}
	binary, err := stageBinary(absBinary)
	if err != nil {
		return "", err
	}
	plistContent, err := GeneratePlist(binary, port, host)
	if err != nil {
		return "", fmt.Errorf("failed to generate LaunchAgent plist: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(plistPath), 0755); err != nil {
		return "", fmt.Errorf("failed to create LaunchAgents directory: %w", err)
	}
	if err := os.WriteFile(plistPath, []byte(plistContent), 0644); err != nil {
		return "", fmt.Errorf("failed to write LaunchAgent plist to %s: %w", plistPath, err)
	}
	return plistPath, nil
}

// SetStartAtLogin turns starting at login on or off, for the web interface's
// own setting. Unlike Install and Uninstall it never starts, stops or restarts
// the service now, so the instance serving the request keeps running:
//   - on: copies the binary into place and writes the plist; launchd loads it
//     at the next login.
//   - off: deletes the plist only; a running service runs until logout, and
//     the installed binary is left in place.
func SetStartAtLogin(binaryPath string, port int, host string, enabled bool) error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("starting at login is only supported on macOS")
	}
	if !enabled {
		plistPath, err := GetPlistPath()
		if err != nil {
			return err
		}
		if err := os.Remove(plistPath); err != nil && !os.IsNotExist(err) {
			return fmt.Errorf("failed to delete LaunchAgent plist: %w", err)
		}
		return nil
	}
	absBinary, err := filepath.Abs(binaryPath)
	if err != nil {
		absBinary = binaryPath
	}
	_, err = writeAgent(absBinary, port, host)
	return err
}

// Uninstall unloads and deletes the LaunchAgent plist.
func Uninstall() error {
	if runtime.GOOS != "darwin" {
		return fmt.Errorf("macOS LaunchAgent is only supported on macOS (darwin)")
	}

	plistPath, err := GetPlistPath()
	if err != nil {
		return err
	}

	if _, err := os.Stat(plistPath); os.IsNotExist(err) {
		return nil // Already uninstalled
	}

	// Unload from launchctl
	_ = exec.Command("launchctl", "unload", plistPath).Run()

	// Remove plist file
	if err := os.Remove(plistPath); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("failed to delete LaunchAgent plist: %w", err)
	}

	// Clean up installed binary in Application Support
	if targetBinary, err := GetInstalledBinaryPath(); err == nil {
		_ = os.Remove(targetBinary)
	}

	return nil
}

// GetStatus checks the current status of the LaunchAgent.
func GetStatus(binaryPath string) (*LaunchAgentStatus, error) {
	if runtime.GOOS != "darwin" {
		return &LaunchAgentStatus{
			Supported:    false,
			Installed:    false,
			Running:      false,
			StatusDetail: "LaunchAgent is only supported on macOS",
		}, nil
	}

	plistPath, err := GetPlistPath()
	if err != nil {
		return nil, err
	}

	installed := false
	if _, err := os.Stat(plistPath); err == nil {
		installed = true
	}

	running := false
	detail := "Not installed"
	if installed {
		detail = "Installed"
		ctx, cancel := context.WithTimeout(context.Background(), statusTimeout)
		defer cancel()
		out, err := exec.CommandContext(ctx, "launchctl", "list", LaunchAgentLabel).CombinedOutput()
		if err == nil && !strings.Contains(string(out), "Could not find service") {
			running = true
			detail = "Installed and running under launchd"
		} else {
			detail = "Installed (inactive / stopped)"
		}
	}

	absBinary, _ := filepath.Abs(binaryPath)

	return &LaunchAgentStatus{
		Supported:    true,
		Installed:    installed,
		Running:      running,
		PlistPath:    plistPath,
		Executable:   absBinary,
		StatusDetail: detail,
	}, nil
}
