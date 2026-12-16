// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { Fragment, useState, type ReactNode } from "react";
import {
  X,
  ChevronRight,
  BookOpen,
  Check,
  Info,
  LoaderCircle,
} from "lucide-react";
import katex from "katex";
import { type Block, assetUrl } from "./api";
import "katex/dist/katex.min.css";

export function Blocks({
  blocks,
  fontSize = 18,
  renderImage,
}: {
  blocks: Block[];
  fontSize?: number;
  renderImage?: (block: Block, index: number, preview: () => void) => ReactNode;
}) {
  const [zoom, setZoom] = useState<string | null>(null);
  return (
    <div
      className="content-blocks"
      style={{ fontSize: `calc(${fontSize}px * var(--ui-font-scale))` }}
    >
      {blocks.map((b, i) =>
        b.type === "image" ? (
          renderImage ? (
            <Fragment key={i}>
              {renderImage(b, i, () => setZoom(assetUrl(b)))}
            </Fragment>
          ) : (
            <img
              key={i}
              className="question-image"
              style={{
                width: `${(fontSize / 18) * 100}%`,
                maxWidth: fontSize > 18 ? "none" : "100%",
              }}
              src={assetUrl(b)}
              alt={`原文内容，第 ${b.page ?? ""} 页，第 ${i + 1} 块（点击放大）`}
              onClick={() => setZoom(assetUrl(b))}
            />
          )
        ) : b.type === "formula" ? (
          <span
            key={i}
            className="formula"
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(b.text || "", {
                throwOnError: false,
                trust: false,
                strict: "ignore",
              }),
            }}
          />
        ) : (
          <div key={i} className="text-block">
            {b.text}
          </div>
        ),
      )}
      {zoom && (
        <div
          className="lightbox"
          role="dialog"
          aria-label="原图放大预览"
          onClick={() => setZoom(null)}
        >
          <button className="lightbox-close" aria-label="关闭放大预览">
            <X />
          </button>
          <img src={zoom} alt="原始试题高清预览" />
        </div>
      )}
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className={"modal " + (wide ? "modal-wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-title">
          <h2>{title}</h2>
          <button
            className="icon-button"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <BookOpen size={27} />
      </div>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function Loading({ label = "正在读取本地数据…" }: { label?: string }) {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={24} />
      <span>{label}</span>
    </div>
  );
}
export function Notice({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return (
    <div className={"notice " + tone}>
      <Info size={17} />
      <div>{children}</div>
    </div>
  );
}
export function SectionTitle({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}
export function More({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="text-button" onClick={onClick}>
      {children}
      <ChevronRight size={15} />
    </button>
  );
}
export function Status({ status }: { status: string }) {
  return (
    <span
      className={
        "badge " +
        (status === "published" || status === "submitted"
          ? "green"
          : status === "active"
            ? "blue"
            : "amber")
      }
    >
      {status === "published" ? (
        <>
          <Check size={12} />
          可练习
        </>
      ) : status === "submitted" ? (
        "已交卷"
      ) : status === "active" ? (
        "进行中"
      ) : status === "paused" ? (
        "已暂停"
      ) : (
        "待校对"
      )}
    </span>
  );
}
