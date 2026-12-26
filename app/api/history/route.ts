import { NextResponse } from "next/server";
import { readFile, writeFile } from "fs/promises";
import { join } from "path";
import { randomUUID } from "crypto";

export const runtime = "nodejs";

const HISTORY_PATH = join(process.cwd(), "magi-history.json");
const MAX_ITEMS = 50;
const MAX_ENTRY_CHARS = 120000;

type Stances = { initial: string; critique: string; final: string };
type HistoryAgent = {
  id: string;
  name: string;
  role: string;
  initial: string;
  critique: string;
  vote: string;
  confidence: number;
  stances?: Stances;
};
type HistoryItem = {
  id: string;
  createdAt: string;
  topic: string;
  agents: HistoryAgent[];
  verdict: string;
  consensus: string;
  disagreement: string;
  recommendation: string;
  rule: "majority" | "unanimous";
  resolution: "approve" | "reject";
  vetoBy: string[];
  rounds: string[];
  durationMs: number;
};

// Serialize read-modify-write operations so concurrent requests can't drop entries.
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

async function readItems(): Promise<HistoryItem[]> {
  try {
    const raw = await readFile(HISTORY_PATH, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((it): it is HistoryItem => !!it && typeof it === "object" && typeof (it as { id?: unknown }).id === "string");
  } catch {
    // Missing or unreadable file is treated as an empty history.
    return [];
  }
}

function sortNewestFirst(items: HistoryItem[]): HistoryItem[] {
  return [...items].sort((a, b) => {
    const ta = Date.parse(a.createdAt || "");
    const tb = Date.parse(b.createdAt || "");
    if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
    return tb - ta;
  });
}

function sanitizeAgent(raw: unknown): HistoryAgent | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const id = asString(a.id);
  const name = asString(a.name);
  if (!id || !name) return null;
  const agent: HistoryAgent = {
    id,
    name,
    role: asString(a.role),
    initial: asString(a.initial),
    critique: asString(a.critique),
    vote: asString(a.vote),
    confidence: typeof a.confidence === "number" && Number.isFinite(a.confidence) ? a.confidence : 0,
  };
  if (a.stances && typeof a.stances === "object") {
    const s = a.stances as Record<string, unknown>;
    agent.stances = {
      initial: asString(s.initial) || "未表态",
      critique: asString(s.critique) || "未表态",
      final: asString(s.final) || "未表态",
    };
  }
  return agent;
}

export async function GET() {
  try {
    const items = sortNewestFirst(await readItems());
    return NextResponse.json({ items });
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取历史记录失败。";
    return NextResponse.json({ items: [], error: message });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "请求格式不正确。" }, { status: 400 });
    }

    const topic = asString(body.topic).trim();
    const verdict = asString(body.verdict).trim();
    const agents = Array.isArray(body.agents)
      ? body.agents.map(sanitizeAgent).filter((a): a is HistoryAgent => a !== null)
      : [];
    if (!topic || !verdict || agents.length === 0) {
      return NextResponse.json({ error: "缺少必要字段（topic / agents / verdict）。" }, { status: 400 });
    }

    const resolution: "approve" | "reject" =
      body.resolution === "approve"
        ? "approve"
        : body.resolution === "reject"
          ? "reject"
          : verdict.includes("通过") || verdict.includes("支持") || verdict.includes("承認")
            ? "approve"
            : "reject";

    const item: HistoryItem = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      topic: topic.slice(0, 8000),
      agents,
      verdict: verdict.slice(0, 500),
      consensus: asString(body.consensus),
      disagreement: asString(body.disagreement),
      recommendation: asString(body.recommendation),
      rule: body.rule === "unanimous" ? "unanimous" : "majority",
      resolution,
      vetoBy: asStringArray(body.vetoBy),
      rounds: asStringArray(body.rounds),
      durationMs: typeof body.durationMs === "number" && Number.isFinite(body.durationMs) ? body.durationMs : 0,
    };

    if (JSON.stringify(item).length > MAX_ENTRY_CHARS) {
      return NextResponse.json({ error: "单条记录内容过大，无法保存。" }, { status: 413 });
    }

    const saved = await enqueue(async () => {
      const items = await readItems();
      const next = [item, ...items.filter(it => it.id !== item.id)].slice(0, MAX_ITEMS);
      await writeFile(HISTORY_PATH, JSON.stringify(next, null, 2), "utf-8");
      return item;
    });

    return NextResponse.json({ success: true, item: saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : "保存历史记录失败。";
    return NextResponse.json({ error: `写入历史记录失败：${message}` }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const clearAll = searchParams.get("all") === "1";
    const id = searchParams.get("id") || "";
    if (!clearAll && !id) {
      return NextResponse.json({ error: "缺少 id 或 all=1 参数。" }, { status: 400 });
    }

    await enqueue(async () => {
      const items = await readItems();
      const next = clearAll ? [] : items.filter(it => it.id !== id);
      await writeFile(HISTORY_PATH, JSON.stringify(next, null, 2), "utf-8");
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除历史记录失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
