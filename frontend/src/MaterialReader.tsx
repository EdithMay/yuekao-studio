// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Highlighter, Minus, Plus } from "lucide-react";
import {
  assetUrl,
  type Annotation,
  type Block,
  type ImageAnnotation,
  type Material,
} from "./api";
import { Blocks } from "./components";

const COLORS = [
  { value: "#fff0a6", label: "黄色" },
  { value: "#cdebd8", label: "绿色" },
  { value: "#d5e5ff", label: "蓝色" },
];
const MARK_LIMIT = 200;
const IMAGE_UNITS = 10000;
type ImageRect = ImageAnnotation["rect"];
type Point = { x: number; y: number };

function highlightText(text: string, marks: Annotation[]) {
  if (!marks.length) return text;
  const colors = new Uint16Array(text.length);
  marks.forEach((mark, index) => {
    if (mark.type === "text") {
      if (mark.start >= 0 && mark.end <= text.length && mark.start < mark.end)
        colors.fill(index + 1, mark.start, mark.end);
    } else if (mark.type === undefined && mark.text) {
      // Earlier attempts stored selected strings without their position.
      let start = text.indexOf(mark.text);
      while (start !== -1) {
        const end = start + mark.text.length;
        colors.fill(index + 1, start, end);
        start = text.indexOf(mark.text, end);
      }
    }
  });
  const pieces = [];
  let start = 0;
  for (let end = 1; end <= text.length; end++) {
    if (colors[end] === colors[start]) continue;
    const color = marks[colors[start] - 1]?.color;
    const content = text.slice(start, end);
    pieces.push(
      color ? (
        <mark key={start} style={{ background: color }}>
          {content}
        </mark>
      ) : (
        <span key={start}>{content}</span>
      ),
    );
    start = end;
  }
  return pieces;
}

function imagePoint(event: PointerEvent<HTMLDivElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  const unit = (ratio: number) =>
    Math.round(Math.min(1, Math.max(0, ratio)) * IMAGE_UNITS);
  return {
    point: {
      x: unit((event.clientX - bounds.left) / bounds.width),
      y: unit((event.clientY - bounds.top) / bounds.height),
    },
    bounds,
  };
}

function dragRect(
  start: Point,
  event: PointerEvent<HTMLDivElement>,
): ImageRect | null {
  const { point: end, bounds } = imagePoint(event);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  if (Math.max(width * bounds.width, height * bounds.height) / IMAGE_UNITS < 4)
    return null;
  // A nearly horizontal swipe still leaves a visible band over the line.
  const minHeight = Math.min(
    IMAGE_UNITS,
    Math.ceil((14 * IMAGE_UNITS) / bounds.height),
  );
  const minWidth = Math.min(
    IMAGE_UNITS,
    Math.ceil((4 * IMAGE_UNITS) / bounds.width),
  );
  const w = Math.max(minWidth, width);
  const h = Math.max(minHeight, height);
  const x = Math.min(IMAGE_UNITS - w, Math.max(0, (start.x + end.x - w) / 2));
  const y = Math.min(IMAGE_UNITS - h, Math.max(0, (start.y + end.y - h) / 2));
  return [Math.round(x), Math.round(y), w, h];
}

function ImageHighlight({
  rect,
  color,
}: Pick<ImageAnnotation, "rect" | "color">) {
  const [left, top, width, height] = rect.map(
    (v) => `${(v / IMAGE_UNITS) * 100}%`,
  );
  return (
    <span
      className="material-image-highlight"
      aria-hidden="true"
      style={{ left, top, width, height, background: color }}
    />
  );
}

function MaterialImage({
  block,
  index,
  fontSize,
  marks,
  color,
  drawing,
  onDraw,
  preview,
}: {
  block: Block;
  index: number;
  fontSize: number;
  marks: ImageAnnotation[];
  color: string;
  drawing: boolean;
  onDraw: (rect: ImageRect) => void;
  preview: () => void;
}) {
  const start = useRef<{ point: Point; pointerId: number } | null>(null);
  const [draft, setDraft] = useState<ImageRect | null>(null);
  function reset() {
    start.current = null;
    setDraft(null);
  }
  return (
    <div
      className={"material-image" + (drawing ? " drawing" : "")}
      style={{
        width: `${(fontSize / 18) * 100}%`,
        maxWidth: fontSize > 18 ? "none" : "100%",
      }}
      onPointerDown={(event) => {
        if (!drawing || !event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        start.current = {
          point: imagePoint(event).point,
          pointerId: event.pointerId,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (start.current?.pointerId === event.pointerId)
          setDraft(dragRect(start.current.point, event));
      }}
      onPointerUp={(event) => {
        if (start.current?.pointerId !== event.pointerId) return;
        const rect = dragRect(start.current.point, event);
        reset();
        if (drawing && rect) onDraw(rect);
      }}
      onPointerCancel={(event) => {
        if (start.current?.pointerId === event.pointerId) reset();
      }}
      onLostPointerCapture={(event) => {
        if (start.current?.pointerId === event.pointerId) reset();
      }}
    >
      <img
        className="question-image"
        src={assetUrl(block)}
        alt={`材料原文，第 ${block.page ?? ""} 页，第 ${index + 1} 块${drawing ? "" : "（点击放大）"}`}
        draggable={false}
        onClick={drawing ? undefined : preview}
      />
      {marks.map((mark, i) => (
        <ImageHighlight key={i} rect={mark.rect} color={mark.color} />
      ))}
      {draft && <ImageHighlight rect={draft} color={color} />}
    </div>
  );
}

export default function MaterialReader({
  materials,
  annotations,
  onAnnotation,
  fontSize,
  preferredId,
}: {
  materials: Material[];
  annotations: Annotation[];
  onAnnotation: (annotations: Annotation[]) => void;
  fontSize: number;
  preferredId?: string;
}) {
  const [materialId, setMaterialId] = useState(preferredId || materials[0]?.id);
  const [textView, setTextView] = useState(false);
  const [imagePen, setImagePen] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [color, setColor] = useState(COLORS[0].value);
  const current = materials.find((m) => m.id === materialId) || materials[0];
  const scroller = useRef<HTMLDivElement>(null);
  const scrolls = useRef<Record<string, number>>({});
  const text = current?.text.trim()
    ? current.text
    : current?.blocks
        .filter((b) => b.type === "text")
        .map((b) => b.text || "")
        .join("\n") || "";
  const marks = useMemo(
    () => annotations.filter((a) => a.material_id === current?.id),
    [annotations, current?.id],
  );
  const renderedText = useMemo(
    () => (textView ? highlightText(text, marks) : null),
    [textView, text, marks],
  );
  useEffect(() => {
    if (preferredId) setMaterialId(preferredId);
  }, [preferredId]);
  useEffect(() => {
    if (current && scroller.current)
      scroller.current.scrollTop = scrolls.current[current.id] || 0;
  }, [current?.id]);
  if (!current) return null;
  const canDraw = current.blocks.some((b) => b.type === "image" && b.asset);
  const atLimit = annotations.length >= MARK_LIMIT;
  const visibleMarks = (mark: Annotation) =>
    mark.material_id === current.id &&
    (textView ? mark.type !== "image" : mark.type === "image");

  function markSelection(container: HTMLDivElement) {
    if (atLimit || !current) return;
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (
      !container.contains(range.startContainer) ||
      !container.contains(range.endContainer)
    )
      return;
    const chosen = range.toString();
    if (!chosen.trim()) return;
    const prefix = range.cloneRange();
    prefix.selectNodeContents(container);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start =
      prefix.toString().length + chosen.length - chosen.trimStart().length;
    const end = start + chosen.trim().length;
    onAnnotation([
      ...annotations,
      { type: "text", material_id: current.id, color, start, end },
    ]);
    selection.removeAllRanges();
  }

  return (
    <div className="material-reader">
      <div className="material-toolbar">
        <strong>给定材料</strong>
        <div className="material-view-toggle">
          <button
            className={!textView ? "active" : ""}
            aria-pressed={!textView}
            onClick={() => setTextView(false)}
          >
            原文
          </button>
          <button
            className={textView ? "active" : ""}
            aria-pressed={textView}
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
              onClick={() => setMaterialId(m.id)}
            >
              {m.title.replace("资料分析 · ", "")}
            </button>
          ))}
        </div>
      )}
      {(textView || canDraw) && (
        <div className="annotation-toolbar">
          {!textView && (
            <button
              className="text-button image-pen"
              aria-pressed={imagePen}
              onClick={() => setImagePen((on) => !on)}
            >
              <Highlighter size={16} /> 图片高亮
            </button>
          )}
          <span aria-live="polite">
            {atLimit
              ? "本次科目标注已满"
              : textView
                ? text
                  ? "拖选文字，松开即高亮"
                  : "暂无识别文字，可在原文图片上高亮"
                : imagePen
                  ? "按住拖动，松开即高亮"
                  : "开启后可在图片上拖动高亮"}
          </span>
          {(textView ? text.trim() : imagePen) && (
            <div className="highlight-colors">
              {COLORS.map(({ value, label }) => (
                <button
                  key={value}
                  aria-label={`${label}高亮`}
                  aria-pressed={color === value}
                  style={{ background: value }}
                  className={color === value ? "selected" : ""}
                  onClick={() => setColor(value)}
                />
              ))}
            </div>
          )}
          <button
            className="text-button"
            disabled={!marks.some(visibleMarks)}
            onClick={() =>
              onAnnotation(annotations.filter((mark) => !visibleMarks(mark)))
            }
          >
            {textView ? "清除文字标注" : "清除图片标注"}
          </button>
        </div>
      )}
      <div
        className="material-scroll"
        ref={scroller}
        onScroll={(e) => {
          scrolls.current[current.id] = e.currentTarget.scrollTop;
        }}
      >
        <h3>{current.title}</h3>
        {textView ? (
          <>
            <div
              className="text-block material-text"
              style={{
                fontSize: `calc(${(fontSize * zoom) / 100}px * var(--ui-font-scale))`,
              }}
              onMouseUp={(e) => {
                if (e.button === 0) markSelection(e.currentTarget);
              }}
            >
              {renderedText}
            </div>
            {text && (
              <p className="ocr-note">
                辅助文字可能有 OCR 误差，数字、公式与图形请以原文为准。
              </p>
            )}
          </>
        ) : (
          <div style={{ width: `${zoom}%`, minWidth: "100%" }}>
            <Blocks
              key={current.id}
              blocks={current.blocks}
              fontSize={fontSize}
              renderImage={(block, index, preview) => (
                <MaterialImage
                  block={block}
                  index={index}
                  fontSize={fontSize}
                  marks={marks.filter(
                    (m): m is ImageAnnotation =>
                      m.type === "image" && m.block_index === index,
                  )}
                  drawing={imagePen && !atLimit && !!block.asset}
                  color={color}
                  preview={preview}
                  onDraw={(rect) => {
                    if (!atLimit)
                      onAnnotation([
                        ...annotations,
                        {
                          type: "image",
                          material_id: current.id,
                          block_index: index,
                          color,
                          rect,
                        },
                      ]);
                  }}
                />
              )}
            />
          </div>
        )}
      </div>
    </div>
  );
}
