// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Clock,
  FileText,
  FolderOpen,
  GraduationCap,
  History,
  Import,
  LayoutList,
  Play,
  Search,
  SlidersHorizontal,
  Target,
  Upload,
  CheckCircle2,
  Bookmark,
  Download,
  BarChart3,
  Trash2,
  RotateCcw,
  Github,
  ExternalLink,
} from "lucide-react";
import {
  api,
  send,
  go,
  type PaperSummary,
  type AttemptSummary,
  type Dashboard,
  type Attempt,
  type Paper,
  type BankItem,
  dateLabel,
} from "./api";
import {
  Empty,
  Modal,
  More,
  Notice,
  SectionTitle,
  Status,
  Blocks,
} from "./components";
import { PROJECT_OWNERSHIP } from "./ownership";

export type Notify = (message: string, tone?: "success" | "error") => void;
export function Prepare({
  paper,
  onClose,
  notify,
}: {
  paper: PaperSummary;
  onClose: () => void;
  notify: Notify;
}) {
  const [subject, setSubject] = useState(paper.subjects[0]?.id || "all");
  const [mode, setMode] = useState<"exam" | "practice">("exam");
  const [minutes, setMinutes] = useState(
    paper.subjects[0]?.duration_seconds / 60 || 90,
  );
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    try {
      const a = await send<Attempt>("/attempts", {
        paper_id: paper.id,
        mode,
        subject_ids: subject === "all" ? null : [subject],
        duration_minutes: subject === "all" ? null : minutes,
      });
      go("/exam/" + a.id);
      onClose();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="考试准备" onClose={onClose}>
      <div className="prepare-paper">
        <div className="file-symbol">
          <FileText size={26} />
        </div>
        <div>
          <h3>{paper.title}</h3>
          <p>
            {paper.question_count} 道题 · 已录入 {paper.answer_count}{" "}
            道客观题答案
          </p>
        </div>
      </div>
      <label className="field-label">选择考试科目</label>
      <div className="subject-choices">
        {paper.subjects.map((s) => (
          <button
            key={s.id}
            className={subject === s.id ? "choice-card chosen" : "choice-card"}
            onClick={() => {
              setSubject(s.id);
              setMinutes(s.duration_seconds / 60);
            }}
          >
            <strong>{s.kind === "essay" ? "申论" : "行政职业能力测验"}</strong>
            <small>
              {s.question_count} 道题 · {s.duration_seconds / 60} 分钟
            </small>
          </button>
        ))}
        {paper.subjects.length > 1 && (
          <button
            className={subject === "all" ? "choice-card chosen" : "choice-card"}
            onClick={() => setSubject("all")}
          >
            <strong>双科顺序模考</strong>
            <small>按试卷顺序交卷并进入下一科</small>
          </button>
        )}
      </div>
      <label className="field-label">考试模式</label>
      <div className="subject-choices">
        <button
          className={"choice-card " + (mode === "exam" ? "chosen" : "")}
          onClick={() => setMode("exam")}
        >
          <strong>全真模拟</strong>
          <small>严格计时 · 离开后倒计时继续</small>
        </button>
        <button
          className={"choice-card " + (mode === "practice" ? "chosen" : "")}
          onClick={() => setMode("practice")}
        >
          <strong>自由练习</strong>
          <small>可暂停 · 独立保存练习记录</small>
        </button>
      </div>
      {subject !== "all" && (
        <label className="inline-field">
          本次时长
          <input
            type="number"
            min="1"
            max="1440"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
          分钟
        </label>
      )}
      <Notice>
        作答自动保存。每次开始都会新建独立记录，可无限次重考。时间为本地训练配置。
      </Notice>
      <div className="modal-actions">
        <button className="button" onClick={onClose}>
          取消
        </button>
        <button
          className="button primary"
          disabled={busy || !minutes || minutes < 1 || minutes > 1440}
          onClick={start}
        >
          <Play size={16} />
          {busy ? "正在创建考试…" : "开始考试"}
        </button>
      </div>
    </Modal>
  );
}

export function Workbench({
  papers,
  attempts,
  stats,
  prepare,
}: {
  papers: PaperSummary[];
  attempts: AttemptSummary[];
  stats: Dashboard;
  prepare: (p: PaperSummary) => void;
}) {
  const latest = papers.find((p) => p.status === "published");
  const active = attempts.find((a) => a.status !== "submitted");

  return (
    <>
      <div className="page-heading">
        <h1>备考工作台</h1>
        <div className="page-actions">
          <button
            className="button primary"
            onClick={() =>
              active
                ? go("/exam/" + active.id)
                : latest
                  ? prepare(latest)
                  : go("/library")
            }
          >
            <Play size={16} />
            {active ? "继续考试" : "开始模考"}
          </button>
          <button className="button" onClick={() => go("/import")}>
            <Upload size={16} />
            导入试卷
          </button>
        </div>
      </div>

      <div className="stats-grid">
        {[
          {
            label: "我的试卷",
            value: stats.paper_count,
            unit: "套",

            icon: FolderOpen,
            color: "blue",
          },
          {
            label: "累计练习",
            value: stats.attempt_count,
            unit: "次",

            icon: GraduationCap,
            color: "teal",
          },
          {
            label: "累计专注",
            value: Math.floor(stats.study_seconds / 60),
            unit: "分钟",

            icon: Clock,
            color: "amber",
          },
          {
            label: "行测正确率",
            value: stats.accuracy === null ? "—" : stats.accuracy,
            unit: stats.accuracy === null ? "" : "%",

            icon: Target,
            color: "purple",
          },
        ].map((item) => (
          <article className="stat-card" key={item.label}>
            <div>
              <span className="stat-label">{item.label}</span>
              <div className="stat-value">
                {item.value}
                <small>{item.unit}</small>
              </div>
            </div>
            <span className={"stat-icon " + item.color}>
              <item.icon size={22} />
            </span>
          </article>
        ))}
      </div>
      <div className="dashboard-columns">
        <section className="panel">
          <SectionTitle
            title="最近的试卷"
            action={<More onClick={() => go("/library")}>全部试卷</More>}
          />
          {papers.slice(0, 2).map((p) => (
            <div className="recent-paper" key={p.id}>
              <div className="paper-cover">
                <span>{p.year}</span>
                <FileText size={30} />
                <small>广东选调</small>
              </div>
              <div className="recent-paper-info">
                <div className="tags">
                  <span className="badge neutral">历年真题</span>
                  <Status status={p.status} />
                </div>
                <h3>{p.title}</h3>
                <p>
                  {p.subjects
                    .map(
                      (s) =>
                        `${s.kind === "essay" ? "申论" : "行测"} ${s.question_count}题`,
                    )
                    .join(" / ")}
                  <span>·</span>
                  {p.region}
                </p>
                <div className="paper-progress">
                  <span>答案覆盖 {p.answer_count} 道客观题</span>
                  <button
                    className="text-button"
                    onClick={() =>
                      p.status === "published"
                        ? prepare(p)
                        : go("/editor/" + p.id)
                    }
                  >
                    {p.status === "published" ? "开始练习" : "继续校对"}
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          {!papers.length && (
            <Empty
              title="暂无试卷"
              action={
                <button
                  className="button primary"
                  onClick={() => go("/import")}
                >
                  导入 PDF
                </button>
              }
            />
          )}
        </section>
        <section className="panel quick-panel">
          <SectionTitle title="训练入口" />
          {[
            {
              title: "专项训练",

              icon: LayoutList,
              color: "blue",
              path: "/bank",
            },
            {
              title: "错题重练",

              icon: BookOpen,
              color: "amber",
              path: "/wrong",
            },
            {
              title: "我的收藏",

              icon: Bookmark,
              color: "teal",
              path: "/favorites",
            },
          ].map((item) => (
            <button
              key={item.title}
              className="quick-row"
              onClick={() => go(item.path)}
            >
              <span className={"quick-icon " + item.color}>
                <item.icon size={21} />
              </span>
              <span>
                <strong>{item.title}</strong>
              </span>
              <ArrowUpRight size={18} />
            </button>
          ))}
        </section>
      </div>
      <div className="dashboard-columns">
        <section className="panel">
          <SectionTitle
            title="练习记录"
            action={<More onClick={() => go("/history")}>全部记录</More>}
          />
          {attempts.length ? (
            <div className="mini-history">
              {attempts.slice(0, 3).map((a) => (
                <button
                  key={a.id}
                  onClick={() =>
                    go(
                      (a.status === "submitted" ? "/report/" : "/exam/") + a.id,
                    )
                  }
                >
                  <span className="history-symbol">
                    <History size={19} />
                  </span>
                  <span>
                    <strong>{a.title}</strong>
                    <small>
                      {dateLabel(a.started_at, true)} · {a.subjects.join(" / ")}
                    </small>
                  </span>
                  <Status status={a.status} />
                  <ChevronRight size={17} />
                </button>
              ))}
            </div>
          ) : (
            <div className="gentle-empty">
              <span>暂无练习记录</span>
              <button
                className="text-button"
                onClick={() => (latest ? prepare(latest) : go("/library"))}
              >
                开始练习
                <ArrowRight size={15} />
              </button>
            </div>
          )}
        </section>
        <section className="panel">
          <SectionTitle
            title="板块表现"
            action={<BarChart3 size={18} className="muted" />}
          />
          {stats.sections.length ? (
            <div className="section-bars">
              {stats.sections.slice(0, 4).map((s) => (
                <div key={s.name}>
                  <span>{s.name}</span>
                  <div>
                    <i style={{ width: `${(s.correct / s.known) * 100}%` }} />
                  </div>
                  <strong>{Math.round((s.correct / s.known) * 100)}%</strong>
                </div>
              ))}
            </div>
          ) : (
            <div className="performance-empty">
              <span>暂无数据</span>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

export function Library({
  papers,
  prepare,
  notify,
  refresh,
}: {
  papers: PaperSummary[];
  prepare: (p: PaperSummary) => void;
  notify: Notify;
  refresh: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [showTrash, setShowTrash] = useState(false);
  const [trash, setTrash] = useState<PaperSummary[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<PaperSummary | null>(null);
  const [busy, setBusy] = useState(false);
  async function loadTrash() {
    const items = await api<PaperSummary[]>("/papers?deleted=true");
    setTrash(items);
  }
  useEffect(() => {
    loadTrash().catch((e) => notify(e.message, "error"));
  }, []);
  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api(`/papers/${deleteTarget.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      refresh();
      await loadTrash();
      notify("试卷已移入回收站");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function restore(paper: PaperSummary) {
    setBusy(true);
    try {
      await send(`/papers/${paper.id}/restore`, {});
      refresh();
      await loadTrash();
      notify("试卷已恢复");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const source = showTrash ? trash : papers;
  const filtered = source.filter(
    (p) =>
      (p.title + p.source).includes(search) &&
      (filter === "all" ||
        (filter === "draft" && p.status === "draft") ||
        p.subjects.some((s) => s.kind === filter)),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{showTrash ? "试卷回收站" : "我的试卷"}</h1>
        </div>
        <div className="page-actions">
          <button
            className="button"
            onClick={() => {
              setShowTrash(!showTrash);
              setFilter("all");
              setSearch("");
            }}
          >
            <Trash2 size={16} />
            {showTrash ? "返回试卷库" : `回收站 (${trash.length})`}
          </button>
        </div>
      </div>
      <div className="library-toolbar">
        <div className="tabs">
          {[
            ["all", "全部试卷"],
            ["aptitude", "行测"],
            ["essay", "申论"],
            ["draft", "待校对"],
          ].map(([k, t]) => (
            <button
              className={filter === k ? "active" : ""}
              key={k}
              onClick={() => setFilter(k)}
            >
              {t}
              {k === "all" && <span>{source.length}</span>}
            </button>
          ))}
        </div>
        <div className="search-box">
          <Search size={17} />
          <input
            aria-label="搜索试卷"
            placeholder="搜索试卷名称、年份…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      <div className="library-grid">
        {filtered.map((p) => (
          <article className="paper-card" key={p.id}>
            <div className="paper-card-top">
              <span className="paper-icon">
                <FileText size={28} />
              </span>
              <div className="paper-card-tools">
                {showTrash ? (
                  <span className="badge neutral">已删除</span>
                ) : (
                  <>
                    <Status status={p.status} />
                    <button
                      className="button small danger"
                      aria-label={`删除试卷：${p.title}`}
                      onClick={() => setDeleteTarget(p)}
                      disabled={busy}
                    >
                      <Trash2 size={15} />
                      删除试卷
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="tags">
              <span className="badge neutral">{p.year}</span>
              <span className="badge neutral">{p.region}</span>
              <span className="badge neutral">
                {p.source === "手动组卷" ? "自主组卷" : "真题资料"}
              </span>
            </div>
            <h2 title={p.title}>{p.title}</h2>
            <p className="paper-card-source">来源：{p.source}</p>
            <div className="paper-subjects">
              {p.subjects.map((s) => (
                <div key={s.id}>
                  <span>
                    {s.kind === "essay" ? "申论" : "行政职业能力测验"}
                  </span>
                  <strong>
                    {s.question_count}
                    <small> 题</small>
                  </strong>
                  <span>
                    <Clock size={13} />
                    {s.duration_seconds / 60} 分钟
                  </span>
                </div>
              ))}
            </div>
            <div className="paper-check-info">
              <CheckCircle2 size={14} />
              {p.answer_count} 道答案 · {p.reviewed_count}/{p.question_count}{" "}
              道已校对
            </div>
            <div className="paper-card-actions">
              {showTrash ? (
                <>
                  <span className="paper-trash-date">
                    删除于 {p.deleted_at ? dateLabel(p.deleted_at, true) : "—"}
                  </span>
                  <button
                    className="button primary"
                    onClick={() => void restore(p)}
                    disabled={busy}
                  >
                    <RotateCcw size={15} />
                    恢复试卷
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="button"
                    onClick={() => go("/editor/" + p.id)}
                  >
                    <SlidersHorizontal size={15} />
                    校对与编辑
                  </button>
                  <button
                    className="button primary"
                    disabled={p.status !== "published"}
                    onClick={() => prepare(p)}
                  >
                    <Play size={15} />
                    开始练习
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
      {!filtered.length && (
        <Empty
          title={
            !source.length
              ? showTrash
                ? "回收站为空"
                : "暂无试卷"
              : "没有符合条件的试卷"
          }
        />
      )}
      {!showTrash && (
        <Notice>
          行测显示练习正确率与自定义练习分；申论支持参考答案对照。参考资料不等同于官方评分规则。
        </Notice>
      )}
      {deleteTarget && (
        <Modal
          title="删除试卷"
          onClose={() => {
            if (!busy) setDeleteTarget(null);
          }}
        >
          <h3 className="delete-paper-title">{deleteTarget.title}</h3>
          <Notice tone="warning">
            试卷将移入回收站，可随时恢复。历史考试记录、正在进行的作答和原始文件均保留。
          </Notice>
          <div className="modal-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
            >
              取消
            </button>
            <button
              className="button danger-button"
              disabled={busy}
              onClick={remove}
            >
              <Trash2 size={16} />
              {busy ? "正在删除…" : "确认删除"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function ImportPage({
  notify,
  refresh,
}: {
  notify: Notify;
  refresh: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("auto");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  function choose(f: File | undefined) {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf"))
      return notify("请选择 PDF 文件", "error");
    if (f.size > 60 * 1024 * 1024) return notify("文件不能超过 60 MB", "error");
    setFile(f);
    setTitle(f.name.replace(/\.pdf$/i, ""));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("title", title);
      body.append("subject_kind", kind);
      const p = await api<Paper>("/import", { method: "POST", body });
      notify("已建立试卷草稿，请核对题目与材料");
      refresh();
      go("/editor/" + p.id);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>导入试卷</h1>
        </div>
      </div>
      <div className="import-layout">
        <form className="panel import-form" onSubmit={submit}>
          <div className="steps">
            <span className="current">
              1 <b>上传试卷</b>
            </span>
            <i />
            <span>
              2 <b>解析与校对</b>
            </span>
            <i />
            <span>
              3 <b>发布并练习</b>
            </span>
          </div>
          <label
            className={"upload-zone " + (drag ? "dragging" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!busy) choose(e.dataTransfer.files[0]);
            }}
          >
            <input
              type="file"
              accept=".pdf,application/pdf"
              aria-label="上传试卷 PDF"
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0])}
            />
            <span className="upload-symbol">
              {file ? <FileText size={30} /> : <Upload size={30} />}
            </span>
            <h3>{file ? file.name : "拖入你的真题 PDF，或点击选择"}</h3>
            <p>
              {file
                ? `${(file.size / 1024 / 1024).toFixed(2)} MB · 点击可重新选择`
                : "支持文字版、扫描版及图文混合 PDF · 最大 60 MB / 300 页"}
            </p>
          </label>
          <label className="field-label" htmlFor="paper-name">
            试卷名称
          </label>
          <input
            id="paper-name"
            required
            maxLength={200}
            placeholder="例如：2026年广东选调生笔试真题"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label className="field-label" htmlFor="paper-kind">
            试卷内容
          </label>
          <select
            id="paper-kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            <option value="auto">自动识别科目（行测 / 申论合并版）</option>
            <option value="aptitude">行政职业能力测验</option>
            <option value="essay">申论</option>
          </select>
          {busy && (
            <Notice>
              正在提取页面和切分题目。扫描件会调用本机中文 OCR，完整试卷可能需要
              1–3 分钟，请保留页面。
            </Notice>
          )}
          <div className="modal-actions">
            <button
              className="button"
              type="button"
              onClick={() => go("/library")}
            >
              返回试卷库
            </button>
            <button
              className="button primary"
              type="submit"
              disabled={!file || !title || busy}
            >
              <Import size={16} />
              {busy ? "正在解析真实试卷…" : "开始解析与校对"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

export function HistoryPage({ attempts }: { attempts: AttemptSummary[] }) {
  const [filter, setFilter] = useState("all");
  const trend = attempts
    .filter((a) => a.status === "submitted" && a.accuracy != null)
    .slice(0, 10)
    .reverse();
  const points = trend
    .map(
      (a, i) =>
        `${45 + i * (610 / Math.max(1, trend.length - 1))},${140 - a.accuracy! * 1.15}`,
    )
    .join(" ");
  const list = attempts.filter(
    (a) =>
      filter === "all" ||
      (filter === "submitted"
        ? a.status === "submitted"
        : a.status !== "submitted"),
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>练习记录</h1>
        </div>
      </div>
      {trend.length >= 2 && (
        <section className="panel history-trend">
          <SectionTitle title="最近练习的正确率变化" />
          <svg
            viewBox="0 0 700 175"
            role="img"
            aria-label="最近十次练习正确率趋势图"
          >
            {[0, 50, 100].map((value) => (
              <g key={value}>
                <line
                  x1="45"
                  x2="655"
                  y1={140 - value * 1.15}
                  y2={140 - value * 1.15}
                  stroke="#e9eff7"
                  strokeDasharray="4 5"
                />
                <text x="6" y={144 - value * 1.15} fill="#a0b0c6" fontSize="10">
                  {value}%
                </text>
              </g>
            ))}
            <polyline
              points={points}
              fill="none"
              stroke="#87a6cf"
              strokeWidth="2.5"
            />
            {trend.map((a, i) => (
              <g
                key={a.id}
                role="button"
                tabIndex={0}
                aria-label={`${dateLabel(a.started_at)} 正确率 ${a.accuracy}%，查看报告`}
                onClick={() => go("/report/" + a.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") go("/report/" + a.id);
                }}
              >
                <title>
                  {a.title} · {a.total} 题 · {a.accuracy}%
                </title>
                <circle
                  cx={45 + i * (610 / Math.max(1, trend.length - 1))}
                  cy={140 - a.accuracy! * 1.15}
                  r="5"
                  fill="#fff"
                  stroke="#7299ca"
                  strokeWidth="2"
                />
                <text
                  x={45 + i * (610 / Math.max(1, trend.length - 1))}
                  y="165"
                  textAnchor="middle"
                  fill="#a0b0c6"
                  fontSize="9"
                >
                  {dateLabel(a.started_at)}
                </text>
              </g>
            ))}
          </svg>
        </section>
      )}
      <div className="panel">
        <div className="tabs">
          {[
            ["all", "全部记录"],
            ["active", "未完成"],
            ["submitted", "已交卷"],
          ].map(([k, t]) => (
            <button
              key={k}
              className={k === filter ? "active" : ""}
              onClick={() => setFilter(k)}
            >
              {t}
            </button>
          ))}
        </div>
        {list.length ? (
          <div className="table-scroll">
            <table className="record-table">
              <thead>
                <tr>
                  <th>试卷 / 科目</th>
                  <th>开始时间</th>
                  <th>模式</th>
                  <th>作答进度</th>
                  <th>正确率</th>
                  <th>状态</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.title}</strong>
                      <small>{a.subjects.join(" / ")}</small>
                    </td>
                    <td>{dateLabel(a.started_at, true)}</td>
                    <td>{a.mode === "exam" ? "全真模拟" : "自由练习"}</td>
                    <td>
                      {a.answered} / {a.total}
                    </td>
                    <td>{a.accuracy == null ? "—" : a.accuracy + "%"}</td>
                    <td>
                      <Status status={a.status} />
                    </td>
                    <td>
                      <button
                        className="text-button"
                        onClick={() =>
                          go(
                            (a.status === "submitted" ? "/report/" : "/exam/") +
                              a.id,
                          )
                        }
                      >
                        {a.status === "submitted" ? "查看报告" : "继续作答"}
                        <ChevronRight size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="还没有练习记录"
            description="导入或选择一份试卷，开始你的第一次机考练习。"
            action={
              <button className="button primary" onClick={() => go("/library")}>
                去试卷库
              </button>
            }
          />
        )}
      </div>
    </>
  );
}

export function BankPage({
  items,
  view,
  notify,
  refresh,
}: {
  items: BankItem[];
  view: string;
  notify: Notify;
  refresh: () => void;
}) {
  const [section, setSection] = useState("全部板块");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<BankItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [minutes, setMinutes] = useState(20);
  const base = items.filter((x) =>
    view === "wrong"
      ? x.wrong_count > 0
      : view === "favorites"
        ? x.bookmarked
        : true,
  );
  const options = Array.from(new Set(base.map((x) => x.question.section)));
  const filtered = base.filter(
    (x) =>
      (section === "全部板块" || x.question.section === section) &&
      ((x.question.stem || "") + x.paper_title + x.question.number).includes(
        search,
      ),
  );
  async function toggle(x: BankItem) {
    try {
      await send(
        "/bookmarks/" + x.question.id,
        { active: !x.bookmarked },
        "PUT",
      );
      refresh();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  }
  async function start() {
    if (!selected.size) return;
    setBusy(true);
    try {
      const a = await send<Attempt>("/practice", {
        question_ids: Array.from(selected),
        duration_minutes: minutes,
      });
      go("/exam/" + a.id);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const title =
    view === "wrong"
      ? "错题本"
      : view === "favorites"
        ? "我的收藏"
        : "专项训练";
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
        </div>
        <span className="badge neutral">{base.length} 道题</span>
      </div>
      <div className="bank-toolbar">
        <label className="select-filter">
          <SlidersHorizontal size={17} />
          <select
            aria-label="按板块筛选"
            value={section}
            onChange={(e) => setSection(e.target.value)}
          >
            <option>全部板块</option>
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
        <div className="search-box">
          <Search size={17} />
          <input
            aria-label="搜索题目"
            placeholder="搜索题号、题干、试卷…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      {filtered.length ? (
        <div className="panel question-list">
          <div className="bank-select">
            <label>
              <input
                type="checkbox"
                aria-label="全选当前筛选题目"
                checked={filtered.every((x) => selected.has(x.question.id))}
                onChange={(e) =>
                  setSelected(
                    new Set(
                      e.target.checked
                        ? [...selected, ...filtered.map((x) => x.question.id)]
                        : [...selected].filter(
                            (k) => !filtered.some((x) => x.question.id === k),
                          ),
                    ),
                  )
                }
              />
              全选当前结果
            </label>
            <span>共 {filtered.length} 道题</span>
          </div>
          {filtered.map((x) => (
            <div className="bank-row" key={x.question.id}>
              <input
                type="checkbox"
                aria-label={`选择第 ${x.question.number} 题`}
                checked={selected.has(x.question.id)}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(x.question.id);
                  else next.delete(x.question.id);
                  setSelected(next);
                }}
              />
              <button className="bank-row-body" onClick={() => setPreview(x)}>
                <div>
                  <span className="badge neutral">{x.question.section}</span>
                  <span className="bank-question-number">
                    第 {x.question.number} 题
                  </span>
                  {x.wrong_count > 0 && (
                    <span className="badge amber">
                      错 {x.wrong_count} 次{x.last_correct ? " · 最近答对" : ""}
                    </span>
                  )}
                </div>
                <p>
                  {x.question.stem
                    ?.replace(/^\d+[.．、，]?/, "")
                    .slice(0, 120) || "图文试题，点击查看原题"}
                </p>
                <small>
                  {x.paper_title} · {x.subject}
                </small>
              </button>
              <button
                className={"icon-button " + (x.bookmarked ? "bookmarked" : "")}
                aria-label={x.bookmarked ? "取消收藏" : "收藏题目"}
                onClick={() => toggle(x)}
              >
                <Bookmark
                  size={20}
                  fill={x.bookmarked ? "currentColor" : "none"}
                />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="panel">
          <Empty
            title={
              view === "wrong"
                ? "还没有错题记录"
                : view === "favorites"
                  ? "还没有收藏的题目"
                  : "没有符合条件的题目"
            }
            description={
              view === "wrong"
                ? "完成带参考答案的练习后，系统会自动整理需要回顾的题目。"
                : "可以调整筛选条件，或先去试卷库开始练习。"
            }
            action={
              <button className="button" onClick={() => go("/library")}>
                去试卷库
              </button>
            }
          />
        </div>
      )}
      {selected.size > 0 && (
        <div className="selection-bar">
          <span>
            已选 <strong>{selected.size}</strong> 道题
          </span>
          <button
            className="text-button"
            onClick={() => setSelected(new Set())}
          >
            清空
          </button>
          <label>
            时长
            <input
              aria-label="专项练习时长"
              type="number"
              min={1}
              max={1440}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            />
            分钟
          </label>
          <button
            className="button primary"
            disabled={busy || minutes < 1 || minutes > 1440}
            onClick={start}
          >
            <Play size={15} />
            {busy ? "正在组卷…" : "开始专项练习"}
          </button>
        </div>
      )}
      {preview && (
        <Modal
          title={`第 ${preview.question.number} 题 · ${preview.question.section}`}
          onClose={() => setPreview(null)}
          wide
        >
          {preview.question.material_ids.map((mid) => {
            const m = preview.materials.find((m) => m.id === mid);
            return (
              m && (
                <details key={mid}>
                  <summary>{m.title}</summary>
                  <Blocks blocks={m.blocks} />
                </details>
              )
            );
          })}
          <Blocks blocks={preview.question.blocks} />
          <div className="preview-answer">
            <strong>
              参考答案：{preview.question.answer || "待录入 / 主观题"}
            </strong>
            {preview.question.explanation_blocks?.length ? (
              <Blocks blocks={preview.question.explanation_blocks} />
            ) : (
              <p className="text-block">
                {preview.question.explanation || "暂未录入解析"}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

export function DataPage() {
  return (
    <>
      <div className="page-heading">
        <h1>数据与设置</h1>
      </div>
      <div className="settings-grid">
        <section className="panel">
          <h2>数据备份</h2>
          <a className="button primary" href="/api/backup" download>
            <Download size={16} />
            导出本地备份
          </a>
        </section>
        <section className="panel">
          <h2>识别与 AI</h2>
          <dl className="settings-values">
            <dt>试卷识别</dt>
            <dd>本地 OCR</dd>
            <dt>AI 接口</dt>
            <dd>未接入</dd>
          </dl>
        </section>
      </div>
      <section className="panel ownership-panel">
        <h2>版权与项目</h2>
        <p className="ownership-copyright">{PROJECT_OWNERSHIP.copyright}</p>
        <p>{PROJECT_OWNERSHIP.statement}</p>
        <div className="ownership-links">
          <a
            className="button"
            href={PROJECT_OWNERSHIP.homepageUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Github size={18} />
            EdithMay 的 GitHub 主页
            <ExternalLink size={15} />
          </a>
          {PROJECT_OWNERSHIP.repositoryUrl ? (
            <a
              className="button primary"
              href={PROJECT_OWNERSHIP.repositoryUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Github size={18} />
              GitHub 项目仓库
              <ExternalLink size={15} />
            </a>
          ) : (
            <button type="button" className="button" disabled>
              <Github size={18} />
              项目仓库链接待补充
            </button>
          )}
        </div>
      </section>
    </>
  );
}
