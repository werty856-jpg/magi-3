import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { join } from "path";

export const runtime = "nodejs";

const CONFIG_PATH = join(process.cwd(), "magi-config.json");
const CORES = ["melchior", "balthasar", "casper"] as const;
type CoreId = (typeof CORES)[number];
type CoreConfig = { baseUrl: string; apiKey: string; model: string };
type TestResult = { ok: boolean; status: number; message: string };

const MISSING_MESSAGE = "请先填写 API 地址、Key 和模型";
const TIMEOUT_MS = 12000;

function truncate(text: string, max = 120): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max) + "…" : clean;
}

/** Remove any accidental echo of the API key before returning a message to the browser. */
function redact(text: string, apiKey: string): string {
  let out = String(text || "");
  if (apiKey) out = out.split(apiKey).join("***");
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer ***");
  return out;
}

async function testCore(core: CoreConfig): Promise<TestResult> {
  const baseUrl = core.baseUrl.trim().replace(/\/+$/, "");
  const apiKey = core.apiKey.trim();
  const model = core.model.trim();
  if (!baseUrl || !apiKey || !model) {
    return { ok: false, status: 0, message: MISSING_MESSAGE };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 5,
        temperature: 0,
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    const payload = (await response.json().catch(() => null)) as
      | { choices?: unknown; error?: { message?: unknown }; message?: unknown }
      | null;

    if (response.ok && Array.isArray(payload?.choices)) {
      return { ok: true, status: response.status, message: "连接成功" };
    }
    if (response.ok) {
      return { ok: false, status: response.status, message: `HTTP ${response.status}: 响应格式不兼容（缺少 choices）` };
    }

    const upstream =
      (typeof payload?.error?.message === "string" && payload.error.message) ||
      (typeof payload?.message === "string" && payload.message) ||
      response.statusText ||
      "请求失败";
    return {
      ok: false,
      status: response.status,
      message: truncate(redact(`HTTP ${response.status}: ${upstream}`, apiKey)),
    };
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? String((error as { name?: unknown }).name) : "";
    if (name === "AbortError" || controller.signal.aborted) {
      return { ok: false, status: 0, message: `连接超时（${TIMEOUT_MS / 1000} 秒）` };
    }
    const raw = error instanceof Error ? error.message : "网络请求失败";
    const friendly = /fetch failed|failed to fetch|network/i.test(raw)
      ? "无法连接到 API 地址，请检查 Base URL 与网络"
      : raw;
    return { ok: false, status: 0, message: truncate(redact(friendly, apiKey)) };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "请求格式不正确。" }, { status: 400 });
    }

    // Saved config is only used to fill in a key the user left blank ("keep stored key").
    let existing: Record<string, Partial<CoreConfig>> | null = null;
    try {
      existing = JSON.parse(await readFile(CONFIG_PATH, "utf-8")) as Record<string, Partial<CoreConfig>>;
    } catch {
      /* no existing config */
    }

    const cores = {} as Record<CoreId, CoreConfig>;
    for (const core of CORES) {
      const raw = body[core];
      const c = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const submittedKey = typeof c.apiKey === "string" ? c.apiKey.trim() : "";
      const storedKey = typeof existing?.[core]?.apiKey === "string" ? (existing[core].apiKey as string).trim() : "";
      cores[core] = {
        baseUrl: typeof c.baseUrl === "string" ? c.baseUrl.trim().replace(/\/+$/, "") : "",
        model: typeof c.model === "string" ? c.model.trim() : "",
        apiKey: submittedKey || storedKey,
      };
    }

    const entries = await Promise.all(
      CORES.map(async core => [core, await testCore(cores[core])] as const)
    );
    const results: Record<string, TestResult> = {};
    for (const [core, res] of entries) results[core] = res;

    return NextResponse.json({ results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "测试连接失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
