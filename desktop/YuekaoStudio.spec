# Copyright (c) 2026 EdithMay. All rights reserved.
from pathlib import Path
from PyInstaller.utils.hooks import collect_all, collect_submodules

root = Path(SPECPATH).parent
datas = [
    (str(root / "frontend/dist"), "frontend/dist"),
    (str(root / "scripts/windows_ocr.ps1"), "scripts"),
    (str(root / "desktop/使用说明.txt"), "desktop"),
    (str(root / "LICENSE"), "."),
    (str(root / "COPYRIGHT.md"), "."),
    (str(root / "desktop/generated/legal"), "legal"),
]
binaries = []
hiddenimports = collect_submodules("backend") + ["uvicorn.loops.asyncio", "uvicorn.protocols.http.h11_impl", "uvicorn.lifespan.on"]
for package in ("webview", "clr_loader", "pythonnet"):
    more_data, more_binaries, more_imports = collect_all(package)
    datas += more_data
    binaries += more_binaries
    hiddenimports += more_imports

a = Analysis(
    [str(root / "desktop/launcher.py")],
    pathex=[str(root)],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["pytest", "tkinter", "IPython", "numpy", "matplotlib", "PyQt5", "PyQt6", "PySide2", "PySide6", "webview.platforms.qt", "webview.platforms.gtk", "webview.platforms.cocoa", "webview.platforms.android"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="YuekaoStudio", debug=False, strip=False, upx=False, console=False, icon=str(root / "desktop/generated/app.ico"), version=str(root / "desktop/generated/version_info.txt"))
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name="YuekaoStudio")
