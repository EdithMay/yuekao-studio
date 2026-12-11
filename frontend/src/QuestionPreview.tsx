// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useState } from "react";
import { Check } from "lucide-react";
import { type Question, type Material, type Block, countWords } from "./api";
import { Blocks, Empty } from "./components";

export default function QuestionPreview({
  question,
  material,
  materials,
  contentMode,
}: {
  question: Question | null;
  material: Material | null;
  materials: Material[];
  contentMode: string;
}) {
  const [answer, setAnswer] = useState("");
  const [essay, setEssay] = useState("");
  const blocks: Block[] =
    contentMode === "text"
      ? [{ type: "text", text: material?.text || question?.stem || "" }]
      : material?.blocks || question?.blocks || [];
  if (material)
    return (
      <div className="question-preview">
        <h2>{material.title}</h2>
        <Blocks blocks={blocks} />
      </div>
    );
  if (!question) return <Empty title="请选择题目" />;
  const linked = materials.filter((m) => question.material_ids.includes(m.id));
  return (
    <div className="question-preview">
      <div className="preview-question-heading">
        <strong>第 {question.number} 题</strong>
        <span className="badge neutral">
          {question.section || "未归属板块"}
        </span>
        <span className="badge neutral">
          {question.kind === "essay" ? `${question.points} 分` : "单项选择题"}
        </span>
      </div>
      {linked.map((m) => (
        <details className="preview-material" key={m.id}>
          <summary>{m.title}</summary>
          <Blocks blocks={m.blocks} />
        </details>
      ))}
      <div className="preview-question-content">
        <Blocks blocks={blocks} />
      </div>
      {question.kind === "choice" ? (
        <div className="preview-choice-area">
          <h3>作答预览</h3>
          <div className="preview-choice-options">
            {["A", "B", "C", "D"].map((letter) => (
              <button
                type="button"
                key={letter}
                aria-label={`预览选择 ${letter}`}
                aria-pressed={answer === letter}
                className={answer === letter ? "selected" : ""}
                onClick={() => setAnswer(letter)}
              >
                <span>{letter}</span>
                {question.options[letter]?.length > 0 && (
                  <Blocks blocks={question.options[letter]} />
                )}{" "}
                {answer === letter && <Check size={17} />}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="preview-essay">
          <div>
            <h3>作答预览</h3>
            <span>
              要求 {question.word_limit} 字 / 输入上限 {question.input_limit} 字
            </span>
          </div>
          <textarea
            aria-label="申论作答预览"
            placeholder="请输入答案"
            value={essay}
            onChange={(e) => {
              if (countWords(e.target.value) <= question.input_limit)
                setEssay(e.target.value);
            }}
          />
          <div className="preview-word-count">
            {countWords(essay)} / {question.input_limit}
          </div>
        </div>
      )}
    </div>
  );
}
