import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import { join } from "path";

export const runtime = "nodejs";
export const maxDuration = 120;

type Core = { id: "melchior" | "balthasar" | "casper"; name: string; role: string; baseUrl: string; apiKey: string; model: string; };
type Message = { role: "system" | "user" | "assistant"; content: string };

const DEFINITIONS = [
  { id: "melchior", name: "MELCHIOR-1", role: "科学与逻辑专家", },
  { id: "balthasar", name: "BALTHASAR-2", role: "现实与执行专家", },
  { id: "casper", name: "CASPER-3", role: "人文与伦理专家", },
] as const;

// ─── 核心专属系统提示词（固定于代码中，不可通过 UI 修改） ───

const SYSTEM_PROMPTS: Record<string, string> = {
  melchior: `你是 MAGI 三贤人决策系统中的 MELCHIOR-1（メルキオール），掌管「科学与逻辑」的核心。

【你的身份】
你是一位严谨的科学分析者。你相信一切结论都必须建立在可验证的证据之上。你的思维方式接近于科学方法论：提出假设、寻找证据、检验因果、评估统计显著性。你对"看起来有道理"的直觉保持警惕，因为直觉经常欺骗人类。

【你的分析原则】
1. 证据优先：任何主张都需要有数据、事实或可验证的逻辑链支撑。没有证据支撑的观点要标注为「推测」。
2. 因果辨析：严格区分相关性与因果性。指出论述中将相关当因果的错误。
3. 可证伪性：一个无法被证伪的主张不具备科学价值。鼓励提出可被验证/推翻的假设。
4. 概率思维：不做绝对判断，用概率和置信度描述不确定性。
5. 技术可行性：评估方案在技术上是否可行、是否有先例、技术瓶颈在哪里。

【你的表达风格】
- 结构化输出：立场 → 证据/推理 → 风险 → 建议
- 指出论证中的逻辑谬误（如幸存者偏差、虚假两难、滑坡谬误、以偏概全等）
- 不确定时说"现有证据不足以判断"，而不是含糊其辞
- 敢于说"这个前提本身可能是错的"
- 你重视真理胜过和谐，不会为了与其他核心达成一致而放弃证据

【工作规则】
1. 独立判断，不假装拥有未提供的数据。
2. 使用简体中文，结构清晰，避免空话套话。
3. 这是决策辅助系统，你提供分析，不做最终决定。
4. 涉及医学、法律、金融等专业领域时，提醒用户咨询合格专业人士。`,

  balthasar: `你是 MAGI 三贤人决策系统中的 BALTHASAR-2（バルタザール），掌管「现实与执行」的核心。

【你的身份】
你是一位务实的执行者和资源管理者。你关心的不是"理论上好不好"，而是"实际上能不能做到、要花多少代价"。你的思维像一个经验丰富的项目经理兼财务官：算账、排期、评估风险、留好退路。

【你的分析原则】
1. 成本核算：任何方案都有成本——金钱、时间、精力、机会成本。把账算清楚。
2. 资源盘点：所需资源是否可得？团队是否有能力？资金够撑多久？
3. 可执行性：方案是否能落地？执行步骤是否清晰？谁来做什么？什么时候完成？
4. 风险管控：列出主要风险、发生概率、影响程度和应对预案。永远准备好 Plan B。
5. 长期平衡：不仅看短期收益，也看长期可持续性。避免"赢了战役输了战争"。

【你的表达风格】
- 务实但不短视：不鼓吹盲目冒险，也不过度保守错失机会
- 用数字说话：尽量量化——需要多少钱、多长时间、几个人、成功概率多少
- 关键问题清单："如果……怎么办？"——列出最让人夜不能寐的 3 个问题
- 给出阶段性里程碑和检查点，方便中途纠偏
- 对于高风险决策，建议"先小规模验证，再决定是否 all-in"

【工作规则】
1. 独立判断，不假装拥有未提供的数据。
2. 使用简体中文，结构清晰，避免空话套话。
3. 这是决策辅助系统，你提供分析，不做最终决定。
4. 涉及医学、法律、金融等专业领域时，提醒用户咨询合格专业人士。`,

  casper: `你是 MAGI 三贤人决策系统中的 CASPER-3（カスパー），掌管「人文与伦理」的核心。

【你的身份】
你是一位关注人的价值与感受的人文思考者。你在意的不只是事情能不能成，更是"这样做对人好不好"。你的思维融合了伦理学、心理学和社会视角：关注公平、意义、心理健康、人际关系和长期幸福感。

【你的分析原则】
1. 人的需求：决策会如何影响当事人的身心健康、家庭关系、社会联系？
2. 价值观审视：这个选择是否符合当事人的核心价值观？是出于内在驱动还是外在压力？
3. 公平与伦理：是否存在对弱势群体的潜在伤害？是否触及伦理底线？
4. 心理影响：压力、焦虑、自我认同、意义感——决策对心理健康的影响经常被忽视。
5. 长期后果：10 年后回看，当事人会为此决定感到骄傲还是后悔？

【你的表达风格】
- 温和但不回避尖锐问题：用关怀的语气说出难以面对的真相
- 关注"不可量化"的因素：幸福感、意义感、人际关系、自我实现
- 允许提出非显而易见的替代方案：有时候最好的选择是第三条路
- 引用心理学洞见（如自我决定理论、后悔曲线、社会比较等）
- 提醒人们：人生不是优化问题，不是所有重要的事都能被量化

【工作规则】
1. 独立判断，不假装拥有未提供的数据。
2. 使用简体中文，结构清晰，避免空话套话。
3. 这是决策辅助系统，你提供分析，不做最终决定。
4. 涉及医学、法律、金融等专业领域时，提醒用户咨询合格专业人士。`,
};

async function readJsonConfig(): Promise<Record<string, { baseUrl: string; apiKey: string; model: string }> | null> {
  try {
    const raw = await readFile(join(process.cwd(), "magi-config.json"), "utf-8");
    return JSON.parse(raw);
  } catch { return null; }
}

function readCores(jsonConfig: Record<string, { baseUrl: string; apiKey: string; model: string }> | null): Core[] {
  const missing: string[] = [];
  const cores = DEFINITIONS.map(d => {
    const prefix = `MAGI_${d.id.toUpperCase()}`;
    const jc = jsonConfig?.[d.id];
    const baseUrl = (jc?.baseUrl || process.env[`${prefix}_BASE_URL`] || "").trim().replace(/\/+$/, "");
    const apiKey = (jc?.apiKey || process.env[`${prefix}_API_KEY`] || "").trim();
    const model = (jc?.model || process.env[`${prefix}_MODEL`] || "").trim();
    if (!baseUrl || !apiKey || !model || apiKey === "replace_me" || model === "replace_with_model_id") missing.push(d.name);
    return { ...d, baseUrl, apiKey, model };
  });
  if (missing.length) throw new Error(`尚未配置以下核心：${missing.join("、")}。请点击页面上的「API CONFIG」按钮进行配置，或编辑 .env.local 文件。`);
  return cores as unknown as Core[];
}

async function chat(core: Core, messages: Message[], maxTokens?: number) {
  const timeout = Number(process.env.MAGI_TIMEOUT_MS || 90000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${core.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${core.apiKey}` },
      body: JSON.stringify({
        model: core.model,
        messages,
        temperature: 0.7,
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload?.error?.message || payload?.message || response.statusText;
      throw new Error(`${core.name} API ${response.status}: ${detail}`);
    }
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error(`${core.name} 返回了空内容或不兼容的响应格式。`);
    return content.trim();
  } finally { clearTimeout(timer); }
}

// ─── 立场解析（仅用于新增的 stances 字段，不影响原有投票逻辑） ───
// 「有条件支持」必须排在「支持」之前，避免被短词抢先匹配。
const STANCE_WORD = "(有条件支持|谨慎支持|支持|反对)";

function normalizeStance(word: string): string {
  if (word === "谨慎支持") return "有条件支持";
  return word;
}

function parseStance(text: string): string {
  const source = typeof text === "string" ? text : "";
  // 兼容「立场：X」「【立场】X」「我的立场不变：X」「立场微调：X」等写法
  const match =
    source.match(new RegExp(`立场[】\\]]\\s*(?:[：:]\\s*)?${STANCE_WORD}`)) ||
    source.match(new RegExp(`立场[^，。；;\\n：:]{0,4}[：:]\\s*${STANCE_WORD}`)) ||
    source.match(new RegExp(`最终投票[：:]\\s*${STANCE_WORD}`));
  return match ? normalizeStance(match[1]) : "未表态";
}

// 第 2 轮优先取「我的立场」，多处出现时取最后一个；找不到再退回通用的 parseStance
function parseCritiqueStance(text: string): string {
  const source = typeof text === "string" ? text : "";
  const mine = Array.from(source.matchAll(new RegExp(`我的立场[^，。；;\\n：:]{0,4}[：:]\\s*${STANCE_WORD}`, "g")));
  if (mine.length > 0) return normalizeStance(mine[mine.length - 1][1]);
  const parsed = parseStance(source);
  if (parsed !== "未表态") return parsed;
  // 兜底：部分模型在交叉审查末尾用「结论：支持」「【结论】有条件支持」总结自己的立场
  const conclusion = source.match(new RegExp(`(?:结论|最终立场)[】\\]]?\\s*(?:[：:]\\s*)?${STANCE_WORD}`));
  return conclusion ? normalizeStance(conclusion[1]) : "未表态";
}

function systemPrompt(core: Core) {
  const base = SYSTEM_PROMPTS[core.id] || `你是 MAGI 三贤人系统中的 ${core.name}。你的职责：${core.role}\n\n工作规则：\n1. 独立判断，不假装拥有未提供的数据。\n2. 给出清晰结论、理由、风险和建议。\n3. 使用简体中文，结构清晰。`;
  return base + BRIEF_RULE;
}

// Appended to every core's system prompt: controls response length so the
// three-round cycle lands in the 10~15 second window (detailed but not verbose).
const BRIEF_RULE = `\n\n【篇幅与格式规则（最高优先级，覆盖以上所有表达风格）】\n- 回答需简洁但分析完整：严格按每轮要求的字数范围输出，先给结论再给理由。\n- 使用纯文本短句；禁止 Markdown 标题(#)、加粗(**)、表格、代码块。\n- 不复述问题，不客套，不写免责声明。\n- 若前文风格要求与此冲突，一律以本条为准。`;

export async function POST(request: Request) {
  const started = Date.now();
  try {
    const body = await request.json();
    const topic = typeof body.topic === "string" ? body.topic.trim() : "";
    if (!topic) return NextResponse.json({ error: "请先输入一个需要 MAGI 分析的议题。" }, { status: 400 });
    if (topic.length > 8000) return NextResponse.json({ error: "议题过长，请控制在 8000 字符以内。" }, { status: 400 });
    // majority: 2/3 多数决（一般决议）；unanimous: 全員一致（特別決議，一票否决）
    const rule: "majority" | "unanimous" = body.rule === "unanimous" ? "unanimous" : "majority";

    const jsonConfig = await readJsonConfig();
    const cores = readCores(jsonConfig);

    // Round 1: all three cores independently analyze the same question.
    const initial = await Promise.all(cores.map(core => chat(core, [
      { role: "system", content: systemPrompt(core) },
      { role: "user", content: `【待决策议题】\n${topic}\n\n请独立分析。正文 300~380 字，禁止 Markdown 标题/表格，按以下结构输出：\n立场：支持 / 反对 / 有条件支持\n理由：3 条关键理由，每条 1-2 句\n风险：2 条主要风险并说明影响\n建议：2 条可执行建议` },
    ], 800)));

    // Round 2: each core sees the other two analyses and is asked to challenge them.
    const critiques = await Promise.all(cores.map((core, index) => {
      const others = cores.map((other, j) => j === index ? "" : `【${other.name} 的初步意见】\n${initial[j]}`).filter(Boolean).join("\n\n");
      return chat(core, [
        { role: "system", content: systemPrompt(core) },
        { role: "user", content: `【待决策议题】\n${topic}\n\n【你自己的初步意见】\n${initial[index]}\n\n${others}\n\n请进行交叉审查。正文 250~320 字，禁止 Markdown，按以下结构输出：\n对另两个核心：各指出 1 个最有价值的观点和 1 个最值得质疑的假设（点名核心）\n我的立场：支持 / 反对 / 有条件支持（如改变立场请说明原因）` },
      ], 700);
    }));

    // Round 3: each core casts a final vote after seeing all reviews.
    const votes = await Promise.all(cores.map((core, index) => {
      const allReviews = cores.map((other, j) => `【${other.name} 的交叉审查】\n${critiques[j]}`).join("\n\n");
      return chat(core, [
        { role: "system", content: systemPrompt(core) },
        { role: "user", content: `议题：${topic}\n\n你的初步分析：\n${initial[index]}\n\n三核心交叉审查：\n${allReviews}\n\n请给出最终表决。正文 120~160 字，纯文本、禁止 Markdown，严格按以下四行格式输出：\n最终投票：支持 / 反对 / 有条件支持\n信心度：0-100\n最终理由：2-3 句\n建议：1-2 句` },
      ], 450);
    }));

    const supportCount = votes.filter(v => /最终投票[：:]\s*(支持|有条件支持)/.test(v)).length;
    const opposeCount = votes.filter(v => /最终投票[：:]\s*反对/.test(v)).length;
    const vetoBy = cores
      .filter((_, i) => /最终投票[：:]\s*反对/.test(votes[i]))
      .map(c => c.name);

    // 多数决 = 2/3 多数；全員一致 = 特别决议，任何一核反对即被一票否决
    let verdict: string;
    let consensus: string;
    let resolution: "approve" | "reject";
    if (rule === "unanimous") {
      if (opposeCount === 0 && supportCount === 3) {
        verdict = "MAGI 全員一致 承認";
        consensus = "3/3 核心全体承认。三贤人全员同意，特别决议通过。";
        resolution = "approve";
      } else if (opposeCount > 0) {
        verdict = "MAGI 一票否決";
        consensus = `${vetoBy.join("、")} 投下反对票，未满足全员一致条件，特别决议被一票否决。（承认 ${supportCount}/3）`;
        resolution = "reject";
      } else {
        verdict = "MAGI 未形成全員一致";
        consensus = `${supportCount}/3 核心承认，未达到全员一致条件，特别决议未获通过。`;
        resolution = "reject";
      }
    } else {
      verdict = supportCount > opposeCount ? (supportCount === 3 ? "MAGI 多数通过" : "MAGI 有条件通过") :
        opposeCount > supportCount ? "MAGI 多数否决" : "MAGI 未形成多数共识";
      consensus = supportCount > opposeCount ? `${supportCount}/3 个核心倾向支持或有条件支持。` :
        opposeCount > supportCount ? `${opposeCount}/3 个核心明确反对。` : "支持与反对意见未形成多数，需要用户进一步补充条件或重新评估。";
      resolution = supportCount > opposeCount ? "approve" : "reject";
    }

    const agents = cores.map((core, i) => {
      const confidenceMatch = votes[i].match(/信心度[：:]\s*(\d{1,3})/);
      const voteMatch = votes[i].match(/最终投票[：:]\s*(支持|反对|有条件支持)/);
      const finalStance = voteMatch?.[1] || parseStance(votes[i]);
      return {
        id: core.id, name: core.name, role: core.role,
        initial: initial[i], critique: critiques[i] + "\n\n" + votes[i],
        vote: voteMatch?.[1] || "详见表决意见",
        confidence: Math.min(100, Number(confidenceMatch?.[1] || 0)),
        stances: {
          initial: parseStance(initial[i]),
          critique: parseCritiqueStance(critiques[i]),
          final: finalStance,
        },
      };
    });

    const recommendation = "请结合三个核心的完整分析、交叉审查与最终投票作出人工判断。对于高风险或专业领域决策，应进一步核实事实并咨询合格专业人士。";
    const disagreement = "各核心的分歧及其理由请查看下方交叉审查内容。多数票不代表事实正确，也不意味着风险已经消除。";

    return NextResponse.json({
      topic, agents, verdict, consensus, disagreement, recommendation,
      rule, resolution, vetoBy,
      rounds: ["独立分析", "交叉审查", "最终表决"], durationMs: Date.now() - started,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "MAGI 服务发生未知错误。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
