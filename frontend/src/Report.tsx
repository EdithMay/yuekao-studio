// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  RotateCcw,
  Target,
  X,
} from "lucide-react";
import {
  api,
  send,
  go,
  type Report,
  type PaperSummary,
  duration,
  countWords,
} from "./api";
import { Blocks, Empty, Loading, Notice, SectionTitle } from "./components";
import { type Notify } from "./Pages";

export default function ReportPage({
  identifier,
  notify,
  papers,
  prepare,
}: {
  identifier: string;
  notify: Notify;
  papers: PaperSummary[];
  prepare: (p: PaperSummary) => void;
}) {
  const [report, setReport] = useState<Report | null>(null);
  const [selected, setSelected] = useState(0);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    api<Report>("/attempts/" + identifier + "/report")
      .then((r) => {
        if (alive) setReport(r);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [identifier]);
  if (error)
    return (
      <div className="panel">
        <Empty
          title="报告暂不可查看"
          description={error}
          action={
            <button
              className="button"
              onClick={() => go("/exam/" + identifier)}
            >
              返回考试
            </button>
          }
        />
      </div>
    );
  if (!report) return <Loading />;
  const row = report.rows[selected];
  const paper = papers.find((p) =>
    report.rows.some((r) => p.subjects.some((s) => s.id === r.subject_id)),
  );
  const filtered = report.rows
    .map((r, i) => ({ r, i }))
    .filter(
      ({ r }) =>
        filter === "all" ||
        (filter === "wrong" && r.correct === false) ||
        (filter === "unanswered" && !r.response.answer),
    );
  async function bookmark() {
    try {
      await send("/bookmarks/" + row.question.id, { active: true }, "PUT");
      setSaved(new Set([...saved, row.question.id]));
      notify("已加入收藏");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  }
  return (
    <>
      <button className="back-link" onClick={() => go("/history")}>
        <ArrowLeft size={16} />
        返回练习记录
      </button>
      <div className="page-heading">
        <div>
          <h1>练习报告</h1>
        </div>
        <button
          className="button primary"
          onClick={() => (paper ? prepare(paper) : go("/bank"))}
        >
          <RotateCcw size={16} />
          再练一次
        </button>
      </div>
      <div className="stats-grid report-stats">
        {[
          {
            icon: Target,
            label: "客观题正确率",
            value: report.accuracy === null ? "—" : report.accuracy + "%",
            sub: `已知答案 ${report.known} / ${report.objective_total} 道`,
          },
          {
            icon: CheckCircle2,
            label: "正确题数",
            value: `${report.correct}`,
            sub: `共 ${report.total} 道题 · 含主观题`,
          },
          {
            icon: Clock,
            label: "本次用时",
            value: duration(report.elapsed_seconds),
            sub: "已扣除自由练习暂停时间",
          },
          {
            icon: FileText,
            label: "完成作答",
            value: `${report.answered} / ${report.total}`,
            sub: `${report.total - report.answered} 道未作答`,
          },
        ].map((item) => (
          <article className="stat-card" key={item.label}>
            <div>
              <span className="stat-label">{item.label}</span>
              <div className="stat-value">{item.value}</div>
              <p>{item.sub}</p>
            </div>
            <span className="stat-icon blue">
              <item.icon size={21} />
            </span>
          </article>
        ))}
      </div>
      <Notice>
        依据试卷冻结版本中的参考答案判分，未作答的已知答案题计为错误。无参考答案题不参与正确率。
        {report.known > 0 &&
          `自定义练习分 ${report.practice_score} / ${report.practice_max}，不等同于官方考试分数。`}
        申论请对照参考作答自主复盘。
      </Notice>
      <section className="panel report-section-panel">
        <SectionTitle title="各板块表现" />
        <div className="report-sections">
          {report.sections.map((s) => (
            <div key={s.subject + s.name}>
              <div>
                <strong>{s.name}</strong>
                <small>
                  {s.correct} / {s.known} 道已知答案题
                </small>
              </div>
              <div className="bar-track">
                <i
                  style={{
                    width: s.known ? `${(s.correct / s.known) * 100}%` : "0%",
                  }}
                />
              </div>
              <strong>
                {s.known
                  ? `${Math.round((s.correct / s.known) * 100)}%`
                  : "主观题"}
              </strong>
              <small>{duration(s.elapsed_ms / 1000)}</small>
            </div>
          ))}
        </div>
      </section>
      <SectionTitle title="逐题复盘" />
      <div className="review-layout">
        <aside className="panel review-nav">
          <div className="tabs compact">
            {[
              ["all", "全部"],
              ["wrong", "错题"],
              ["unanswered", "未答"],
            ].map(([k, t]) => (
              <button
                key={k}
                className={filter === k ? "active" : ""}
                onClick={() => setFilter(k)}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="review-question-grid">
            {filtered.map(({ r, i }) => (
              <button
                key={r.question.id}
                title={r.subject + " 第 " + r.question.number + " 题"}
                className={
                  (r.correct === true
                    ? "right"
                    : r.correct === false
                      ? "wrong"
                      : "unknown") + (i === selected ? " current" : "")
                }
                onClick={() => setSelected(i)}
              >
                {r.question.number}
              </button>
            ))}
          </div>
          {!filtered.length && (
            <p className="muted small">当前筛选下没有题目</p>
          )}
          <div className="legend">
            <span>
              <i className="green" />
              正确
            </span>
            <span>
              <i className="red" />
              错误
            </span>
            <span>
              <i />
              待自评 / 未知
            </span>
          </div>
        </aside>
        <section className="panel review-question">
          <div className="review-question-head">
            <div>
              <span className="badge neutral">{row.question.section}</span>
              <h3>
                第 {row.question.number} 题 <small>{row.subject}</small>
              </h3>
            </div>
            <button
              className="button small"
              onClick={bookmark}
              disabled={saved.has(row.question.id)}
            >
              <Bookmark size={15} />
              {saved.has(row.question.id) ? "已收藏" : "收藏题目"}
            </button>
          </div>
          {row.materials?.map((m) => (
            <details className="review-material" key={m.id}>
              <summary>{m.title} · 展开公共材料</summary>
              <Blocks blocks={m.blocks} />
            </details>
          ))}
          <Blocks blocks={row.question.blocks} />
          <div
            className={
              "answer-comparison " +
              (row.correct === true
                ? "right"
                : row.correct === false
                  ? "wrong"
                  : "")
            }
          >
            <div>
              <span>我的作答</span>
              <strong>
                {row.question.kind === "essay"
                  ? `${countWords(row.response.answer || "")} 字`
                  : row.response.answer || "未作答"}
              </strong>
            </div>
            <div>
              <span>
                {row.question.kind === "essay" ? "作答要求" : "参考答案"}
              </span>
              <strong>
                {row.question.kind === "essay"
                  ? `${row.question.word_limit} 字`
                  : row.question.answer || "未录入"}
              </strong>
            </div>
            <div>
              <span>累计停留</span>
              <strong>{duration((row.response.elapsed_ms || 0) / 1000)}</strong>
            </div>
            <span>
              {row.correct === true ? (
                <Check size={23} />
              ) : row.correct === false ? (
                <X size={23} />
              ) : null}
            </span>
          </div>
          {row.question.kind === "essay" && (
            <div className="essay-review">
              <h4>我的申论作答</h4>
              <p className="text-block">
                {row.response.answer || "本题未作答"}
              </p>
            </div>
          )}
          <div className="explanation">
            <h4>{row.question.kind === "essay" ? "参考作答" : "参考解析"}</h4>
            {row.question.explanation_blocks?.length ? (
              <Blocks blocks={row.question.explanation_blocks} />
            ) : (
              <p className="text-block">
                {row.question.explanation ||
                  "暂未录入参考解析，可在试卷校对台补充。"}
              </p>
            )}
            {row.question.answer_source && (
              <a
                className="source-link"
                href={
                  "/api/documents/" +
                  row.question.answer_source.document_id +
                  "/pdf#page=" +
                  row.question.answer_source.page
                }
                target="_blank"
                rel="noreferrer"
              >
                来源：{row.question.answer_source.filename} · 第{" "}
                {row.question.answer_source.page} 页<ArrowRight size={13} />
              </a>
            )}
          </div>
          <div className="review-pager">
            <button
              className="button"
              disabled={selected === 0}
              onClick={() => setSelected((i) => i - 1)}
            >
              <ArrowLeft size={15} />
              上一题
            </button>
            <span>
              {selected + 1} / {report.rows.length}
            </span>
            <button
              className="button"
              disabled={selected === report.rows.length - 1}
              onClick={() => setSelected((i) => i + 1)}
            >
              下一题
              <ArrowRight size={15} />
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
