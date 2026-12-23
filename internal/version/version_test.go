package version

import "testing"

func TestLabel(t *testing.T) {
	saved := Version
	t.Cleanup(func() { Version = saved })

	for _, tc := range []struct{ version, want string }{
		{"0.2.0", "v0.2.0"},
		{"1.0.0-beta.1", "v1.0.0-beta.1"},
		{"dev", "dev"},
		{"dev-abc1234", "dev-abc1234"},
		{"", ""},
	} {
		t.Run(tc.version, func(t *testing.T) {
			Version = tc.version
			if got := Label(); got != tc.want {
				t.Errorf("Label() with Version %q = %q, want %q", tc.version, got, tc.want)
			}
		})
	}
}
