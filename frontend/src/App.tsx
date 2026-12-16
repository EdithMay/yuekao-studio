// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { useEffect, useLayoutEffect, useState } from "react";
import {
  BookOpen,
  Bookmark,
  ChevronRight,
  FolderOpen,
  GraduationCap,
  HardDrive,
  History,
  LayoutDashboard,
  LayoutList,
  PanelLeftClose,
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  api,
  type PaperSummary,
  type AttemptSummary,
  type Dashboard,
  type BankItem,
} from "./api";
import { Loading } from "./components";
import {
  Workbench,
  Library,
  Prepare,
  ImportPage,
  HistoryPage,
  BankPage,
  DataPage,
  type Notify,
} from "./Pages";
import Exam from "./Exam";
import Editor from "./Editor";
import ReportPage from "./Report";
import FontSizeControl from "./FontSizeControl";

const names: Record<string, string> = {
  dashboard: "备考工作台",
  library: "我的试卷",
  import: "导入试卷",
  editor: "试卷校对",
  history: "练习记录",
  bank: "专项训练",
  wrong: "错题本",
  favorites: "我的收藏",
  data: "数据与设置",
  report: "练习报告",
};
export default function App() {
  const [uiFontSize, setUiFontSize] = useState(() => {
    try {
      const stored = Number(localStorage.getItem("yuekao-font-size"));
      return Number.isFinite(stored) && stored >= 12 && stored <= 26
        ? stored
        : 18;
    } catch {
      return 18;
    }
  });
  useLayoutEffect(() => {
    document.documentElement.style.setProperty(
      "--ui-font-scale",
      String(uiFontSize / 18),
    );
    try {
      localStorage.setItem("yuekao-font-size", String(uiFontSize));
    } catch {
      /* The chosen size still applies for this session. */
    }
  }, [uiFontSize]);
  const [route, setRoute] = useState(location.hash.slice(1) || "/dashboard");
  const [tick, setTick] = useState(0);
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [attempts, setAttempts] = useState<AttemptSummary[]>([]);
  const [stats, setStats] = useState<Dashboard | null>(null);
  const [bank, setBank] = useState<BankItem[]>([]);
  const [error, setError] = useState("");
  const [prepare, setPrepare] = useState<PaperSummary | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: string } | null>(
    null,
  );
  const [collapsed, setCollapsed] = useState(false);
  const [page, identifier] = route.replace(/^\//, "").split("/");
  useEffect(() => {
    document.title = `${page === "exam" ? "模拟考试" : names[page] || "备考工作台"} · 粤考 Studio`;
  }, [page]);
  useEffect(() => {
    const change = () => {
      setRoute(location.hash.slice(1) || "/dashboard");
      window.scrollTo(0, 0);
    };
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    let alive = true;
    Promise.all([
      api<PaperSummary[]>("/papers"),
      api<AttemptSummary[]>("/attempts"),
      api<Dashboard>("/dashboard"),
      api<BankItem[]>("/questions"),
    ])
      .then(([p, a, s, b]) => {
        if (alive) {
          setPapers(p);
          setAttempts(a);
          setStats(s);
          setBank(b);
          setError("");
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [tick, route]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 5500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const notify: Notify = (text, tone = "success") => setToast({ text, tone });
  const refresh = () => setTick((t) => t + 1);
  const groups = [
    {
      label: "备考空间",
      links: [
        { key: "dashboard", name: "备考工作台", icon: LayoutDashboard },
        {
          key: "library",
          name: "我的试卷",
          icon: FolderOpen,
          count: papers.length,
        },
        { key: "import", name: "导入试卷", icon: Upload },
      ],
    },
    {
      label: "学习与复盘",
      links: [
        { key: "bank", name: "专项训练", icon: LayoutList },
        {
          key: "wrong",
          name: "错题本",
          icon: BookOpen,
          count: stats?.wrong_count,
        },
        { key: "favorites", name: "我的收藏", icon: Bookmark },
        { key: "history", name: "练习记录", icon: History },
      ],
    },
  ];
  const toastView = toast && (
    <div className={"toast " + toast.tone} role="status">
      {toast.tone === "error" ? (
        <AlertCircle size={18} />
      ) : (
        <CheckCircle2 size={18} />
      )}
      <span>{toast.text}</span>
      <button aria-label="关闭提示" onClick={() => setToast(null)}>
        <X size={15} />
      </button>
    </div>
  );
  if (page === "exam")
    return (
      <>
        <Exam
          identifier={identifier}
          notify={notify}
          refresh={refresh}
          fontControl={
            <FontSizeControl size={uiFontSize} onChange={setUiFontSize} />
          }
        />
        {toastView}
      </>
    );
  return (
    <div className={"app-shell " + (collapsed ? "sidebar-collapsed" : "")}>
      <aside className="sidebar">
        <a href="#/dashboard" className="brand">
          <span className="brand-mark">
            <GraduationCap size={25} />
          </span>
          <span>
            <strong>粤考</strong>
          </span>
        </a>

        <nav>
          {groups.map((g) => (
            <div className="nav-group" key={g.label}>
              <span className="nav-group-label">{g.label}</span>
              {g.links.map((l) => (
                <a
                  key={l.key}
                  aria-label={l.name}
                  title={l.name}
                  href={"#/" + l.key}
                  className={
                    "nav-item " +
                    (page === l.key ||
                    (l.key === "library" && page === "editor")
                      ? "active"
                      : "")
                  }
                >
                  <l.icon size={19} />
                  <span>{l.name}</span>
                  {"count" in l && !!l.count && <b>{l.count}</b>}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <a
            aria-label="数据与设置"
            title="数据与设置"
            className={"nav-item " + (page === "data" ? "active" : "")}
            href="#/data"
          >
            <HardDrive size={18} />
            <span>数据与设置</span>
          </a>
          <div className="sidebar-footer">
            <span>
              粤考 Studio <small>v0.1.3</small>
            </span>
            <button
              className="icon-button"
              aria-label="收起侧栏"
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeftClose size={17} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>个人备考</span>
            <ChevronRight size={13} />
            <strong>{names[page] || "备考工作台"}</strong>
          </div>
          <div className="topbar-right">
            <FontSizeControl size={uiFontSize} onChange={setUiFontSize} />
            <span className="local-indicator">
              <i />
              本地模式
            </span>
            <span className="header-date">
              {new Date().toLocaleDateString("zh-CN", {
                month: "long",
                day: "numeric",
                weekday: "long",
              })}
            </span>
            <span className="profile-avatar">我</span>
          </div>
        </header>
        <div
          className={
            "page-content " + (page === "editor" ? "editor-page-content" : "")
          }
        >
          {error ? (
            <div className="server-error">
              <AlertCircle size={30} />
              <h2>本地服务连接失败</h2>
              <p>{error}</p>
              <p>请运行项目根目录中的“启动系统.cmd”，并保留服务窗口。</p>
              <button className="button primary" onClick={refresh}>
                重新连接
              </button>
            </div>
          ) : !stats ? (
            <Loading />
          ) : page === "library" ? (
            <Library
              papers={papers}
              prepare={setPrepare}
              notify={notify}
              refresh={refresh}
            />
          ) : page === "import" ? (
            <ImportPage notify={notify} refresh={refresh} />
          ) : page === "editor" ? (
            <Editor identifier={identifier} notify={notify} refresh={refresh} />
          ) : page === "history" ? (
            <HistoryPage attempts={attempts} />
          ) : ["bank", "wrong", "favorites"].includes(page) ? (
            <BankPage
              key={page}
              items={bank}
              view={page}
              notify={notify}
              refresh={refresh}
            />
          ) : page === "data" ? (
            <DataPage />
          ) : page === "report" ? (
            <ReportPage
              identifier={identifier}
              notify={notify}
              papers={papers}
              prepare={setPrepare}
            />
          ) : (
            <Workbench
              papers={papers}
              attempts={attempts}
              stats={stats}
              prepare={setPrepare}
            />
          )}
        </div>
      </main>
      {prepare && (
        <Prepare
          paper={prepare}
          onClose={() => setPrepare(null)}
          notify={notify}
        />
      )}

      {toastView}
    </div>
  );
}
