//go:build !windows

package main

type ProgressWindow struct{}

func NewProgressWindow(_ string) *ProgressWindow {
	return &ProgressWindow{}
}

func (w *ProgressWindow) SetStatus(_ string) {}

func (w *ProgressWindow) SetProgress(_ int) {}

func (w *ProgressWindow) Close() {}
