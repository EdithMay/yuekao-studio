# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

import io
import sqlite3
import tempfile
import time
import zipfile
from contextlib import asynccontextmanager, closing
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator
from starlette.concurrency import run_in_threadpool
from . import db, service as svc, pdf_engine as pdf
from .sections import delete_section, rename_section, resolve_question_section
from .ownership import (
    OWNER,
    COPYRIGHT,
    OWNERSHIP_STATEMENT,
    HOMEPAGE_URL,
    REPOSITORY_URL,
    LICENSE,
)


@asynccontextmanager
async def lifespan(_app):
    db.init()
    from .sections import migrate_existing_sections

    migrate_existing_sections()
    yield


app = FastAPI(
    title="粤考 · 本地机考系统",
    version="0.1.3",
    description=f"{OWNERSHIP_STATEMENT}\n\n{COPYRIGHT}",
    contact={"name": OWNER, "url": HOMEPAGE_URL},
    license_info={"name": LICENSE},
    lifespan=lifespan,
)


class Block(BaseModel):
    type: Literal["text", "image", "formula"]
    text: str = Field("", max_length=100000)
    asset: str | None = None
    page: int | None = None
    bbox: list[float] | None = None
    document_id: str | None = None

    @field_validator("asset")
    @classmethod
    def asset_path(cls, value):
        if value is not None:
            resolved = (db.DATA / value).resolve()
            if not resolved.is_relative_to(db.DATA / "crops") or not resolved.is_file():
                raise ValueError("图片资源不存在或路径不合法")
        return value


class Question(BaseModel):
    id: str = Field(default_factory=lambda: svc.uid("q"))
    number: int = Field(ge=1, le=10000)
    section: str = Field("", max_length=100)
    section_id: str | None = Field(None, max_length=100)
    kind: Literal["choice", "essay"] = "choice"
    blocks: list[Block] = Field(default_factory=list, max_length=100)
    stem: str = Field("", max_length=100000)
    options: dict[str, list[Block]] = Field(
        default_factory=lambda: {k: [] for k in "ABCD"}
    )
    answer: Literal["A", "B", "C", "D"] | None = None
    explanation: str = Field("", max_length=100000)
    explanation_blocks: list[Block] = Field(default_factory=list, max_length=100)
    answer_source: dict | None = None
    points: float = Field(1, ge=0, le=1000)
    reviewed: bool = False
    material_ids: list[str] = Field(default_factory=list, max_length=100)
    word_limit: int = Field(0, ge=0, le=20000)
    input_limit: int = Field(1200, ge=0, le=20000)


class Material(BaseModel):
    id: str = Field(default_factory=lambda: svc.uid("material"))
    title: str = Field(min_length=1, max_length=200)
    blocks: list[Block] = Field(default_factory=list, max_length=100)
    text: str = Field("", max_length=200000)


class PaperPatch(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    year: int = Field(2026, ge=1990, le=2100)
    region: str = Field("广东", max_length=50)


class SubjectPatch(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    duration_seconds: int = Field(ge=60, le=86400)


class SectionName(BaseModel):
    name: str = Field(min_length=1, max_length=100)

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, value):
        return " ".join(value.split()) if isinstance(value, str) else value


class SectionRemoval(BaseModel):
    target_section_id: str | None = Field(max_length=100)


class CropRequest(BaseModel):
    page: int = Field(ge=1)
    bbox: tuple[float, float, float, float]


class StartRequest(BaseModel):
    paper_id: str
    mode: Literal["exam", "practice"] = "exam"
    subject_ids: list[str] | None = None
    question_ids: list[str] | None = None
    duration_minutes: int | None = Field(None, ge=1, le=1440)


class ResponseUpdate(BaseModel):
    question_id: str
    answer: str = Field("", max_length=100000)
    flagged: bool = False
    elapsed_ms: int = Field(0, ge=0, le=86400000)
    annotations: list[dict] = Field(default_factory=list, max_length=200)


class SaveRequest(BaseModel):
    revision: int = Field(ge=0)
    responses: list[ResponseUpdate] = Field(max_length=300)


class SubmitRequest(BaseModel):
    subject_id: str


class AnswerRequest(BaseModel):
    subject_id: str
    answers: dict[str, str]


def find_subject(paper, subject_id):
    subject = next((s for s in paper["subjects"] if s["id"] == subject_id), None)
    if not subject:
        raise HTTPException(404, "科目不存在")
    return subject


def find_section(subject, section_id):
    section = next(
        (s for s in subject.get("sections", []) if s["id"] == section_id), None
    )
    if section is None:
        raise HTTPException(404, "当前科目中找不到此板块")
    return section


def touch(paper):
    paper["version"] += 1
    paper["status"] = "draft"
    return paper


@app.get("/api/health")
def health():
    return {"status": "ok", "version": app.version}


@app.get("/api/about")
def about():
    return {
        "name": "粤考 Studio",
        "version": app.version,
        "owner": OWNER,
        "copyright": COPYRIGHT,
        "ownership_statement": OWNERSHIP_STATEMENT,
        "homepage_url": HOMEPAGE_URL,
        "repository_url": REPOSITORY_URL,
        "license": LICENSE,
    }


@app.get("/api/papers")
def papers(deleted: bool = False):
    with db.connect() as conn:
        items = db.all_items(conn, "papers", include_deleted=deleted)
        return [svc.summarize(p) for p in items if bool(p.get("deleted_at")) == deleted]


@app.delete("/api/papers/{identifier}")
def delete_paper(identifier: str):
    with db.connect(write=True) as conn:
        paper = db.get(conn, "papers", identifier, include_deleted=True)
        if paper is None:
            raise HTTPException(404, "试卷不存在")
        if not paper.get("deleted_at"):
            paper["deleted_at"] = time.time()
            paper["version"] += 1
            db.put(conn, "papers", paper)
        return {"deleted": True, "paper": svc.summarize(paper)}


@app.post("/api/papers/{identifier}/restore")
def restore_paper(identifier: str):
    with db.connect(write=True) as conn:
        paper = db.get(conn, "papers", identifier, include_deleted=True)
        if paper is None:
            raise HTTPException(404, "试卷不存在")
        if paper.get("deleted_at"):
            paper.pop("deleted_at")
            paper["version"] += 1
            db.put(conn, "papers", paper)
        return {"restored": True, "paper": svc.summarize(paper)}


@app.post("/api/papers")
def new_paper(body: PaperPatch, kind: Literal["aptitude", "essay"] = "aptitude"):
    paper = body.model_dump() | dict(
        id=svc.uid("paper"),
        status="draft",
        version=1,
        created_at=time.time(),
        source="手动组卷",
        document_id=None,
        diagnostics=[],
        section_schema_version=2,
        subjects=[
            dict(
                id=svc.uid("subject"),
                kind=kind,
                title="申论" if kind == "essay" else "行政职业能力测验",
                duration_seconds=7200 if kind == "essay" else 5400,
                questions=[],
                materials=[],
                sections=[],
            )
        ],
    )
    with db.connect(write=True) as conn:
        db.put(conn, "papers", paper)
    return paper


@app.get("/api/papers/{identifier}")
def paper_detail(identifier: str):
    with db.connect() as conn:
        return svc.require(conn, "papers", identifier)


@app.patch("/api/papers/{identifier}")
def update_paper(identifier: str, body: PaperPatch):
    with db.connect(write=True) as conn:
        paper = svc.require(conn, "papers", identifier)
        paper.update(body.model_dump())
        db.put(conn, "papers", touch(paper))
    return paper


@app.patch("/api/papers/{identifier}/subjects/{subject_id}")
def update_subject(identifier: str, subject_id: str, body: SubjectPatch):
    with db.connect(write=True) as conn:
        paper = svc.require(conn, "papers", identifier)
        subject = find_subject(paper, subject_id)
        subject.update(body.model_dump())
        db.put(conn, "papers", touch(paper))
    return paper


@app.put("/api/papers/{identifier}/subjects/{subject_id}/questions/{question_id}")
def upsert_question(identifier: str, subject_id: str, question_id: str, body: Question):
    with db.connect(write=True) as conn:
        paper = svc.require(conn, "papers", identifier)
        subject = find_subject(paper, subject_id)
        q = body.model_dump()
        q["id"] = question_id
        if "section_id" not in body.model_fields_set:
            q.pop("section_id", None)

        try:
            document = (
                db.get(conn, "documents", paper["document_id"])
                if paper.get("document_id")
                else None
            )
            resolve_question_section(q, subject, document)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        if q["kind"] != ("essay" if subject["kind"] == "essay" else "choice"):
            raise HTTPException(422, "题目类型与科目不匹配")
        if not set(q["material_ids"]) <= {m["id"] for m in subject["materials"]}:
            raise HTTPException(422, "关联材料必须属于当前科目")
        if any(
            x["id"] == question_id
            for s in paper["subjects"]
            if s["id"] != subject_id
            for x in s["questions"]
        ):
            raise HTTPException(422, "题目 ID 已用于其他科目")
        index = next(
            (i for i, x in enumerate(subject["questions"]) if x["id"] == question_id),
            None,
        )
        if index is None:
            subject["questions"].append(q)
        else:
            subject["questions"][index] = q
        subject["questions"].sort(key=lambda x: x["number"])
        db.put(conn, "papers", touch(paper))
    return q


@app.post("/api/papers/{identifier}/subjects/{subject_id}/sections", status_code=201)
def add_section(identifier: str, subject_id: str, body: SectionName):
    with db.connect(write=True) as conn:
        paper = svc.require(conn, "papers", identifier)
        subject = find_subject(paper, subject_id)
        sections = subject.setdefault("sections", [])
        section = {
            "id": svc.uid("section"),
            "name": body.name,
            "label": body.name,
            "level": 1,
            "parent_id": None,
            "source": None,
            "style": "manual",
            "subject_kind": subject["kind"],
        }
        try:
            rename_section(sections, section, body.name)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        sections.append(section)
        db.put(conn, "papers", touch(paper))
    return paper


@app.patch("/api/papers/{identifier}/subjects/{subject_id}/sections/{section_id}")
def update_section(
    identifier: str, subject_id: str, section_id: str, body: SectionName
):
    with db.connect(write=True) as conn:
        paper = svc.require(conn, "papers", identifier)
        subject = find_subject(paper, subject_id)
        section = find_section(subject, section_id)
        if section["name"] != body.name:
            try:
                rename_section(subject["sections"], section, body.name)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            for question in subject["questions"]:
                if question.get("section_id") == section_id:
                    question["section"] = section["name"]
            db.put(conn, "papers", touch(paper))
    return paper


@app.delete("/api/papers/{identifier}/subjects/{subject_id}/sections/{section_id}")
def remove_section(
    identifier: str, subject_id: str, section_id: str, body: SectionRemoval
):
    with db.connect(write=True) as conn:
        paper = svc.require(conn, "papers", identifier)
        subject = find_subject(paper, subject_id)
        section = find_section(subject, section_id)
        target = None
        if body.target_section_id is not None:
            target = next(
                (s for s in subject["sections"] if s["id"] == body.target_section_id),
                None,
            )
            if target is None or target["id"] == section_id:
                raise HTTPException(422, "请选择当前科目中保留的其他板块")
        affected = delete_section(subject, section, target)
        db.put(conn, "papers", touch(paper))
    return {"paper": paper, "affected": affected}


@app.delete("/api/papers/{identifier}/subjects/{subject_id}/questions/{question_id}")
def delete_question(identifier: str, subject_id: str, question_id: str):
    with db.connect(write=True) as conn:
        p = svc.require(conn, "papers", identifier)
        s = find_subject(p, subject_id)
        s["questions"] = [q for q in s["questions"] if q["id"] != question_id]
        db.put(conn, "papers", touch(p))
    return {"ok": True}


@app.put("/api/papers/{identifier}/subjects/{subject_id}/materials/{material_id}")
def upsert_material(identifier: str, subject_id: str, material_id: str, body: Material):
    with db.connect(write=True) as conn:
        p = svc.require(conn, "papers", identifier)
        s = find_subject(p, subject_id)
        m = body.model_dump()
        m["id"] = material_id
        index = next(
            (i for i, x in enumerate(s["materials"]) if x["id"] == material_id), None
        )
        if index is None:
            s["materials"].append(m)
        else:
            s["materials"][index] = m
        db.put(conn, "papers", touch(p))
    return m


@app.post("/api/papers/{identifier}/answers")
def answer_import(identifier: str, body: AnswerRequest):
    with db.connect(write=True) as conn:
        p = svc.require(conn, "papers", identifier)
        s = find_subject(p, body.subject_id)
        by_number = {
            str(q["number"]): q for q in s["questions"] if q["kind"] == "choice"
        }
        if (
            not body.answers
            or not set(body.answers) <= set(by_number)
            or any(
                v.upper() not in "ABCD" or len(v) != 1 for v in body.answers.values()
            )
        ):
            raise HTTPException(
                422, "请按现有题号提供 A/B/C/D 答案；检查重复、未知题号或错误选项"
            )
        for n, v in body.answers.items():
            by_number[n]["answer"] = v.upper()
        db.put(conn, "papers", touch(p))
    return {"matched": len(body.answers)}


@app.post("/api/papers/{identifier}/publish")
def publish(identifier: str):
    with db.connect(write=True) as conn:
        p = svc.require(conn, "papers", identifier)
        validation = svc.validate_paper(p)
        if validation["errors"]:
            raise HTTPException(422, "；".join(validation["errors"]))
        p["status"] = "published"
        db.put(conn, "papers", p)
    return validation | {"paper": svc.summarize(p)}


@app.post("/api/papers/{identifier}/answer-pdf")
async def import_answer_pdf(
    identifier: str, file: UploadFile = File(...), subject_id: str = Form("")
):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(422, "请选择 PDF 答案文件")
    content = await file.read(60 * 1024 * 1024 + 1)
    if len(content) > 60 * 1024 * 1024:
        raise HTTPException(413, "答案 PDF 最大支持 60 MB")
    with tempfile.NamedTemporaryFile(
        suffix=".pdf", delete=False, dir=db.DATA
    ) as stream:
        stream.write(content)
        path = Path(stream.name)
    try:
        from .answer_import import attach_answers

        return await run_in_threadpool(
            attach_answers, identifier, path, file.filename, subject_id or None
        )
    finally:
        path.unlink(missing_ok=True)


@app.post("/api/import")
async def import_pdf(
    file: UploadFile = File(...),
    title: str = Form(""),
    subject_kind: Literal["auto", "aptitude", "essay"] = Form("auto"),
):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(422, "请选择 PDF 文件")
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False, dir=db.DATA) as tmp:
        temp_path = Path(tmp.name)
        size = 0
        try:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > 60 * 1024 * 1024:
                    raise HTTPException(413, "PDF 最大支持 60 MB")
                tmp.write(chunk)
        except Exception:
            tmp.close()
            temp_path.unlink(missing_ok=True)
            raise
    try:
        d = await run_in_threadpool(pdf.read_document, temp_path, file.filename)
        return await run_in_threadpool(pdf.parse_paper, d, title, subject_kind)
    finally:
        temp_path.unlink(missing_ok=True)


@app.get("/api/documents/{identifier}")
def document_detail(identifier: str):
    with db.connect() as conn:
        return svc.require(conn, "documents", identifier)


@app.get("/api/documents/{identifier}/pdf")
def original_pdf(identifier: str):
    with db.connect() as conn:
        d = svc.require(conn, "documents", identifier)
    return FileResponse(
        db.DATA / d["path"], media_type="application/pdf", filename=d["filename"]
    )


@app.get("/api/documents/{identifier}/pages/{page}/image")
def render_page(identifier: str, page: int):
    with db.connect() as conn:
        d = svc.require(conn, "documents", identifier)
    return FileResponse(pdf.page_image(d, page), media_type="image/png")


@app.post("/api/documents/{identifier}/crop")
def create_crop(identifier: str, body: CropRequest):
    with db.connect() as conn:
        d = svc.require(conn, "documents", identifier)
    return pdf.crop(d, body.page, body.bbox)


@app.get("/api/assets/{path:path}")
def asset(path: str):
    resolved = (db.DATA / path).resolve()
    if not resolved.is_relative_to(db.DATA / "crops") or not resolved.is_file():
        raise HTTPException(404, "资源不存在")
    return FileResponse(resolved, media_type="image/png")


@app.post("/api/attempts")
def new_attempt(body: StartRequest):
    with db.connect(write=True) as conn:
        return svc.start_attempt(conn, **body.model_dump())


class PracticeRequest(BaseModel):
    question_ids: list[str] = Field(min_length=1, max_length=300)
    duration_minutes: int = Field(20, ge=1, le=1440)


@app.post("/api/practice")
def custom_practice(body: PracticeRequest):
    import copy

    with db.connect(write=True) as conn:
        sources = {}
        for p in db.all_items(conn, "papers"):
            if p["status"] != "published":
                continue
            for s in p["subjects"]:
                for q in s["questions"]:
                    sources[q["id"]] = (p, s, q)
        if (
            len(set(body.question_ids)) != len(body.question_ids)
            or not set(body.question_ids) <= sources.keys()
        ):
            raise HTTPException(422, "选题包含重复、草稿或不存在的题目，请先发布试卷")
        subjects = []
        for kind, title in [("aptitude", "行测专项训练"), ("essay", "申论专项训练")]:
            selected = [
                sources[qid]
                for qid in body.question_ids
                if sources[qid][1]["kind"] == kind
            ]
            if not selected:
                continue
            materials = {
                m["id"]: copy.deepcopy(m)
                for _, s, q in selected
                for m in s["materials"]
                if m["id"] in q["material_ids"]
            }
            subjects.append(
                dict(
                    id=svc.uid("practice_subject"),
                    kind=kind,
                    title=title,
                    duration_seconds=body.duration_minutes * 60,
                    questions=[copy.deepcopy(q) for _, _, q in selected],
                    materials=list(materials.values()),
                )
            )
        now = time.time()
        seconds = subjects[0]["duration_seconds"]
        snapshot = dict(
            id="custom",
            title=f"专项练习 · {len(body.question_ids)} 题",
            subjects=subjects,
            version=1,
        )
        attempt = dict(
            id=svc.uid("attempt"),
            paper_id="custom",
            mode="practice",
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
        return svc.public_attempt(attempt)


@app.get("/api/attempts")
def attempts():
    with db.connect(write=True) as conn:
        result = []
        for raw in db.all_items(conn, "attempts"):
            a = svc.refresh_attempt(conn, raw["id"])
            item = {
                k: a.get(k)
                for k in (
                    "id",
                    "paper_id",
                    "mode",
                    "status",
                    "started_at",
                    "submitted_at",
                    "subject_index",
                )
            }
            item.update(
                title=a["snapshot"]["title"],
                total=len(svc.questions(a["snapshot"])),
                answered=sum(
                    bool(r.get("answer", "").strip()) for r in a["responses"].values()
                ),
                subjects=[s["title"] for s in a["snapshot"]["subjects"]],
            )
            if a["status"] == "submitted":
                report = svc.report(a)
                item.update(
                    accuracy=report["accuracy"],
                    correct=report["correct"],
                    known=report["known"],
                    elapsed_seconds=report["elapsed_seconds"],
                )
            result.append(item)
        return result


@app.get("/api/attempts/{identifier}")
def attempt_detail(identifier: str):
    with db.connect(write=True) as conn:
        return svc.public_attempt(svc.refresh_attempt(conn, identifier))


@app.put("/api/attempts/{identifier}/responses")
def save(identifier: str, body: SaveRequest):
    with db.connect(write=True) as conn:
        return svc.save_responses(
            conn, identifier, body.revision, [r.model_dump() for r in body.responses]
        )


@app.post("/api/attempts/{identifier}/pause")
def pause(identifier: str):
    with db.connect(write=True) as conn:
        a = svc.refresh_attempt(conn, identifier)
        if a["mode"] != "practice" or a["status"] != "active":
            raise HTTPException(409, "只有进行中的自由练习可以暂停")
        a.update(
            status="paused",
            remaining_seconds=max(0, a["deadline"] - time.time()),
            deadline=None,
            pause_started_at=time.time(),
            revision=a["revision"] + 1,
        )
        db.put(conn, "attempts", a)
        return svc.public_attempt(a)


@app.post("/api/attempts/{identifier}/resume")
def resume(identifier: str):
    with db.connect(write=True) as conn:
        a = svc.refresh_attempt(conn, identifier)
        if a["status"] != "paused":
            raise HTTPException(409, "当前考试未暂停")
        a["paused_seconds"] += time.time() - a["pause_started_at"]
        a.update(
            status="active",
            deadline=time.time() + a["remaining_seconds"],
            pause_started_at=None,
            revision=a["revision"] + 1,
        )
        db.put(conn, "attempts", a)
        return svc.public_attempt(a)


@app.post("/api/attempts/{identifier}/submit")
def submit(identifier: str, body: SubmitRequest):
    with db.connect(write=True) as conn:
        a = svc.refresh_attempt(conn, identifier)
        if a["status"] == "submitted" or body.subject_id in a["completed_subjects"]:
            return svc.public_attempt(a)
        if body.subject_id != a["snapshot"]["subjects"][a["subject_index"]]["id"]:
            raise HTTPException(409, "科目已变化，请刷新查看当前科目")
        if a["status"] == "paused":
            a["paused_seconds"] += time.time() - a["pause_started_at"]
            a["pause_started_at"] = None
        svc.finish_or_advance(a, time.time())
        db.put(conn, "attempts", a)
        return svc.public_attempt(a)


@app.get("/api/attempts/{identifier}/report")
def get_report(identifier: str):
    with db.connect(write=True) as conn:
        return svc.report(svc.refresh_attempt(conn, identifier))


@app.get("/api/questions")
def question_bank(wrong: bool = False, bookmarked: bool = False):
    with db.connect() as conn:
        items = svc.bank(conn)
    return [
        x
        for x in items
        if (not wrong or x["wrong_count"] > 0) and (not bookmarked or x["bookmarked"])
    ]


class BookmarkRequest(BaseModel):
    active: bool


@app.put("/api/bookmarks/{question_id}")
def bookmark(question_id: str, body: BookmarkRequest):
    with db.connect(write=True) as conn:
        if not any(
            q["id"] == question_id
            for p in db.all_items(conn, "papers")
            for q in svc.questions(p)
        ):
            raise HTTPException(404, "题目不存在")
        if body.active:
            conn.execute(
                "INSERT OR IGNORE INTO bookmarks VALUES(?,?)",
                (question_id, time.time()),
            )
        else:
            conn.execute("DELETE FROM bookmarks WHERE question_id=?", (question_id,))
    return {"bookmarked": body.active}


@app.get("/api/dashboard")
def dashboard():
    with db.connect(write=True) as conn:
        ps = db.all_items(conn, "papers")
        ats = [
            svc.refresh_attempt(conn, a["id"]) for a in db.all_items(conn, "attempts")
        ]
        reports = [svc.report(a) for a in ats if a["status"] == "submitted"]
        combined = {}
        for report in reports:
            for section in report["sections"]:
                if not section["known"]:
                    continue
                entry = combined.setdefault(
                    section["name"],
                    dict(
                        name=section["name"], correct=0, known=0, elapsed_ms=0, total=0
                    ),
                )
                for key in ("correct", "known", "elapsed_ms", "total"):
                    entry[key] += section[key]
        return dict(
            paper_count=len(ps),
            published_count=sum(p["status"] == "published" for p in ps),
            question_count=sum(len(svc.questions(p)) for p in ps),
            attempt_count=len(reports),
            study_seconds=sum(r["elapsed_seconds"] for r in reports),
            wrong_count=sum(x["wrong_count"] > 0 for x in svc.bank(conn)),
            accuracy=round(
                sum(r["correct"] for r in reports)
                / sum(r["known"] for r in reports)
                * 100,
                1,
            )
            if sum(r["known"] for r in reports)
            else None,
            sections=list(combined.values()),
            trend=[
                {
                    "id": r["attempt_id"],
                    "date": r["submitted_at"],
                    "accuracy": r["accuracy"],
                }
                for r in reversed(reports[:10])
            ],
        )


@app.get("/api/backup")
def backup():
    stream = io.BytesIO()
    with tempfile.TemporaryDirectory(dir=db.DATA) as directory:
        path = Path(directory) / "exam.sqlite3"
        with db.connect() as source, closing(sqlite3.connect(path)) as target:
            source.backup(target)
        with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.write(path, "data/exam.sqlite3")
            for folder in ("originals", "crops"):
                for resource in (db.DATA / folder).rglob("*"):
                    if resource.is_file():
                        archive.write(
                            resource, "data/" + resource.relative_to(db.DATA).as_posix()
                        )
            archive.writestr(
                "恢复说明.txt",
                "关闭应用并保留旧数据作为备份。将压缩包 data 文件夹中的内容复制到实际数据目录。\n"
                "Windows 桌面版：%LOCALAPPDATA%\\EdithMay\\YuekaoStudio\\data；也可从桌面窗口的“应用 → 打开数据文件夹”进入。\n"
                "源码版：项目根目录下的 data 文件夹；设置过 EXAM_DATA_DIR 时使用该自定义目录。\n"
                "重新启动后将从原 PDF 按需生成页面预览。",
            )
    stream.seek(0)
    return StreamingResponse(
        stream,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="yuekao-backup-{time.strftime("%Y%m%d-%H%M%S")}.zip"'
        },
    )


class FrontendFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        # Revalidate the entry page so it always references the current build's assets.
        if path == "." or path.endswith(".html"):
            response.headers["Cache-Control"] = "no-cache"
        return response


dist = db.ROOT / "frontend/dist"
if dist.exists():
    app.mount("/", FrontendFiles(directory=dist, html=True), name="frontend")
