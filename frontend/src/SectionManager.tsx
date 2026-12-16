// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { send, type Paper, type PaperSection, type Subject } from "./api";
import { Modal, Notice } from "./components";
import { type Notify } from "./Pages";

type View =
  | { mode: "list" }
  | { mode: "add" }
  | { mode: "edit"; id: string }
  | { mode: "delete"; id: string };

export function sectionOption(section: PaperSection) {
  const indent = "　".repeat(Math.max(0, section.level - 1));
  const origin = section.source ? `第 ${section.source.page} 页` : "手动新增";
  return `${indent}${section.label} · ${origin}`;
}

export default function SectionManager({
  paperId,
  subject,
  onUpdate,
  onClose,
  notify,
}: {
  paperId: string;
  subject: Subject;
  onUpdate: (paper: Paper) => void;
  onClose: () => void;
  notify: Notify;
}) {
  const [view, setView] = useState<View>({ mode: "list" });
  const [name, setName] = useState("");
  const [destination, setDestination] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sections = subject.sections || [];
  const section =
    "id" in view ? sections.find((item) => item.id === view.id) : undefined;
  const counts = new Map<string, number>();
  for (const question of subject.questions) {
    if (question.section_id)
      counts.set(
        question.section_id,
        (counts.get(question.section_id) || 0) + 1,
      );
  }
  const related = section ? counts.get(section.id) || 0 : 0;

  function open(next: View) {
    setName(
      "id" in next
        ? sections.find((item) => item.id === next.id)?.name || ""
        : "",
    );
    setDestination(null);
    setError("");
    setView(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || view.mode === "list") return;
    if (
      view.mode === "delete"
        ? !section || (related > 0 && destination === null)
        : !name.trim()
    )
      return;
    const endpoint = `/papers/${paperId}/subjects/${subject.id}/sections`;
    setBusy(true);
    setError("");
    try {
      if (view.mode === "delete" && section) {
        const result = await send<{ paper: Paper; affected: number }>(
          `${endpoint}/${section.id}`,
          { target_section_id: destination || null },
          "DELETE",
        );
        onUpdate(result.paper);
        const target = sections.find((item) => item.id === destination);
        notify(
          result.affected
            ? target
              ? `已删除板块，${result.affected} 道题已转入「${target.name}」`
              : `已删除板块，${result.affected} 道题暂未归类`
            : "已删除板块",
        );
      } else if (view.mode === "add" || (view.mode === "edit" && section)) {
        const result = await send<Paper>(
          view.mode === "add" ? endpoint : `${endpoint}/${view.id}`,
          { name: name.trim() },
          view.mode === "add" ? "POST" : "PATCH",
        );
        onUpdate(result);
        notify(view.mode === "add" ? "已新增板块" : "已修改板块名称");
      }
      open({ mode: "list" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (view.mode === "list" || ("id" in view && !section)) {
    return (
      <Modal title="板块管理" onClose={onClose} wide>
        <div className="section-manager-header">
          <span className="muted">
            {subject.title} · {sections.length} 个板块
          </span>
          <button
            className="button primary"
            onClick={() => open({ mode: "add" })}
          >
            <Plus size={16} /> 新增板块
          </button>
        </div>
        {sections.length ? (
          <ul className="section-manager-list">
            {sections.map((item) => (
              <li key={item.id}>
                <div
                  className="section-manager-name"
                  style={{
                    paddingInlineStart: `${Math.max(0, item.level - 1)}em`,
                  }}
                >
                  <strong>{item.label}</strong>
                  <small>
                    {item.source ? `PDF 第 ${item.source.page} 页` : "手动新增"}{" "}
                    · {counts.get(item.id) || 0} 道题
                  </small>
                </div>
                <button
                  className="button small"
                  aria-label={`修改板块 ${item.label}`}
                  onClick={() => open({ mode: "edit", id: item.id })}
                >
                  修改
                </button>
                <button
                  className="button small"
                  aria-label={`删除板块 ${item.label}`}
                  onClick={() => open({ mode: "delete", id: item.id })}
                >
                  删除
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">当前科目没有板块。可按 PDF 原文补录。</p>
        )}
      </Modal>
    );
  }

  const removing = view.mode === "delete";
  const otherSections = sections.filter((item) => item.id !== section?.id);
  const back = () => {
    if (!busy) open({ mode: "list" });
  };
  return (
    <Modal
      title={
        removing ? "删除板块" : view.mode === "add" ? "新增板块" : "修改板块"
      }
      onClose={back}
    >
      <form onSubmit={submit}>
        {removing ? (
          <>
            <p>
              将删除「{section?.label}」，当前关联 {related} 道题。
            </p>
            {related > 0 && (
              <label className="section-manager-field">
                关联题目转入
                <select
                  value={destination ?? "choose"}
                  disabled={busy}
                  onChange={(e) =>
                    setDestination(
                      e.target.value === "choose" ? null : e.target.value,
                    )
                  }
                >
                  <option value="choose" disabled>
                    请选择目标板块
                  </option>
                  {otherSections.map((item) => (
                    <option key={item.id} value={item.id}>
                      {sectionOption(item)}
                    </option>
                  ))}
                  <option value="">暂不归类</option>
                </select>
              </label>
            )}
            {related > 0 && !otherSections.length && (
              <p className="muted">
                当前没有其他板块。可以先新增一个板块，再回来转移题目。
              </p>
            )}
            {sections.some((item) => item.parent_id === section?.id) && (
              <p className="muted">
                下级板块会保留并上移，原来归属这些下级板块的题目不需要重新归类。
              </p>
            )}
          </>
        ) : (
          <label className="section-manager-field">
            板块名称
            <input
              autoFocus
              value={name}
              maxLength={100}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {error && (
          <div role="alert">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={back}
          >
            取消
          </button>
          <button
            type="submit"
            className={`button ${removing ? "danger-button" : "primary"}`}
            disabled={
              busy ||
              (removing ? related > 0 && destination === null : !name.trim())
            }
          >
            {removing ? "确认删除" : "保存板块"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
