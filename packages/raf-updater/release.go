package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"
)

var (
	// defaultAPIURL is overridden at build time via -ldflags "-X main.defaultAPIURL=...".
	defaultAPIURL = "https://raf-game.com"
	// builtVersion is overridden at build time via -ldflags "-X main.builtVersion=...".
	builtVersion = "0.0.0"
)

const (
	githubReleasesAPI = "https://api.github.com/repos/kotop21/RiseAndFall---launcher/releases?per_page=5"
	updaterUserAgent  = "RafLauncher-Updater"
)

type ReleaseInfo struct {
	Version string
	URL     string
	Name    string
	Type    string
}

type backendLauncherInfo struct {
	URL  string `json:"url"`
	Name string `json:"name"`
	Tag  string `json:"tag"`
	Type string `json:"type"`
}

type githubAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

type githubRelease struct {
	TagName     string        `json:"tag_name"`
	Name        string        `json:"name"`
	PublishedAt string        `json:"published_at"`
	Assets      []githubAsset `json:"assets"`
}

func CheckLatestRelease(ctx context.Context, apiBaseURL string) (*ReleaseInfo, error) {
	base := strings.TrimRight(strings.TrimSpace(apiBaseURL), "/")
	if base != "" {
		info, err := fetchFromBackend(ctx, base+"/launcher/info?type=portable")
		if err == nil && info != nil && info.URL != "" {
			return info, nil
		}
	}
	return fetchFromGitHub(ctx, githubReleasesAPI)
}

func fetchFromBackend(ctx context.Context, endpoint string) (*ReleaseInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", updaterUserAgent)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("backend returned HTTP %d", resp.StatusCode)
	}

	var payload backendLauncherInfo
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil, err
	}
	url := strings.TrimSpace(payload.URL)
	tag := strings.TrimSpace(payload.Tag)
	if url == "" || tag == "" {
		return nil, errors.New("backend launcher info missing url or tag")
	}

	return &ReleaseInfo{
		Version: tag,
		URL:     url,
		Name:    strings.TrimSpace(payload.Name),
		Type:    strings.TrimSpace(payload.Type),
	}, nil
}

func fetchFromGitHub(ctx context.Context, endpoint string) (*ReleaseInfo, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", updaterUserAgent)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("github API returned HTTP %d", resp.StatusCode)
	}

	var releases []githubRelease
	if err := json.NewDecoder(resp.Body).Decode(&releases); err != nil {
		return nil, err
	}
	if len(releases) == 0 {
		return nil, errors.New("no releases returned from github")
	}

	sort.Slice(releases, func(i, j int) bool {
		ti, _ := time.Parse(time.RFC3339, releases[i].PublishedAt)
		tj, _ := time.Parse(time.RFC3339, releases[j].PublishedAt)
		return ti.After(tj)
	})

	latest := releases[0]
	var zipURL, exeURL, assetName string
	for _, a := range latest.Assets {
		lower := strings.ToLower(a.Name)
		if strings.HasSuffix(lower, ".zip") && zipURL == "" {
			zipURL = a.BrowserDownloadURL
			assetName = a.Name
		} else if strings.HasSuffix(lower, ".exe") && exeURL == "" {
			exeURL = a.BrowserDownloadURL
			if assetName == "" {
				assetName = a.Name
			}
		}
	}

	downloadURL := zipURL
	if downloadURL == "" {
		downloadURL = exeURL
	}
	if downloadURL == "" {
		return nil, fmt.Errorf("release %s has no downloadable assets", latest.TagName)
	}

	return &ReleaseInfo{
		Version: strings.TrimSpace(latest.TagName),
		URL:     strings.TrimSpace(downloadURL),
		Name:    assetName,
		Type:    "portable",
	}, nil
}

func DownloadFile(
	ctx context.Context,
	url string,
	destPath string,
	onProgress func(downloaded, total int64, percent int),
) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", updaterUserAgent)
	req.Header.Set("Accept", "application/octet-stream, */*")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("download failed with HTTP %d", resp.StatusCode)
	}

	partPath := destPath + ".part"
	out, err := os.OpenFile(partPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}

	total := resp.ContentLength
	var downloaded int64
	buf := make([]byte, 64*1024)
	lastReport := time.Time{}

	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if _, writeErr := out.Write(buf[:n]); writeErr != nil {
				_ = out.Close()
				_ = os.Remove(partPath)
				return writeErr
			}
			downloaded += int64(n)
			if onProgress != nil && time.Since(lastReport) >= 80*time.Millisecond {
				lastReport = time.Now()
				pct := -1
				if total > 0 {
					pct = int((downloaded * 100) / total)
					if pct > 100 {
						pct = 100
					}
				}
				onProgress(downloaded, total, pct)
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			_ = out.Close()
			_ = os.Remove(partPath)
			return readErr
		}
	}

	if err := out.Close(); err != nil {
		_ = os.Remove(partPath)
		return err
	}

	if onProgress != nil {
		onProgress(downloaded, total, 100)
	}

	return os.Rename(partPath, destPath)
}
