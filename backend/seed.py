# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

"""Idempotent first-run import of the supplied source. Does not invent answers."""

from . import db
from .pdf_engine import read_document, parse_paper
from .service import validate_paper, summarize


def seed():
    db.init()
    with db.connect() as c:
        if c.execute("SELECT value FROM meta WHERE key='seed_paper'").fetchone():
            return
    source = next((p for p in db.ROOT.glob("*.pdf") if "2026" in p.name), None)
    if not source:
        return
    document = read_document(source, source.name)
    paper = parse_paper(document)
    validation = validate_paper(paper)
    if not validation["errors"]:
        paper["status"] = "published"
    with db.connect(write=True) as c:
        db.put(c, "papers", paper)
        c.execute("INSERT OR REPLACE INTO meta VALUES('seed_paper',?)", (paper["id"],))
    from .answer_import import attach_answers

    for answer in (db.ROOT / "答案").glob("*.pdf"):
        attach_answers(paper["id"], answer, answer.name)
    print(summarize(paper))


if __name__ == "__main__":
    seed()
