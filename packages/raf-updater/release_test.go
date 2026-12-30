package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestCheckLatestReleaseAndDownload(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/launcher/info":
			_ = json.NewEncoder(w).Encode(map[string]string{
				"url":  "http://" + r.Host + "/download.zip",
				"name": "RiseAndFall-Launcher_Portable_v2.4.0.zip",
				"tag":  "v2.4.0",
				"type": "portable",
			})
		case "/download.zip":
			_, _ = w.Write([]byte("PK_DUMMY_ZIP_CONTENT"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	info, err := fetchFromBackend(context.Background(), srv.URL+"/launcher/info?type=portable")
	if err != nil {
		t.Fatalf("fetchFromBackend failed: %v", err)
	}
	if info.Version != "v2.4.0" {
		t.Fatalf("Version = %q, want v2.4.0", info.Version)
	}

	dest := filepath.Join(t.TempDir(), "update.zip")
	var lastPct int
	if err := DownloadFile(context.Background(), info.URL, dest, func(_, _ int64, pct int) {
		lastPct = pct
	}); err != nil {
		t.Fatalf("DownloadFile failed: %v", err)
	}
	if lastPct != 100 {
		t.Fatalf("lastPct = %d, want 100", lastPct)
	}
	data, err := os.ReadFile(dest)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "PK_DUMMY_ZIP_CONTENT" {
		t.Fatalf("unexpected downloaded content: %q", string(data))
	}
}
