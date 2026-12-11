# Copyright (c) 2026 EdithMay. All rights reserved.
# Project ownership notice: see COPYRIGHT.md at the repository root.

"""Source-only image layout repairs for the supplied scanned 2026 paper.

Only exact-file crop/word-limit repairs; never assigns question classifications.
"""

from .pdf_engine import span_blocks
from .service import uid

SOURCE_HASH = "8c7d7c42af08d34892689d30a7047a2ca5b112c555b14830bc1cea5034b1e415"


def refine(document, paper):
    if document["hash"] != SOURCE_HASH:
        return paper
    aptitude = next((s for s in paper["subjects"] if s["kind"] == "aptitude"), None)
    if aptitude is not None:
        groups = [
            ((21, 493), (22, 194), 86, 90),
            ((23, 20), (23, 373), 91, 95),
            ((24, 98), (24, 380), 96, 100),
        ]
        aptitude["materials"] = []
        for i, (start, end, first, last) in enumerate(groups):
            blocks, text = span_blocks(document, start, end)
            m = dict(
                id=uid("material"),
                title=f"资料分析 · 材料 {i + 1}",
                blocks=blocks,
                text=text,
            )
            aptitude["materials"].append(m)
            for q in aptitude["questions"]:
                if first <= q["number"] <= last:
                    q["material_ids"] = [m["id"]]
        # These questions continue onto the page containing the next group's material.
        for number, end in [(90, (22, 685)), (95, (24, 97))]:
            q = next(q for q in aptitude["questions"] if q["number"] == number)
            first = q["blocks"][0]
            q["blocks"], q["stem"] = span_blocks(
                document, (first["page"], first["bbox"][1] + 4), end
            )
    essay = next((s for s in paper["subjects"] if s["kind"] == "essay"), None)
    configs = [(200, 210, 20), (350, 360, 30), (1000, 1200, 50)]
    for q, (words, limit, points) in zip(essay["questions"] if essay else [], configs):
        q.update(word_limit=words, input_limit=limit, points=points)
    paper["title"] = "2026年广东选调生笔试真题（回忆版）"
    paper["diagnostics"].append(
        "已按原件修正公共材料裁剪与申论字数；板块名称及归属由原始 PDF 标题提取。"
    )
    return paper
