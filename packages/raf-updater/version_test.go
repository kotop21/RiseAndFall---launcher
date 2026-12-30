package main

import "testing"

func TestCleanVersion(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"v1.2.3", "1.2.3"},
		{"V2.0.0-beta", "2.0.0"},
		{"  v0.1.11  ", "0.1.11"},
		{"2.3.4+build.1", "2.3.4"},
		{"", "0.0.0"},
	}
	for _, tc := range cases {
		if got := CleanVersion(tc.in); got != tc.want {
			t.Errorf("CleanVersion(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestCompareVersions(t *testing.T) {
	if CompareVersions("0.1.11", "2.0.0") >= 0 {
		t.Fatal("expected 0.1.11 < 2.0.0")
	}
	if CompareVersions("2.0.1", "2.0.0") <= 0 {
		t.Fatal("expected 2.0.1 > 2.0.0")
	}
	if CompareVersions("v2.0.0", "2.0.0") != 0 {
		t.Fatal("expected v2.0.0 == 2.0.0")
	}
	if CompareVersions("2.1.0", "2.0.9") <= 0 {
		t.Fatal("expected 2.1.0 > 2.0.9")
	}
	if !IsNewerVersion("v2.3.0", "2.2.0") {
		t.Fatal("expected v2.3.0 newer than 2.2.0")
	}
	if IsNewerVersion("v2.2.0", "2.2.0") {
		t.Fatal("expected v2.2.0 not newer than 2.2.0")
	}
}
