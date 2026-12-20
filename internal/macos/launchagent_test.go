package macos

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestGeneratePlist(t *testing.T) {
	plist, err := GeneratePlist("/usr/local/bin/cups-webui", 6310, "127.0.0.1")
	if err != nil {
		t.Fatalf("GeneratePlist failed: %v", err)
	}

	if !strings.Contains(plist, "<string>com.papercut.cups-webui</string>") {
		t.Errorf("expected label com.papercut.cups-webui in plist")
	}
	if !strings.Contains(plist, "<string>/usr/local/bin/cups-webui</string>") {
		t.Errorf("expected binary path in plist")
	}
	if !strings.Contains(plist, "<string>6310</string>") {
		t.Errorf("expected port in plist")
	}
	if !strings.Contains(plist, "<key>RunAtLoad</key>") {
		t.Errorf("expected RunAtLoad key in plist")
	}
	if !strings.Contains(plist, "<key>WorkingDirectory</key>") {
		t.Errorf("expected WorkingDirectory key in plist")
	}
}

// withHome points the plist and installed-binary paths into a temporary home
// folder, and returns a fake binary to install.
func withHome(t *testing.T) (home, binary string) {
	t.Helper()
	if runtime.GOOS != "darwin" {
		t.Skip("starting at login is macOS only")
	}
	home = t.TempDir()
	t.Setenv("HOME", home)
	binary = filepath.Join(t.TempDir(), "cups-webui")
	if err := os.WriteFile(binary, []byte("fake binary"), 0755); err != nil {
		t.Fatal(err)
	}
	return home, binary
}

func TestSetStartAtLoginOn(t *testing.T) {
	_, binary := withHome(t)
	if err := SetStartAtLogin(binary, 6312, "127.0.0.1", true); err != nil {
		t.Fatalf("SetStartAtLogin(true): %v", err)
	}

	plistPath, _ := GetPlistPath()
	plist, err := os.ReadFile(plistPath)
	if err != nil {
		t.Fatalf("expected a plist at %s: %v", plistPath, err)
	}
	installed, _ := GetInstalledBinaryPath()
	if !strings.Contains(string(plist), "<string>"+installed+"</string>") || !strings.Contains(string(plist), "<string>6312</string>") {
		t.Errorf("plist should run the installed binary on port 6312:\n%s", plist)
	}
	if data, err := os.ReadFile(installed); err != nil || string(data) != "fake binary" {
		t.Errorf("expected the binary copied to %s, got %q, %v", installed, data, err)
	}
}

func TestSetStartAtLoginOffKeepsBinary(t *testing.T) {
	_, binary := withHome(t)
	if err := SetStartAtLogin(binary, 6312, "127.0.0.1", true); err != nil {
		t.Fatal(err)
	}
	if err := SetStartAtLogin(binary, 6312, "127.0.0.1", false); err != nil {
		t.Fatalf("SetStartAtLogin(false): %v", err)
	}

	plistPath, _ := GetPlistPath()
	if _, err := os.Stat(plistPath); !os.IsNotExist(err) {
		t.Errorf("expected the plist removed, got %v", err)
	}
	// The running service may be this binary: turning off start at login must not delete it.
	installed, _ := GetInstalledBinaryPath()
	if _, err := os.Stat(installed); err != nil {
		t.Errorf("expected the installed binary kept, got %v", err)
	}

	// Turning it off again is not an error.
	if err := SetStartAtLogin(binary, 6312, "127.0.0.1", false); err != nil {
		t.Errorf("second SetStartAtLogin(false): %v", err)
	}
}
