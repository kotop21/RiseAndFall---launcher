package main

import (
	"strconv"
	"strings"
)

// CleanVersion normalizes a semver-like string (e.g. "v2.2.0-beta" -> "2.2.0").
func CleanVersion(v string) string {
	s := strings.TrimSpace(v)
	if s == "" {
		return "0.0.0"
	}
	s = strings.TrimLeft(s, "vV")
	if idx := strings.IndexByte(s, '-'); idx != -1 {
		s = s[:idx]
	}
	if idx := strings.IndexByte(s, '+'); idx != -1 {
		s = s[:idx]
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return "0.0.0"
	}
	return s
}

func parseVersionParts(v string) []int {
	clean := CleanVersion(v)
	raw := strings.Split(clean, ".")
	parts := make([]int, 0, len(raw))
	for _, p := range raw {
		n, err := strconv.Atoi(strings.TrimSpace(p))
		if err != nil || n < 0 {
			parts = append(parts, 0)
			continue
		}
		parts = append(parts, n)
	}
	return parts
}

// CompareVersions compares two version strings: returns -1 if a < b, 0 if a == b, 1 if a > b.
func CompareVersions(a, b string) int {
	pa := parseVersionParts(a)
	pb := parseVersionParts(b)
	maxLen := len(pa)
	if len(pb) > maxLen {
		maxLen = len(pb)
	}
	for i := 0; i < maxLen; i++ {
		var va, vb int
		if i < len(pa) {
			va = pa[i]
		}
		if i < len(pb) {
			vb = pb[i]
		}
		if va < vb {
			return -1
		}
		if va > vb {
			return 1
		}
	}
	return 0
}

// IsNewerVersion returns true when remote is strictly newer than local.
func IsNewerVersion(remote, local string) bool {
	return CompareVersions(remote, local) > 0
}
