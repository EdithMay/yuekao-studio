// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

export type Block = {
  type: "text" | "image" | "formula";
  text?: string;
  asset?: string;
  page?: number;
  bbox?: number[];
  document_id?: string;
};
export type Question = {
  id: string;
  number: number;
  section: string;
  section_id?: string | null;
  kind: "choice" | "essay";
  blocks: Block[];
  stem: string;
  options: Record<string, Block[]>;
  answer?: string | null;
  explanation?: string;
  explanation_blocks?: Block[];
  answer_source?: {
    document_id: string;
    filename: string;
    page: number;
    label: string;
  } | null;
  points: number;
  reviewed: boolean;
  material_ids: string[];
  word_limit: number;
  input_limit: number;
};
export type Material = {
  id: string;
  title: string;
  blocks: Block[];
  text: string;
};
export type Subject = {
  id: string;
  kind: "aptitude" | "essay";
  title: string;
  duration_seconds: number;
  questions: Question[];
  materials: Material[];
  sections?: PaperSection[];
};
export type PaperSection = {
  id: string;
  name: string;
  label: string;
  level: number;
  parent_id: string | null;
  source: {
    document_id: string;
    page: number;
    bbox: number[];
    text: string;
  } | null;
};
export type Paper = {
  id: string;
  title: string;
  year: number;
  region: string;
  source: string;
  status: "draft" | "published";
  version: number;
  created_at: number;
  document_id: string | null;
  subjects: Subject[];
  diagnostics: string[];
  deleted_at?: number | null;
};
export type PaperSummary = Omit<Paper, "subjects"> & {
  subjects: (Pick<Subject, "id" | "kind" | "title" | "duration_seconds"> & {
    question_count: number;
    material_count: number;
    sections: string[];
  })[];
  question_count: number;
  reviewed_count: number;
  answer_count: number;
};
type AnnotationBase = { material_id: string; color: string };
export type ImageAnnotation = AnnotationBase & {
  type: "image";
  block_index: number;
  // Left, top, width, height, in ten-thousandths of the image dimensions.
  rect: [number, number, number, number];
};
export type Annotation =
  | (AnnotationBase & { type?: undefined; text: string })
  | (AnnotationBase & { type: "text"; start: number; end: number })
  | ImageAnnotation;
export type Response = {
  answer: string;
  flagged: boolean;
  elapsed_ms: number;
  annotations?: Annotation[];
};
export type Attempt = {
  id: string;
  paper_id: string;
  mode: "exam" | "practice";
  status: "active" | "paused" | "submitted";
  snapshot: Paper;
  responses: Record<string, Response>;
  subject_index: number;
  completed_subjects: string[];
  deadline: number | null;
  remaining_seconds: number;
  started_at: number;
  submitted_at: number | null;
  revision: number;
  server_time: number;
};
export type AttemptSummary = Pick<
  Attempt,
  "id" | "paper_id" | "mode" | "status" | "started_at" | "submitted_at"
> & {
  title: string;
  total: number;
  answered: number;
  subjects: string[];
  accuracy?: number | null;
  correct?: number;
  known?: number;
  elapsed_seconds?: number;
};
export type SectionStats = {
  name: string;
  subject: string;
  total: number;
  known: number;
  correct: number;
  answered: number;
  elapsed_ms: number;
};
export type Report = {
  attempt_id: string;
  title: string;
  mode: string;
  submitted_at: number;
  total: number;
  answered: number;
  correct: number;
  known: number;
  objective_total: number;
  accuracy: number | null;
  elapsed_seconds: number;
  sections: SectionStats[];
  rows: {
    question: Question;
    subject: string;
    subject_id: string;
    response: Partial<Response>;
    correct: boolean | null;
    materials: Material[];
  }[];
  practice_score: number;
  practice_max: number;
};
export type BankItem = {
  question: Question;
  paper_id: string;
  paper_title: string;
  subject_id: string;
  subject: string;
  materials: Material[];
  bookmarked: boolean;
  wrong_count: number;
  last_correct: boolean | null;
};
export type Document = {
  id: string;
  filename: string;
  page_count: number;
  pages: {
    number: number;
    width: number;
    height: number;
    lines: { text: string; bbox: number[] }[];
    engine: string;
  }[];
  warnings: string[];
};
export type Dashboard = {
  paper_count: number;
  published_count: number;
  question_count: number;
  attempt_count: number;
  study_seconds: number;
  wrong_count: number;
  accuracy: number | null;
  sections: SectionStats[];
  trend: { id: string; date: number; accuracy: number | null }[];
};

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch("/api" + path, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    let message = "请求失败，请检查本地服务";
    try {
      const error = await response.json();
      message =
        typeof error.detail === "string"
          ? error.detail
          : JSON.stringify(error.detail);
    } catch {
      /* non-JSON proxy failure */
    }
    throw new Error(message);
  }
  return response.json();
}
export const send = <T>(path: string, body: unknown, method = "POST") =>
  api<T>(path, { method, body: JSON.stringify(body) });
export const assetUrl = (block: Block) => "/api/assets/" + block.asset;
export const go = (path: string) => {
  location.hash = path;
};
export const dateLabel = (seconds: number, full = false) =>
  new Date(seconds * 1000).toLocaleString(
    "zh-CN",
    full
      ? { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }
      : { month: "2-digit", day: "2-digit" },
  );
export const duration = (seconds: number) =>
  seconds < 60
    ? `${Math.round(seconds)} 秒`
    : `${Math.floor(seconds / 60)} 分${Math.round(seconds % 60) ? ` ${Math.round(seconds % 60)} 秒` : ""}`;
export const countWords = (text: string) =>
  Array.from(text.replace(/\s/g, "")).length;
export const id = (prefix = "q") =>
  prefix + "_" + crypto.randomUUID().replaceAll("-", "").slice(0, 16);
