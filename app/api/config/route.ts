import { NextResponse } from "next/server";
import { readFile, writeFile } from "fs/promises";
import { join } from "path";

export const runtime = "nodejs";

const CONFIG_PATH = join(process.cwd(), "magi-config.json");

const DEFAULT_CONFIG = {
  melchior: { baseUrl: "", apiKey: "", model: "" },
  balthasar: { baseUrl: "", apiKey: "", model: "" },
  casper: { baseUrl: "", apiKey: "", model: "" },
};

export async function GET() {
  try {
    const raw = await readFile(CONFIG_PATH, "utf-8");
    const config = JSON.parse(raw);
    // Never send stored keys back to the browser; only report whether one exists
    const masked: Record<string, { baseUrl: string; apiKey: string; model: string; _hasKey: boolean }> = {};
    for (const key of Object.keys(config)) {
      masked[key] = {
        baseUrl: config[key]?.baseUrl || "",
        model: config[key]?.model || "",
        apiKey: "",
        _hasKey: Boolean(config[key]?.apiKey),
      };
    }
    return NextResponse.json(masked);
  } catch {
    return NextResponse.json(DEFAULT_CONFIG);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    let existing: Record<string, { apiKey?: string }> = {};
    try {
      existing = JSON.parse(await readFile(CONFIG_PATH, "utf-8"));
    } catch { /* no existing config */ }

    const config: Record<string, { baseUrl: string; apiKey: string; model: string }> = {};

    for (const core of ["melchior", "balthasar", "casper"]) {
      const c = body[core];
      if (!c || typeof c.baseUrl !== "string" || typeof c.apiKey !== "string" || typeof c.model !== "string") {
        return NextResponse.json({ error: `核心 ${core} 的配置格式不正确。` }, { status: 400 });
      }
      const submittedKey = c.apiKey.trim();
      config[core] = {
        baseUrl: c.baseUrl.trim().replace(/\/+$/, ""),
        // Empty key means "keep the stored one" so saving other fields doesn't wipe keys
        apiKey: submittedKey || existing[core]?.apiKey || "",
        model: c.model.trim(),
      };
    }

    await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");
    return NextResponse.json({ success: true, message: "配置已保存。" });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "保存配置失败。" },
      { status: 500 }
    );
  }
}
