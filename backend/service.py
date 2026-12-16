# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

import copy
import time
import uuid
from fastapi import HTTPException
from . import db


def uid(prefix):
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def require(conn, table, identifier):
    obj = db.get(conn, table, identifier)
    if obj is None:
        raise HTTPException(404, "记录不存在")
    return obj


def questions(paper):
    return [q for s in paper["subjects"] for q in s["questions"]]


def word_count(value):
    return len("".join(value.split()))


def validate_paper(paper):
    errors, warnings = [], []
    if not paper.get("title", "").strip():
        errors.append("请输入试卷名称")
    if not paper.get("subjects"):
        errors.append("试卷至少需要一个科目")
    seen_ids = set()
    for subject in paper.get("subjects", []):
        if not subject["questions"]:
            errors.append(f"{subject['title']}没有题目")
        if not 60 <= subject["duration_seconds"] <= 86400:
            errors.append("科目时间应为 1–1440 分钟")
        materials = {m["id"] for m in subject.get("materials", [])}
        sections = {s["id"]: s for s in subject.get("sections", [])}
        numbers = set()
        for q in subject["questions"]:
            if paper.get("section_schema_version", 0) >= 2:
                selected = sections.get(q.get("section_id"))
                if (q.get("section_id") or q.get("section")) and (
                    not selected or selected["name"] != q.get("section")
                ):
                    errors.append(f"第 {q['number']} 题的板块不属于当前科目")
                elif not selected:
                    warnings.append(f"第 {q['number']} 题尚未归属板块")
            if q["id"] in seen_ids:
                errors.append("题目 ID 重复")
            seen_ids.add(q["id"])
            if q["number"] in numbers:
                errors.append(f"{subject['title']}第 {q['number']} 题题号重复")
            numbers.add(q["number"])
            if not q.get("blocks") or not any(
                b.get("text", "").strip() or b.get("asset") for b in q["blocks"]
            ):
                errors.append(f"第 {q['number']} 题内容为空")
            if not set(q.get("material_ids", [])) <= materials:
                errors.append(f"第 {q['number']} 题关联了不存在的材料")
            if (
                q.get("answer")
                and q["kind"] == "choice"
                and q["answer"] not in ("A", "B", "C", "D")
            ):
                errors.append(f"第 {q['number']} 题答案必须为 A/B/C/D")
            if q["kind"] == "choice" and not q.get("answer"):
                warnings.append(f"第 {q['number']} 题无确认答案，不会自动判分")
            if not q.get("reviewed"):
                warnings.append(f"第 {q['number']} 题尚未人工校对")
            if q["kind"] == "essay" and not 1 <= q.get("input_limit", 1200) <= 20000:
                errors.append("申论输入上限应为 1–20000 字")
    return {"errors": errors, "warnings": warnings}


def summarize(paper):
    result = {
        k: paper.get(k)
        for k in (
            "id",
            "title",
            "year",
            "region",
            "source",
            "status",
            "version",
            "created_at",
            "document_id",
            "diagnostics",
            "deleted_at",
        )
    }
    result["subjects"] = [
        {k: s[k] for k in ("id", "kind", "title", "duration_seconds")}
        | {
            "question_count": len(s["questions"]),
            "material_count": len(s.get("materials", [])),
            "sections": [section["name"] for section in s.get("sections", [])]
            if "sections" in s
            else list(dict.fromkeys(q["section"] for q in s["questions"])),
        }
        for s in paper["subjects"]
    ]
    qs = questions(paper)
    result.update(
        question_count=len(qs),
        reviewed_count=sum(bool(q.get("reviewed")) for q in qs),
        answer_count=sum(bool(q.get("answer")) for q in qs if q["kind"] == "choice"),
    )
    return result


def finish_or_advance(attempt, timestamp, automatic=False):
    index = attempt["subject_index"]
    attempt.setdefault("completed_subjects", []).append(
        attempt["snapshot"]["subjects"][index]["id"]
    )
    if index + 1 < len(attempt["snapshot"]["subjects"]):
        attempt["subject_index"] += 1
        seconds = attempt["snapshot"]["subjects"][index + 1]["duration_seconds"]
        attempt["deadline"] = timestamp + seconds
        attempt["remaining_seconds"] = seconds
        attempt["status"] = "active"
    else:
        attempt["status"] = "submitted"
        attempt["submitted_at"] = timestamp
        attempt["deadline"] = None
    attempt["revision"] += 1
    if automatic:
        attempt["auto_submitted"] = True


def refresh_attempt(conn, identifier):
    attempt = require(conn, "attempts", identifier)
    changed = False
    now = time.time()
    while attempt["status"] == "active" and now >= attempt["deadline"]:
        finish_or_advance(attempt, attempt["deadline"], automatic=True)
        changed = True
    if changed:
        db.put(conn, "attempts", attempt)
    return attempt


def public_attempt(attempt):
    result = copy.deepcopy(attempt)
    if result["status"] != "submitted":
        for q in questions(result["snapshot"]):
            q.pop("answer", None)
            q.pop("explanation", None)
            q.pop("explanation_blocks", None)
            q.pop("answer_source", None)
    result["server_time"] = time.time()
    return result


def start_attempt(
    conn,
    paper_id,
    mode="exam",
    subject_ids=None,
    question_ids=None,
    duration_minutes=None,
):
    paper = require(conn, "papers", paper_id)
    if paper["status"] != "published":
        raise HTTPException(400, "请先校对并发布试卷")
    snapshot = copy.deepcopy(paper)
    if subject_ids:
        if not set(subject_ids) <= {s["id"] for s in snapshot["subjects"]}:
            raise HTTPException(422, "所选科目不属于该试卷")
        snapshot["subjects"] = [
            s for s in snapshot["subjects"] if s["id"] in subject_ids
        ]
    if question_ids:
        valid = {q["id"] for q in questions(snapshot)}
        if not set(question_ids) <= valid:
            raise HTTPException(422, "选题包含不属于试卷的题目")
        for s in snapshot["subjects"]:
            s["questions"] = [q for q in s["questions"] if q["id"] in question_ids]
        snapshot["subjects"] = [s for s in snapshot["subjects"] if s["questions"]]
    if not snapshot["subjects"] or not questions(snapshot):
        raise HTTPException(422, "没有可用于考试的题目")
    if duration_minutes:
        for s in snapshot["subjects"]:
            s["duration_seconds"] = duration_minutes * 60
    now = time.time()
    seconds = snapshot["subjects"][0]["duration_seconds"]
    attempt = dict(
        id=uid("attempt"),
        paper_id=paper_id,
        mode=mode,
        status="active",
        snapshot=snapshot,
        responses={},
        subject_index=0,
        completed_subjects=[],
        deadline=now + seconds,
        remaining_seconds=seconds,
        started_at=now,
        submitted_at=None,
        revision=0,
        paused_seconds=0,
        pause_started_at=None,
    )
    db.put(conn, "attempts", attempt)
    return public_attempt(attempt)


def save_responses(conn, identifier, revision, updates):
    a = refresh_attempt(conn, identifier)
    if a["status"] != "active":
        raise HTTPException(409, "考试已暂停或已交卷，请刷新查看当前状态")
    if revision != a["revision"]:
        raise HTTPException(
            409, "作答状态已更新，请刷新页面同步；本地未保存答案仍会保留"
        )
    current = {
        q["id"]: q for q in a["snapshot"]["subjects"][a["subject_index"]]["questions"]
    }
    for r in updates:
        q = current.get(r["question_id"])
        if q is None:
            raise HTTPException(422, "只能保存当前科目的题目")
        answer = r.get("answer", "")
        if q["kind"] == "choice" and answer not in ("", "A", "B", "C", "D"):
            raise HTTPException(422, "选择题答案必须为 A/B/C/D")
        if q["kind"] == "essay" and word_count(answer) > q.get("input_limit", 1200):
            raise HTTPException(422, f"第 {q['number']} 题超出输入字数上限")
        previous = a["responses"].get(q["id"], {})
        a["responses"][q["id"]] = dict(
            answer=answer,
            flagged=r.get("flagged", False),
            elapsed_ms=max(
                previous.get("elapsed_ms", 0), min(r.get("elapsed_ms", 0), 86400000)
            ),
            annotations=r.get("annotations", previous.get("annotations", [])),
            updated_at=time.time(),
        )
    a["revision"] += 1
    db.put(conn, "attempts", a)
    return {"revision": a["revision"], "saved_at": time.time()}


def report(attempt):
    if attempt["status"] != "submitted":
        raise HTTPException(403, "全部科目交卷后才能查看答案与报告")
    rows, section_map = [], {}
    for s in attempt["snapshot"]["subjects"]:
        for q in s["questions"]:
            r = attempt["responses"].get(q["id"], {})
            known = q["kind"] == "choice" and bool(q.get("answer"))
            correct = r.get("answer", "") == q.get("answer") if known else None
            row = {
                "question": q,
                "subject": s["title"],
                "subject_id": s["id"],
                "response": r,
                "correct": correct,
                "materials": [
                    m
                    for m in s.get("materials", [])
                    if m["id"] in q.get("material_ids", [])
                ],
            }
            rows.append(row)
            key = f"{s['id']}:{q['section']}"
            stats = section_map.setdefault(
                key,
                dict(
                    name=q["section"],
                    subject=s["title"],
                    total=0,
                    known=0,
                    correct=0,
                    answered=0,
                    elapsed_ms=0,
                ),
            )
            stats["total"] += 1
            stats["known"] += int(known)
            stats["correct"] += int(correct is True)
            stats["answered"] += int(bool(r.get("answer", "").strip()))
            stats["elapsed_ms"] += r.get("elapsed_ms", 0)
    objective = [r for r in rows if r["question"]["kind"] == "choice"]
    known = sum(r["correct"] is not None for r in objective)
    right = sum(r["correct"] is True for r in objective)
    elapsed = max(
        0,
        attempt["submitted_at"]
        - attempt["started_at"]
        - attempt.get("paused_seconds", 0),
    )
    return dict(
        attempt_id=attempt["id"],
        title=attempt["snapshot"]["title"],
        mode=attempt["mode"],
        submitted_at=attempt["submitted_at"],
        total=len(rows),
        answered=sum(bool(r["response"].get("answer", "").strip()) for r in rows),
        correct=right,
        known=known,
        objective_total=len(objective),
        accuracy=round(right / known * 100, 1) if known else None,
        elapsed_seconds=round(elapsed),
        sections=list(section_map.values()),
        rows=rows,
        practice_score=sum(
            r["question"].get("points", 1) for r in rows if r["correct"] is True
        ),
        practice_max=sum(
            r["question"].get("points", 1) for r in rows if r["correct"] is not None
        ),
    )


def bank(conn):
    entries = {}
    bookmarks = {
        r["question_id"] for r in conn.execute("SELECT question_id FROM bookmarks")
    }
    for p in db.all_items(conn, "papers"):
        for s in p["subjects"]:
            for q in s["questions"]:
                entries[q["id"]] = dict(
                    question=q,
                    paper_id=p["id"],
                    paper_title=p["title"],
                    subject_id=s["id"],
                    subject=s["title"],
                    materials=s.get("materials", []),
                    bookmarked=q["id"] in bookmarks,
                    wrong_count=0,
                    last_correct=None,
                )
    for a in sorted(db.all_items(conn, "attempts"), key=lambda x: x["started_at"]):
        if a["status"] != "submitted":
            continue
        for row in report(a)["rows"]:
            item = entries.get(row["question"]["id"])
            if item and row["correct"] is not None:
                item["last_correct"] = row["correct"]
                if row["correct"] is False:
                    item["wrong_count"] += 1
    return list(entries.values())
