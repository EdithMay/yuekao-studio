// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Flag,
  GraduationCap,
  Highlighter,
  Home,
  Minus,
  Pause,
  Play,
  Plus,
  Save,
  Send,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  send,
  go,
  type Attempt,
  type Response,
  type Material,
  type Annotation,
  countWords,
} from "./api";
import { Blocks, Loading, Modal, Notice } from "./components";
import { type Notify } from "./Pages";

function MaterialReader({
  materials,
  annotations,
  onAnnotation,
  fontSize,
  preferredId,
}: {
  materials: Material[];
  annotations: Annotation[];
  onAnnotation: (a: Annotation[]) => void;
  fontSize: number;
  preferredId?: string;
}) {
  const [materialId, setMaterialId] = useState(preferredId || materials[0]?.id);
  const [textView, setTextView] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [selectedText, setSelectedText] = useState("");
  const [color, setColor] = useState("#fff0a6");
  const current = materials.find((m) => m.id === materialId) || materials[0];
  const scroller = useRef<HTMLDivElement>(null);
  const scrolls = useRef<Record<string, number>>({});
  useEffect(() => {
    if (preferredId) setMaterialId(preferredId);
  }, [preferredId]);
  useEffect(() => {
    if (current && scroller.current)
      scroller.current.scrollTop = scrolls.current[current.id] || 0;
  }, [current?.id]);
  function mark() {
    if (selectedText && current) {
      onAnnotation([
        ...annotations,
        { text: selectedText.slice(0, 2000), material_id: current.id, color },
      ]);
      setSelectedText("");
      window.getSelection()?.removeAllRanges();
    }
  }
  if (!current) return null;
  const marks = annotations.filter((a) => a.material_id === current.id);
  const renderedText = () => {
    let pieces: { text: string; color?: string }[] = [{ text: current.text }];
    for (const m of marks) {
      pieces = pieces.flatMap((p) => {
        if (p.color || !m.text) return [p];
        const parts = p.text.split(m.text);
        return parts.flatMap((t, i) =>
          i ? [{ text: m.text, color: m.color }, { text: t }] : [{ text: t }],
        );
      });
    }
    return pieces.map((p, i) =>
      p.color ? (
        <mark key={i} style={{ background: p.color }}>
          {p.text}
        </mark>
      ) : (
        <span key={i}>{p.text}</span>
      ),
    );
  };
  return (
    <div className="material-reader">
      <div className="material-toolbar">
        <strong>给定材料</strong>
        <div className="material-view-toggle">
          <button
            className={!textView ? "active" : ""}
            onClick={() => setTextView(false)}
          >
            原文
          </button>
          <button
            className={textView ? "active" : ""}
            onClick={() => setTextView(true)}
          >
            文字与标注
          </button>
        </div>
        <div className="zoom-control">
          <button
            aria-label="缩小材料"
            onClick={() => setZoom((z) => Math.max(60, z - 10))}
          >
            <Minus size={14} />
          </button>
          <span>{zoom}%</span>
          <button
            aria-label="放大材料"
            onClick={() => setZoom((z) => Math.min(180, z + 10))}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
      {materials.length > 1 && (
        <div className="material-tabs">
          {materials.map((m) => (
            <button
              className={m.id === current.id ? "active" : ""}
              key={m.id}
              onClick={() => {
                setMaterialId(m.id);
                setSelectedText("");
              }}
            >
              {m.title.replace("资料分析 · ", "")}
            </button>
          ))}
        </div>
      )}
      <div
        className="material-scroll"
        ref={scroller}
        onScroll={(e) => {
          scrolls.current[current.id] = e.currentTarget.scrollTop;
        }}
        onMouseUp={() => {
          const selection = window.getSelection();
          if (
            selection?.anchorNode &&
            scroller.current?.contains(selection.anchorNode)
          )
            setSelectedText(selection.toString().trim());
        }}
      >
        <h3>{current.title}</h3>
        {textView ? (
          <div
            className="text-block material-text"
            style={{
              fontSize: `calc(${(fontSize * zoom) / 100}px * var(--ui-font-scale))`,
            }}
          >
            {renderedText()}
          </div>
        ) : (
          <div style={{ width: `${zoom}%`, minWidth: "100%" }}>
            <Blocks blocks={current.blocks} fontSize={fontSize} />
          </div>
        )}
        {textView && (
          <p className="ocr-note">
            辅助文字可能有 OCR 误差，数字、公式与图形请以原文为准。
          </p>
        )}
      </div>
      {textView && (
        <div className="annotation-toolbar">
          <Highlighter size={16} />
          <span>
            {selectedText
              ? `已选 ${countWords(selectedText)} 字`
              : "选中材料文字，可添加标注"}
          </span>
          <div className="highlight-colors">
            {["#fff0a6", "#cdebd8", "#d5e5ff"].map((c) => (
              <button
                key={c}
                aria-label={"高亮颜色 " + c}
                style={{ background: c }}
                className={color === c ? "selected" : ""}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <button
            className="text-button"
            disabled={!selectedText || annotations.length >= 200}
            onClick={mark}
          >
            标注
          </button>
          <button
            className="text-button"
            disabled={!marks.length}
            onClick={() =>
              onAnnotation(
                annotations.filter((a) => a.material_id !== current.id),
              )
            }
          >
            清除此材料
          </button>
        </div>
      )}
    </div>
  );
}

export default function Exam({
  identifier,
  notify,
  refresh,
  fontControl,
}: {
  identifier: string;
  notify: Notify;
  refresh: () => void;
  fontControl: ReactNode;
}) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [answers, setAnswers] = useState<Record<string, Response>>({});
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [saveState, setSaveState] = useState("已自动保存");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [fontSize, setFontSize] = useState(18);
  const [split, setSplit] = useState(49);
  const [busy, setBusy] = useState(false);
  const aRef = useRef<Attempt | null>(null);
  const responseRef = useRef<Record<string, Response>>({});
  const pending = useRef<Set<string>>(new Set());
  const saving = useRef<Promise<void> | null>(null);
  const indexRef = useRef(0);
  const lastVisit = useRef(Date.now());
  const clockOffset = useRef(0);
  const expiredChecking = useRef(false);
  const live = useRef(true);
  const splitContainer = useRef<HTMLDivElement>(null);
  const cacheKey = "yuekao-draft-" + identifier;
  const subject = attempt?.snapshot.subjects[attempt.subject_index];
  const question = subject?.questions[index];
  function cache() {
    try {
      const payload = Object.fromEntries(
        [...pending.current].map((id) => [id, responseRef.current[id]]),
      );
      localStorage.setItem(cacheKey, JSON.stringify(payload));
    } catch {
      setSaveState("浏览器备份失败，正在同步服务器");
    }
  }
  function change(id: string, patch: Partial<Response>) {
    const next = {
      ...(responseRef.current[id] || {
        answer: "",
        flagged: false,
        elapsed_ms: 0,
      }),
      ...patch,
    };
    responseRef.current = { ...responseRef.current, [id]: next };
    pending.current.add(id);
    setAnswers(responseRef.current);
    setSaveState("正在保存…");
    cache();
  }
  function accrue() {
    const now = Date.now();
    const a = aRef.current;
    const q = a?.snapshot.subjects[a.subject_index].questions[indexRef.current];
    const delta = Math.min(30000, Math.max(0, now - lastVisit.current));
    lastVisit.current = now;
    if (q && a?.status === "active" && delta > 0) {
      const old = responseRef.current[q.id] || {
        answer: "",
        flagged: false,
        elapsed_ms: 0,
      };
      change(q.id, { elapsed_ms: old.elapsed_ms + delta });
    }
  }
  async function flush() {
    if (saving.current) {
      await saving.current;
      if (pending.current.size) return flush();
      return;
    }
    if (
      !pending.current.size ||
      !aRef.current ||
      aRef.current.status !== "active"
    )
      return;
    const work = async () => {
      const ids = [...pending.current];
      const values = ids.map((id) => ({
        question_id: id,
        ...responseRef.current[id],
      }));
      const frozen = values.map((x) => JSON.stringify(x));
      const a = aRef.current!;
      try {
        const result = await api<{ revision: number }>(
          "/attempts/" + identifier + "/responses",
          {
            method: "PUT",
            body: JSON.stringify({ revision: a.revision, responses: values }),
            keepalive: true,
          },
        );
        aRef.current = { ...aRef.current!, revision: result.revision };
        ids.forEach((id, i) => {
          if (
            JSON.stringify({ question_id: id, ...responseRef.current[id] }) ===
            frozen[i]
          )
            pending.current.delete(id);
        });
        cache();
        if (live.current) {
          setError("");
          setSaveState(pending.current.size ? "正在保存…" : "已自动保存");
        }
      } catch (e) {
        if (live.current) {
          setError((e as Error).message);
          setSaveState("本机待同步");
        }
      }
    };
    saving.current = work();
    try {
      await saving.current;
    } finally {
      saving.current = null;
    }
  }
  function install(a: Attempt, recover = false) {
    aRef.current = a;
    clockOffset.current = a.server_time * 1000 - Date.now();
    setAttempt(a);
    let values = a.responses;
    pending.current.clear();
    if (recover && a.status === "active") {
      try {
        const stored = JSON.parse(
          localStorage.getItem(cacheKey) || "{}",
        ) as Record<string, Response>;
        const valid = new Set(
          a.snapshot.subjects[a.subject_index].questions.map((q) => q.id),
        );
        for (const [id, r] of Object.entries(stored)) {
          if (valid.has(id)) {
            values = { ...values, [id]: r };
            pending.current.add(id);
          }
        }
      } catch {
        /* stale cache is ignored */
      }
    }
    responseRef.current = values;
    setAnswers(values);
    const cursor = localStorage.getItem(cacheKey + "-cursor");
    const position = Math.max(
      0,
      a.snapshot.subjects[a.subject_index].questions.findIndex(
        (q) => q.id === cursor,
      ),
    );
    setIndex(position);
    indexRef.current = position;
    lastVisit.current = Date.now();
    setRemaining(
      a.status === "paused"
        ? a.remaining_seconds
        : Math.max(0, (a.deadline || 0) - a.server_time),
    );
    if (a.status === "submitted") {
      localStorage.removeItem(cacheKey);
      refresh();
      go("/report/" + a.id);
    } else if (pending.current.size) {
      cache();
      void flush();
    }
  }
  useEffect(() => {
    live.current = true;
    api<Attempt>("/attempts/" + identifier)
      .then((a) => {
        if (live.current) install(a, true);
      })
      .catch((e) => setLoadError(e.message));
    return () => {
      live.current = false;
    };
  }, [identifier]);
  useEffect(() => {
    const timer = setTimeout(() => void flush(), 800);
    return () => clearTimeout(timer);
  }, [answers]);
  useEffect(() => {
    const tick = setInterval(() => {
      const a = aRef.current;
      if (!a) return;
      const seconds =
        a.status === "paused"
          ? a.remaining_seconds
          : Math.max(
              0,
              ((a.deadline || 0) * 1000 - Date.now() - clockOffset.current) /
                1000,
            );
      setRemaining(seconds);
      if (a.status === "active" && seconds <= 0 && !expiredChecking.current) {
        expiredChecking.current = true;
        api<Attempt>("/attempts/" + identifier)
          .then((next) => {
            if (live.current) {
              pending.current.clear();
              localStorage.removeItem(cacheKey);
              install(next);
              notify(
                next.status === "submitted"
                  ? "考试时间结束，已自动交卷"
                  : "本科目时间结束，已进入下一科",
              );
            }
          })
          .catch((e) => setError(e.message))
          .finally(() => {
            expiredChecking.current = false;
          });
      }
    }, 1000);
    const save = setInterval(() => {
      if (document.visibilityState === "visible") accrue();
      void flush();
    }, 5000);
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        accrue();
        void flush();
      }
      lastVisit.current = Date.now();
    };
    const unload = () => {
      if (aRef.current?.status === "active") accrue();
      cache();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("beforeunload", unload);
    return () => {
      clearInterval(tick);
      clearInterval(save);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", unload);
    };
  }, [identifier]);
  function move(next: number) {
    const qs =
      aRef.current?.snapshot.subjects[aRef.current.subject_index].questions;
    if (!qs || next < 0 || next >= qs.length) return;
    accrue();
    indexRef.current = next;
    setIndex(next);
    localStorage.setItem(cacheKey + "-cursor", qs[next].id);
    void flush();
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (aRef.current?.status !== "active" || confirm || leaving) return;
      const el = e.target as HTMLElement;
      if (el.closest("input,textarea,select,[contenteditable=true]")) return;
      const q =
        aRef.current.snapshot.subjects[aRef.current.subject_index].questions[
          indexRef.current
        ];
      if (q.kind === "choice" && /^[a-d]$/i.test(e.key)) {
        e.preventDefault();
        change(q.id, { answer: e.key.toUpperCase() });
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        move(indexRef.current + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        move(indexRef.current - 1);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        change(q.id, { flagged: !responseRef.current[q.id]?.flagged });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [confirm, leaving]);
  async function pauseResume() {
    if (!attempt) return;
    setBusy(true);
    try {
      if (attempt.status === "active") {
        accrue();
        await flush();
        if (pending.current.size)
          throw Error("尚有答案未同步，请连接服务后重试");
      }
      const a = await send<Attempt>(
        "/attempts/" +
          identifier +
          (attempt.status === "paused" ? "/resume" : "/pause"),
        {},
      );
      install(a);
      notify(a.status === "paused" ? "练习已暂停，时间已停止" : "已恢复练习");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!attempt || !subject) return;
    setBusy(true);
    try {
      if (attempt.status === "active") {
        accrue();
        await flush();
        if (pending.current.size)
          throw Error("还有答案未同步成功，请重试保存后再交卷");
      }
      const next = await send<Attempt>("/attempts/" + identifier + "/submit", {
        subject_id: subject.id,
      });
      pending.current.clear();
      localStorage.removeItem(cacheKey);
      setConfirm(false);
      install(next);
      if (next.status !== "submitted") notify("本科目已交卷，已进入下一科目");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function leave() {
    setBusy(true);
    try {
      if (attempt?.status === "active") {
        accrue();
        await flush();
        if (pending.current.size)
          throw Error("还有答案未同步，请重试保存。浏览器中已保留备份。");
      }
      refresh();
      go("/history");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  if (loadError)
    return (
      <div className="server-error">
        <h2>考试记录无法读取</h2>
        <p>{loadError}</p>
        <button className="button" onClick={() => go("/history")}>
          返回练习记录
        </button>
      </div>
    );
  if (!attempt || !subject || !question)
    return <Loading label="正在恢复本次考试…" />;
  const response = answers[question.id] || {
    answer: "",
    flagged: false,
    elapsed_ms: 0,
  };
  const answered = subject.questions.filter((q) =>
    answers[q.id]?.answer?.trim(),
  ).length;
  const flagged = subject.questions.filter(
    (q) => answers[q.id]?.flagged,
  ).length;
  const hh = String(Math.floor(remaining / 3600)).padStart(2, "0");
  const mm = String(Math.floor((remaining % 3600) / 60)).padStart(2, "0");
  const ss = String(Math.floor(remaining % 60)).padStart(2, "0");
  const materials =
    subject.kind === "essay"
      ? subject.materials
      : subject.materials.filter((m) => question.material_ids.includes(m.id));
  const sections = Array.from(new Set(subject.questions.map((q) => q.section)));
  const disabled = attempt.status !== "active";
  return (
    <div className="exam-shell">
      <header className="exam-header">
        <button className="exam-brand" onClick={() => setLeaving(true)}>
          <GraduationCap size={28} />
          <span>
            <strong>广东选调生机考</strong>
            <small>{attempt.snapshot.title}</small>
          </span>
        </button>
        <span className="exam-subject">
          {subject.title}
          <span>{attempt.mode === "exam" ? "全真模拟" : "自由练习"}</span>
        </span>
        {fontControl}
        <div className={"exam-timer " + (remaining < 300 ? "urgent" : "")}>
          <Clock size={18} />
          <div>
            <small>剩余时间</small>
            <strong>
              {hh}:{mm}:{ss}
            </strong>
          </div>
        </div>
        {attempt.mode === "practice" && (
          <button className="exam-pause" onClick={pauseResume} disabled={busy}>
            {attempt.status === "paused" ? (
              <Play size={15} />
            ) : (
              <Pause size={15} />
            )}{" "}
            {attempt.status === "paused" ? "继续" : "暂停"}
          </button>
        )}
        <button
          className="exam-submit"
          onClick={() => setConfirm(true)}
          disabled={busy}
        >
          <Send size={15} />
          交卷
        </button>
      </header>
      <div className="exam-body">
        <aside className="answer-card">
          <div className="answer-card-title">
            <strong>答题卡</strong>
            <span>
              {answered}
              <small> / {subject.questions.length}</small>
            </span>
          </div>
          <div className="answer-progress">
            <i
              style={{
                width: `${(answered / subject.questions.length) * 100}%`,
              }}
            />
          </div>
          <div className="answer-card-scroll">
            {sections.map((section, i) => (
              <div className="answer-section" key={section}>
                <h3>
                  {String(i + 1).padStart(2, "0")}
                  <span>{section || "未归属板块"}</span>
                </h3>
                <div className="answer-grid">
                  {subject.questions.map(
                    (q, idx) =>
                      q.section === section && (
                        <button
                          key={q.id}
                          aria-label={`第 ${q.number} 题${answers[q.id]?.answer ? " 已作答" : ""}`}
                          aria-current={idx === index ? "step" : undefined}
                          className={
                            (answers[q.id]?.answer ? "answered" : "") +
                            (idx === index ? " current" : "")
                          }
                          onClick={() => move(idx)}
                        >
                          {q.number}
                          {answers[q.id]?.flagged && (
                            <i className="flag-corner" />
                          )}
                        </button>
                      ),
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="legend">
            <span>
              <i />
              未答
            </span>
            <span>
              <i className="blue" />
              已答
            </span>
            <span>
              <i className="amber" />
              标记
            </span>
          </div>
          <button
            className="text-button exit-exam"
            onClick={() => setLeaving(true)}
          >
            <Home size={14} />
            保存并返回
          </button>
        </aside>
        <div className="exam-main">
          <div className="exam-subbar">
            <span>
              {subject.title}
              <ChevronDown size={13} />
              <b>{question.section}</b>
            </span>
            <div>
              <button
                className="icon-button"
                aria-label="减小字号"
                onClick={() => setFontSize((f) => Math.max(14, f - 1))}
              >
                <Minus size={14} />
              </button>
              <span>题目字号 {fontSize}</span>
              <button
                className="icon-button"
                aria-label="增大字号"
                onClick={() => setFontSize((f) => Math.min(28, f + 1))}
              >
                <Plus size={14} />
              </button>
              <span className={"save-status " + (error ? "save-error" : "")}>
                <ShieldCheck size={13} />
                {saveState}
              </span>
            </div>
          </div>
          {error && (
            <div className="save-error-banner">
              {error}
              <button className="text-button" onClick={() => void flush()}>
                重新保存
              </button>
              <button className="text-button" onClick={() => location.reload()}>
                刷新同步
              </button>
            </div>
          )}
          {attempt.status === "paused" ? (
            <div className="paused-cover">
              <span>
                <Pause size={36} />
              </span>
              <h2>练习已暂停</h2>
              <p>答案已保存，练习计时已暂停。</p>
              <button
                className="button primary"
                disabled={busy}
                onClick={pauseResume}
              >
                <Play size={16} />
                继续练习
              </button>
            </div>
          ) : (
            <div
              className={
                "exam-question-layout " +
                (materials.length ? "has-material" : "")
              }
              ref={splitContainer}
              style={
                materials.length
                  ? { gridTemplateColumns: `${split}% 6px minmax(0,1fr)` }
                  : undefined
              }
            >
              {materials.length > 0 && (
                <>
                  <MaterialReader
                    key={materials.map((m) => m.id).join(",")}
                    materials={materials}
                    preferredId={question.material_ids[0]}
                    annotations={
                      answers[subject.questions[0].id]?.annotations || []
                    }
                    onAnnotation={(annotations) =>
                      change(subject.questions[0].id, { annotations })
                    }
                    fontSize={fontSize}
                  />
                  <div
                    role="separator"
                    aria-label="调整材料和作答区域宽度"
                    aria-orientation="vertical"
                    tabIndex={0}
                    className="split-handle"
                    onKeyDown={(e) => {
                      if (e.key === "ArrowLeft")
                        setSplit((s) => Math.max(28, s - 2));
                      if (e.key === "ArrowRight")
                        setSplit((s) => Math.min(70, s + 2));
                    }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      if (
                        e.currentTarget.hasPointerCapture(e.pointerId) &&
                        splitContainer.current
                      ) {
                        const rect =
                          splitContainer.current.getBoundingClientRect();
                        setSplit(
                          Math.max(
                            28,
                            Math.min(
                              70,
                              ((e.clientX - rect.left) / rect.width) * 100,
                            ),
                          ),
                        );
                      }
                    }}
                    onPointerUp={(e) =>
                      e.currentTarget.releasePointerCapture(e.pointerId)
                    }
                  >
                    <i />
                  </div>
                </>
              )}
              <div className="question-workspace">
                <div className="question-scroll">
                  <div className="question-heading">
                    <span className="question-no">
                      {String(question.number).padStart(2, "0")}
                    </span>
                    <span className="badge neutral">
                      {question.kind === "essay" ? "主观题" : "单项选择题"}
                    </span>
                    {question.kind === "essay" && (
                      <span className="muted">
                        {question.points} 分 · 要求 {question.word_limit} 字
                      </span>
                    )}
                    <button
                      className={
                        "question-flag " + (response.flagged ? "flagged" : "")
                      }
                      onClick={() =>
                        change(question.id, { flagged: !response.flagged })
                      }
                    >
                      <Flag
                        size={16}
                        fill={response.flagged ? "currentColor" : "none"}
                      />
                      {response.flagged ? "已标记" : "标记本题"}
                    </button>
                  </div>
                  <Blocks blocks={question.blocks} fontSize={fontSize} />
                  {question.kind === "choice" ? (
                    <div className="choice-options">
                      {Object.entries(question.options).some(
                        ([, bs]) => bs.length > 0,
                      ) &&
                        Object.entries(question.options).map(
                          ([letter, blocks]) => (
                            <button
                              key={letter}
                              className={
                                response.answer === letter ? "selected" : ""
                              }
                              onClick={() =>
                                change(question.id, { answer: letter })
                              }
                            >
                              <span>{letter}</span>
                              <Blocks blocks={blocks} fontSize={fontSize} />
                            </button>
                          ),
                        )}
                    </div>
                  ) : (
                    <div className="essay-editor">
                      <div>
                        <strong>作答区域</strong>
                        <span>
                          建议 {question.word_limit} 字 · 输入上限{" "}
                          {question.input_limit} 字
                        </span>
                      </div>
                      <textarea
                        aria-label={`第 ${question.number} 题申论答案`}
                        value={response.answer}
                        spellCheck={false}
                        style={{
                          fontSize: `calc(${fontSize}px * var(--ui-font-scale))`,
                          lineHeight: "2",
                        }}
                        placeholder="请在此输入你的答案。切换题目或刷新页面后可恢复。"
                        onChange={(e) => {
                          const value = e.target.value;
                          if (
                            (e.nativeEvent as InputEvent).isComposing ||
                            countWords(value) <= question.input_limit
                          )
                            change(question.id, { answer: value });
                        }}
                        onCompositionEnd={(e) => {
                          const value = e.currentTarget.value;
                          let words = 0;
                          const trimmed = Array.from(value)
                            .filter(
                              (c) =>
                                /\s/.test(c) || ++words <= question.input_limit,
                            )
                            .join("");
                          change(question.id, { answer: trimmed });
                        }}
                      />
                      <div className="essay-word-count">
                        <span>中文输入支持 · 空白不计数，标点计数</span>
                        <strong
                          className={
                            countWords(response.answer) > question.word_limit
                              ? "over-suggested"
                              : ""
                          }
                        >
                          {countWords(response.answer)}
                          <small> / {question.input_limit}</small>
                        </strong>
                      </div>
                      {countWords(response.answer) > question.word_limit && (
                        <p className="word-warning">
                          已超过题目要求的参考字数，请核对原题作答要求。
                        </p>
                      )}
                    </div>
                  )}
                </div>
                {question.kind === "choice" && (
                  <div className="answer-controls">
                    <strong>请选择答案</strong>
                    <div>
                      {["A", "B", "C", "D"].map((letter) => (
                        <button
                          key={letter}
                          aria-label={`选择答案 ${letter}`}
                          aria-pressed={response.answer === letter}
                          className={
                            response.answer === letter ? "selected" : ""
                          }
                          disabled={disabled}
                          onClick={() =>
                            change(question.id, { answer: letter })
                          }
                        >
                          {letter}
                          {response.answer === letter && <Check size={13} />}
                        </button>
                      ))}
                    </div>
                    {response.answer && (
                      <button
                        className="text-button"
                        onClick={() => change(question.id, { answer: "" })}
                      >
                        清除选择
                      </button>
                    )}
                    <span>A–D 快捷作答</span>
                  </div>
                )}
              </div>
            </div>
          )}
          <footer className="exam-footer">
            <span>
              <Save size={14} />
              {error ? "本机保留待同步答案" : "作答已启用自动保存"}
            </span>
            <div>
              <button
                className="button"
                disabled={index === 0 || disabled}
                onClick={() => move(index - 1)}
              >
                <ArrowLeft size={15} />
                上一题
              </button>
              <span>
                {index + 1} / {subject.questions.length}
              </span>
              <button
                className="button primary"
                disabled={disabled}
                onClick={() =>
                  index === subject.questions.length - 1
                    ? setConfirm(true)
                    : move(index + 1)
                }
              >
                {index === subject.questions.length - 1
                  ? "检查并交卷"
                  : "下一题"}
                <ArrowRight size={15} />
              </button>
            </div>
            <span className="shortcut-hint">← → 切题 · M 标记</span>
          </footer>
        </div>
      </div>
      {confirm && (
        <Modal
          title={
            attempt.subject_index < attempt.snapshot.subjects.length - 1
              ? "提交本科目，进入下一科"
              : "准备交卷了吗？"
          }
          onClose={() => !busy && setConfirm(false)}
        >
          <div className="submit-overview">
            <div>
              <strong>{answered}</strong>
              <span>已作答</span>
            </div>
            <div>
              <strong>{subject.questions.length - answered}</strong>
              <span>未作答</span>
            </div>
            <div>
              <strong>{flagged}</strong>
              <span>已标记</span>
            </div>
          </div>
          <Notice tone="warning">
            交卷后本次作答将被锁定。
            {attempt.subject_index < attempt.snapshot.subjects.length - 1
              ? "提交后立即进入下一科目，并开始下一科计时。"
              : "你可以查看报告，也可以重新开启一次练习。"}
          </Notice>
          <div className="modal-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              继续检查
            </button>
            <button className="button primary" disabled={busy} onClick={submit}>
              <Send size={16} />
              {busy ? "正在保存并交卷…" : "确认交卷"}
            </button>
          </div>
        </Modal>
      )}
      {leaving && (
        <Modal
          title="保存当前进度并返回"
          onClose={() => !busy && setLeaving(false)}
        >
          <Notice>
            {attempt.mode === "exam"
              ? "全真模拟离开页面后仍会继续计时，到时自动交卷。你可从练习记录继续作答。"
              : attempt.status === "paused"
                ? "当前练习已暂停，返回后可继续。"
                : "自由练习离开页面后仍在计时。如需休息，请先取消此操作并点击“暂停”。"}
          </Notice>
          <div className="modal-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => setLeaving(false)}
            >
              留在考试
            </button>
            <button className="button primary" disabled={busy} onClick={leave}>
              {busy ? "正在保存…" : "保存并返回"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
