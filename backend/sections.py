# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

"""Extract the current PDF's own headings, without an exam-category vocabulary."""

import copy
import hashlib
import json
import re
import sqlite3
import time
from contextlib import closing
from statistics import median

from . import db

SECTION_SCHEMA_VERSION = 2
NUMERALS = r"[一二三四五六七八九十百千万零〇两\d]+"
PART = re.compile(rf"^(第{NUMERALS}(?:部分|篇|章|节|板块))\s*(.*)$")
ENUM = re.compile(rf"^({NUMERALS}[、.．，])\s*(.+)$")
PAREN = re.compile(r"^([（(][一二三四五六七八九十百零〇两]+[）)])\s*(.+)$")
INSTRUCTION = re.compile(
    r"^(?:请(?:根据|按|阅读)|根据(?:以下|给定|材料)|此项|本(?:部分|次|卷|场)|"
    r"每(?:道|题|个)|要求[:：]|假如|结合(?:给定|材料)|回答\d|下列|填写|答题(?:前|时)|"
    r"如果|只有|除非|或者|否则|已知|假设)"
)


def compact(text):
    return re.sub(r"\s+", "", text)


def _numbered_heading(page, line):
    text = compact(line["text"])
    style = "part"
    match = PART.match(text)
    if match is None:
        if line["bbox"][0] > page["width"] * 0.32:
            return None
        style = "paren"
        match = PAREN.match(text)
        if match is None:
            style = "enum"
            # Numeric dots belong to question numbers unless a unit such as 部分 is present.
            match = ENUM.match(text) if not text[:1].isdigit() else None
        if match is None and text.startswith("、"):
            # OCR can omit the horizontal strokes in 一、/二、/三、.
            match = re.match(r"^(、)(.+)$", text)
            style = "enum"
    if match is None:
        return None
    marker, body = match.groups()
    if style != "part" and INSTRUCTION.match(body):
        return None
    name = re.split(r"[。．:：;；]|[，,](?=(?:共|每|本|请|计|满|含))", body, 1)[0]
    name = re.split(r"[（(](?=(?:共|本|满|题|时限))", name, 1)[0].strip(" ，,、")
    if not 2 <= len(name) <= 30 or not re.fullmatch(
        r"[\u4e00-\u9fffA-Za-z0-9·/&（）()—\-]+", name
    ):
        return None
    return {"name": name, "label": marker + name, "style": style}


def _standalone_heading(page, lines, index):
    line = lines[index]
    text = compact(line["text"])
    if not re.fullmatch(r"[\u4e00-\u9fff]{2,16}", text):
        return None
    if line["bbox"][0] > page["width"] * 0.3 or index == 0 or index + 1 == len(lines):
        return None
    height = max(1, line["bbox"][3] - line["bbox"][1])
    before = line["bbox"][1] - lines[index - 1]["bbox"][3]
    after = lines[index + 1]["bbox"][1] - line["bbox"][3]
    typical = median(max(1, x["bbox"][3] - x["bbox"][1]) for x in lines)
    if height >= typical * 0.9 and before >= height * 2.5 and after >= height * 1.5:
        return {"name": text, "label": text, "style": "standalone"}
    return None


def extract_document_sections(document, default_kind="aptitude"):
    candidates = []
    scope = default_kind
    for page in document["pages"]:
        lines = page["lines"]
        page_text = compact("".join(line["text"] for line in lines))
        if "行政职业能力测验" in page_text and len(page_text) < 450:
            scope = "aptitude"
        if "申论" in page_text and ("注意事项" in page_text or len(page_text) < 450):
            scope = "essay"
        for index, line in enumerate(lines):
            heading = _numbered_heading(page, line)
            if heading is None and scope == "essay":
                heading = _standalone_heading(page, lines, index)
            if heading:
                candidates.append(
                    heading
                    | {
                        "subject_kind": scope,
                        "source": {
                            "document_id": document["id"],
                            "page": page["number"],
                            "bbox": list(line["bbox"]),
                            "text": line["text"],
                        },
                    }
                )
    first_parts = {}
    for candidate in candidates:
        if candidate["style"] == "part":
            first_parts.setdefault(
                candidate["subject_kind"], _position(candidate["source"])
            )
    sections, by_key, stacks = [], {}, {}
    for candidate in candidates:
        scope = candidate["subject_kind"]
        if scope in first_parts and _position(candidate["source"]) < first_parts[scope]:
            continue
        stack = stacks.setdefault(scope, [])
        if candidate["style"] in ("part", "standalone"):
            level = 1
        elif candidate["style"] == "enum":
            level = 2 if scope in first_parts else 1
        else:
            level = (
                3 if any(s["level"] == 2 and s["style"] == "enum" for s in stack) else 2
            )
        while stack and stack[-1]["level"] >= level:
            stack.pop()
        parent_id = stack[-1]["id"] if stack else None
        key = (scope, parent_id, candidate["name"])
        section = by_key.get(key)
        if section is None:
            identity = f"{document['id']}:{scope}:{parent_id}:{candidate['name']}"
            section = {
                "id": "section_" + hashlib.sha256(identity.encode()).hexdigest()[:16],
                "name": candidate["name"],
                "label": candidate["label"],
                "level": level,
                "parent_id": parent_id,
                "style": candidate["style"],
                "subject_kind": scope,
                "source": candidate["source"],
                "occurrences": [],
            }
            by_key[key] = section
            sections.append(section)
        section["occurrences"].append(candidate["source"])
        stack.append(section)
    return sections


def _position(source):
    return source["page"], source["bbox"][1]


def section_at(position, sections):
    if position is None:
        return None
    result, latest = None, None
    for section in sections:
        for source in section.get("occurrences") or [section.get("source")]:
            if source is None:
                continue
            start = _position(source)
            if start <= position and (latest is None or start > latest):
                result, latest = section, start
    return result


def question_position(question, document):
    for block in question.get("blocks", []):
        if not block.get("page") or not block.get("bbox"):
            continue
        if block.get("document_id") not in (None, document["id"]):
            continue
        page_number = block["page"]
        if not 1 <= page_number <= len(document["pages"]):
            continue
        page = document["pages"][page_number - 1]
        if question["kind"] == "choice":
            for line in page["lines"]:
                text = compact(line["text"])
                text = re.sub(r"^[Il\]］](?=[\d.．、。·,，])", "1", text)
                text = re.sub(r"^(\d{0,2})&", lambda m: m[1] + "8.", text)
                match = re.match(r"^(\d{1,3})[.．、。·,，]", text)
                if (
                    match
                    and int(match[1]) == question["number"]
                    and line["bbox"][0] < page["width"] * 0.25
                    and block["bbox"][1] - 5 <= line["bbox"][1] <= block["bbox"][3]
                ):
                    return page_number, line["bbox"][1]
        return page_number, block["bbox"][1] + 4
    return None


def apply_pdf_sections(paper, document, extracted=None):
    if extracted is None:
        default = (
            "essay"
            if all(s["kind"] == "essay" for s in paper["subjects"])
            else "aptitude"
        )
        extracted = extract_document_sections(document, default)
    unassigned = 0
    for subject in paper["subjects"]:
        sections = copy.deepcopy(
            [s for s in extracted if s["subject_kind"] == subject["kind"]]
        )
        subject["sections"] = sections
        for question in subject["questions"]:
            section = section_at(question_position(question, document), sections)
            question["section_id"] = section["id"] if section else None
            question["section"] = section["name"] if section else ""
            unassigned += section is None
    paper["section_schema_version"] = SECTION_SCHEMA_VERSION
    paper["diagnostics"] = [
        d for d in paper.get("diagnostics", []) if not d.startswith("PDF 板块：")
    ]
    counts = "；".join(
        f"{s['title']} {len(s['sections'])} 个原文标题" for s in paper["subjects"]
    )
    paper["diagnostics"].append(
        f"PDF 板块：{counts}。未归属 {unassigned} 题；不自动补充类别。"
    )
    return paper


def resolve_question_section(question, subject, document=None):
    sections = subject.get("sections", [])
    selected = None
    if question.get("section_id"):
        selected = next(
            (s for s in sections if s["id"] == question["section_id"]), None
        )
        if selected is None:
            raise ValueError("请选择当前科目的板块")
    elif question.get("section"):
        matches = [s for s in sections if s["name"] == question["section"]]
        if len(matches) != 1:
            raise ValueError("请选择当前科目的板块；同名标题请通过下拉列表选择")
        selected = matches[0]
    elif document and "section_id" not in question:
        selected = section_at(question_position(question, document), sections)
    question["section_id"] = selected["id"] if selected else None
    question["section"] = selected["name"] if selected else ""
    return question


def rename_section(sections, section, name):
    if any(
        other["id"] != section["id"]
        and other.get("parent_id") == section.get("parent_id")
        and other["name"] == name
        for other in sections
    ):
        raise ValueError("同一层级下已有同名板块")
    old_name = section["name"]
    label = section["label"]
    prefix = label[: -len(old_name)] if old_name and label.endswith(old_name) else ""
    section.update(name=name, label=prefix + name)


def delete_section(subject, section, target):
    """Move questions and preserve the deleted section's subtree in the same subject."""
    section_id = section["id"]
    affected = 0
    for question in subject["questions"]:
        if question.get("section_id") == section_id:
            question["section_id"] = target["id"] if target is not None else None
            question["section"] = target["name"] if target is not None else ""
            affected += 1

    sections = subject["sections"]
    parent_id = section.get("parent_id")
    parent_level = next((s["level"] for s in sections if s["id"] == parent_id), 0)
    children = {}
    for item in sections:
        children.setdefault(item.get("parent_id"), []).append(item)
    for child in children.get(section_id, []):
        child["parent_id"] = parent_id
    stack = [(child, parent_level + 1) for child in children.get(section_id, [])]
    while stack:
        child, level = stack.pop()
        child["level"] = level
        stack.extend((item, level + 1) for item in children.get(child["id"], []))
    subject["sections"] = [item for item in sections if item["id"] != section_id]
    return affected


def migrate_existing_sections():
    """Update only live paper classification metadata; freeze all past attempts."""
    with db.connect() as conn:
        papers = [
            p
            for p in db.all_items(conn, "papers")
            if p.get("document_id")
            and p.get("section_schema_version", 0) < SECTION_SCHEMA_VERSION
        ]
        documents = {d["id"]: d for d in db.all_items(conn, "documents")}
    papers = [p for p in papers if p["document_id"] in documents]
    if not papers:
        return []
    extracted = {}
    for paper in papers:
        document = documents[paper["document_id"]]
        default = (
            "essay"
            if all(s["kind"] == "essay" for s in paper["subjects"])
            else "aptitude"
        )
        extracted[(document["id"], default)] = extract_document_sections(
            document, default
        )
    archive = db.DATA / "migrations"
    archive.mkdir(exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = archive / f"before-pdf-sections-v2-{stamp}.sqlite3"
    with db.connect() as conn, closing(sqlite3.connect(backup)) as target:
        conn.backup(target)
    changes = []
    with db.connect(write=True) as conn:
        for candidate in papers:
            paper = db.get(conn, "papers", candidate["id"])
            if paper is None:
                continue
            if paper.get("section_schema_version", 0) >= SECTION_SCHEMA_VERSION:
                continue
            before = copy.deepcopy(paper)
            document = documents[paper["document_id"]]
            default = (
                "essay"
                if all(s["kind"] == "essay" for s in paper["subjects"])
                else "aptitude"
            )
            apply_pdf_sections(paper, document, extracted[(document["id"], default)])
            paper["version"] += 1
            db.put(conn, "papers", paper)
            changes.append(
                {
                    "paper_id": paper["id"],
                    "title": paper["title"],
                    "previous_sections": [
                        {"question_id": q["id"], "section": q.get("section", "")}
                        for s in before["subjects"]
                        for q in s["questions"]
                    ],
                    "sections": [
                        {"subject": s["title"], "headings": s["sections"]}
                        for s in paper["subjects"]
                    ],
                }
            )
    (archive / f"pdf-sections-v2-{stamp}.json").write_text(
        json.dumps(changes, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return changes
