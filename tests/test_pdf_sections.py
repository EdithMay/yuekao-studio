import copy
import json
import sqlite3
import shutil

import pytest
from fastapi.testclient import TestClient

from backend import db
from backend.main import app
from backend.sections import (
    apply_pdf_sections,
    extract_document_sections,
    migrate_existing_sections,
    resolve_question_section,
    section_at,
)


def document(lines):
    return {
        "id": "doc_test",
        "pages": [
            {
                "number": 1,
                "width": 600,
                "height": 800,
                "lines": [
                    {"text": text, "bbox": [x, y, 550, y + 12]} for text, x, y in lines
                ],
            }
        ],
        "warnings": [],
    }


def test_unknown_pdf_titles_are_extracted_without_a_category_dictionary():
    source = document(
        [
            ("一、此项测验共有若干部分，请认真作答。", 40, 20),
            ("第一部分情境信息研判", 150, 80),
            ("一、事件比较，共5题。每道题给出一段资料。", 40, 120),
            ("1. 请作答", 40, 160),
            ("第二部分社区实践", 150, 400),
        ]
    )
    sections = extract_document_sections(source)
    assert [s["name"] for s in sections] == ["情境信息研判", "事件比较", "社区实践"]
    assert [s["level"] for s in sections] == [1, 2, 1]
    assert sections[1]["parent_id"] == sections[0]["id"]
    assert sections[1]["source"]["text"] == source["pages"][0]["lines"][2]["text"]
    assert section_at((1, 160), sections)["id"] == sections[1]["id"]


def test_conditions_material_instructions_and_right_column_fragments_are_not_sections():
    source = document(
        [
            ("一、情境判断。每道题请选择答案。", 40, 60),
            ("（2）小刘没有同时购买肉末茄子和干锅花菜；", 40, 120),
            ("（一）如果小刘去A村，小韩也去A村。", 40, 180),
            ("二、根据以下资料，回答86～90题。", 40, 240),
            ("、畸轻畸重。后续题干文字", 400, 300),
        ]
    )
    assert [s["name"] for s in extract_document_sections(source)] == ["情境判断"]


def test_missing_headings_leave_questions_unassigned_without_inventing_names():
    source = document([("1. 只有试题，没有板块标题", 40, 100)])
    paper = {
        "subjects": [
            {
                "kind": "aptitude",
                "title": "行测",
                "questions": [
                    {
                        "id": "q1",
                        "number": 1,
                        "kind": "choice",
                        "section": "旧的预设分类",
                        "blocks": [
                            {
                                "type": "image",
                                "page": 1,
                                "bbox": [20, 96, 580, 180],
                                "document_id": "doc_test",
                            }
                        ],
                    }
                ],
            }
        ],
        "diagnostics": [],
    }
    apply_pdf_sections(paper, source)
    subject = paper["subjects"][0]
    assert subject["sections"] == []
    assert subject["questions"][0]["section"] == ""
    assert subject["questions"][0]["section_id"] is None
    assert "未归属 1 题" in paper["diagnostics"][0]


def test_only_current_subject_pdf_sections_can_be_selected():
    source = document([("第一部分本卷独有板块", 100, 60)])
    sections = extract_document_sections(source)
    subject = {"sections": sections}
    q = {"section_id": sections[0]["id"], "section": "伪造名称"}
    resolve_question_section(q, subject)
    assert q["section"] == "本卷独有板块"
    with pytest.raises(ValueError):
        resolve_question_section(
            {"section_id": "foreign", "section": "本卷独有板块"}, subject
        )
    with pytest.raises(ValueError):
        resolve_question_section({"section": "其他试卷的类别"}, subject)
    empty = {"section": ""}
    resolve_question_section(empty, {"sections": []})
    assert empty["section_id"] is None and empty["section"] == ""


def test_migration_changes_only_live_classification_and_preserves_attempts(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(db, "DATA", tmp_path)
    db.init()
    source = document([("第一部分本卷板块", 100, 60), ("1. 题干", 40, 100)])
    source.update(
        hash="test-hash", filename="paper.pdf", path="originals/test.pdf", page_count=1
    )
    question = {
        "id": "q1",
        "number": 1,
        "kind": "choice",
        "section": "预设类别",
        "answer": "C",
        "explanation": "原解析",
        "blocks": [
            {
                "type": "image",
                "asset": "crops/original.png",
                "page": 1,
                "bbox": [20, 96, 580, 180],
                "document_id": source["id"],
            }
        ],
        "material_ids": ["m1"],
    }
    paper = {
        "id": "p1",
        "title": "本卷",
        "version": 7,
        "status": "published",
        "document_id": source["id"],
        "diagnostics": [],
        "subjects": [
            {
                "id": "s1",
                "kind": "aptitude",
                "title": "行测",
                "questions": [question],
                "materials": [{"id": "m1", "text": "材料"}],
            }
        ],
    }
    attempt = {
        "id": "a1",
        "snapshot": copy.deepcopy(paper),
        "responses": {"q1": {"answer": "B"}},
    }
    before_attempt = json.dumps(attempt, ensure_ascii=False, sort_keys=True)
    with db.connect(write=True) as c:
        c.execute(
            "INSERT INTO documents VALUES(?,?,?)",
            (source["id"], source["hash"], json.dumps(source)),
        )
        db.put(c, "papers", paper)
        db.put(c, "attempts", attempt)
    assert len(migrate_existing_sections()) == 1
    with db.connect() as c:
        updated = db.get(c, "papers", "p1")
        after_attempt = db.get(c, "attempts", "a1")
    assert updated["version"] == 8 and updated["status"] == "published"
    new_question = updated["subjects"][0]["questions"][0]
    assert new_question["section"] == "本卷板块"
    for key in ("id", "answer", "explanation", "blocks", "material_ids"):
        assert new_question[key] == question[key]
    assert (
        json.dumps(after_attempt, ensure_ascii=False, sort_keys=True) == before_attempt
    )
    assert len(list((tmp_path / "migrations").glob("*.sqlite3"))) == 1
    assert migrate_existing_sections() == []


def test_api_rejects_foreign_categories_and_keeps_empty_classification(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(db, "DATA", tmp_path)
    with TestClient(app) as client:
        paper = client.post("/api/papers", json={"title": "无 PDF 的草稿"}).json()
        subject = paper["subjects"][0]
        endpoint = f"/api/papers/{paper['id']}/subjects/{subject['id']}/questions/q1"
        body = {
            "id": "q1",
            "number": 1,
            "kind": "choice",
            "blocks": [{"type": "text", "text": "题干"}],
            "section": "自行预设类别",
        }
        assert client.put(endpoint, json=body).status_code == 422
        body["section"] = ""
        result = client.put(endpoint, json=body)
        assert result.status_code == 200
        assert result.json()["section"] == "" and result.json()["section_id"] is None


def test_manage_sections_moves_questions_atomically_and_preserves_snapshots(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(db, "DATA", tmp_path)
    source = document(
        [
            ("第一部分自动识别", 40, 60),
            ("一、原有子板块", 40, 180),
            ("（一）原有三级板块", 40, 280),
        ]
    )
    with TestClient(app) as client:
        paper = client.post("/api/papers", json={"title": "板块校对"}).json()
        subject = paper["subjects"][0]
        with db.connect(write=True) as conn:
            source.update(hash="manage-sections", filename="test.pdf", page_count=1)
            conn.execute(
                "INSERT INTO documents VALUES(?,?,?)",
                (source["id"], source["hash"], json.dumps(source)),
            )
            paper["document_id"] = source["id"]
            apply_pdf_sections(paper, source)
            db.put(conn, "papers", paper)
        parent, child, grandchild = subject["sections"]
        root = f"/api/papers/{paper['id']}"
        endpoint = f"{root}/subjects/{subject['id']}"
        q1 = {
            "number": 1,
            "kind": "choice",
            "blocks": [
                {"type": "text", "text": "题干", "page": 1, "bbox": [40, 310, 260, 340]}
            ],
            "answer": "C",
            "section_id": parent["id"],
        }
        assert client.put(f"{endpoint}/questions/q1", json=q1).status_code == 200
        assert client.post(f"{root}/publish", json={}).status_code == 200
        attempt = client.post("/api/attempts", json={"paper_id": paper["id"]}).json()

        created = client.post(f"{endpoint}/sections", json={"name": "  手动补录  "})
        assert created.status_code == 201
        target = created.json()["subjects"][0]["sections"][-1]
        assert target["name"] == "手动补录" and target["source"] is None
        assert (
            client.post(f"{endpoint}/sections", json={"name": "手动补录"}).status_code
            == 422
        )

        parent_path = f"{endpoint}/sections/{parent['id']}"
        renamed = client.patch(parent_path, json={"name": "原文校正"}).json()
        saved_subject = renamed["subjects"][0]
        assert saved_subject["sections"][0]["source"] == parent["source"]
        assert saved_subject["questions"][0]["section"] == "原文校正"
        for invalid in (
            {},
            {"target_section_id": "another_subject"},
            {"target_section_id": parent["id"]},
        ):
            assert (
                client.request("DELETE", parent_path, json=invalid).status_code == 422
            )
        assert client.get(root).json() == renamed

        deleted = client.request(
            "DELETE", parent_path, json={"target_section_id": target["id"]}
        ).json()
        assert deleted["affected"] == 1 and deleted["paper"]["status"] == "draft"
        saved_subject = deleted["paper"]["subjects"][0]
        moved = saved_subject["questions"][0]
        assert (moved["section_id"], moved["section"], moved["answer"]) == (
            target["id"],
            "手动补录",
            "C",
        )
        first, second, _ = saved_subject["sections"]
        assert (first["id"], first["parent_id"], first["level"]) == (
            child["id"],
            None,
            1,
        )
        assert (second["id"], second["parent_id"], second["level"]) == (
            grandchild["id"],
            child["id"],
            2,
        )
        assert (
            client.get(f"/api/attempts/{attempt['id']}").json()["snapshot"]
            == attempt["snapshot"]
        )

        removed_target = client.request(
            "DELETE",
            f"{endpoint}/sections/{target['id']}",
            json={"target_section_id": None},
        ).json()
        unassigned = removed_target["paper"]["subjects"][0]["questions"][0]
        assert unassigned["section_id"] is None and unassigned["section"] == ""
        resaved = client.put(f"{endpoint}/questions/q1", json=unassigned).json()
        assert resaved["section_id"] is None
        # Automatic assignment still works for questions without an explicit selection.
        q1.pop("section_id")
        inferred = client.put(f"{endpoint}/questions/q1", json=q1).json()
        assert inferred["section_id"] == grandchild["id"]


def test_supplied_papers_use_their_own_distinct_pdf_structures():
    path = db.ROOT / "data/exam.sqlite3"
    if not path.exists():
        pytest.skip("User source library is unavailable")
    with sqlite3.connect(path) as c:
        papers = [json.loads(row[0]) for row in c.execute("SELECT payload FROM papers")]
        docs = {
            row[0]: json.loads(row[1])
            for row in c.execute("SELECT id,payload FROM documents")
        }
    seen = 0
    for paper in papers:
        source = docs.get(paper.get("document_id"))
        if not source:
            continue
        if "2020年广东省公务员" in source["filename"]:
            sections = extract_document_sections(source)
            assert [s["name"] for s in sections if s["level"] == 1] == [
                "言语理解与表达",
                "常识判断",
                "数量关系",
                "判断推理",
                "科学推理",
                "资料分析",
            ]
            assert all(s["source"]["document_id"] == source["id"] for s in sections)
            seen += 1
        if (
            source.get("hash")
            == "8c7d7c42af08d34892689d30a7047a2ca5b112c555b14830bc1cea5034b1e415"
        ):
            sections = extract_document_sections(source)
            names = [s["name"] for s in sections]
            assert "逻辑填空" not in names and "数字推理" not in names
            assert "言语理解与表达" in names and "数量关系" in names
            assert "小刘没有同时购买肉末茄子和干锅花菜" not in names
            seen += 1
    if seen == 0:
        pytest.skip("The two supplied source papers are unavailable")


@pytest.mark.parametrize("filename_token", ["2020年广东省公务员", "2026年广东选调生"])
def test_fresh_import_uses_pdf_sections_and_preserves_all_100_questions(
    tmp_path, monkeypatch, filename_token
):
    from backend.pdf_engine import parse_paper

    live_data = db.ROOT / "data"
    if not (live_data / "exam.sqlite3").exists():
        pytest.skip("Source library unavailable")
    with sqlite3.connect(live_data / "exam.sqlite3") as c:
        sources = [
            json.loads(row[0]) for row in c.execute("SELECT payload FROM documents")
        ]
    source = next(
        (
            d
            for d in sources
            if filename_token in d["filename"] and "答案" not in d["filename"]
        ),
        None,
    )
    if source is None:
        pytest.skip("Matching original PDF unavailable")
    monkeypatch.setattr(db, "DATA", tmp_path)
    db.init()
    destination = tmp_path / source["path"]
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(live_data / source["path"], destination)
    parsed = parse_paper(source)
    subject = next(s for s in parsed["subjects"] if s["kind"] == "aptitude")
    assert [q["number"] for q in subject["questions"]] == list(range(1, 101))
    assert all(
        q["section_id"] in {s["id"] for s in subject["sections"]}
        for q in subject["questions"]
    )
    assert all(s["source"]["document_id"] == source["id"] for s in subject["sections"])
    if "2020" in filename_token:
        assert len([s for s in subject["sections"] if s["level"] == 1]) == 6
    else:
        assert subject["questions"][15]["section"] == "言语理解与表达"
        assert subject["questions"][70]["section"] == "数量关系"
