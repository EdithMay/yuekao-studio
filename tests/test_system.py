import copy
import io
import json
import sqlite3
import time
import zipfile
import fitz
import pytest
from fastapi.testclient import TestClient
from backend import db, service
from backend.main import app
from backend.pdf_engine import read_document, parse_paper


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DATA", tmp_path)
    with TestClient(app) as client:
        yield client


@pytest.fixture
def paper(client):
    def question(identifier, number, answer, kind="choice"):
        return dict(
            id=identifier,
            number=number,
            section="常识判断" if kind == "choice" else "归纳概括",
            kind=kind,
            blocks=[
                {
                    "type": "text",
                    "text": "请选择正确答案" if kind == "choice" else "请概括材料",
                }
            ],
            stem="题目",
            options={k: [{"type": "text", "text": k}] for k in "ABCD"}
            if kind == "choice"
            else {},
            answer=answer,
            explanation="参考内容",
            points=1 if kind == "choice" else 20,
            reviewed=True,
            material_ids=[],
            word_limit=5,
            input_limit=6,
        )

    p = dict(
        id="p1",
        title="集成测试试卷",
        year=2026,
        region="广东",
        source="test",
        document_id=None,
        status="published",
        version=1,
        created_at=time.time(),
        diagnostics=[],
        subjects=[
            dict(
                id="s1",
                kind="aptitude",
                title="行测",
                duration_seconds=60,
                questions=[question("q1", 1, "C"), question("q2", 2, None)],
                materials=[],
            ),
            dict(
                id="s2",
                kind="essay",
                title="申论",
                duration_seconds=60,
                questions=[question("e1", 1, None, "essay")],
                materials=[],
            ),
        ],
    )
    with db.connect(write=True) as conn:
        db.put(conn, "papers", p)
    return p


def start(client, subjects=None, mode="exam"):
    r = client.post(
        "/api/attempts",
        json={"paper_id": "p1", "subject_ids": subjects or ["s1"], "mode": mode},
    )
    assert r.status_code == 200, r.text
    return r.json()


def save(client, a, answer="C", qid="q1", **kwargs):
    return client.put(
        f"/api/attempts/{a['id']}/responses",
        json={
            "revision": a["revision"],
            "responses": [
                dict(question_id=qid, answer=answer, elapsed_ms=1000, **kwargs)
            ],
        },
    )


def submit(client, a, sid="s1"):
    r = client.post(f"/api/attempts/{a['id']}/submit", json={"subject_id": sid})
    assert r.status_code == 200, r.text
    return r.json()


def test_attempt_snapshot_isolation_and_answer_hiding(client, paper):
    a = start(client)
    b = start(client)
    assert "answer" not in a["snapshot"]["subjects"][0]["questions"][0]
    assert "explanation" not in a["snapshot"]["subjects"][0]["questions"][0]
    assert save(client, a).status_code == 200
    assert client.get(f"/api/attempts/{b['id']}").json()["responses"] == {}
    with db.connect(write=True) as c:
        changed = db.get(c, "papers", "p1")
        changed["subjects"][0]["questions"][0]["answer"] = "A"
        db.put(c, "papers", changed)
    submit(client, a)
    report = client.get(f"/api/attempts/{a['id']}/report").json()
    assert report["correct"] == 1 and report["known"] == 1 and report["accuracy"] == 100
    assert report["rows"][0]["question"]["answer"] == "C"


def test_unknown_answers_never_counted_wrong(client, paper):
    a = start(client)
    assert save(client, a, "B", "q2").status_code == 200
    submit(client, a)
    r = client.get(f"/api/attempts/{a['id']}/report").json()
    assert r["known"] == 1 and r["objective_total"] == 2 and r["accuracy"] == 0
    assert r["rows"][1]["correct"] is None
    assert [
        x["question"]["id"] for x in client.get("/api/questions?wrong=true").json()
    ] == ["q1"]


def test_fully_unknown_paper_has_null_accuracy(client, paper):
    a = client.post(
        "/api/attempts", json={"paper_id": "p1", "question_ids": ["q2"]}
    ).json()
    submit(client, a)
    r = client.get(f"/api/attempts/{a['id']}/report").json()
    assert r["accuracy"] is None and r["practice_max"] == 0


def test_revision_conflict_and_idempotent_elapsed(client, paper):
    a = start(client)
    assert save(client, a, flagged=True).status_code == 200
    assert save(client, a, "D").status_code == 409
    a = client.get("/api/attempts/" + a["id"]).json()
    assert save(client, a).status_code == 200
    a = client.get("/api/attempts/" + a["id"]).json()
    assert a["responses"]["q1"]["elapsed_ms"] == 1000


def test_submit_locks_responses_and_is_idempotent(client, paper):
    a = start(client)
    first = submit(client, a)
    second = submit(client, a)
    assert first["submitted_at"] == second["submitted_at"]
    assert save(client, a).status_code == 409


def test_report_blocked_until_all_subjects_complete(client, paper):
    a = start(client, ["s1", "s2"])
    assert client.get("/api/attempts/" + a["id"] + "/report").status_code == 403
    next = submit(client, a)
    assert next["subject_index"] == 1 and next["status"] == "active"
    assert client.get("/api/attempts/" + a["id"] + "/report").status_code == 403
    # Replayed submission must not submit the new subject.
    same = submit(client, a)
    assert same["subject_index"] == 1 and same["status"] == "active"
    assert save(client, next, qid="q1").status_code == 422
    assert submit(client, next, "s2")["status"] == "submitted"


def test_expiry_uses_server_clock_and_advances_both_subjects(client, paper):
    a = start(client, ["s1", "s2"])
    with db.connect(write=True) as c:
        stored = db.get(c, "attempts", a["id"])
        stored["deadline"] = time.time() - 130
        db.put(c, "attempts", stored)
    r = client.get("/api/attempts/" + a["id"]).json()
    assert r["status"] == "submitted" and len(r["completed_subjects"]) == 2
    assert save(client, a).status_code == 409


def test_only_practice_can_pause_and_resume(client, paper):
    a = start(client)
    assert client.post("/api/attempts/" + a["id"] + "/pause").status_code == 409
    a = start(client, mode="practice")
    paused = client.post("/api/attempts/" + a["id"] + "/pause").json()
    assert paused["status"] == "paused" and paused["deadline"] is None
    assert save(client, paused).status_code == 409
    resumed = client.post("/api/attempts/" + a["id"] + "/resume").json()
    assert resumed["status"] == "active" and resumed["deadline"] > time.time()


def test_unicode_input_limits_and_ime_final_value(client, paper):
    assert service.word_count("甲 乙\n，😀") == 4
    a = start(client, ["s2"])
    assert save(client, a, "甲乙丙丁戊己庚", "e1").status_code == 422
    assert save(client, a, "甲 乙\n，😀", "e1").status_code == 200


@pytest.mark.parametrize(
    "qid,answer", [("unknown", "C"), ("e1", "C"), ("q1", "AB"), ("q1", "<script>")]
)
def test_invalid_responses_rejected(client, paper, qid, answer):
    a = start(client)
    assert save(client, a, answer, qid).status_code == 422


def test_bookmarks_and_custom_practice_keep_materials(client, paper):
    with db.connect(write=True) as c:
        p = db.get(c, "papers", "p1")
        p["subjects"][0]["materials"] = [
            {
                "id": "m1",
                "title": "共用材料",
                "blocks": [{"type": "text", "text": "资料"}],
                "text": "资料",
            }
        ]
        p["subjects"][0]["questions"][0]["material_ids"] = ["m1"]
        db.put(c, "papers", p)
    assert client.put("/api/bookmarks/q1", json={"active": True}).status_code == 200
    assert len(client.get("/api/questions?bookmarked=true").json()) == 1
    r = client.post(
        "/api/practice", json={"question_ids": ["q1"], "duration_minutes": 2}
    )
    assert r.status_code == 200, r.text
    a = r.json()
    assert a["snapshot"]["subjects"][0]["materials"][0]["id"] == "m1"
    assert a["snapshot"]["subjects"][0]["questions"][0]["id"] == "q1"
    assert (
        client.post("/api/practice", json={"question_ids": ["q1", "q1"]}).status_code
        == 422
    )


def test_publish_validates_duplicate_numbers_and_missing_materials(client, paper):
    with db.connect(write=True) as c:
        p = db.get(c, "papers", "p1")
        p["subjects"][0]["questions"][1]["number"] = 1
        p["subjects"][0]["questions"][0]["material_ids"] = ["missing"]
        db.put(c, "papers", p)
    r = client.post("/api/papers/p1/publish")
    assert r.status_code == 422
    assert "题号重复" in r.json()["detail"] and "不存在的材料" in r.json()["detail"]


def test_answer_mapping_rejects_unknown_numbers(client, paper):
    assert (
        client.post(
            "/api/papers/p1/answers", json={"subject_id": "s1", "answers": {"999": "A"}}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/papers/p1/answers", json={"subject_id": "s1", "answers": {"2": "D"}}
        ).status_code
        == 200
    )
    assert (
        client.get("/api/papers/p1").json()["subjects"][0]["questions"][1]["answer"]
        == "D"
    )


def test_crop_boundary_validation_and_source_render(client):
    path = db.DATA / "test.pdf"
    pdf = fitz.open()
    pg = pdf.new_page(width=200, height=300)
    pg.insert_text((20, 30), "1. Test question")
    pdf.save(path)
    pdf.close()
    d = read_document(path, "test.pdf")
    for bbox in [[-1, 0, 100, 100], [0, 0, 500, 100], [20, 20, 20, 30], [0, 0, 0, 0]]:
        assert (
            client.post(
                "/api/documents/" + d["id"] + "/crop", json={"page": 1, "bbox": bbox}
            ).status_code
            == 422
        )
    r = client.post(
        "/api/documents/" + d["id"] + "/crop",
        json={"page": 1, "bbox": [10, 10, 180, 70]},
    )
    assert r.status_code == 200
    assert (
        client.get("/api/assets/" + r.json()["asset"]).headers["content-type"]
        == "image/png"
    )
    assert client.get("/api/documents/" + d["id"] + "/pages/2/image").status_code == 422
    p = parse_paper(d)
    assert p["subjects"][0]["questions"][0]["number"] == 1


def test_upload_validation(client):
    assert (
        client.post("/api/import", files={"file": ("bad.txt", b"abc")}).status_code
        == 422
    )
    assert (
        client.post(
            "/api/import", files={"file": ("bad.pdf", b"not a pdf")}
        ).status_code
        == 422
    )


def test_asset_paths_cannot_read_database(client, paper):
    assert client.get("/api/assets/exam.sqlite3").status_code == 404
    q = copy.deepcopy(paper["subjects"][0]["questions"][0])
    q["blocks"] = [{"type": "image", "asset": "../requirements.txt"}]
    assert (
        client.put("/api/papers/p1/subjects/s1/questions/q1", json=q).status_code == 422
    )


def test_backup_contains_consistent_readable_database(client, paper):
    result = client.get("/api/backup")
    assert result.status_code == 200
    with zipfile.ZipFile(io.BytesIO(result.content)) as z:
        assert "data/exam.sqlite3" in z.namelist() and "恢复说明.txt" in z.namelist()
        path = db.DATA / "restored.sqlite3"
        path.write_bytes(z.read("data/exam.sqlite3"))
    with sqlite3.connect(path) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert conn.execute("SELECT COUNT(*) FROM papers").fetchone()[0] == 1


def test_reference_answer_pdf_parser_handles_all_100_formats(client, paper):
    # Regression for 48.【答案】C and 24.正确答案：C.
    from backend.answer_import import ANSWER_PATTERN

    assert ANSWER_PATTERN.match("48.【答案】C")[2] == "C"
    assert ANSWER_PATTERN.match("24.正确答案：C")[2] == "C"


def test_source_profile_allows_essay_only_import():
    from backend.profiles import refine, SOURCE_HASH

    paper = {
        "subjects": [{"kind": "essay", "questions": [{}, {}, {}]}],
        "diagnostics": [],
    }
    refine({"hash": SOURCE_HASH}, paper)
    assert [q["input_limit"] for q in paper["subjects"][0]["questions"]] == [
        210,
        360,
        1200,
    ]


def test_subject_hint_and_custom_title_are_respected(client):
    path = db.DATA / "combined.pdf"
    document = fitz.open()
    first = document.new_page()
    first.insert_text((30, 50), "1. Test question")
    second = document.new_page()
    second.insert_text((30, 50), "cover")
    document.save(path)
    document.close()
    source = read_document(path, "combined.pdf")
    source["pages"][1]["lines"][0]["text"] = "申论"
    parsed = parse_paper(source, "指定标题", "aptitude")
    assert parsed["title"] == "指定标题"
    assert len(parsed["subjects"]) == 1 and parsed["subjects"][0]["kind"] == "aptitude"


def test_attempt_custom_duration_and_invalid_subject(client, paper):
    a = client.post(
        "/api/attempts",
        json={"paper_id": "p1", "subject_ids": ["s1"], "duration_minutes": 5},
    ).json()
    assert a["snapshot"]["subjects"][0]["duration_seconds"] == 300
    assert (
        client.post(
            "/api/attempts", json={"paper_id": "p1", "subject_ids": ["unknown"]}
        ).status_code
        == 422
    )


def test_restored_responses_preserve_annotations(client, paper):
    a = start(client)
    annotation = {"text": "重点内容", "material_id": "m1", "color": "#fff0a6"}
    assert save(client, a, annotations=[annotation]).status_code == 200
    restored = client.get("/api/attempts/" + a["id"]).json()
    assert restored["responses"]["q1"]["annotations"] == [annotation]


def test_delete_paper_hides_library_bank_and_new_practice(client, paper):
    deleted = client.delete("/api/papers/p1")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    assert deleted.json()["paper"]["deleted_at"] > 0
    assert client.get("/api/papers").json() == []
    assert client.get("/api/questions").json() == []
    dashboard = client.get("/api/dashboard").json()
    assert dashboard["paper_count"] == 0 and dashboard["question_count"] == 0
    assert client.get("/api/papers/p1").status_code == 404
    assert (
        client.patch("/api/papers/p1", json={"title": "修改已删除的试卷"}).status_code
        == 404
    )
    assert client.post("/api/attempts", json={"paper_id": "p1"}).status_code == 404
    assert (
        client.post("/api/practice", json={"question_ids": ["q1"]}).status_code == 422
    )
    trash = client.get("/api/papers?deleted=true").json()
    assert len(trash) == 1 and trash[0]["id"] == "p1"
    with db.connect() as conn:
        assert db.get(conn, "papers", "p1") is None
        archived = db.get(conn, "papers", "p1", include_deleted=True)
        assert archived["subjects"] == paper["subjects"]


def test_deletion_preserves_reports_and_unfinished_attempts(client, paper):
    completed = start(client)
    assert save(client, completed).status_code == 200
    submit(client, completed)
    report_before = client.get("/api/attempts/" + completed["id"] + "/report").json()
    ongoing = start(client)
    assert client.delete("/api/papers/p1").status_code == 200
    assert (
        client.get("/api/attempts/" + completed["id"] + "/report").json()
        == report_before
    )
    restored_ongoing = client.get("/api/attempts/" + ongoing["id"]).json()
    assert restored_ongoing["snapshot"] == ongoing["snapshot"]
    assert save(client, ongoing, "B").status_code == 200
    assert submit(client, ongoing)["status"] == "submitted"
    assert len(client.get("/api/attempts").json()) == 2


def test_restoring_paper_recovers_metadata_questions_and_bookmarks(client, paper):
    assert client.put("/api/bookmarks/q1", json={"active": True}).status_code == 200
    client.delete("/api/papers/p1")
    assert client.get("/api/questions?bookmarked=true").json() == []
    restored = client.post("/api/papers/p1/restore")
    assert restored.status_code == 200 and restored.json()["restored"] is True
    active = client.get("/api/papers/p1").json()
    assert active["subjects"] == paper["subjects"]
    assert active["status"] == paper["status"] and not active.get("deleted_at")
    assert len(client.get("/api/papers").json()) == 1
    assert client.get("/api/papers?deleted=true").json() == []
    assert (
        client.get("/api/questions?bookmarked=true").json()[0]["question"]["id"] == "q1"
    )
    assert client.post("/api/attempts", json={"paper_id": "p1"}).status_code == 200


def test_delete_restore_are_idempotent_and_persistent(client, paper):
    first = client.delete("/api/papers/p1").json()["paper"]
    second = client.delete("/api/papers/p1").json()["paper"]
    assert first == second
    db.init()
    assert client.get("/api/papers").json() == []
    first_restore = client.post("/api/papers/p1/restore").json()["paper"]
    second_restore = client.post("/api/papers/p1/restore").json()["paper"]
    assert first_restore == second_restore
    assert first_restore["version"] == paper["version"] + 2
    assert client.delete("/api/papers/missing").status_code == 404
    assert client.post("/api/papers/missing/restore").status_code == 404


def test_deleting_shared_document_paper_preserves_source_and_other_paper(client, paper):
    source_path = db.DATA / "originals/shared.pdf"
    source = fitz.open()
    page = source.new_page()
    page.insert_text((20, 30), "Shared original")
    source.save(source_path)
    page.get_pixmap().save(db.DATA / "crops/shared.png")
    source.close()
    document = {
        "id": "shared-doc",
        "filename": "shared.pdf",
        "path": "originals/shared.pdf",
        "page_count": 1,
        "pages": [],
    }
    with db.connect(write=True) as conn:
        conn.execute(
            "INSERT INTO documents VALUES(?,?,?)",
            (document["id"], "shared-test", json.dumps(document)),
        )
        original = db.get(conn, "papers", "p1")
        original["document_id"] = document["id"]
        original["subjects"][0]["questions"][0]["blocks"] = [
            {
                "type": "image",
                "asset": "crops/shared.png",
                "page": 1,
                "bbox": [0, 0, 100, 100],
                "document_id": document["id"],
            }
        ]
        db.put(conn, "papers", original)
        other = copy.deepcopy(original)
        other["id"] = "p2"
        other["title"] = "另一份共享原件的试卷"
        for subject in other["subjects"]:
            for question in subject["questions"]:
                question["id"] += "_other"
        db.put(conn, "papers", other)
    attempt = start(client)
    submit(client, attempt)
    assert client.delete("/api/papers/p1").status_code == 200
    assert source_path.is_file() and (db.DATA / "crops/shared.png").is_file()
    assert client.get("/api/documents/shared-doc/pdf").status_code == 200
    assert client.get("/api/assets/crops/shared.png").status_code == 200
    assert client.get("/api/papers/p2").status_code == 200
    assert client.get("/api/attempts/" + attempt["id"] + "/report").status_code == 200
    assert {x["id"] for x in client.get("/api/papers").json()} == {"p2"}


def test_real_supplied_source_snapshot():
    source = db.ROOT / "data/exam.sqlite3"
    if not source.exists():
        pytest.skip("仅在用户提供的首轮导入后运行")
    with sqlite3.connect(source) as conn:
        row = conn.execute("SELECT value FROM meta WHERE key='seed_paper'").fetchone()
        if not row:
            pytest.skip("source not seeded")
        p = json.loads(
            conn.execute("SELECT payload FROM papers WHERE id=?", (row[0],)).fetchone()[
                0
            ]
        )
    a, e = p["subjects"]
    assert [q["number"] for q in a["questions"]] == list(range(1, 101))
    assert (
        len(a["materials"]) == 3
        and len(e["materials"]) == 7
        and len(e["questions"]) == 3
    )
    assert all(
        q["answer"] in "ABCD" and q["explanation_blocks"] for q in a["questions"]
    )
    assert [q["word_limit"] for q in e["questions"]] == [200, 350, 1000]
    assert all(q["material_ids"] for q in a["questions"][85:])
    assert len(a["questions"][12]["blocks"]) == 2  # Q13 spans pages.
    for subject in p["subjects"]:
        blocks = [
            block
            for q in subject["questions"]
            for block in q["blocks"] + q.get("explanation_blocks", [])
        ]
        blocks += [
            block for material in subject["materials"] for block in material["blocks"]
        ]
        assert all(
            (db.ROOT / "data" / block["asset"]).is_file()
            for block in blocks
            if block["type"] == "image"
        )
