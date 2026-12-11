# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

"""Coordinates are always PDF points; rendered images are lossless source crops."""

import hashlib
import json
import os
import re
import subprocess
import time
from pathlib import Path
import fitz
from fastapi import HTTPException
from . import db
from .service import uid
from .sections import extract_document_sections, apply_pdf_sections


def crop(document, page_number, bbox):
    if not 1 <= page_number <= document["page_count"]:
        raise HTTPException(422, "页码超出 PDF 范围")
    with fitz.open(db.DATA / document["path"]) as pdf:
        page = pdf[page_number - 1]
        x0, y0, x1, y1 = bbox
        if not all(
            isinstance(v, (int, float)) and __import__("math").isfinite(v) for v in bbox
        ):
            raise HTTPException(422, "裁剪坐标必须是有限数值")
        if (
            x0 < 0
            or y0 < 0
            or x1 > page.rect.width + 0.01
            or y1 > page.rect.height + 0.01
            or x1 - x0 < 2
            or y1 - y0 < 2
        ):
            raise HTTPException(422, "裁剪区域应在页面内且宽高不小于 2 点")
        asset = f"crops/{uid('crop')}.png"
        page.get_pixmap(matrix=fitz.Matrix(2.4, 2.4), clip=fitz.Rect(bbox)).save(
            db.DATA / asset
        )
    return {
        "type": "image",
        "asset": asset,
        "page": page_number,
        "bbox": list(bbox),
        "document_id": document["id"],
    }


def page_image(document, page_number):
    if not 1 <= page_number <= document["page_count"]:
        raise HTTPException(422, "页码超出 PDF 范围")
    path = db.DATA / f"pages/{document['id']}/{page_number:04d}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        with fitz.open(db.DATA / document["path"]) as pdf:
            pdf[page_number - 1].get_pixmap(matrix=fitz.Matrix(2.5, 2.5)).save(path)
    return path


def read_document(path, filename):
    content = path.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    with db.connect() as conn:
        existing = conn.execute(
            "SELECT payload FROM documents WHERE hash=?", (digest,)
        ).fetchone()
        if existing:
            return json.loads(existing["payload"])
    identifier = uid("doc")
    pages = []
    try:
        with fitz.open(path) as pdf:
            if pdf.needs_pass or not len(pdf) or len(pdf) > 300:
                raise ValueError("不支持加密、空白或超过 300 页的 PDF")
            for i, page in enumerate(pdf):
                lines = []
                for block in page.get_text("dict", sort=True)["blocks"]:
                    for line in block.get("lines", []):
                        text = "".join(span["text"] for span in line["spans"]).strip()
                        if text:
                            lines.append({"text": text, "bbox": list(line["bbox"])})
                pages.append(
                    {
                        "number": i + 1,
                        "width": page.rect.width,
                        "height": page.rect.height,
                        "lines": lines,
                        "engine": "text" if lines else "scan",
                    }
                )
    except (RuntimeError, ValueError, fitz.FileDataError) as exc:
        raise HTTPException(422, f"无法读取 PDF：{exc}") from exc
    relative = f"originals/{identifier}.pdf"
    (db.DATA / relative).write_bytes(content)
    document = dict(
        id=identifier,
        filename=filename,
        path=relative,
        hash=digest,
        page_count=len(pages),
        pages=pages,
        warnings=[],
    )
    scans = [p for p in pages if not p["lines"]]
    if scans:
        if os.name == "nt":
            for p in scans:
                page_image(document, p["number"])
            try:
                # The helper only reads task-owned page images, and uses the installed Windows OCR engine.
                completed = subprocess.run(
                    [
                        "powershell.exe",
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-File",
                        str(db.ROOT / "scripts/windows_ocr.ps1"),
                        "-InputDirectory",
                        str(db.DATA / "pages" / identifier),
                    ],
                    capture_output=True,
                    timeout=240,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                )
                if completed.returncode:
                    raise RuntimeError("Windows 中文 OCR 不可用")
                for p in scans:
                    ocr = json.loads(
                        (
                            db.DATA
                            / f"pages/{identifier}/{p['number']:04d}.png.ocr.json"
                        ).read_text(encoding="utf-8-sig")
                    )
                    sx, sy = p["width"] / ocr["width"], p["height"] / ocr["height"]
                    p["engine"] = "windows-ocr"
                    for line in ocr["lines"]:
                        words = line["words"]
                        if words:
                            bbox = [
                                min(w["x"] for w in words) * sx,
                                min(w["y"] for w in words) * sy,
                                max(w["x"] + w["width"] for w in words) * sx,
                                max(w["y"] + w["height"] for w in words) * sy,
                            ]
                            p["lines"].append(
                                {"text": re.sub(r"\s+", "", line["text"]), "bbox": bbox}
                            )
                    p["lines"].sort(
                        key=lambda line_item: (
                            round(line_item["bbox"][1] / 5),
                            line_item["bbox"][0],
                        )
                    )
                document["warnings"].append(
                    f"{len(scans)} 页扫描件已使用本机 Windows 中文 OCR；文字仅作辅助检索，原图为准，请校对题号和裁剪边界。"
                )
            except (
                subprocess.TimeoutExpired,
                RuntimeError,
                OSError,
                ValueError,
            ) as exc:
                document["warnings"].append(
                    f"OCR 未完成：{exc}。可在校对台手动框选建题。"
                )
        else:
            document["warnings"].append(
                "扫描 PDF 尚未配置此平台的 OCR，请使用框选建题或导入结构化试卷。"
            )
    with db.connect(write=True) as conn:
        conn.execute(
            "INSERT INTO documents VALUES(?,?,?)",
            (identifier, digest, json.dumps(document, ensure_ascii=False)),
        )
    return document


def span_blocks(document, start, end):
    blocks, texts = [], []
    p0, y0 = start
    p1, y1 = end
    for number in range(p0, p1 + 1):
        p = document["pages"][number - 1]
        top = max(0, y0 - 4) if number == p0 else 25
        bottom = min(p["height"], y1 - 5) if number == p1 else p["height"] - 25
        if bottom - top < 5:
            continue
        # Keep wide margins so graphical options, table units and axes are preserved.
        left = max(
            0, min((line_item["bbox"][0] for line_item in p["lines"]), default=20) - 8
        )
        right = min(
            p["width"],
            max(
                (line_item["bbox"][2] for line_item in p["lines"]),
                default=p["width"] - 20,
            )
            + 10,
        )
        blocks.append(crop(document, number, [left, top, right, bottom]))
        texts.extend(
            line_item["text"]
            for line_item in p["lines"]
            if top <= line_item["bbox"][1] < bottom
        )
    return blocks, "\n".join(texts)


def parse_paper(document, title="", subject_kind="auto"):
    extracted_sections = extract_document_sections(
        document, "essay" if subject_kind == "essay" else "aptitude"
    )
    heading_lookup = {
        (source["page"], tuple(source["bbox"])): section
        for section in extracted_sections
        for source in section["occurrences"]
    }
    subjects = []
    objective = dict(
        id=uid("subject"),
        kind="aptitude",
        title="行政职业能力测验",
        duration_seconds=5400,
        questions=[],
        materials=[],
    )
    essay = dict(
        id=uid("subject"),
        kind="essay",
        title="申论",
        duration_seconds=7200,
        questions=[],
        materials=[],
    )
    subjects.extend([objective, essay])
    events = []
    section = ""
    section_id = None
    is_essay = subject_kind == "essay"
    last_number = 0
    essay_number = 0
    in_requirements = False
    for p in document["pages"]:
        lines = p["lines"]
        all_text = "".join(line_item["text"] for line_item in lines)
        if "申论" in all_text and ("注意事项" in all_text or len(all_text) < 450):
            events.append({"kind": "stop", "position": (p["number"], 0)})
            if subject_kind == "aptitude":
                break
            is_essay = True
            section, section_id = "", None
        for line in lines:
            t = re.sub(r"\s+", "", line["text"])
            x, y, _, _ = line["bbox"]
            pos = (p["number"], y)
            heading = heading_lookup.get((p["number"], tuple(line["bbox"])))
            if heading and heading["subject_kind"] == (
                "essay" if is_essay else "aptitude"
            ):
                section, section_id = heading["name"], heading["id"]
                events.append(
                    {"kind": "stop", "position": pos, "section_id": section_id}
                )
                if is_essay:
                    in_requirements = True
                continue
            if not is_essay:
                if re.match(
                    r"^[（(][一二三四五六七八九十123456789][）)]$", t
                ) or re.match(
                    r"^[一二三四五六七八九十]+、(?:根据|阅读).*(?:回答|完成).*\d+[—\-~～至]\d+题",
                    t,
                ):
                    events.append(
                        {
                            "kind": "data",
                            "position": pos,
                            "title": line["text"],
                        }
                    )
                # Windows OCR commonly reads 1 as I or ] and the printed "8." as &.
                candidate = re.sub(r"^[Il\]］](?=[\d.．、。·,，])", "1", t)
                candidate = re.sub(r"^(\d{0,2})&", lambda m: m[1] + "8.", candidate)
                match = re.match(r"^(\d{1,3})[.．、。·,，]", candidate)
                if match and x < p["width"] * 0.22:
                    number = int(match[1])
                    if 0 < number <= 200 and last_number < number <= last_number + 12:
                        last_number = number
                        events.append(
                            {
                                "kind": "choice",
                                "position": pos,
                                "number": number,
                                "section": section,
                                "section_id": section_id,
                            }
                        )
            else:
                material = re.match(r"^材料([1-9]\d?)$", t)
                if material:
                    events.append(
                        {
                            "kind": "material",
                            "position": pos,
                            "number": int(material[1]),
                        }
                    )
                if t.startswith("作答要求"):
                    in_requirements = True
                    events.append({"kind": "stop", "position": pos})
                if (
                    in_requirements
                    and x < p["width"] * 0.2
                    and re.match(r"^[一二三四五六七八九十、]+[、，.]?", t)
                    and ("请" in t[:15] or "假如" in t[:12] or "结合" in t[:12])
                ):
                    essay_number += 1
                    events.append(
                        {
                            "kind": "essay",
                            "position": pos,
                            "number": essay_number,
                            "section": section,
                            "section_id": section_id,
                        }
                    )
    events.sort(key=lambda e: e["position"])
    final = document["pages"][-1]
    events.append({"kind": "stop", "position": (final["number"], final["height"] - 25)})
    current_data = None
    for i, event in enumerate(events[:-1]):
        kind = event["kind"]
        if kind == "stop":
            if "section_id" in event:
                current_data = None
            continue
        blocks, text = span_blocks(
            document, event["position"], events[i + 1]["position"]
        )
        if kind in ("material", "data"):
            m = dict(
                id=uid("material"),
                title=event.get("title", f"材料 {event.get('number', '')}"),
                blocks=blocks,
                text=text,
            )
            (essay if kind == "material" else objective)["materials"].append(m)
            if kind == "data":
                current_data = m["id"]
            continue
        q = dict(
            id=uid("q"),
            number=event["number"],
            section=event["section"],
            section_id=event.get("section_id"),
            kind=kind,
            blocks=blocks,
            stem=text,
            options={key: [] for key in "ABCD"} if kind == "choice" else {},
            answer=None,
            explanation="",
            points=1 if kind == "choice" else 20,
            reviewed=False,
            material_ids=[current_data] if kind == "choice" and current_data else [],
            word_limit=0 if kind == "choice" else 200,
            input_limit=0 if kind == "choice" else 210,
        )
        (essay if kind == "essay" else objective)["questions"].append(q)
    material_map = {
        int(re.search(r"\d+", m["title"])[0]): m["id"]
        for m in essay["materials"]
        if re.search(r"\d+", m["title"])
    }
    for q in essay["questions"]:
        nums = re.findall(r"材料(\d+)", q["stem"])
        q["material_ids"] = [
            material_map[int(n)] for n in nums if int(n) in material_map
        ] or list(material_map.values())
        word = re.search(r"不超过(\d{2,4})字", q["stem"])
        if word:
            q["word_limit"] = int(word[1])
            q["input_limit"] = int(word[1]) + 10
        if "议论文" in q["stem"] or "800" in q["stem"]:
            q.update(points=50, word_limit=1000, input_limit=1200)
        elif q["number"] == 2:
            q["points"] = 30
    subjects = [s for s in subjects if s["questions"] or s["materials"]]
    if not subjects:
        fallback = essay if subject_kind == "essay" else objective
        subjects = [fallback]
    diagnostics = list(document["warnings"])
    nums = {q["number"] for q in objective["questions"]}
    if nums:
        missing = sorted(set(range(1, max(nums) + 1)) - nums)
        if missing:
            diagnostics.append("题号待校对：缺少 " + "、".join(map(str, missing)))
    if not objective["questions"] and not essay["questions"]:
        diagnostics.append("未自动切出题目，请在原文页面框选并新增题目。")
    diagnostics.append(
        "来源文件未提供可确认的答案表；客观题答案留空，可在校对台批量录入。"
    )
    paper = dict(
        id=uid("paper"),
        title=title or Path(document["filename"]).stem,
        year=int(re.search(r"20\d{2}", document["filename"])[0])
        if re.search(r"20\d{2}", document["filename"])
        else 2026,
        region="广东",
        source=document["filename"],
        status="draft",
        version=1,
        created_at=time.time(),
        document_id=document["id"],
        subjects=subjects,
        diagnostics=diagnostics,
    )
    from .profiles import refine

    refine(document, paper)
    apply_pdf_sections(paper, document, extracted_sections)
    if title:
        paper["title"] = title
    with db.connect(write=True) as conn:
        db.put(conn, "papers", paper)
    return paper
