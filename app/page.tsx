"use client";

import { useMemo, useRef, useState, useCallback, useEffect } from "react";

type Stances = { initial: string; critique: string; final: string };
type Agent = {
  id: string;
  name: string;
  role: string;
  initial: string;
  critique: string;
  vote: string;
  confidence: number;
  stances?: Stances;
};
type Rule = "majority" | "unanimous";
type Result = {
  topic: string;
  agents: Agent[];
  verdict: string;
  consensus: string;
  disagreement: string;
  recommendation: string;
  rule: Rule;
  resolution: "approve" | "reject";
  vetoBy: string[];
  rounds: string[];
  durationMs: number;
};
type HistoryItem = Result & { id: string; createdAt: string };
type TestResult = { ok: boolean; status?: number; message: string };

type Phase = "standby" | "loading" | "analyzing" | "voting" | "voted";

type AudioGraph = {
  ctx: AudioContext;
  soundInput: GainNode;
  soundOutput: GainNode;
  pulseWave: PeriodicWave;
};
type ActiveSound = {
  oscillator: OscillatorNode;
  pulse?: OscillatorNode;
  envelope: GainNode;
  stopTime: number;
};

type CoreConfig = { baseUrl: string; apiKey: string; model: string };
type ApiConfig = { melchior: CoreConfig; balthasar: CoreConfig; casper: CoreConfig };

const AGENTS = [
  { id: "melchior", name: "MELCHIOR-1", label: "科学与逻辑", color: "#79bfff" },
  { id: "balthasar", name: "BALTHASAR-2", label: "现实与执行", color: "#ffbd70" },
  { id: "casper", name: "CASPER-3", label: "人文与伦理", color: "#ff8fa8" },
];

const EMPTY_CONFIG: ApiConfig = {
  melchior: { baseUrl: "", apiKey: "", model: "" },
  balthasar: { baseUrl: "", apiKey: "", model: "" },
  casper: { baseUrl: "", apiKey: "", model: "" },
};

const PRESETS = [
  { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { label: "Moonshot", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  { label: "通义千问", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-turbo" },
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
];

const RANDOM_TOPICS = [
  "是否执行自爆程序？",
  "是否启动人类补完计划？",
  "第三次冲击即将来临，是否放弃抵抗？",
  "是否让初号机出击迎击使徒？",
  "我是否应该辞去目前的工作，投入一个创业项目？",
  "我是否应该学习一门新技能？",
  "是否应该向心仪的人表白？",
  "要不要用三个月工资买一台新电脑？",
  "团队意见冲突时，我应该坚持己见还是妥协？",
  "应该选择稳定的工作还是去冒险？",
];

const EASTER_RULES: { keys: string[]; text: string; critical?: boolean }[] = [
  { keys: ["自爆"], text: "// EMERGENCY: SELF-DESTRUCT SEQUENCE DETECTED — 全員一致必須", critical: true },
  { keys: ["使徒"], text: "// PATTERN: BLUE — 使徒接近中" },
  { keys: ["人类补完", "人類補完"], text: "// HUMAN INSTRUMENTALITY PROJECT" },
  { keys: ["AT力场", "AT力場", "AT FIELD", "A.T. FIELD", "AT-FIELD"], text: "// AT FIELD DEPLOYED" },
  { keys: ["LCL"], text: "// LCL DENSITY RISING" },
  { keys: ["初号机", "初號機", "EVA"], text: "// EVA UNIT-01 STANDBY" },
];

// ─── Pure helpers (safe to run during render: deterministic, no Date/Math.random) ───

function getEasterBanner(topic: string): string {
  const normalized = String(topic || "").normalize("NFKC").toUpperCase();
  if (!normalized) return "";
  for (const rule of EASTER_RULES) {
    if (rule.keys.some(key => normalized.includes(key.normalize("NFKC").toUpperCase()))) {
      return rule.text;
    }
  }
  return "";
}

function stanceDisplay(value: string | undefined): string {
  const v = (value || "").trim();
  if (!v || v === "未表态") return "—";
  return v;
}

function stanceTone(value: string | undefined): "support" | "conditional" | "oppose" | "neutral" {
  const v = stanceDisplay(value);
  if (v === "—") return "neutral";
  if (v.includes("反对")) return "oppose";
  if (v.includes("有条件")) return "conditional";
  return "support";
}

function hasStance(stances: Stances | undefined): boolean {
  if (!stances) return false;
  return [stances.initial, stances.critique, stances.final].some(v => stanceDisplay(v) !== "—");
}

function stanceChanged(stances: Stances): boolean {
  const a = stanceDisplay(stances.initial);
  const b = stanceDisplay(stances.critique);
  const c = stanceDisplay(stances.final);
  return a !== b || b !== c;
}

function truncateText(text: string, max: number): string {
  const t = String(text || "");
  return t.length > max ? t.slice(0, max) + "…" : t;
}

function formatHistoryTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("zh-CN", { hour12: false });
}

function voteSummary(item: HistoryItem): string {
  if (!Array.isArray(item.agents)) return "";
  return item.agents.map(a => ((a && a.vote) || "").includes("反对") ? "反" : "支").join("/");
}

function buildMarkdownReport(r: Result): string {
  const ruleLabel = r.rule === "unanimous" ? "全員一致" : "多數決 2/3";
  const lines: string[] = [
    "# MAGI-3 決議報告",
    "",
    `**議題**：${r.topic || ""}`,
    "",
    `**結論**：${r.verdict || "—"}（規則：${ruleLabel}）`,
    "",
    `**共識**：${r.consensus || ""}`,
    "",
    "## 核心表決",
    "",
  ];
  (r.agents || []).forEach(a => {
    lines.push(`### ${a.name}（${a.role}）— ${a.vote || "—"}｜信心度 ${Number(a.confidence) || 0}%`);
    lines.push("");
    lines.push(a.initial || "");
    lines.push("");
    lines.push("**CROSS-EXAMINATION / 交叉審查與最終表決**");
    lines.push("");
    lines.push(a.critique || "");
    lines.push("");
  });
  lines.push("---");
  lines.push(`NERV // MAGI-3 · ${new Date().toLocaleString("zh-CN", { hour12: false })}`);
  return lines.join("\n");
}

// ─── PNG report card (native Canvas 2D, no external libraries) ───

const REPORT_FONT_SANS = "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', 'Hiragino Sans GB', sans-serif";
const REPORT_FONT_SERIF = `Georgia, 'Times New Roman', ${REPORT_FONT_SANS}`;
const REPORT_FONT_MONO = "'Courier New', Consolas, monospace";

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  for (const para of paragraphs) {
    const chars = Array.from(para);
    if (chars.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const ch of chars) {
      const candidate = line + ch;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = ch;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function clipForReport(text: string, max: number): string {
  const t = String(text || "").trim();
  if (t.length <= max) return t;
  return t.slice(0, max) + "…\n（内容过长，已截断；完整内容请查看页面或 Markdown 报告）";
}

function buildReportMeta(r: Result): string[] {
  const lines: string[] = [];
  lines.push(`RULE: ${r.rule === "unanimous" ? "全員一致（特別決議）" : "多数決 2/3"}`);
  if (r.rule === "unanimous" && Array.isArray(r.vetoBy) && r.vetoBy.length > 0) {
    lines.push(`VETO: ${r.vetoBy.join(" / ")} 一票否決`);
  }
  if (typeof r.durationMs === "number" && r.durationMs > 0) {
    lines.push(`DURATION: ${(r.durationMs / 1000).toFixed(1)}s`);
  }
  return lines;
}

/** Draws the whole report sequentially and returns the total height. Works on a scratch canvas for measuring too. */
function drawReportContent(ctx: CanvasRenderingContext2D, r: Result): number {
  const W = 900;
  const PAD = 48;
  const contentW = W - PAD * 2;
  const orange = "#ffa500";
  const orangeDim = "rgba(255, 165, 0, 0.72)";
  const white = "#f5f5f5";
  const approve = r.resolution === "approve";
  const accent = approve ? "#7fff00" : "#ff3b30";

  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  let y = PAD + 14;

  // Kicker row
  ctx.font = `400 14px ${REPORT_FONT_MONO}`;
  ctx.fillStyle = orangeDim;
  ctx.fillText("NERV // MAGI-3 DECISION SUPPORT SYSTEM", PAD, y);
  ctx.textAlign = "right";
  ctx.fillText("FINAL REPORT / 決議報告", W - PAD, y);
  ctx.textAlign = "left";
  y += 24;

  // Title
  ctx.font = `bold 46px ${REPORT_FONT_SERIF}`;
  ctx.fillStyle = orange;
  ctx.fillText("MAGI-3 決議報告", PAD, y);
  y += 60;

  // Divider
  ctx.fillStyle = orange;
  ctx.fillRect(PAD, y, contentW, 2);
  y += 2 + 26;

  // Subject
  ctx.font = `400 14px ${REPORT_FONT_MONO}`;
  ctx.fillStyle = orangeDim;
  ctx.fillText("SUBJECT / 議題", PAD, y);
  y += 24;

  ctx.font = `600 24px ${REPORT_FONT_SANS}`;
  ctx.fillStyle = white;
  const topicLines = wrapCanvasText(ctx, clipForReport(r.topic, 900), contentW);
  for (const line of topicLines) {
    if (line) ctx.fillText(line, PAD, y);
    y += 38;
  }
  y += 14;

  // Verdict box
  const boxPad = 26;
  const innerW = contentW - boxPad * 2;
  ctx.font = `bold 40px ${REPORT_FONT_SANS}`;
  const verdictLines = wrapCanvasText(ctx, r.verdict || "—", innerW);
  ctx.font = `400 20px ${REPORT_FONT_SANS}`;
  const consensusLines = wrapCanvasText(ctx, r.consensus || "", innerW);
  ctx.font = `400 16px ${REPORT_FONT_MONO}`;
  const metaLines = buildReportMeta(r);
  const verdictBoxH =
    boxPad + 18 + 12 + verdictLines.length * 52 + 10 + consensusLines.length * 31 +
    (metaLines.length ? 12 + metaLines.length * 28 : 0) + boxPad;

  ctx.fillStyle = approve ? "rgba(127, 255, 0, 0.07)" : "rgba(255, 59, 48, 0.09)";
  ctx.fillRect(PAD, y, contentW, verdictBoxH);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(PAD + 1, y + 1, contentW - 2, verdictBoxH - 2);

  let by = y + boxPad;
  ctx.font = `400 14px ${REPORT_FONT_MONO}`;
  ctx.fillStyle = orangeDim;
  ctx.fillText("FINAL CONSENSUS / 最終結論", PAD + boxPad, by);
  by += 18 + 12;
  ctx.font = `bold 40px ${REPORT_FONT_SANS}`;
  ctx.fillStyle = accent;
  for (const line of verdictLines) {
    if (line) ctx.fillText(line, PAD + boxPad, by);
    by += 52;
  }
  by += 10;
  ctx.font = `400 20px ${REPORT_FONT_SANS}`;
  ctx.fillStyle = "#e8e8e8";
  for (const line of consensusLines) {
    if (line) ctx.fillText(line, PAD + boxPad, by);
    by += 31;
  }
  if (metaLines.length) {
    by += 12;
    ctx.font = `400 16px ${REPORT_FONT_MONO}`;
    ctx.fillStyle = orangeDim;
    for (const line of metaLines) {
      ctx.fillText(line, PAD + boxPad, by);
      by += 28;
    }
  }
  y += verdictBoxH + 30;

  // Core votes section
  ctx.font = `400 15px ${REPORT_FONT_MONO}`;
  ctx.fillStyle = orangeDim;
  ctx.fillText("CORE VOTES / 核心表決", PAD, y);
  y += 28;

  const agents = r.agents || [];
  agents.forEach((a, i) => {
    const color = AGENTS.find(g => g.id === a.id)?.color || AGENTS[i % AGENTS.length]?.color || orange;
    const accentW = 4;
    const padX = 24;
    const innerX = PAD + accentW + 16;
    const cardInnerW = contentW - accentW - 16 - padX;
    const voteText = a.vote || "—";
    const voteTone = voteText.includes("反对") ? "#ff4040" : voteText.includes("有条件") ? "#ffa500" : "#7fff00";
    const confidence = Math.max(0, Math.min(100, Number(a.confidence) || 0));

    ctx.font = `400 17px ${REPORT_FONT_SANS}`;
    const initialLines = wrapCanvasText(ctx, clipForReport(a.initial, 1500), cardInnerW);
    ctx.font = `400 16px ${REPORT_FONT_SANS}`;
    const critiqueLines = wrapCanvasText(ctx, clipForReport(a.critique, 1500), cardInnerW);

    const cardH =
      22 + 36 + 8 + 24 + 14 + 8 + 20 + 22 + initialLines.length * 29 + 16 + 22 + critiqueLines.length * 27 + 24;

    // Card background, border and accent bar
    ctx.fillStyle = "rgba(255, 165, 0, 0.045)";
    ctx.fillRect(PAD, y, contentW, cardH);
    ctx.strokeStyle = "rgba(255, 165, 0, 0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(PAD + 0.5, y + 0.5, contentW - 1, cardH - 1);
    ctx.fillStyle = color;
    ctx.fillRect(PAD, y, accentW, cardH);

    let cy = y + 22;
    ctx.font = `bold 28px ${REPORT_FONT_SANS}`;
    ctx.fillStyle = white;
    ctx.fillText(a.name || "—", innerX, cy);
    ctx.font = `bold 26px ${REPORT_FONT_SANS}`;
    ctx.fillStyle = voteTone;
    ctx.textAlign = "right";
    ctx.fillText(voteText, PAD + contentW - padX, cy + 2);
    ctx.textAlign = "left";
    cy += 36 + 8;

    ctx.font = `400 16px ${REPORT_FONT_SANS}`;
    ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
    ctx.fillText(a.role || "", innerX, cy);
    ctx.font = `400 15px ${REPORT_FONT_MONO}`;
    ctx.fillStyle = orangeDim;
    ctx.textAlign = "right";
    ctx.fillText(`CONFIDENCE ${confidence}%`, PAD + contentW - padX, cy);
    ctx.textAlign = "left";
    cy += 24 + 14;

    // Confidence bar
    ctx.fillStyle = "rgba(255, 165, 0, 0.16)";
    ctx.fillRect(innerX, cy, cardInnerW, 8);
    ctx.fillStyle = color;
    ctx.fillRect(innerX, cy, (cardInnerW * confidence) / 100, 8);
    cy += 8 + 20;

    // Initial analysis
    ctx.font = `400 14px ${REPORT_FONT_MONO}`;
    ctx.fillStyle = orangeDim;
    ctx.fillText("INITIAL ANALYSIS / 初步分析", innerX, cy);
    cy += 22;
    ctx.font = `400 17px ${REPORT_FONT_SANS}`;
    ctx.fillStyle = "#dcdcdc";
    for (const line of initialLines) {
      if (line) ctx.fillText(line, innerX, cy);
      cy += 29;
    }
    cy += 16;

    // Final vote
    ctx.font = `400 14px ${REPORT_FONT_MONO}`;
    ctx.fillStyle = orangeDim;
    ctx.fillText("FINAL VOTE / 交叉審查與最終表決", innerX, cy);
    cy += 22;
    ctx.font = `400 16px ${REPORT_FONT_SANS}`;
    ctx.fillStyle = "#c4c4c4";
    for (const line of critiqueLines) {
      if (line) ctx.fillText(line, innerX, cy);
      cy += 27;
    }

    y += cardH + 18;
  });

  // Footer
  y += 6;
  ctx.fillStyle = "rgba(255, 165, 0, 0.35)";
  ctx.fillRect(PAD, y, contentW, 1);
  y += 1 + 18;

  const exportedAt = new Date().toLocaleString("zh-CN", { hour12: false });
  ctx.font = `400 14px ${REPORT_FONT_MONO}`;
  ctx.fillStyle = orangeDim;
  ctx.fillText(`NERV // MAGI-3 · ${exportedAt}`, PAD, y);
  ctx.textAlign = "right";
  ctx.fillText("NOT AN AUTONOMOUS AUTHORITY · HUMAN REVIEW REQUIRED", W - PAD, y);
  ctx.textAlign = "left";
  y += 18 + PAD - 8;

  return Math.ceil(y);
}

function renderReportCanvas(r: Result): HTMLCanvasElement {
  const W = 900;
  // Pass 1: measure on a scratch canvas (drawing outside its bounds is harmless)
  const scratch = document.createElement("canvas");
  scratch.width = W;
  scratch.height = 16;
  const sctx = scratch.getContext("2d");
  if (!sctx) throw new Error("当前浏览器不支持 Canvas 2D");
  const height = drawReportContent(sctx, r);

  // Pass 2: real canvas
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前浏览器不支持 Canvas 2D");

  ctx.fillStyle = "#050505";
  ctx.fillRect(0, 0, W, height);
  drawReportContent(ctx, r);

  // Outer orange frame (4px) + subtle inner frame
  ctx.strokeStyle = "#ffa500";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, height - 4);
  ctx.strokeStyle = "rgba(255, 165, 0, 0.25)";
  ctx.lineWidth = 1;
  ctx.strokeRect(14, 14, W - 28, height - 28);
  return canvas;
}

export default function Home() {
  const [topic, setTopic] = useState("");
  const [phase, setPhase] = useState<Phase>("standby");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [showConfig, setShowConfig] = useState(false);
  const [code, setCode] = useState(100);
  const [soundOn, setSoundOn] = useState(true);
  const [exMode, setExMode] = useState(false);
  const [booting, setBooting] = useState(true);
  const [rule, setRule] = useState<Rule>("majority");
  const [countdown, setCountdown] = useState<number | null>(null);
  const audioRef = useRef<AudioGraph | null>(null);
  const activeSoundRef = useRef<ActiveSound | null>(null);
  const soundOnRef = useRef(true);
  const exModeRef = useRef(false);

  // API config state
  const [apiConfig, setApiConfig] = useState<ApiConfig>(EMPTY_CONFIG);
  const [configSaving, setConfigSaving] = useState(false);
  const [configMsg, setConfigMsg] = useState("");
  const [revealKeys, setRevealKeys] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});

  // API connection test state
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<Record<string, TestResult> | null>(null);

  // History state
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyVersion, setHistoryVersion] = useState(0);

  // Export state
  const [copied, setCopied] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);
  const [pngDone, setPngDone] = useState(false);
  const [exportMsg, setExportMsg] = useState("");
  const copyTimerRef = useRef<number | null>(null);
  const pngTimerRef = useRef<number | null>(null);

  // All-reject alarm: remember which result already triggered the alarm
  const alarmHandledRef = useRef<Result | null>(null);

  const busy = phase === "loading" || phase === "analyzing" || phase === "voting";

  const voteStatus = useMemo<"resolve" | "reject" | "">(() => {
    if (!result) return "";
    if (result.resolution === "approve") return "resolve";
    if (result.resolution === "reject") return "reject";
    return result.verdict.includes("通过") || result.verdict.includes("支持") ? "resolve" : "reject";
  }, [result]);

  const machineStatus = phase === "standby"
    ? "STANDBY"
    : phase === "loading"
      ? "SUBMITTED"
      : phase === "analyzing"
        ? "RESOLVING"
        : phase === "voting"
          ? "PROCESSING"
          : result?.resolution === "reject" ? "REJECTED" : "APPROVED";

  const agentVotes = useMemo(() => {
    if (!result) return {};
    const map: Record<string, "support" | "oppose"> = {};
    (result.agents || []).forEach(a => {
      map[a.id] = (a.vote || "").includes("反对") ? "oppose" : "support";
    });
    return map;
  }, [result]);

  const allReject = useMemo(
    () => phase === "voted" && !!result && Array.isArray(result.agents) && result.agents.length === 3 && result.agents.every(a => (a.vote || "").includes("反对")),
    [phase, result]
  );

  const easterBanner = useMemo(
    () => (phase === "voted" && result ? getEasterBanner(result.topic || "") : ""),
    [phase, result]
  );

  // Load config on mount
  useEffect(() => {
    fetch("/api/config").then(r => r.json()).then(data => {
      if (data.melchior) {
        setApiConfig({
          melchior: { baseUrl: data.melchior.baseUrl || "", apiKey: data.melchior.apiKey || "", model: data.melchior.model || "" },
          balthasar: { baseUrl: data.balthasar?.baseUrl || "", apiKey: data.balthasar?.apiKey || "", model: data.balthasar?.model || "" },
          casper: { baseUrl: data.casper?.baseUrl || "", apiKey: data.casper?.apiKey || "", model: data.casper?.model || "" },
        });
        setSavedKeys({
          melchior: !!data.melchior._hasKey,
          balthasar: !!data.balthasar?._hasKey,
          casper: !!data.casper?._hasKey,
        });
      }
    }).catch(() => {});
  }, []);

  const updateCore = useCallback((core: keyof ApiConfig, field: keyof CoreConfig, value: string) => {
    setApiConfig(prev => ({ ...prev, [core]: { ...prev[core], [field]: value } }));
    // Editing a field invalidates that core's previous test result so stale states can't mislead
    setTestResults(prev => {
      if (!prev || !prev[core]) return prev;
      const next = { ...prev };
      delete next[core];
      return next;
    });
    setConfigMsg("");
  }, []);

  const applyPreset = useCallback((preset: typeof PRESETS[0]) => {
    setApiConfig(prev => ({
      melchior: { ...prev.melchior, baseUrl: preset.baseUrl, model: preset.model },
      balthasar: { ...prev.balthasar, baseUrl: preset.baseUrl, model: preset.model },
      casper: { ...prev.casper, baseUrl: preset.baseUrl, model: preset.model },
    }));
    setTestResults(null);
    setConfigMsg(`已填入 ${preset.label} 的地址和模型，请分别填写三个核心的 API Key。`);
  }, []);

  async function saveConfig() {
    setConfigSaving(true);
    setConfigMsg("");
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apiConfig),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "保存失败");
      setConfigMsg("✓ 配置已保存！现在可以开始使用 MAGI 了。");
    } catch (e) {
      setConfigMsg("✗ " + (e instanceof Error ? e.message : "保存失败"));
    } finally {
      setConfigSaving(false);
    }
  }

  async function testConnections() {
    if (testing) return;
    setTesting(true);
    setTestResults(null);
    setConfigMsg("");
    try {
      const res = await fetch("/api/config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apiConfig),
      });
      const data = await res.json();
      if (!res.ok || !data || typeof data.results !== "object" || data.results === null) {
        throw new Error(data?.error || "测试失败");
      }
      const results = data.results as Record<string, TestResult>;
      setTestResults(results);
      const failed = Object.entries(results).filter(([, r]) => !r.ok);
      if (failed.length === 0) {
        setConfigMsg("✓ 三个核心连接正常，可以保存配置。");
      } else {
        setConfigMsg(
          `✗ ${failed.length} 个核心连接失败：` +
            failed.map(([id, r]) => `${id.toUpperCase()}（${r.message}）`).join("；")
        );
      }
    } catch (e) {
      setConfigMsg("✗ " + (e instanceof Error ? e.message : "测试失败"));
    } finally {
      setTesting(false);
    }
  }

  // ── Audio engine (mimics the reference MAGI site) ──
  const loadAudio = useCallback((): AudioGraph | null => {
    if (audioRef.current) return audioRef.current;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    const soundInput = ctx.createGain();
    const soundOutput = ctx.createGain();
    soundOutput.gain.value = 0.22;
    soundInput.connect(soundOutput);
    soundOutput.connect(ctx.destination);
    // Pulse wave for the alarm modulation (same harmonics as reference)
    const pulseWave = ctx.createPeriodicWave(
      new Float32Array(6),
      new Float32Array([0, 1, 0, 0.27, 0, 0.1])
    );
    // Reverb impulse: short filtered noise burst with exponential decay
    const rate = ctx.sampleRate;
    const impulse = ctx.createBuffer(2, Math.round(0.65 * rate), rate);
    const offset = Math.round(0.012 * rate);
    for (let ch = 0; ch < impulse.numberOfChannels; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = offset; i < data.length; i++) {
        data[i] = (2 * Math.random() - 1) * Math.exp(-11 * (i - offset) / rate);
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 3200;
    const wet = ctx.createGain();
    wet.gain.value = 0.15;
    soundInput.connect(lowpass);
    lowpass.connect(convolver);
    convolver.connect(wet);
    wet.connect(soundOutput);
    const graph: AudioGraph = { ctx, soundInput, soundOutput, pulseWave };
    audioRef.current = graph;
    return graph;
  }, []);

  const stopAll = useCallback(() => {
    const active = activeSoundRef.current;
    const graph = audioRef.current;
    if (!active || !graph) return;
    activeSoundRef.current = null;
    const now = graph.ctx.currentTime;
    active.envelope.gain.cancelScheduledValues(now);
    active.envelope.gain.setTargetAtTime(0, now, 0.005);
    const endAt = now + 0.035;
    try { active.oscillator.stop(Math.min(active.stopTime, endAt)); } catch { /* already stopped */ }
    if (active.pulse) { try { active.pulse.stop(endAt); } catch { /* already stopped */ } }
  }, []);

  const playSound = useCallback((freq: number, pulseHz = 0) => {
    const graph = loadAudio();
    if (!graph) return;
    graph.ctx.resume?.();
    const { ctx } = graph;
    const now = ctx.currentTime;
    const stopTime = pulseHz ? Infinity : now + 0.8;
    const carrier = ctx.createOscillator();
    carrier.frequency.value = freq;
    const envelope = ctx.createGain();
    envelope.gain.value = 0;
    envelope.gain.setTargetAtTime(pulseHz ? 1 : 0.75, now, 0.005);
    let pulseOsc: OscillatorNode | undefined;
    if (pulseHz) {
      pulseOsc = ctx.createOscillator();
      pulseOsc.setPeriodicWave(graph.pulseWave);
      pulseOsc.frequency.value = pulseHz;
      const pulseGain = ctx.createGain();
      pulseGain.gain.value = 0.42;
      const pulseSum = ctx.createGain();
      pulseSum.gain.value = 0.54;
      pulseOsc.connect(pulseGain);
      pulseGain.connect(pulseSum.gain);
      carrier.connect(pulseSum);
      pulseSum.connect(envelope);
      pulseOsc.start(now);
    } else {
      carrier.connect(envelope);
      envelope.gain.setTargetAtTime(0, now + 0.58, 0.03);
    }
    envelope.connect(graph.soundInput);
    const active: ActiveSound = { oscillator: carrier, pulse: pulseOsc, envelope, stopTime };
    activeSoundRef.current = active;
    carrier.onended = () => {
      envelope.disconnect();
      if (activeSoundRef.current === active) activeSoundRef.current = null;
    };
    carrier.start(now);
    if (!pulseOsc) carrier.stop(stopTime);
  }, [loadAudio]);

  // Keep refs in sync + handle sound toggle
  useEffect(() => {
    soundOnRef.current = soundOn;
    const graph = audioRef.current;
    if (graph) {
      graph.soundOutput.gain.setTargetAtTime(soundOn ? 0.22 : 0, graph.ctx.currentTime, 0.005);
    }
    if (!soundOn) stopAll();
  }, [soundOn, stopAll]);

  useEffect(() => {
    exModeRef.current = exMode;
  }, [exMode]);

  // Phase-driven sounds: sustained alarm while deliberating, result chime when voted
  useEffect(() => {
    if (phase === "loading") {
      stopAll();
      if (soundOnRef.current) playSound(2200, exModeRef.current ? 30 : 10);
    } else if (phase === "voted" && result) {
      stopAll();
      if (soundOnRef.current) playSound(voteStatus === "resolve" ? 2000 : 3400);
    } else if (phase === "standby") {
      stopAll();
    }
  }, [phase, result, voteStatus, stopAll, playSound]);

  // All-reject emergency alarm: layered after the 3400Hz reject tone, fires once per result
  useEffect(() => {
    if (phase !== "voted" || !result || !allReject) return;
    if (alarmHandledRef.current === result) return;
    alarmHandledRef.current = result;
    if (!soundOnRef.current) return;

    const timers: number[] = [];
    // The 3400Hz reject tone starts in the phase effect above; layer the alarm right after it
    timers.push(window.setTimeout(() => {
      if (!soundOnRef.current) return;
      stopAll();
      playSound(2200, 15);
    }, 850));
    timers.push(window.setTimeout(() => {
      if (!soundOnRef.current) return;
      stopAll();
      playSound(1800, 15);
    }, 850 + 600));
    timers.push(window.setTimeout(() => {
      stopAll();
    }, 850 + 1200));
    return () => {
      timers.forEach(t => window.clearTimeout(t));
    };
  }, [phase, result, allReject, stopAll, playSound]);

  // Boot self-check animation duration (overlay fades out at 3.0s)
  useEffect(() => {
    const timer = setTimeout(() => setBooting(false), 3000);
    return () => clearTimeout(timer);
  }, []);

  // Randomized CODE only after hydration (keeps SSR and client render identical)
  useEffect(() => {
    setCode(100 + Math.floor(600 * Math.random()));
  }, []);

  // Boot self-check sounds (browsers may require autoplay permission; silently skipped if blocked)
  useEffect(() => {
    if (!booting) { stopAll(); return; }
    let cancelled = false;
    let scheduled = false;
    const timers: number[] = [];
    const add = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(() => { if (!cancelled) fn(); }, ms));
    };
    const schedule = () => {
      if (scheduled || cancelled) return;
      scheduled = true;
      add(() => { if (soundOnRef.current) playSound(1320); }, 80);
      add(() => { if (soundOnRef.current) playSound(1760); }, 480);
      add(() => { if (soundOnRef.current) playSound(1760); }, 830);
      add(() => { if (soundOnRef.current) playSound(1760); }, 1180);
      add(() => { if (soundOnRef.current) { stopAll(); playSound(2200, 20); } }, 1550);
      add(() => { stopAll(); if (soundOnRef.current) playSound(2000); }, 2250);
      add(() => { if (soundOnRef.current) playSound(2640); }, 2480);
    };
    const graph = loadAudio();
    if (graph) {
      const tryRun = () => {
        if (!cancelled && graph.ctx.state === "running") schedule();
      };
      if (graph.ctx.state === "running") tryRun();
      else graph.ctx.resume?.().then(tryRun).catch(() => {});
    }
    return () => {
      cancelled = true;
      timers.forEach(t => window.clearTimeout(t));
    };
  }, [booting, loadAudio, playSound, stopAll]);

  // Sync state attributes to <body> so body-level CSS animations apply
  useEffect(() => {
    document.body.dataset.status = phase;
    document.body.dataset.voteStatus = phase === "voted" ? voteStatus : "";
  }, [phase, voteStatus]);

  useEffect(() => {
    document.body.dataset.exMode = exMode ? "true" : "false";
  }, [exMode]);

  useEffect(() => {
    document.body.dataset.loading = booting ? "true" : "false";
  }, [booting]);

  // Load history when the panel opens (or after a new record is saved while it is open)
  useEffect(() => {
    if (!showHistory) return;
    let cancelled = false;
    setHistoryLoading(true);
    fetch("/api/history")
      .then(r => r.json())
      .then((data: { items?: HistoryItem[] }) => {
        if (cancelled) return;
        setHistoryItems(Array.isArray(data?.items) ? data.items : []);
      })
      .catch(() => {
        if (!cancelled) setHistoryItems([]);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => { cancelled = true; };
  }, [showHistory, historyVersion]);

  // Clear export feedback timers on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (pngTimerRef.current) window.clearTimeout(pngTimerRef.current);
    };
  }, []);

  // Close audio when tab is hidden (like reference)
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && audioRef.current) {
        activeSoundRef.current = null;
        audioRef.current.ctx.close();
        audioRef.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  async function runMagi(topicOverride?: string) {
    const inputTopic = (topicOverride ?? topic).trim();
    if (!inputTopic || busy) return;
    if (topicOverride !== undefined) setTopic(inputTopic);
    // Create/resume the AudioContext inside the click gesture so later phase sounds are allowed
    if (soundOnRef.current) {
      const graph = loadAudio();
      graph?.ctx.resume?.();
    }
    setPhase("loading");
    setError("");
    setResult(null);
    setExportMsg("");
    setCode(100 + Math.floor(600 * Math.random()));

    await new Promise(r => setTimeout(r, 800));
    setPhase("analyzing");

    try {
      const response = await fetch("/api/debate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: inputTopic, rule }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "MAGI system error");

      setPhase("voting");
      // 2-second decision countdown (inspired by the "2 seconds after consent" self-destruct sequence)
      setCountdown(2);
      await new Promise(r => setTimeout(r, 650));
      setCountdown(1);
      await new Promise(r => setTimeout(r, 650));
      setCountdown(0);
      await new Promise(r => setTimeout(r, 650));
      setCountdown(null);
      setResult(data);
      setPhase("voted");

      // Persist to history in the background: never blocks the UI, never changes phase
      fetch("/api/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })
        .then(res => {
          if (res.ok) setHistoryVersion(v => v + 1);
        })
        .catch(() => { /* history is best-effort */ });
    } catch (e) {
      setCountdown(null);
      setError(e instanceof Error ? e.message : "Unknown error");
      setPhase("standby");
    }
  }

  function resetAll() {
    setPhase("standby");
    setResult(null);
    setTopic("");
    setError("");
    setCountdown(null);
    setExportMsg("");
    setCopied(false);
    setPngDone(false);
    setCode(100 + Math.floor(600 * Math.random()));
  }

  function pickRandomTopic() {
    if (busy) return;
    const pool = RANDOM_TOPICS.filter(t => t !== topic);
    const next = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : RANDOM_TOPICS[0];
    setTopic(next);
  }

  function viewHistoryItem(item: HistoryItem) {
    setResult(item);
    setTopic(item.topic || "");
    setError("");
    setCountdown(null);
    setExportMsg("");
    setPhase("voted");
    setShowHistory(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function rerunHistoryItem(item: HistoryItem) {
    if (busy) return;
    const nextTopic = item.topic || "";
    if (!nextTopic.trim()) return;
    setShowHistory(false);
    resetAll();
    void runMagi(nextTopic);
  }

  async function deleteHistoryItem(id: string) {
    try {
      const res = await fetch(`/api/history?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) return;
      setHistoryItems(prev => prev.filter(it => it.id !== id));
    } catch {
      /* ignore network errors */
    }
  }

  async function clearHistory() {
    if (historyItems.length === 0) return;
    if (!window.confirm("确定要清空全部历史记录吗？此操作不可恢复。")) return;
    try {
      const res = await fetch("/api/history?all=1", { method: "DELETE" });
      if (res.ok) setHistoryItems([]);
    } catch {
      /* ignore network errors */
    }
  }

  async function copyMarkdown() {
    if (!result) return;
    const md = buildMarkdownReport(result);
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(md);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      // Fallback for non-secure contexts / older browsers
      try {
        const ta = document.createElement("textarea");
        ta.value = md;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setExportMsg("");
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      setExportMsg("复制失败，请手动选择报告文本复制。");
    }
  }

  async function saveReportPng() {
    if (!result || pngBusy) return;
    setPngBusy(true);
    setExportMsg("");
    try {
      // Let the "生成中..." label paint before the synchronous canvas work
      await new Promise<void>(resolve => window.setTimeout(resolve, 30));
      const canvas = renderReportCanvas(result);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("生成图片失败");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "MAGI-3-report.png";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPngDone(true);
      if (pngTimerRef.current) window.clearTimeout(pngTimerRef.current);
      pngTimerRef.current = window.setTimeout(() => setPngDone(false), 2000);
    } catch (e) {
      setExportMsg(e instanceof Error ? e.message : "导出图片失败");
    } finally {
      setPngBusy(false);
    }
  }

  return (
    <main className="eva-main">
      {/* NERV HUD radar background */}
      <div className="bg-hud" aria-hidden="true">
        <svg className="bg-hud-svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
          <g className="hud-ticks">
            {Array.from({ length: 72 }, (_, i) => {
              const angle = (i * 5 * Math.PI) / 180;
              const r1 = 520;
              const r2 = i % 6 === 0 ? 552 : 534;
              return (
                <line
                  key={i}
                  x1={(800 + Math.cos(angle) * r1).toFixed(2)}
                  y1={(500 + Math.sin(angle) * r1).toFixed(2)}
                  x2={(800 + Math.cos(angle) * r2).toFixed(2)}
                  y2={(500 + Math.sin(angle) * r2).toFixed(2)}
                  className={i % 6 === 0 ? "hud-tick major" : "hud-tick"}
                />
              );
            })}
          </g>
          <circle className="hud-ring hud-ring-1" cx="800" cy="500" r="500" />
          <circle className="hud-ring hud-ring-2" cx="800" cy="500" r="420" />
          <circle className="hud-ring hud-ring-3" cx="800" cy="500" r="300" />
          <circle className="hud-ring hud-ring-sweep" cx="800" cy="500" r="360" />
          <line className="hud-axis" x1="800" y1="60" x2="800" y2="940" />
          <line className="hud-axis" x1="160" y1="500" x2="1440" y2="500" />
          <g className="hud-corner-marks">
            <path d="M60 90 V60 H90" />
            <path d="M1540 90 V60 H1510" />
            <path d="M60 910 V940 H90" />
            <path d="M1540 910 V940 H1510" />
          </g>
        </svg>
        <div className="hud-label hud-tl">MAGI-01 // CENTRAL DOGMA</div>
        <div className="hud-label hud-tr">NERV HQ · TOKYO-3</div>
        <div className="hud-label hud-bl">35.7°N 139.5°E · SYNC 99.8%</div>
        <div className="hud-label hud-br">TICK {String(code).padStart(4, "0")} // {machineStatus}</div>
      </div>

      {/* LCL red tide background: only when all three cores reject */}
      {allReject && (
        <div className="bg-lcl" aria-hidden="true">
          <div className="bg-lcl-base" />
          <div className="lcl-cross-v" />
          <div className="lcl-cross-h" />
          {Array.from({ length: 16 }, (_, i) => (
            <span
              key={i}
              className="lcl-orb"
              style={{
                left: `${(i * 37 + 9) % 100}%`,
                width: `${2 + (i % 4)}px`,
                height: `${2 + (i % 4)}px`,
                animationDuration: `${5 + (i % 5)}s`,
                animationDelay: `${(i * 0.63) % 6}s`,
              }}
            />
          ))}
          <div className="bg-lcl-horizon" />
        </div>
      )}

      <div className="scanlines" />

      {/* Boot self-check overlay */}
      {booting && (
        <div className="boot-overlay" aria-hidden="true" onClick={() => setBooting(false)}>
          <div className="boot-frame">
            <div className="boot-top">
              <span>MAGI-01 // BOOT SEQUENCE</span>
              <span>NERV CENTRAL DOGMA · TOKYO-3</span>
            </div>
            <div className="boot-logo">
              <div className="boot-ring" />
              <div className="boot-ring-2" />
              <span>MAGI</span>
            </div>
            <div className="boot-cores">
              <div className="boot-core melchior"><i />MELCHIOR-1<b>LINK OK</b></div>
              <div className="boot-core balthasar"><i />BALTHASAR-2<b>LINK OK</b></div>
              <div className="boot-core casper"><i />CASPER-3<b>LINK OK</b></div>
            </div>
            <div className="boot-log">
              <p style={{ animationDelay: "0.10s" }}>SYSTEM BOOT ............... START</p>
              <p style={{ animationDelay: "0.50s" }}>MELCHIOR-1 / LOGIC ........ ONLINE</p>
              <p style={{ animationDelay: "0.85s" }}>BALTHASAR-2 / REALITY ..... ONLINE</p>
              <p style={{ animationDelay: "1.20s" }}>CASPER-3 / HUMANITY ....... ONLINE</p>
              <p style={{ animationDelay: "1.55s" }}>A-10 NERVE LINK ........... SYNC 99.8%</p>
              <p style={{ animationDelay: "1.90s" }}>HARMONICS CHECK ........... PASS</p>
              <p style={{ animationDelay: "2.25s" }} className="boot-ok">ALL SYSTEMS NOMINAL</p>
            </div>
            <div className="boot-progress"><i /></div>
            <div className="boot-online">SYSTEM ONLINE</div>
            <div className="boot-skip">CLICK TO SKIP</div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="eva-header">
        <h1>提訴</h1>
        <div className="magi-title">
          <span className="sys-name">MAGI-3</span>
          <span className="sys-status" data-result={phase === "voted" ? voteStatus : ""}>
            MAGI-01 // {machineStatus}
          </span>
        </div>
        <h1>決議</h1>
      </header>

      {/* Control bar */}
      <div className="config-bar">
        <span className="bar-label">PROTOCOL // ANALYZE → DEBATE → VOTE</span>
        <div className="bar-controls">
          <button
            type="button"
            className="bar-ctl"
            onClick={() => setRule(r => (r === "majority" ? "unanimous" : "majority"))}
            title="多数决：2/3 通过；全员一致：特别决议，一核反对即一票否决"
          >
            RULE <b>{rule === "majority" ? "多数决 2/3" : "全员一致"}</b>
          </button>
          <button
            type="button"
            className="bar-ctl"
            onClick={() => setSoundOn(v => !v)}
            title="音效开关"
          >
            SOUND <b>{soundOn ? "ON" : "OFF"}</b>
          </button>
          <button
            type="button"
            className="bar-ctl"
            onClick={() => setShowHistory(v => !v)}
            title="決議記録"
          >
            HISTORY <b>{showHistory ? "ON" : "OFF"}</b>
          </button>
          <button
            type="button"
            className="bar-ctl"
            onClick={() => setShowConfig(v => !v)}
            title="三核心 API 配置"
          >
            ⚙ CONFIG <b>{showConfig ? "ON" : "OFF"}</b>
          </button>
        </div>
      </div>

      {/* API Config Panel */}
      {showConfig && (
        <section className="api-config-panel">
          <div className="api-config-header">
            <h3>⚙ API 配置 / API CONFIGURATION</h3>
            <p>为三个 MAGI 核心分别配置 AI 模型。每个核心可以使用不同的模型和供应商。</p>
          </div>

          {/* Quick presets */}
          <div className="preset-bar">
            <span className="preset-label">快速填入：</span>
            {PRESETS.map(p => (
              <button key={p.label} className="preset-btn" onClick={() => applyPreset(p)} type="button">
                {p.label}
              </button>
            ))}
          </div>

          {/* Three core config forms */}
          <div className="core-configs">
            {AGENTS.map(agent => {
              const coreId = agent.id as keyof ApiConfig;
              const coreTest = testResults?.[agent.id];
              return (
                <div className="core-config-card" key={agent.id} style={{ borderLeftColor: agent.color }}>
                  <div className="core-config-title">
                    <span className="core-dot" style={{ background: agent.color }} />
                    <b>{agent.name}</b>
                    <small>{agent.label}</small>
                    {testing ? (
                      <span className="core-test-state testing">TESTING...</span>
                    ) : coreTest ? (
                      <span className={`core-test-state ${coreTest.ok ? "ok" : "fail"}`}>
                        {coreTest.ok ? "LINK OK" : "FAILED"}
                      </span>
                    ) : null}
                  </div>
                  <label>
                    <span>API 地址 (Base URL)</span>
                    <input
                      type="text"
                      placeholder="https://api.example.com/v1"
                      value={apiConfig[coreId].baseUrl}
                      onChange={e => updateCore(coreId, "baseUrl", e.target.value)}
                    />
                  </label>
                  <label>
                    <span>API Key</span>
                    <input
                      type={revealKeys ? "text" : "password"}
                      placeholder={savedKeys[agent.id] ? "已保存，留空保持不变" : "sk-..."}
                      value={apiConfig[coreId].apiKey}
                      onChange={e => updateCore(coreId, "apiKey", e.target.value)}
                    />
                  </label>
                  <label>
                    <span>模型 ID (Model)</span>
                    <input
                      type="text"
                      placeholder="deepseek-chat"
                      value={apiConfig[coreId].model}
                      onChange={e => updateCore(coreId, "model", e.target.value)}
                    />
                  </label>
                  {!testing && coreTest && !coreTest.ok && (
                    <p className="core-test-error">✗ {coreTest.message}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="api-config-footer">
            <div className="panel-toggles">
              <label className="reveal-toggle">
                <input
                  type="checkbox"
                  checked={revealKeys}
                  onChange={e => setRevealKeys(e.target.checked)}
                />
                显示 API Key
              </label>
              <label className="reveal-toggle" title="表决时加快闪烁频率">
                <input
                  type="checkbox"
                  checked={exMode}
                  onChange={e => setExMode(e.target.checked)}
                />
                EX_MODE 快速闪烁
              </label>
            </div>
            <div className="config-actions">
              {configMsg && <span className={`config-msg ${configMsg.startsWith("✓") ? "ok" : "err"}`}>{configMsg}</span>}
              <button className="test-config-btn" onClick={testConnections} disabled={testing || configSaving} type="button">
                {testing ? "测试中..." : "🔌 测试连接"}
              </button>
              <button className="save-config-btn" onClick={saveConfig} disabled={configSaving || testing}>
                {configSaving ? "保存中..." : "💾 保存配置"}
              </button>
            </div>
          </div>
          <p className="config-hint">
            提示：API 地址以 <code>/v1</code> 结尾，不要加 <code>/chat/completions</code>。三个核心可以使用相同的模型，也可以各不相同。
          </p>
        </section>
      )}

      {/* History Panel */}
      {showHistory && (
        <section className="api-config-panel history-panel">
          <div className="history-header">
            <div>
              <h3>📜 HISTORY / 決議記録</h3>
              <p>每次 MAGI 決議的结果会自动保存在本机，最多保留 50 条。</p>
            </div>
            <button
              className="history-clear-btn"
              type="button"
              onClick={clearHistory}
              disabled={historyLoading || historyItems.length === 0}
            >
              清空全部
            </button>
          </div>
          {historyLoading ? (
            <p className="history-empty">LOADING / 读取中...</p>
          ) : historyItems.length === 0 ? (
            <p className="history-empty">NO RECORDS / 暂无记录</p>
          ) : (
            <ul className="history-list">
              {historyItems.map(item => (
                <li className="history-item" key={item.id}>
                  <div className="history-item-main">
                    <div className="history-item-top">
                      <span className="history-time">{formatHistoryTime(item.createdAt)}</span>
                      <span className={`history-badge ${item.resolution === "approve" ? "approve" : "reject"}`}>
                        {item.verdict || "—"}
                      </span>
                      <span className="history-rule">{item.rule === "unanimous" ? "全員一致" : "多数決 2/3"}</span>
                      <span className="history-votes" title="三核票型（支=支持 / 反=反对）">{voteSummary(item)}</span>
                    </div>
                    <p className="history-topic" title={item.topic}>{truncateText(item.topic || "", 40)}</p>
                  </div>
                  <div className="history-actions">
                    <button type="button" onClick={() => viewHistoryItem(item)}>查看</button>
                    <button type="button" onClick={() => rerunHistoryItem(item)} disabled={busy}>重跑</button>
                    <button type="button" onClick={() => deleteHistoryItem(item.id)}>删除</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* MAGI Display */}
      <div className="magi-display">
        <div className="magi-logo">MAGI</div>
        <div className="magi-list">
          {AGENTS.map(a => (
            <div
              key={a.id}
              className={`magi-item ${a.id}`}
              data-vote={phase === "voted" ? agentVotes[a.id] || "" : ""}
            >
              <h3>{a.name.replace(/-.*$/, "")}</h3>
              <h2></h2>
            </div>
          ))}
        </div>
        <div className="vote-status"></div>
        {phase === "voting" && countdown !== null && (
          <div className="countdown">決議確定まで <b>{String(countdown).padStart(2, "0")}</b></div>
        )}
      </div>

      {/* Input Section */}
      {phase !== "voted" && (
        <section className="input-section">
          <div className="input-label">
            <span className="input-label-text"><span className="diamond">◆</span> SUBJECT / 议题内容</span>
            <button
              type="button"
              className="random-topic-btn"
              onClick={pickRandomTopic}
              disabled={busy}
              title="从内置议题中随机选一条填入"
            >
              ◇ 使徒随机议题
            </button>
          </div>
          <textarea
            value={topic}
            onChange={e => setTopic(e.target.value)}
            placeholder={"例如：我是否应该辞去目前的工作，投入一个创业项目？\n\n尽量提供背景、目标与限制条件，MAGI 将据此进行多角度分析。"}
            rows={4}
            disabled={busy}
          />
          <div className="input-footer">
            <span className="char-count">{topic.length} CHARACTERS</span>
            <button
              className="initiate-button"
              onClick={() => runMagi()}
              disabled={busy || !topic.trim()}
            >
              <span>{busy ? "CORES RUNNING..." : "▶ INITIATE MAGI"}</span>
              <b className="arrow">→</b>
            </button>
          </div>
          <div className="phase-bar">
            <div>
              <span className={`phase-dot ${busy ? "active" : ""}`} />
              {phase === "loading"
                ? "INITIALIZING THREE CORES"
                : phase === "analyzing"
                  ? "PARALLEL ANALYSIS IN PROGRESS"
                  : phase === "voting"
                    ? "CONSENSUS CALCULATION"
                    : "SYSTEM STANDBY"}
            </div>
            <span>NERV // TOKYO-3</span>
          </div>
          {error && <div className="error-box">SYSTEM ERROR // {error}</div>}
        </section>
      )}

      {/* Results */}
      {phase === "voted" && result && (
        <section className="results-section">
          <div className="verdict-panel">
            {easterBanner && (
              <div className={`eva-easter-banner ${easterBanner.includes("SELF-DESTRUCT") ? "critical" : ""}`}>
                {easterBanner}
              </div>
            )}
            <div className="verdict-kicker">FINAL CONSENSUS / 最終結論</div>
            <h2>{result.verdict}</h2>
            <p>{result.recommendation}</p>
            <div className="consensus-row">
              <span>CONSENSUS</span>
              <b>{result.consensus}</b>
            </div>
            <div className="consensus-row">
              <span>VOTING RULE</span>
              <b>{result.rule === "unanimous" ? "全員一致（特別決議）" : "多数決（2/3）"}</b>
            </div>
            {result.rule === "unanimous" && result.vetoBy && result.vetoBy.length > 0 && (
              <div className="consensus-row veto-row">
                <span>VETO</span>
                <b>{result.vetoBy.join("、")} 一票否決</b>
              </div>
            )}
          </div>

          <div className="agent-results">
            {(result.agents || []).map(a => (
              <article className="agent-result" key={a.id}>
                <div className="result-head">
                  <div>
                    <small>{String(a.id || "").toUpperCase()} / CORE OUTPUT</small>
                    <h3>{a.name}</h3>
                  </div>
                  <div className="vote">
                    {a.vote || "—"}
                    <small>VOTE</small>
                  </div>
                </div>
                {a.stances && hasStance(a.stances) && (
                  <div className="stance-timeline">
                    <span className="stance-label">立場：</span>
                    <span className={`stance-chip ${stanceTone(a.stances.initial)}`}>{stanceDisplay(a.stances.initial)}</span>
                    <span className="stance-arrow">→</span>
                    <span className={`stance-chip ${stanceTone(a.stances.critique)}`}>{stanceDisplay(a.stances.critique)}</span>
                    <span className="stance-arrow">→</span>
                    <span className={`stance-chip ${stanceTone(a.stances.final)}`}>{stanceDisplay(a.stances.final)}</span>
                    {stanceChanged(a.stances) && <span className="stance-change">立場変更</span>}
                  </div>
                )}
                <h4>INITIAL ANALYSIS</h4>
                <p>{a.initial}</p>
                <h4>CROSS-EXAMINATION</h4>
                <p>{a.critique}</p>
                <div className="confidence">
                  CONFIDENCE <b>{Number(a.confidence) || 0}%</b>
                  <span>
                    <i style={{ width: `${Math.max(0, Math.min(100, Number(a.confidence) || 0))}%` }} />
                  </span>
                </div>
              </article>
            ))}
          </div>

          <div className="two-reports">
            <article>
              <h3>▲ KEY AGREEMENTS</h3>
              <p>{result.consensus}</p>
            </article>
            <article>
              <h3>▼ REMAINING DISAGREEMENTS</h3>
              <p>{result.disagreement}</p>
            </article>
          </div>

          <div className="result-actions">
            <button
              className="action-button"
              type="button"
              onClick={saveReportPng}
              disabled={pngBusy}
            >
              {pngBusy ? "生成中..." : pngDone ? "已保存 ✓" : "保存报告 PNG"}
            </button>
            <button className="action-button" type="button" onClick={copyMarkdown}>
              {copied ? "已复制 ✓" : "复制 Markdown"}
            </button>
            <button className="action-button reset-button" type="button" onClick={resetAll}>
              ↺ RESET
            </button>
          </div>
          {exportMsg && <div className="export-msg">{exportMsg}</div>}
        </section>
      )}

      {/* Footer */}
      <footer className="eva-footer">
        <span>NERV / MAGI-3 DECISION SUPPORT SYSTEM</span>
        <span>NOT AN AUTONOMOUS AUTHORITY · HUMAN REVIEW REQUIRED</span>
        <span>BUILD 0.1.0</span>
      </footer>
    </main>
  );
}
