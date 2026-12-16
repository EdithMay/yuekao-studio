// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crop,
  FileText,
  Flag,
  ImagePlus,
  ListTree,
  Plus,
  Save,
  Settings2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  send,
  go,
  id,
  type Paper,
  type Subject,
  type Question,
  type Material,
  type Document,
  type Block,
} from "./api";
import { Empty, Loading, Modal, Notice } from "./components";
import QuestionPreview from "./QuestionPreview";
import SectionManager, { sectionOption } from "./SectionManager";
import { type Notify } from "./Pages";

export default function Editor({
  identifier,
  notify,
  refresh,
}: {
  identifier: string;
  notify: Notify;
  refresh: () => void;
}) {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [document, setDocument] = useState<Document | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [draft, setDraft] = useState<Question | null>(null);
  const [material, setMaterial] = useState<Material | null>(null);
  const [page, setPage] = useState(1);
  const [pdfZoom, setPdfZoom] = useState(100);
  const [cropMode, setCropMode] = useState(false);
  const [selection, setSelection] = useState<number[] | null>(null);
  const [cropTarget, setCropTarget] = useState("stem");
  const [appendCrop, setAppendCrop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [contentMode, setContentMode] = useState("image");
  const [answerModal, setAnswerModal] = useState(false);
  const [answerText, setAnswerText] = useState("");
  const [settings, setSettings] = useState(false);
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState(90);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState(false);
  const [viewMode, setViewMode] = useState<"preview" | "source">("preview");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [sectionManager, setSectionManager] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const pointer = useRef<number[] | null>(null);
  const answerFile = useRef<HTMLInputElement>(null);
  const subject = paper?.subjects.find((s) => s.id === subjectId);
  const sections = subject?.sections || [];
  const selectedSection = sections.find(
    (section) => section.id === draft?.section_id,
  );
  const selectedSource = selectedSection?.source;
  const pageMeta = document?.pages[page - 1];
  function select(q: Question) {
    setDraft(structuredClone(q));
    setMaterial(null);
    setCropTarget("stem");
    setDirty(false);
    setSelection(null);
    setContentMode(q.blocks.some((b) => b.type === "image") ? "image" : "text");
    if (q.blocks.find((b) => b.page)?.page)
      setPage(q.blocks.find((b) => b.page)!.page!);
  }
  async function load() {
    const p = await api<Paper>("/papers/" + identifier);
    setPaper(p);
    setTitle(p.title);
    const s = p.subjects[0];
    setSubjectId(s.id);
    setMinutes(s.duration_seconds / 60);
    if (s.questions.length) select(s.questions[0]);
    if (p.document_id)
      setDocument(await api<Document>("/documents/" + p.document_id));
  }
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [identifier]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function edit(patch: Partial<Question>) {
    if (draft) {
      setDraft({ ...draft, ...patch });
      setDirty(true);
    }
  }
  function editMaterial(patch: Partial<Material>) {
    if (material) {
      setMaterial({ ...material, ...patch });
      setDirty(true);
    }
  }
  async function save(reviewed = false): Promise<boolean> {
    if (!paper || !subject) return false;
    setBusy(true);
    try {
      if (material) {
        const value = {
          ...material,
          blocks:
            contentMode === "text"
              ? [{ type: "text" as const, text: material.text }]
              : material.blocks,
        };
        const saved = await send<Material>(
          `/papers/${paper.id}/subjects/${subject.id}/materials/${value.id}`,
          value,
          "PUT",
        );
        setPaper({
          ...paper,
          status: "draft",
          subjects: paper.subjects.map((s) =>
            s.id === subject.id
              ? {
                  ...s,
                  materials: [
                    ...s.materials.filter((m) => m.id !== saved.id),
                    saved,
                  ],
                }
              : s,
          ),
        });
        setMaterial(saved);
      } else if (draft) {
        const value = {
          ...draft,
          reviewed: reviewed || draft.reviewed,
          blocks:
            contentMode === "text"
              ? [{ type: "text" as const, text: draft.stem }]
              : draft.blocks,
        };
        const saved = await send<Question>(
          `/papers/${paper.id}/subjects/${subject.id}/questions/${value.id}`,
          value,
          "PUT",
        );
        setPaper({
          ...paper,
          status: "draft",
          subjects: paper.subjects.map((s) =>
            s.id === subject.id
              ? {
                  ...s,
                  questions: [
                    ...s.questions.filter((q) => q.id !== saved.id),
                    saved,
                  ].sort((a, b) => a.number - b.number),
                }
              : s,
          ),
        });
        setDraft(saved);
      }
      setDirty(false);
      notify(reviewed ? "已保存并标记为已校对" : "已保存修改");
      refresh();
      return true;
    } catch (e) {
      notify((e as Error).message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function choose(q: Question) {
    if (dirty && !(await save())) return;
    select(q);
  }
  async function changeSubject(s: Subject) {
    if (dirty && !(await save())) return;
    setSubjectId(s.id);
    setMinutes(s.duration_seconds / 60);
    setMaterial(null);
    setDraft(null);
    if (s.questions.length) select(s.questions[0]);
  }
  async function saveNext() {
    const at = subject?.questions.findIndex((q) => q.id === draft?.id) ?? -1;
    if (await save(true)) {
      const next = subject?.questions[at + 1];
      if (next) select(next);
    }
  }
  async function addQuestion() {
    if (!subject) return;
    if (dirty && !(await save())) return;
    const q: Question = {
      id: id(),
      number: Math.max(0, ...subject.questions.map((q) => q.number)) + 1,
      section: "",
      section_id: null,
      kind: subject.kind === "essay" ? "essay" : "choice",
      blocks: [],
      stem: "",
      options: subject.kind === "essay" ? {} : { A: [], B: [], C: [], D: [] },
      answer: null,
      explanation: "",
      points: subject.kind === "essay" ? 20 : 1,
      reviewed: false,
      material_ids: [],
      word_limit: subject.kind === "essay" ? 200 : 0,
      input_limit: subject.kind === "essay" ? 210 : 0,
    };
    select(q);
    setDirty(true);
    setCropMode(true);
    setViewMode("source");
    setAppendCrop(false);
  }
  async function addMaterial() {
    if (dirty && !(await save())) return;
    setMaterial({
      id: id("material"),
      title: `公共材料 ${subject?.materials.length ? subject.materials.length + 1 : 1}`,
      blocks: [],
      text: "",
    });
    setDraft(null);
    setCropTarget("material");
    setContentMode("image");
    setCropMode(true);
    setViewMode("source");
    setDirty(true);
    setSelection(null);
  }
  function point(e: PointerEvent) {
    const rect = canvas.current!.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    ];
  }
  function down(e: PointerEvent) {
    if (!cropMode) return;
    const p = point(e);
    pointer.current = p;
    setSelection([...p, ...p]);
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!pointer.current) return;
    const end = point(e),
      start = pointer.current;
    setSelection([
      Math.min(start[0], end[0]),
      Math.min(start[1], end[1]),
      Math.max(start[0], end[0]),
      Math.max(start[1], end[1]),
    ]);
  }
  async function cut() {
    if (!selection || !document || !pageMeta) return;
    setBusy(true);
    try {
      const bbox = [
        selection[0] * pageMeta.width,
        selection[1] * pageMeta.height,
        selection[2] * pageMeta.width,
        selection[3] * pageMeta.height,
      ];
      const block = await send<Block>("/documents/" + document.id + "/crop", {
        page,
        bbox,
      });
      if (material) {
        editMaterial({
          blocks: [...(appendCrop ? material.blocks : []), block],
        });
      } else if (draft) {
        if (cropTarget === "stem") {
          edit({ blocks: [...(appendCrop ? draft.blocks : []), block] });
          setContentMode("image");
        } else if ("ABCD".includes(cropTarget)) {
          edit({
            options: {
              ...draft.options,
              [cropTarget]: [
                ...(appendCrop ? draft.options[cropTarget] : []),
                block,
              ],
            },
          });
        }
      }
      setSelection(null);
      notify("已从原始 PDF 生成高清裁剪，请保存题目");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (!paper) return;
    if (dirty && !(await save())) return;
    setBusy(true);
    try {
      const result = await send<{ warnings: string[] }>(
        "/papers/" + paper.id + "/publish",
        {},
      );
      setPaper((p) => (p ? { ...p, status: "published" } : p));
      notify(
        result.warnings.length
          ? `试卷已发布；仍有 ${result.warnings.length} 项校对或答案提醒，可继续完善`
          : "试卷已发布，可以开始练习",
      );
      refresh();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function importText() {
    if (!paper || !subject) return;
    const entries = [
      ...answerText.matchAll(/(\d{1,3})\s*[.．、:：\s]\s*([ABCD])/gi),
    ];
    if (!entries.length)
      return notify("请输入形如 1.C 2.A 3.D 的答案", "error");
    if (new Set(entries.map((m) => m[1])).size !== entries.length)
      return notify("有重复题号，请检查后再导入", "error");
    setBusy(true);
    try {
      const result = await send<{ matched: number }>(
        `/papers/${paper.id}/answers`,
        {
          subject_id: subject.id,
          answers: Object.fromEntries(
            entries.map((m) => [m[1], m[2].toUpperCase()]),
          ),
        },
      );
      notify(`已匹配 ${result.matched} 道答案`);
      setAnswerModal(false);
      await load();
      refresh();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function importPdf(file: File | undefined) {
    if (!file || !paper || !subject) return;
    if (dirty && !(await save())) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("subject_id", subject.id);
      const r = await api<{ matched: number }>(
        `/papers/${paper.id}/answer-pdf`,
        { method: "POST", body },
      );
      notify(`已从 PDF 匹配 ${r.matched} 道参考答案及原文解析`);
      await load();
      refresh();
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
      if (answerFile.current) answerFile.current.value = "";
    }
  }
  async function saveSettings() {
    if (!paper || !subject) return;
    setBusy(true);
    try {
      await send(
        "/papers/" + paper.id,
        { title, year: paper.year, region: paper.region },
        "PATCH",
      );
      await send(
        `/papers/${paper.id}/subjects/${subject.id}`,
        { title: subject.title, duration_seconds: minutes * 60 },
        "PATCH",
      );
      setSettings(false);
      await load();
      refresh();
      notify("试卷配置已保存，请重新发布");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function deleteQ() {
    if (!paper || !subject || !draft) return;
    setBusy(true);
    try {
      await api(
        `/papers/${paper.id}/subjects/${subject.id}/questions/${draft.id}`,
        { method: "DELETE" },
      );
      setDeleteConfirm(false);
      await load();
      refresh();
      notify("题目已从当前试卷移除，历史快照保留");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  function applySections(updated: Paper) {
    setPaper(updated);
    const questions = updated.subjects.find(
      (s) => s.id === subjectId,
    )?.questions;
    setDraft((current) => {
      const saved = questions?.find((q) => q.id === current?.id);
      return current && saved
        ? { ...current, section_id: saved.section_id, section: saved.section }
        : current;
    });
    refresh();
  }
  if (error) return <Empty title="试卷读取失败" description={error} />;
  if (!paper || !subject) return <Loading />;
  const qs = subject.questions.filter(
    (q) =>
      filter === "all" ||
      (filter === "unreviewed" && !q.reviewed) ||
      (filter === "missing" && q.kind === "choice" && !q.answer),
  );
  const blocks = material?.blocks || draft?.blocks || [];
  return (
    <>
      <div className="editor-heading">
        <div>
          <button
            className="back-link"
            onClick={async () => {
              if (!dirty || (await save())) go("/library");
            }}
          >
            <ArrowLeft size={14} />
            试卷库
          </button>
          <h1>解析与校对工作台</h1>
          <p>{paper.title}</p>
        </div>
        <div className="editor-heading-actions">
          <button className="button primary" onClick={() => setPreview(true)}>
            <FileText size={17} />
            机考展示预览
          </button>
          <button className="button" onClick={() => setSettings(true)}>
            <Settings2 size={15} />
            试卷设置
          </button>
          <button
            className="button"
            onClick={() => answerFile.current?.click()}
            disabled={busy}
          >
            <Upload size={15} />
            导入答案 PDF
          </button>
          <input
            type="file"
            accept=".pdf"
            hidden
            ref={answerFile}
            onChange={(e) => void importPdf(e.target.files?.[0])}
          />
          <button className="button primary" onClick={publish} disabled={busy}>
            <CheckCircle2 size={16} />
            {paper.status === "published" ? "更新发布" : "发布试卷"}
          </button>
        </div>
      </div>
      <div className="editor-statusbar">
        <div className="tabs compact">
          {paper.subjects.map((s) => (
            <button
              key={s.id}
              className={subjectId === s.id ? "active" : ""}
              onClick={() => void changeSubject(s)}
            >
              {s.kind === "essay" ? "申论" : "行测"}
              <span>{s.questions.length}</span>
            </button>
          ))}
        </div>
        <span>
          <Check size={14} />
          {subject.questions.filter((q) => q.reviewed).length} /{" "}
          {subject.questions.length} 道已校对
        </span>
        <span>
          <Flag size={14} />
          {
            subject.questions.filter((q) => q.kind === "choice" && !q.answer)
              .length
          }{" "}
          道待补答案
        </span>
        <button className="text-button" onClick={() => setAnswerModal(true)}>
          批量录入答案
          <ChevronRight size={14} />
        </button>
        <button
          className="button small"
          disabled={busy}
          onClick={async () => {
            if (!dirty || (await save())) setSectionManager(true);
          }}
        >
          <ListTree size={16} />
          板块管理
        </button>
      </div>
      <div className="editor-layout">
        <aside className="editor-nav">
          <select
            aria-label="筛选校对状态"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">全部题目</option>
            <option value="unreviewed">尚未校对</option>
            <option value="missing">缺少答案</option>
          </select>
          <div className="editor-nav-list">
            {qs.map((q) => (
              <button
                className={draft?.id === q.id ? "selected" : ""}
                key={q.id}
                onClick={() => void choose(q)}
              >
                <span>{String(q.number).padStart(2, "0")}</span>
                <div>
                  <strong>第 {q.number} 题</strong>
                  <small>{q.section || "未归属板块"}</small>
                </div>
                {q.reviewed ? (
                  <CheckCircle2 size={14} className="success-text" />
                ) : (
                  <i />
                )}
              </button>
            ))}
          </div>
          <div className="editor-material-list">
            <h4>
              公共材料 <span>{subject.materials.length}</span>
            </h4>
            {subject.materials.map((m) => (
              <button
                className={m.id === material?.id ? "selected" : ""}
                key={m.id}
                onClick={async () => {
                  if (dirty && !(await save())) return;
                  setMaterial(structuredClone(m));
                  setDraft(null);
                  setCropTarget("material");
                  setContentMode(
                    m.blocks.some((b) => b.type === "image") ? "image" : "text",
                  );
                  setDirty(false);
                  if (m.blocks[0]?.page) setPage(m.blocks[0].page);
                }}
              >
                <FileText size={13} />
                {m.title}
              </button>
            ))}
          </div>
          <div className="editor-nav-actions">
            <button className="button" onClick={addQuestion}>
              <Plus size={14} />
              新增题目
            </button>
            <button className="button" onClick={addMaterial}>
              <Plus size={14} />
              新增材料
            </button>
          </div>
        </aside>
        <section className="pdf-panel">
          <div
            className="editor-view-tabs"
            role="group"
            aria-label="校对展示区域"
          >
            <button
              className={viewMode === "preview" ? "active" : ""}
              aria-pressed={viewMode === "preview"}
              onClick={() => setViewMode("preview")}
            >
              机考预览
            </button>
            <button
              className={viewMode === "source" ? "active" : ""}
              aria-pressed={viewMode === "source"}
              onClick={() => setViewMode("source")}
            >
              原始 PDF 与裁剪
            </button>
            {viewMode === "preview" && (
              <button
                className="preview-expand"
                onClick={() => setPreview(true)}
              >
                放大预览
              </button>
            )}
          </div>
          {viewMode === "preview" ? (
            <div className="live-preview-host">
              <QuestionPreview
                key={draft?.id || material?.id}
                question={draft}
                material={material}
                materials={subject.materials}
                contentMode={contentMode}
              />
            </div>
          ) : (
            <>
              <div className="pdf-toolbar">
                <strong>
                  <FileText size={16} />
                  原始 PDF
                </strong>
                {document && (
                  <div className="pdf-page-controls">
                    <button
                      aria-label="上一页 PDF"
                      disabled={page === 1}
                      onClick={() => {
                        setPage((p) => p - 1);
                        setSelection(null);
                      }}
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <input
                      aria-label="PDF 页码"
                      type="number"
                      min={1}
                      max={document.page_count}
                      value={page}
                      onChange={(e) => {
                        setPage(
                          Math.max(
                            1,
                            Math.min(
                              document.page_count,
                              Number(e.target.value),
                            ),
                          ),
                        );
                        setSelection(null);
                      }}
                    />
                    <span>/ {document.page_count}</span>
                    <button
                      aria-label="下一页 PDF"
                      disabled={page === document.page_count}
                      onClick={() => {
                        setPage((p) => p + 1);
                        setSelection(null);
                      }}
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>
                )}
                <button
                  className={"button small " + (cropMode ? "primary" : "")}
                  onClick={() => setCropMode(!cropMode)}
                >
                  <Crop size={14} />
                  {cropMode ? "框选中" : "框选原文"}
                </button>
              </div>
              <div className="pdf-scroll">
                {document ? (
                  <div
                    ref={canvas}
                    style={{ width: `${pdfZoom}%`, minWidth: "100%" }}
                    className={"pdf-canvas " + (cropMode ? "cropping" : "")}
                    onPointerDown={down}
                    onPointerMove={move}
                    onPointerUp={(e) => {
                      pointer.current = null;
                      if (e.currentTarget.hasPointerCapture(e.pointerId))
                        e.currentTarget.releasePointerCapture(e.pointerId);
                    }}
                  >
                    <img
                      src={`/api/documents/${document.id}/pages/${page}/image`}
                      alt={`原始试卷第 ${page} 页`}
                      draggable={false}
                    />
                    {selection && (
                      <div
                        className="crop-rectangle"
                        style={{
                          left: `${selection[0] * 100}%`,
                          top: `${selection[1] * 100}%`,
                          width: `${(selection[2] - selection[0]) * 100}%`,
                          height: `${(selection[3] - selection[1]) * 100}%`,
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <Empty
                    title="此试卷无关联 PDF"
                    description="可在右侧录入文本题目和材料。"
                  />
                )}
              </div>
              <div className="crop-actions">
                <div className="pdf-zoom-actions">
                  <button
                    className="text-button"
                    onClick={() => setPdfZoom((z) => Math.max(100, z - 25))}
                  >
                    − 缩小
                  </button>
                  <span>{pdfZoom}%</span>
                  <button
                    className="text-button"
                    onClick={() => setPdfZoom((z) => Math.min(250, z + 25))}
                  >
                    ＋ 放大
                  </button>
                </div>
                <span>
                  {selection
                    ? "已框选区域，选择用途后生成裁剪"
                    : "在原文中拖动框选，自动转换为 PDF 原始坐标"}
                </span>
                <div>
                  <select
                    aria-label="裁剪用途"
                    value={cropTarget}
                    onChange={(e) => setCropTarget(e.target.value)}
                  >
                    {material ? (
                      <option value="material">当前公共材料</option>
                    ) : (
                      <>
                        <option value="stem">当前题干 / 整题截图</option>
                        {["A", "B", "C", "D"].map((k) => (
                          <option value={k} key={k}>
                            选项 {k} 图片
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                  <label>
                    <input
                      type="checkbox"
                      checked={appendCrop}
                      onChange={(e) => setAppendCrop(e.target.checked)}
                    />
                    追加内容块
                  </label>
                  <button
                    className="button primary small"
                    disabled={!selection || busy || (!draft && !material)}
                    onClick={cut}
                  >
                    <ImagePlus size={14} />
                    生成裁剪
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
        <section className="question-editor">
          <div className="question-editor-title">
            <strong>
              {material
                ? "编辑公共材料"
                : draft
                  ? `第 ${draft.number} 题 · 编辑`
                  : "题目编辑"}
            </strong>
            <span className={dirty ? "unsaved-tag" : "saved-tag"}>
              {dirty ? "未保存" : "已保存"}
            </span>
          </div>
          <div className="editor-fields">
            {material ? (
              <>
                <label className="field-label">材料名称</label>
                <input
                  value={material.title}
                  onChange={(e) => editMaterial({ title: e.target.value })}
                />
                <label className="field-label">
                  材料文字（辅助检索 / 文本模式）
                </label>
                <textarea
                  rows={10}
                  value={material.text}
                  onChange={(e) => editMaterial({ text: e.target.value })}
                />
              </>
            ) : draft ? (
              <>
                <div className="field-grid">
                  <label>
                    题号
                    <input
                      type="number"
                      min={1}
                      value={draft.number}
                      onChange={(e) => edit({ number: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    所属板块
                    <select
                      aria-label="所属板块"
                      value={draft.section_id || ""}
                      disabled={!sections.length}
                      onChange={(e) => {
                        const section = sections.find(
                          (section) => section.id === e.target.value,
                        );
                        edit({
                          section_id: section?.id || null,
                          section: section?.name || "",
                        });
                      }}
                    >
                      <option value="">
                        {sections.length ? "暂不归类" : "暂无板块，可手动新增"}
                      </option>
                      {sections.map((section) => (
                        <option key={section.id} value={section.id}>
                          {sectionOption(section)}
                        </option>
                      ))}
                    </select>
                    {selectedSource && document && (
                      <button
                        type="button"
                        className="text-button section-source-link"
                        onClick={() => {
                          setPage(selectedSource.page);
                          setViewMode("source");
                        }}
                      >
                        查看板块原文 · 第 {selectedSource.page} 页
                      </button>
                    )}
                  </label>
                </div>
                <label className="field-label">
                  题干文字（辅助检索 / 文本模式）
                </label>
                <textarea
                  rows={5}
                  value={draft.stem}
                  onChange={(e) => edit({ stem: e.target.value })}
                />
              </>
            ) : (
              <Empty title="选择题目或新增题目" />
            )}
            <label className="field-label">展示方式</label>
            <div className="segmented">
              <button
                className={contentMode === "image" ? "active" : ""}
                onClick={() => {
                  setContentMode("image");
                  setDirty(true);
                }}
              >
                原文截图
              </button>
              <button
                className={contentMode === "text" ? "active" : ""}
                onClick={() => {
                  setContentMode("text");
                  setDirty(true);
                }}
              >
                结构化文本
              </button>
            </div>
            {contentMode === "image" && (
              <div className="block-list">
                {blocks.map((b, i) => (
                  <div key={i}>
                    <img
                      src={b.asset ? "/api/assets/" + b.asset : ""}
                      alt={`内容块 ${i + 1}`}
                    />
                    <span>
                      块 {i + 1} · 第 {b.page || "—"} 页
                    </span>
                    <button
                      className="icon-button"
                      aria-label={`移除内容块 ${i + 1}`}
                      onClick={() =>
                        material
                          ? editMaterial({
                              blocks: blocks.filter((_, j) => j !== i),
                            })
                          : edit({ blocks: blocks.filter((_, j) => j !== i) })
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
                {!blocks.length && (
                  <p>请在原文中框选题目或材料，点击“生成裁剪”。</p>
                )}
              </div>
            )}
            {draft && (
              <>
                {draft.kind === "choice" ? (
                  <>
                    <label className="field-label">参考答案</label>
                    <div className="answer-editor-options">
                      {["A", "B", "C", "D"].map((k) => (
                        <button
                          className={draft.answer === k ? "selected" : ""}
                          key={k}
                          onClick={() =>
                            edit({ answer: draft.answer === k ? null : k })
                          }
                        >
                          {k}
                        </button>
                      ))}
                      <span>
                        {draft.answer ? "再次点击可清空" : "未确认时可留空"}
                      </span>
                    </div>
                    {contentMode === "text" &&
                      Object.keys(draft.options).map((k) => (
                        <label className="option-edit" key={k}>
                          <span>{k}</span>
                          <input
                            placeholder={"选项 " + k + " 内容"}
                            value={draft.options[k]
                              .filter((b) => b.type === "text")
                              .map((b) => b.text)
                              .join("\n")}
                            onChange={(e) =>
                              edit({
                                options: {
                                  ...draft.options,
                                  [k]: [{ type: "text", text: e.target.value }],
                                },
                              })
                            }
                          />
                        </label>
                      ))}
                  </>
                ) : (
                  <div className="field-grid">
                    <label>
                      题目要求字数
                      <input
                        type="number"
                        min={1}
                        max={20000}
                        value={draft.word_limit}
                        onChange={(e) =>
                          edit({ word_limit: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      输入字数上限
                      <input
                        type="number"
                        min={1}
                        max={20000}
                        value={draft.input_limit}
                        onChange={(e) =>
                          edit({ input_limit: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>
                )}
                <label className="field-label">关联公共材料</label>
                <div className="material-associations">
                  {subject.materials.map((m) => (
                    <label key={m.id}>
                      <input
                        type="checkbox"
                        checked={draft.material_ids.includes(m.id)}
                        onChange={(e) =>
                          edit({
                            material_ids: e.target.checked
                              ? [...draft.material_ids, m.id]
                              : draft.material_ids.filter(
                                  (mid) => mid !== m.id,
                                ),
                          })
                        }
                      />
                      {m.title}
                    </label>
                  ))}
                  {!subject.materials.length && (
                    <p className="muted small">暂无材料，可在左下角新增。</p>
                  )}
                </div>
                <label className="field-label">参考解析 / 参考作答</label>
                <textarea
                  rows={4}
                  value={draft.explanation || ""}
                  onChange={(e) =>
                    edit({
                      explanation: e.target.value,
                      explanation_blocks: [],
                    })
                  }
                />
                {!!draft.explanation_blocks?.length && (
                  <p className="small muted">
                    附有 {draft.explanation_blocks.length}{" "}
                    块答案原文截图；编辑文本解析会改用文本显示。
                  </p>
                )}
                <label className="inline-field">
                  自定义练习分
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step={0.5}
                    value={draft.points}
                    onChange={(e) => edit({ points: Number(e.target.value) })}
                  />
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={draft.reviewed}
                    onChange={(e) => edit({ reviewed: e.target.checked })}
                  />
                  已核对题干、选项与材料
                </label>
                <button
                  className="text-button danger"
                  onClick={() => setDeleteConfirm(true)}
                >
                  <Trash2 size={14} />
                  移除此题
                </button>
              </>
            )}
          </div>
          <div className="editor-save">
            <button
              className="button"
              disabled={busy || (!draft && !material)}
              onClick={() => void save()}
            >
              <Save size={15} />
              保存
            </button>
            {draft && (
              <button
                className="button primary"
                disabled={busy}
                onClick={saveNext}
              >
                <Check size={15} />
                校对并下一题
              </button>
            )}
          </div>
        </section>
      </div>
      <details className="import-diagnostics">
        <summary>导入诊断与来源信息</summary>
        {paper.diagnostics.map((d, i) => (
          <p key={i}>{d}</p>
        ))}
      </details>
      {sectionManager && (
        <SectionManager
          paperId={paper.id}
          subject={subject}
          onUpdate={applySections}
          onClose={() => setSectionManager(false)}
          notify={notify}
        />
      )}
      {answerModal && (
        <Modal title="批量录入参考答案" onClose={() => setAnswerModal(false)}>
          <p className="muted">
            当前科目：{subject.title}。按题号粘贴答案，如 1.C 2.A
            3.D。已有答案将按题号更新。
          </p>
          <textarea
            aria-label="批量答案内容"
            rows={8}
            placeholder={"1.C 2.A 3.D\n4.B 5.C 6.A"}
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
          />
          <div className="modal-actions">
            <button className="button" onClick={() => setAnswerModal(false)}>
              取消
            </button>
            <button
              className="button primary"
              disabled={busy}
              onClick={importText}
            >
              匹配并保存
            </button>
          </div>
        </Modal>
      )}
      {settings && (
        <Modal title="试卷与科目设置" onClose={() => setSettings(false)}>
          <label className="field-label">试卷名称</label>
          <input
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label className="field-label">
            {subject.title} · 默认时长（分钟）
          </label>
          <input
            type="number"
            min={1}
            max={1440}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
          <Notice>
            只影响之后新建的考试。已开始与已交卷记录保持原有快照。
          </Notice>
          <div className="modal-actions">
            <button
              className="button primary"
              disabled={busy || !title || minutes < 1 || minutes > 1440}
              onClick={saveSettings}
            >
              保存配置
            </button>
          </div>
        </Modal>
      )}
      {preview && (
        <Modal title="机考展示预览" onClose={() => setPreview(false)} wide>
          <QuestionPreview
            key={draft?.id || material?.id}
            question={draft}
            material={material}
            materials={subject.materials}
            contentMode={contentMode}
          />
        </Modal>
      )}
      {deleteConfirm && (
        <Modal title="将此题移出试卷？" onClose={() => setDeleteConfirm(false)}>
          <Notice tone="warning">
            这会修改当前题库，请确认是误识别或不再需要的题目。已开始和已交卷考试的原题快照会保留。
          </Notice>
          <div className="modal-actions">
            <button className="button" onClick={() => setDeleteConfirm(false)}>
              保留
            </button>
            <button
              className="button danger-button"
              disabled={busy}
              onClick={deleteQ}
            >
              确认移除
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
