# Copyright (c) 2026 EdithMay. All rights reserved.
"""Windows desktop entry point. No personal seed files are imported."""

import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import socket
import sys
import threading
import time
import urllib.request

APP_NAME = "粤考 Studio"
MUTEX_NAME = "Local\\EdithMay.YuekaoStudio"
RESOURCE_ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(RESOURCE_ROOT))


def message(text, error=False):
    ctypes.windll.user32.MessageBoxW(None, text, APP_NAME, 0x10 if error else 0x40)


def acquire_instance(custom_root):
    """Return a retained OS mutex, or bring the existing window forward."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.argtypes = (wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR)
    kernel.CreateMutexW.restype = wintypes.HANDLE
    name = MUTEX_NAME
    if custom_root:
        name += "." + hashlib.sha256(str(custom_root).lower().encode()).hexdigest()[:16]
    handle = kernel.CreateMutexW(None, False, name)
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    if ctypes.get_last_error() == 183:
        user = ctypes.windll.user32
        user.FindWindowW.argtypes = (wintypes.LPCWSTR, wintypes.LPCWSTR)
        user.FindWindowW.restype = wintypes.HWND
        user.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
        user.SetForegroundWindow.argtypes = (wintypes.HWND,)
        window = user.FindWindowW(None, APP_NAME)
        if window:
            user.ShowWindow(window, 9)
            user.SetForegroundWindow(window)
        kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
        kernel.CloseHandle(handle)
        return None
    return handle


def reserve_port(state_file):
    """Keep the origin stable so the user's font preference survives restarts."""
    preferred = 18765
    try:
        saved = int(json.loads(state_file.read_text(encoding="utf-8"))["port"])
        if 1024 <= saved <= 65535:
            preferred = saved
    except (OSError, ValueError, KeyError, TypeError):
        pass
    for port in (preferred, *range(18765, 18865), 0):
        listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            listener.bind(("127.0.0.1", port))
            listener.listen(128)
            selected = listener.getsockname()[1]
            state_file.write_text(json.dumps({"port": selected}), encoding="utf-8")
            return listener, selected
        except OSError:
            listener.close()
    raise RuntimeError("无法绑定本机端口，请检查安全软件设置。")


def configure_logging(root):
    log_dir = root / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(
        log_dir / "desktop.log", maxBytes=2_000_000, backupCount=3, encoding="utf-8"
    )
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    )
    logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
    return log_dir


def wait_until_ready(server, thread, url):
    # Do not send localhost requests through a machine's HTTP proxy.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        if not thread.is_alive():
            raise RuntimeError("本地服务启动失败，请查看 logs/desktop.log。")
        if server.started:
            try:
                with opener.open(url + "/api/health", timeout=1) as response:
                    if json.load(response).get("status") == "ok":
                        return
            except (OSError, ValueError):
                pass
        time.sleep(0.1)
    raise RuntimeError("本地服务启动超时，请查看 logs/desktop.log。")


def smoke_check(url, root):
    """Build-only check with a disposable data folder, never the user's data."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    results = {"status": "ok", "data_dir": str(root / "data")}
    for route in ("/", "/api/health", "/api/papers", "/api/attempts", "/api/dashboard"):
        with opener.open(url + route, timeout=20) as response:
            body = response.read()
            if response.status != 200 or not body:
                raise RuntimeError("打包检查失败：" + route)
            if route == "/" and b"<html" not in body.lower():
                raise RuntimeError("打包文件缺少前端页面。")
            if route in ("/api/papers", "/api/attempts"):
                if json.loads(body) != []:
                    raise RuntimeError("打包检查应使用空白数据目录。")
            results[route] = response.status
    import fitz
    from PIL import Image
    import webview
    from webview.platforms import winforms

    # Import native renderer and exercise the two bundled native image/PDF libraries.
    pdf = fitz.open()
    pdf.new_page().get_pixmap()
    pdf.close()
    Image.new("RGB", (2, 2)).save(root / "native-image-check.png")
    if not (RESOURCE_ROOT / "scripts/windows_ocr.ps1").is_file():
        raise RuntimeError("打包文件缺少 Windows OCR 脚本。")
    results["renderer"] = "edgechromium" if winforms.is_chromium else "unavailable"
    if not winforms.is_chromium:
        raise RuntimeError("未检测到 Microsoft Edge WebView2 Runtime。")
    (root / "smoke-result.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def main():
    parser = argparse.ArgumentParser(description=APP_NAME)
    parser.add_argument("--data-dir", type=Path, help="自定义数据目录；通常不需要设置")
    parser.add_argument("--smoke-test", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--smoke-ui", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if (args.smoke_test or args.smoke_ui) and not args.data_dir:
        parser.error("打包检查必须指定隔离的 --data-dir")

    default_root = (
        Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
        / "EdithMay/YuekaoStudio"
    )
    custom_data = args.data_dir or (
        Path(os.environ["EXAM_DATA_DIR"]) if os.environ.get("EXAM_DATA_DIR") else None
    )
    root = custom_data.resolve().parent if custom_data else default_root
    data = custom_data.resolve() if custom_data else root / "data"
    root.mkdir(parents=True, exist_ok=True)
    os.environ["EXAM_DATA_DIR"] = str(data)
    log_dir = configure_logging(root)
    mutex = None
    server = None
    thread = None
    listener = None
    try:
        mutex = acquire_instance(data if custom_data else None)
        if not mutex:
            return 0
        from backend.main import app
        import uvicorn

        listener, port = reserve_port(root / "desktop-state.json")
        url = f"http://127.0.0.1:{port}"
        server = uvicorn.Server(
            uvicorn.Config(
                app,
                host="127.0.0.1",
                port=port,
                log_config=None,
                access_log=False,
                loop="asyncio",
                http="h11",
                ws="none",
                timeout_graceful_shutdown=15,
            )
        )
        thread = threading.Thread(
            target=server.run,
            kwargs={"sockets": [listener]},
            name="yuekao-api",
            daemon=True,
        )
        thread.start()
        wait_until_ready(server, thread, url)
        logging.info("Desktop ready: %s; data: %s", url, data)
        if args.smoke_test:
            smoke_check(url, root)
            return 0

        import webview
        from webview.menu import Menu, MenuAction, MenuSeparator
        from webview.platforms import winforms

        if not winforms.is_chromium:
            raise RuntimeError(
                "缺少 Microsoft Edge WebView2 Runtime。请重新运行安装包，联网完成 WebView2 安装后再启动。"
            )
        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
        window = webview.create_window(
            APP_NAME,
            f"{url}/?v={app.version}",
            width=1440,
            height=960,
            min_size=(1024, 700),
            confirm_close=not args.smoke_ui,
            background_color="#f5f7fb",
        )
        menu = [
            Menu(
                "应用",
                [
                    MenuAction("打开数据文件夹", lambda: os.startfile(str(data))),
                    MenuAction("打开日志文件夹", lambda: os.startfile(str(log_dir))),
                    MenuAction(
                        "使用说明",
                        lambda: os.startfile(
                            str(RESOURCE_ROOT / "desktop/使用说明.txt")
                        ),
                    ),
                    MenuSeparator(),
                    MenuAction("退出", window.destroy),
                ],
            )
        ]

        ui_failed = threading.Event()

        def on_loaded():
            if args.smoke_ui:

                def verify_ui():
                    try:
                        result = window.evaluate_js(
                            "JSON.stringify({title: document.title, text: document.body.innerText, ready: document.readyState, url: location.href})"
                        )
                        rendered = json.loads(result)
                        if rendered.get(
                            "ready"
                        ) != "complete" or "备考工作台" not in rendered.get("text", ""):
                            raise RuntimeError("桌面窗口没有成功渲染应用页面。")
                        (root / "ui-result.json").write_text(result, encoding="utf-8")
                    except Exception:
                        ui_failed.set()
                        logging.exception("UI check failed")
                    finally:
                        window.destroy()

                threading.Timer(3, verify_ui).start()

        window.events.loaded += on_loaded
        webview.start(
            gui="edgechromium",
            debug=False,
            private_mode=False,
            storage_path=str(root / "webview-profile"),
            menu=menu,
            localization={
                "global.quitConfirmation": "关闭粤考 Studio？练习进度会自动保存，全真模拟考试的计时不会暂停。",
                "global.ok": "确定",
                "global.quit": "退出",
                "global.cancel": "取消",
                "global.saveFile": "保存文件",
                "windows.fileFilter.allFiles": "所有文件",
                "windows.fileFilter.otherFiles": "其他文件类型",
            },
        )
        return 1 if ui_failed.is_set() else 0
    except Exception as exc:
        logging.exception("Desktop failed")
        if not (args.smoke_test or args.smoke_ui):
            message(
                f"启动失败：{exc}\n\n日志位置：{log_dir / 'desktop.log'}", error=True
            )
        return 1
    finally:
        if server:
            server.should_exit = True
        if thread:
            thread.join(timeout=20)
        if listener:
            listener.close()
        if mutex:
            kernel = ctypes.windll.kernel32
            kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
            kernel.CloseHandle(mutex)


if __name__ == "__main__":
    sys.exit(main())
