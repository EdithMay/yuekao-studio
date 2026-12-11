# Copyright (c) 2026 EdithMay. All rights reserved.
"""Generate version metadata, an original icon, and bundled dependency notices."""

import importlib.metadata
import json
from pathlib import Path
import shutil
import sys

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
GENERATED = ROOT / "desktop/generated"
GENERATED.mkdir(parents=True, exist_ok=True)
version = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))[
    "version"
]
version_tuple = tuple(int(part) for part in version.split(".")) + (0,)

icon = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
draw = ImageDraw.Draw(icon)
draw.rounded_rectangle((8, 8, 248, 248), radius=56, fill="#2449c8")
draw.polygon([(48, 65), (117, 80), (117, 200), (48, 185)], fill="#ffffff")
draw.polygon([(137, 80), (206, 65), (206, 185), (137, 200)], fill="#dce8ff")
draw.line([(73, 106), (98, 111)], fill="#2449c8", width=8)
draw.line([(73, 132), (98, 137)], fill="#2449c8", width=8)
draw.line([(157, 133), (169, 145), (192, 113)], fill="#2449c8", width=11)
icon.save(
    GENERATED / "app.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)

version_info = f"""VSVersionInfo(
  ffi=FixedFileInfo(filevers={version_tuple!r}, prodvers={version_tuple!r}, mask=0x3f, flags=0x0, OS=0x40004, fileType=0x1, subtype=0x0, date=(0, 0)),
  kids=[StringFileInfo([StringTable('080404B0', [
    StringStruct('CompanyName', 'EdithMay'),
    StringStruct('FileDescription', '粤考 Studio · PDF 机考模拟系统'),
    StringStruct('FileVersion', '{version}'),
    StringStruct('InternalName', 'YuekaoStudio'),
    StringStruct('LegalCopyright', 'Copyright (c) 2026 EdithMay. All rights reserved.'),
    StringStruct('OriginalFilename', 'YuekaoStudio.exe'),
    StringStruct('ProductName', '粤考 Studio'),
    StringStruct('ProductVersion', '{version}')
  ])]), VarFileInfo([VarStruct('Translation', [2052, 1200])])]
)
"""
(GENERATED / "version_info.txt").write_text(version_info, encoding="utf-8")

legal = GENERATED / "legal"
legal.mkdir(exist_ok=True)
shutil.copytree(ROOT / "desktop/licenses", legal / "reference-licenses", dirs_exist_ok=True)
notices = [
    "# Third-party notices / 第三方组件声明",
    "",
    f"粤考 Studio {version} — Copyright (c) 2026 EdithMay. All rights reserved.",
    "",
    "原创版权声明不替代第三方许可。完整许可证文本位于 `_internal/legal`。",
    "",
    "PyMuPDF / MuPDF: GNU AGPL v3 or a commercial license from Artifex.",
    "Official licensing information: https://pymupdf.readthedocs.io/en/latest/about.html#license-and-copyright",
    "The full GNU AGPL v3 text is included in reference-licenses/AGPL-3.0.txt.",
    "",
    "## Python components",
    "",
]
for dist in sorted(
    importlib.metadata.distributions(), key=lambda item: item.metadata["Name"].lower()
):
    name = dist.metadata["Name"]
    dest = legal / name
    dest.mkdir(exist_ok=True)
    (dest / "METADATA.txt").write_text(
        dist.read_text("METADATA") or dist.read_text("PKG-INFO") or name,
        encoding="utf-8",
    )
    copied = []
    for relative in dist.files or []:
        if any(
            token in str(relative).lower()
            for token in ("license", "copying", "copyright")
        ):
            source = Path(dist.locate_file(relative))
            if source.is_file() and source.suffix.lower() not in (
                ".py",
                ".pyc",
                ".pyd",
                ".dll",
            ):
                target = dest / Path(
                    str(relative).replace("../", "").replace("..\\", "")
                )
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
                copied.append(source.name)
    license_name = (
        dist.metadata.get("License-Expression")
        or dist.metadata.get("License")
        or "See component metadata / license files"
    )
    notices.append(
        f"- {name} {dist.version}: {license_name.splitlines()[0][:180]} ({len(copied)} license files)"
    )

python_license = Path(sys.base_prefix) / "LICENSE.txt"
if python_license.exists():
    shutil.copy2(python_license, legal / "Python-LICENSE.txt")
notices += ["", "## Browser components", ""]
for package in ("react", "react-dom", "scheduler", "lucide-react", "katex"):
    source_dir = ROOT / "frontend/node_modules" / package
    metadata = json.loads((source_dir / "package.json").read_text(encoding="utf-8"))
    dest = legal / ("npm-" + package)
    dest.mkdir(exist_ok=True)
    for source in source_dir.rglob("*"):
        if source.is_file() and source.name.lower().startswith(
            ("license", "copying", "copyright")
        ):
            target = dest / source.relative_to(source_dir)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
    notices.append(
        f"- {package} {metadata['version']}: {metadata.get('license', 'See license files')}"
    )
notices += [
    "",
    "Microsoft Edge WebView2 Runtime is separately licensed by Microsoft; its official bootstrapper is included in the installer.",
    "",
]
(legal / "THIRD_PARTY_NOTICES.md").write_text("\n".join(notices), encoding="utf-8")
print(f"Prepared desktop resources for {version}.")
