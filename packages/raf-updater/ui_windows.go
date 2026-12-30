//go:build windows

package main

import (
	"runtime"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	modUser32            = windows.NewLazySystemDLL("user32.dll")
	modComctl32          = windows.NewLazySystemDLL("comctl32.dll")
	modGdi32             = windows.NewLazySystemDLL("gdi32.dll")
	modKernel32UI        = windows.NewLazySystemDLL("kernel32.dll")
	procGetModuleHandleW = modKernel32UI.NewProc("GetModuleHandleW")
	procRegisterClassExW = modUser32.NewProc("RegisterClassExW")
	procCreateWindowExW  = modUser32.NewProc("CreateWindowExW")
	procDefWindowProcW   = modUser32.NewProc("DefWindowProcW")
	procShowWindow       = modUser32.NewProc("ShowWindow")
	procUpdateWindow     = modUser32.NewProc("UpdateWindow")
	procGetMessageW      = modUser32.NewProc("GetMessageW")
	procTranslateMessage = modUser32.NewProc("TranslateMessage")
	procDispatchMessageW = modUser32.NewProc("DispatchMessageW")
	procPostMessageW     = modUser32.NewProc("PostMessageW")
	procPostQuitMessage  = modUser32.NewProc("PostQuitMessage")
	procDestroyWindow    = modUser32.NewProc("DestroyWindow")
	procSetWindowTextW   = modUser32.NewProc("SetWindowTextW")
	procSendMessageW     = modUser32.NewProc("SendMessageW")
	procGetSystemMetrics = modUser32.NewProc("GetSystemMetrics")
	procGetStockObject   = modGdi32.NewProc("GetStockObject")
	procInitCommonCtrls  = modComctl32.NewProc("InitCommonControlsEx")
)

const (
	wsOverlapped       = 0x00000000
	wsCaption          = 0x00C00000
	wsSysMenu          = 0x00080000
	wsMinimizeBox      = 0x00020000
	wsChild            = 0x40000000
	wsVisible          = 0x10000000
	wsExTopMost        = 0x00000008
	wmDestroy          = 0x0002
	wmClose            = 0x0010
	wmSetFont          = 0x0030
	smCxScreen         = 0
	smCyScreen         = 1
	colorWindowPlusOne = 6
	defaultGUIFont     = 17
	pbsMarquee         = 0x08
	pbmSetPos          = 0x0402
	pbmSetRange32      = 0x0406
	pbmSetMarquee      = 0x040A
	iccProgressClass   = 0x00000020
)

type wndClassExW struct {
	cbSize        uint32
	style         uint32
	lpfnWndProc   uintptr
	cbClsExtra    int32
	cbWndExtra    int32
	hInstance     uintptr
	hIcon         uintptr
	hCursor       uintptr
	hbrBackground uintptr
	lpszMenuName  *uint16
	lpszClassName *uint16
	hIconSm       uintptr
}

type pointW struct {
	x int32
	y int32
}

type msgW struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      pointW
}

type initCommonControlsEx struct {
	dwSize uint32
	dwICC  uint32
}

type ProgressWindow struct {
	hwnd     uintptr
	label    uintptr
	progress uintptr
	ready    chan struct{}
	done     chan struct{}
	once     sync.Once
	marquee  bool
}

func NewProgressWindow(title string) *ProgressWindow {
	w := &ProgressWindow{
		ready: make(chan struct{}),
		done:  make(chan struct{}),
	}
	go w.run(title)
	<-w.ready
	return w
}

func (w *ProgressWindow) run(title string) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer close(w.done)

	icc := initCommonControlsEx{
		dwSize: uint32(unsafe.Sizeof(initCommonControlsEx{})),
		dwICC:  iccProgressClass,
	}
	procInitCommonCtrls.Call(uintptr(unsafe.Pointer(&icc)))

	hInst, _, _ := procGetModuleHandleW.Call(0)
	className, _ := windows.UTF16PtrFromString("RafUpdaterProgressWnd")
	titlePtr, _ := windows.UTF16PtrFromString(title)

	wndProc := syscall.NewCallback(func(hwnd uintptr, msg uint32, wParam, lParam uintptr) uintptr {
		switch msg {
		case wmDestroy:
			procPostQuitMessage.Call(0)
			return 0
		}
		ret, _, _ := procDefWindowProcW.Call(hwnd, uintptr(msg), wParam, lParam)
		return ret
	})

	wc := wndClassExW{
		cbSize:        uint32(unsafe.Sizeof(wndClassExW{})),
		lpfnWndProc:   wndProc,
		hInstance:     hInst,
		hbrBackground: colorWindowPlusOne,
		lpszClassName: className,
	}
	procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))

	const winW = 420
	const winH = 128
	scrW, _, _ := procGetSystemMetrics.Call(smCxScreen)
	scrH, _, _ := procGetSystemMetrics.Call(smCyScreen)
	posX := (int(scrW) - winW) / 2
	posY := (int(scrH) - winH) / 2

	style := uintptr(wsOverlapped | wsCaption | wsSysMenu | wsMinimizeBox)
	hwnd, _, _ := procCreateWindowExW.Call(
		wsExTopMost,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(titlePtr)),
		style,
		uintptr(posX),
		uintptr(posY),
		winW,
		winH,
		0,
		0,
		hInst,
		0,
	)
	if hwnd == 0 {
		close(w.ready)
		return
	}
	w.hwnd = hwnd

	staticClass, _ := windows.UTF16PtrFromString("STATIC")
	initialText, _ := windows.UTF16PtrFromString("Checking for updates...")
	label, _, _ := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(staticClass)),
		uintptr(unsafe.Pointer(initialText)),
		wsChild|wsVisible,
		18,
		18,
		370,
		22,
		hwnd,
		0,
		hInst,
		0,
	)
	w.label = label

	font, _, _ := procGetStockObject.Call(defaultGUIFont)
	if font != 0 && label != 0 {
		procSendMessageW.Call(label, wmSetFont, font, 1)
	}

	progClass, _ := windows.UTF16PtrFromString("msctls_progress32")
	progress, _, _ := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(progClass)),
		0,
		wsChild|wsVisible|pbsMarquee,
		18,
		48,
		370,
		22,
		hwnd,
		0,
		hInst,
		0,
	)
	w.progress = progress
	w.marquee = true
	if progress != 0 {
		procSendMessageW.Call(progress, pbmSetRange32, 0, 100)
		procSendMessageW.Call(progress, pbmSetMarquee, 1, 30)
	}

	procShowWindow.Call(hwnd, swShowNormal)
	procUpdateWindow.Call(hwnd)
	close(w.ready)

	var m msgW
	for {
		ret, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(ret) <= 0 {
			break
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		procDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
}

func (w *ProgressWindow) SetStatus(text string) {
	if w == nil || w.label == 0 {
		return
	}
	if ptr, err := windows.UTF16PtrFromString(text); err == nil {
		procSetWindowTextW.Call(w.label, uintptr(unsafe.Pointer(ptr)))
	}
}

func (w *ProgressWindow) SetProgress(percent int) {
	if w == nil || w.progress == 0 {
		return
	}
	if percent < 0 {
		if !w.marquee {
			w.marquee = true
			procSendMessageW.Call(w.progress, pbmSetMarquee, 1, 30)
		}
		return
	}
	if w.marquee {
		w.marquee = false
		procSendMessageW.Call(w.progress, pbmSetMarquee, 0, 0)
	}
	if percent > 100 {
		percent = 100
	}
	procSendMessageW.Call(w.progress, pbmSetPos, uintptr(percent), 0)
}

func (w *ProgressWindow) Close() {
	if w == nil {
		return
	}
	w.once.Do(func() {
		if w.hwnd != 0 {
			procPostMessageW.Call(w.hwnd, wmClose, 0, 0)
			procDestroyWindow.Call(w.hwnd)
		}
		<-w.done
	})
}
