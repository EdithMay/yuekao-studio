# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

import re
from fastapi import HTTPException
from . import db
from .pdf_engine import read_document, span_blocks
from .service import require

ANSWER_PATTERN = re.compile(r"^(\d{1,3})[.．、](?:正确)?(?:答案[：:]|【答案】)([ABCD])")


def attach_answers(paper_id, path, filename, subject_id=None):
    document = read_document(path, filename)
    entries = []
    is_essay = "申论" in filename
    for page in document["pages"]:
        for line in page["lines"]:
            compact = re.sub(r"\s+", "", line["text"])
            match = ANSWER_PATTERN.match(compact)
            if match:
                entries.append(
                    dict(
                        number=int(match[1]),
                        answer=match[2],
                        position=(page["number"], line["bbox"][1]),
                    )
                )
            elif is_essay:
                match = re.match(r"^([一二三四五])、(?:请|假如|结合)", compact)
                if match:
                    entries.append(
                        dict(
                            number="一二三四五".index(match[1]) + 1,
                            answer=None,
                            position=(page["number"], line["bbox"][1]),
                        )
                    )
    if not entries:
        raise HTTPException(
            422, "未识别到题号与答案，请使用“1.C 2.A”的批量录入格式或手动录入参考答案"
        )
    if len({e["number"] for e in entries}) != len(entries):
        raise HTTPException(422, "答案文件含有重复题号，请先拆分科目后再导入")
    with db.connect() as conn:
        p = require(conn, "papers", paper_id)
    subject = next(
        (
            s
            for s in p["subjects"]
            if (
                s["id"] == subject_id
                if subject_id
                else s["kind"] == ("essay" if is_essay else "aptitude")
            )
        ),
        None,
    )
    if not subject:
        raise HTTPException(422, "未找到匹配的科目")
    by_number = {q["number"]: q for q in subject["questions"]}
    if not set(e["number"] for e in entries) <= set(by_number):
        raise HTTPException(422, "答案文件题号与当前试卷不匹配，请核对版本")
    endpage = document["pages"][-1]
    patches = []
    for i, entry in enumerate(entries):
        end = (
            entries[i + 1]["position"]
            if i + 1 < len(entries)
            else (endpage["number"], endpage["height"] - 20)
        )
        blocks, text = span_blocks(document, entry["position"], end)
        patches.append((entry, blocks, text))
    with db.connect(write=True) as conn:
        # Reload after potentially lengthy PDF processing so unrelated edits are preserved.
        p = require(conn, "papers", paper_id)
        subject = next(s for s in p["subjects"] if s["id"] == subject["id"])
        by_number = {q["number"]: q for q in subject["questions"]}
        for entry, blocks, text in patches:
            q = by_number.get(entry["number"])
            if q is None:
                raise HTTPException(409, "试卷题目已变化，请重新导入")
            q.update(
                answer=entry["answer"],
                explanation=text,
                explanation_blocks=blocks,
                answer_source={
                    "document_id": document["id"],
                    "filename": filename,
                    "page": entry["position"][0],
                    "label": "用户提供的参考答案",
                },
            )
        p["version"] += 1
        p["diagnostics"] = [d for d in p["diagnostics"] if "来源文件未提供" not in d]
        p["diagnostics"].append(
            f"已从 {filename} 按原始题号匹配 {len(entries)} 题；属于用户提供的参考资料，保留原文供复核。"
        )
        db.put(conn, "papers", p)
    return {
        "matched": len(entries),
        "subject_id": subject["id"],
        "document_id": document["id"],
        "source": filename,
    }
