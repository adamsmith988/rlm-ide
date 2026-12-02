import { z } from "zod";
import { ModelConfig, ProviderConfig, BUILTIN } from "./models";
import { HubSettings } from "./hub";
import { OMNIROUTE_AUTO_MODEL_ID } from "./omniroute";

/** Every threshold used by the orchestrator lives here with a default and a reason.
 * Logic code never hard-codes these numbers. */

export const CompactSettings = z.object({
  /** Share of the context window the conversation history may use. */
  historyShare: z.number().min(0.1).max(0.95).default(0.6),
  /** Compaction fires when history reaches this share of the history budget. */
  triggerRatio: z.number().min(0.2).max(1).default(0.8),
  /** Share of the history budget kept verbatim as the recent tail. */
  keepRecentRatio: z.number().min(0.05).max(0.9).default(0.35),
  /** Output reserve is capped at this share of the window. */
  maxOutputRatio: z.number().min(0.05).max(0.5).default(0.25),
  /** Second trigger: compact when stored rows exceed this many turns per 1k tokens of history budget. */
  maxRowsPer1kHistory: z.number().min(0.1).default(4),
  /** A very long newest turn is still kept verbatim when it fits this share of the history budget. */
  newestLimitRatio: z.number().min(0.1).max(1).default(0.6),
  /** Max tokens the summarizer may produce for a checkpoint, as a share of max output. */
  summaryMaxShare: z.number().min(0.1).max(1).default(0.5),
});

export const RlmSettings = z.object({
  /** RLM transcript compaction trigger as a share of context length. */
  compactTriggerRatio: z.number().min(0.3).max(0.98).default(0.9),
  /** Max model/cell iterations within one turn. */
  maxSteps: z.number().int().min(1).max(1000).default(80),
  /** The model is told how many steps remain once this few are left, so it can leave the work resumable. */
  stepWarnRemaining: z.number().int().min(0).default(5),
  /** Shortest and longest delay the agent may schedule a wake-up for. */
  wakeupMinSec: z.number().int().min(5).default(30),
  wakeupMaxSec: z.number().int().min(60).default(86400),
  /** Wake-ups allowed in a row without a message from the user, so a runaway loop stops on its own. */
  maxAutoWakeups: z.number().int().min(0).default(200),
  /** An API model request fails when the server sends nothing for this long (slow prompt processing included). */
  modelStallSec: z.number().int().min(10).default(300),
  /** Reasoning allowed per step, as a share of the step's output budget: past it the step is cut off and the model is
   * told to act on what it has. */
  thinkingMaxShare: z.number().min(0.1).max(1).default(0.6),
  /** ...and never more than this many tokens of reasoning per step. */
  thinkingMaxTokens: z.number().int().min(256).default(8192),
  /** ...nor longer than this many seconds (slow local models reach the token budget only after a very long time). */
  thinkingMaxSec: z.number().int().min(10).default(180),
  /** A reply whose last part repeats this many times in a row (a model stuck in a loop) is cut off. */
  repeatLimit: z.number().int().min(2).default(4),
  /** Cut-off replies allowed in a row before the turn stops with an explanation. */
  maxCutsInARow: z.number().int().min(1).default(3),
  /** The same cell giving the same output this many times in one turn is not run again. */
  maxIdenticalCells: z.number().int().min(2).default(3),
  /** A user message larger than this share of the window goes to the REPL as `user_message`; the prompt gets a preview. */
  largeInputShare: z.number().min(0.05).max(0.9).default(0.25),
  /** Per-cell execution timeout. */
  cellTimeoutSec: z.number().int().min(5).default(120),
  /** Cell output beyond this many chars is truncated with a marker. */
  cellOutputLimitChars: z.number().int().min(1024).default(16000),
  /** A cell's output is also kept under this share of the model's window, so one output never crowds out the rest. */
  cellOutputMaxShare: z.number().min(0.05).max(1).default(0.25),
  /** When the full system prompt (protocol and tool documentation) would take more than this share of the model's
   * window, the prompt lists tools compactly (signature and summary) and `help(tool)` in the REPL shows the rest. */
  toolDocsMaxShare: z.number().min(0.05).max(1).default(0.25),
  /** REPL outputs older than this many steps are truncated first when over budget. */
  oldOutputKeepChars: z.number().int().min(200).default(1500),
  /** After a turn that edited files, ask the model once to check its work against the request before answering. */
  selfReview: z.boolean().default(true),
  maxSubagentDepth: z.number().int().min(0).max(5).default(2),
  maxConcurrentChildren: z.number().int().min(1).max(16).default(3),
  /** Kernel memory cap (MB) for the Windows Job Object / Linux prlimit. */
  kernelMemoryMb: z.number().int().min(256).default(4096),
  /** Disable network inside the Linux bwrap jail. */
  sandboxNoNetwork: z.boolean().default(true),
});

/** A reusable procedure the agent loads with skills.read. Project copies also live in `.rlm/skills/<name>/SKILL.md`. */
export const SkillConfig = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(40).regex(/^[\w.-]+$/),
  description: z.string().max(400).default(""),
  body: z.string().max(20000).default(""),
  enabled: z.boolean().default(true),
});
export type SkillConfig = z.infer<typeof SkillConfig>;

/**
 * MCP server the agent can call via mcp.list / mcp.call.
 * - stdio: local command (spawned directly, not through a shell)
 * - http: JSON-RPC over HTTP POST (e.g. http://127.0.0.1:5178/mcp)
 * - sse: classic remote MCP (SSE event stream + HTTP POST messages)
 */
export const McpServerConfig = z
  .object({
    id: z.string().min(1).max(80),
    name: z.string().min(1).max(60),
    transport: z.enum(["stdio", "http", "sse"]).default("stdio"),
    /** stdio: executable name or path */
    command: z.string().max(500).default(""),
    /** stdio: argument string (quoted pieces kept together) */
    args: z.string().max(2000).default(""),
    /** stdio: KEY=VALUE lines. Stored in settings — keep secrets out. */
    env: z.string().max(8000).default(""),
    /** http/sse: endpoint URL */
    url: z.string().max(2000).default(""),
    /** http/sse: KEY=VALUE request headers (e.g. Authorization=Bearer …) */
    headers: z.string().max(8000).default(""),
    /** Per-RPC timeout in ms (http/sse; stdio initialize uses its own caps). */
    timeoutMs: z.number().int().min(1000).max(300000).default(20000),
    enabled: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (!v.enabled) return; /* drafts may be incomplete until the user turns them on */
    if (v.transport === "stdio") {
      if (!v.command.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "stdio MCP servers need a command", path: ["command"] });
      }
    } else if (!/^https?:\/\/\S+$/i.test(v.url.trim())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${v.transport} MCP servers need an http(s) url`, path: ["url"] });
    }
  });
export type McpServerConfig = z.infer<typeof McpServerConfig>;

export const MemorySettings = z.object({
  enabled: z.boolean().default(true),
  chunkChars: z.number().int().min(200).default(1200),
  chunkOverlap: z.number().int().min(0).default(150),
  maxChunksPerTurn: z.number().int().min(1).default(64),
  /** Recalled facts and excerpts must be at least this similar to the request (bge-m3 cosine; unrelated text scores ~0.3-0.5). */
  minScore: z.number().min(0).max(1).default(0.55),
  sessionLimit: z.number().int().min(0).default(6),
  userLimit: z.number().int().min(0).default(6),
  /** While the user has at most this many long-term facts, all of them are recalled (they are standing preferences). */
  alwaysRecallFacts: z.number().int().min(0).default(12),
  promptMaxChars: z.number().int().min(200).default(4000),
  factKnownLimit: z.number().int().min(0).default(12),
  factRequireUserGrounding: z.boolean().default(true),
  factDedupScore: z.number().min(0).max(1).default(0.88),
  /** At most this many new facts are learned from one exchange. */
  factMaxAddsPerTurn: z.number().int().min(0).default(3),
  /** A fact is one short sentence; longer text is pasted content, not a fact. */
  factMaxChars: z.number().int().min(40).default(200),
  /** Messages shorter than this ("ok", "continue") carry no facts and are not distilled. */
  factMinUserChars: z.number().int().min(0).default(12),
  historyKeep: z.number().int().min(0).default(5),
  /** "workspace": facts about the user follow them everywhere, facts about a project stay in that project.
   * "user": every fact is recalled in every project. */
  longTermScope: z.enum(["user", "workspace"]).default("workspace"),
});

export const ToolSettings = z.object({
  approvalMode: z.enum(["ask", "session", "workspace"]).default("ask"),
  /** Tool ids auto-approved for the current workspace. */
  workspaceAllow: z.array(z.string()).default([]),
  shellAllowPatterns: z.array(z.string()).default(["^git (status|diff|log)", "^ls\\b", "^pnpm (test|run|build|install)", "^npm (test|run|install)"]),
  shellDenyPatterns: z.array(z.string()).default(["rm -rf /", ":\\(\\)\\{", "mkfs", "dd if="]),
  /** @deprecated Prefer `applyEdits`. Kept for older settings.json files. */
  autoApplyEdits: z.boolean().default(false),
  /** How agent file writes land: ask (approval), show a diff first, or write immediately. */
  applyEdits: z.enum(["ask", "diff", "auto"]).catch("ask").default("ask"),
  actionCheck: z.boolean().default(false),
  shellTimeoutSec: z.number().int().min(1).default(300),
  /** Implicit context sent with each turn. Defaults keep today's behaviour. */
  contextSelection: z.boolean().default(true),
  contextActiveFile: z.boolean().default(true),
  contextProblems: z.boolean().default(true),
});

/** Closed-catalog editor options (Monaco). */
export const EditorSettings = z.object({
  tabSize: z.union([z.literal(2), z.literal(4), z.literal(8)]).catch(2).default(2),
  insertSpaces: z.boolean().default(true),
  detectIndentation: z.boolean().default(true),
  stickyScroll: z.boolean().default(false),
  cursorStyle: z.enum(["line", "block", "underline"]).catch("line").default("line"),
  cursorBlinking: z.enum(["solid", "blink", "smooth"]).catch("blink").default("blink"),
  lineNumbers: z.enum(["on", "off", "relative"]).catch("on").default("on"),
  renderWhitespace: z.enum(["none", "boundary", "all"]).catch("none").default("none"),
  /** Window zoom percent; separate from font size catalog steps. */
  windowZoom: z.union([z.literal(80), z.literal(90), z.literal(100), z.literal(110), z.literal(125), z.literal(150)]).catch(100).default(100),
  breadcrumbs: z.boolean().default(true),
  openEditors: z.boolean().default(true),
});

/** File save behaviour. */
export const FilesSettings = z.object({
  autoSave: z.enum(["off", "afterDelay", "onFocusChange", "onWindowChange"]).catch("off").default("off"),
  autoSaveDelayMs: z.union([z.literal(500), z.literal(1000), z.literal(2000)]).catch(1000).default(1000),
});

/** Workspace search options. */
export const SearchSettings = z.object({
  caseSensitive: z.boolean().default(false),
  wholeWord: z.boolean().default(false),
  regex: z.boolean().default(false),
  /** `default` hides node_modules/dist/.git; `hideRlm` also hides `.rlm`. */
  excludePreset: z.enum(["default", "hideRlm"]).catch("default").default("default"),
});

/** Integrated terminal options. */
export const TerminalSettings = z.object({
  scrollback: z.union([z.literal(1000), z.literal(5000), z.literal(10000)]).catch(5000).default(5000),
  cursorStyle: z.enum(["block", "underline", "bar"]).catch("block").default("block"),
  /** Empty = OS default shell. Otherwise an id from the discovered profile list. */
  profileId: z.string().max(120).default(""),
});

/** How a role's model chain behaves when a model fails mid-turn. */
export const FailoverSettings = z.object({
  enabled: z.boolean().default(true),
  /** Cooldown after a transient failure (rate limit, 5xx, network, stall, empty reply) when the server gives no Retry-After. Doubles per consecutive failure. */
  cooldownSec: z.number().int().min(1).default(30),
  maxCooldownSec: z.number().int().min(10).default(900),
  /** Cooldown for failures a retry will not fix soon (bad key, unknown model, rejected request). */
  hardFailureCooldownSec: z.number().int().min(10).default(1800),
  /** When every model in the chain is cooling down, the turn waits for the first to recover instead of failing, for at most this long. */
  waitForRecoverySec: z.number().int().min(0).default(900),
  /** A model that fails after it started replying hands the partial reply to the next model, which continues it. */
  continueMidReply: z.boolean().default(true),
  /** A reply with no text and no reasoning counts as a failure (free gateways sometimes return empty turns). */
  emptyReplyIsFailure: z.boolean().default(true),
});

/** IDE-managed OmniRoute gateway (free models across many providers). */
export const OmniRouteSettings = z.object({
  /** Start the managed gateway with the app once it is installed. */
  autoStart: z.boolean().default(true),
  port: z.number().int().min(1024).max(65535).default(20128),
  /** Name of the gateway combo kept in sync with the chosen free models that honour system prompts, for other apps. */
  comboName: z.string().min(1).default("rlm-free"),
  /** Probe timeout when testing which free models answer. */
  probeTimeoutSec: z.number().int().min(5).default(90),
  /** How many working free models the auto-setup keeps in the chain. */
  maxChainModels: z.number().int().min(1).max(20).default(6),
  /** Web-playground providers accept far less input than the gateway advertises. The test sends a prompt this long;
   * a model that refuses it is narrowed down to its real limit, which becomes its context window. */
  windowProbeChars: z.number().int().min(4000).default(40000),
  /** A model whose real input limit is below this cannot hold the agent's instructions and work, so it is not chained. */
  minAgentInputChars: z.number().int().min(2000).default(12000),
  /** npm package spec installed into the app data folder. */
  packageSpec: z.string().min(1).default("omniroute@latest"),
  /** Tested free models, best first, that the "OmniRoute" model switches through. Written by the free-model setup. */
  chain: z.array(z.string()).default([]),
});

export const LocalInferenceSettings = z.object({
  /** Cap for the local model's context, bounded by the memory available for the KV cache. */
  localContextCap: z.number().int().min(2048).default(32768),
  localMaxOutputTokens: z.number().int().min(256).default(4096),
  preferredDevice: z.enum(["auto", "webgpu", "cpu"]).default("auto"),
  enableThinking: z.boolean().default(true),
  /** Ollama servers are driven through their native API so the context window (num_ctx) is set, not guessed: it is
   * the model's window, capped here... */
  ollamaContextCap: z.number().int().min(2048).default(32768),
  /** ...and by this share of the computer's free memory for the KV cache, measured when the model is first used. */
  ollamaKvRamShare: z.number().min(0.05).max(0.9).default(0.35),
  /** Longest text the embedder reads at once (bge-m3 reads up to 8192 tokens, but its memory grows with the square). */
  embedMaxTokens: z.number().int().min(128).max(8192).default(1024),
  /** Threads for the built-in model on the CPU; 0 = one per physical core (one per logical CPU, onnxruntime's
   * default, is about 3x slower on CPUs with hyper-threading). */
  cpuThreads: z.number().int().min(0).max(256).default(0),
  /** Free GPU memory the built-in model needs beyond its weights (KV cache and buffers), checked before it loads on an
   * NVIDIA GPU so that a full GPU falls back to the CPU instead of crashing the GPU process. */
  gpuHeadroomMB: z.number().int().min(0).default(1536),
});

/** Optional CSS color; empty keeps the built-in theme token. Invalid values are ignored when applied. */
const CssColor = z.string().max(32).default("");

/** True for #rgb / #rrggbb / #rrggbbaa. */
export function isCssColor(v: string): boolean {
  return v === "" || /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);
}

/** Fonts, sizes, colors and git-diff display. Stored in the user profile with the rest of settings. */
export const AppearanceSettings = z.object({
  /** App-wide font: title bar, headings, buttons, menus, sidebars, settings, chat prose. */
  uiFont: z.enum(["inter", "playfair", "vazirmatn"]).default("inter"),
  /** Monospace (or Vazirmatn) for the editor, terminal, and code in chat only. */
  codeFont: z.enum(["jetbrains", "vazirmatn"]).default("jetbrains"),
  /** Shell UI size (activity bar, settings, explorer). Editor size stays on top-level `fontSize`. */
  uiFontSize: z.number().int().min(10).max(24).default(13),
  chatFontSize: z.number().int().min(10).max(24).default(13),
  terminalFontSize: z.number().int().min(10).max(24).default(13),
  editorLineHeight: z.number().min(1.4).max(1.8).default(1.6),
  terminalLineHeight: z.number().min(1.4).max(1.8).default(1.4),
  /** dark / light, or follow the OS (`prefers-color-scheme`). */
  colorScheme: z.enum(["dark", "light", "system"]).default("dark"),
  /** Form language: radius, stroke, shadow, hover, selection. Orthogonal to palette. */
  chrome: z.enum(["sharp", "soft"]).catch("sharp").default("sharp"),
  /** Color depth preset for dark/light; user `colors` overrides sit on top. */
  palette: z.enum(["ink", "mist"]).catch("ink").default("ink"),
  /** Overrides for the active theme palette; empty string = theme default. */
  colors: z
    .object({
      bg: CssColor,
      surface: CssColor,
      text: CssColor,
      accent: CssColor,
      diffAdd: CssColor,
      diffDel: CssColor,
    })
    .default({}),
  activityBarSide: z.enum(["left", "right"]).default("left"),
  editorMinimap: z.boolean().default(false),
  editorWordWrap: z.boolean().default(false),
  /** Monaco diff: true = side by side, false = inline (stacked). */
  diffSideBySide: z.boolean().default(true),
  diffIgnoreTrimWhitespace: z.boolean().default(false),
  diffWordWrap: z.boolean().default(false),
  /** M / A / D badges next to files in the explorer. */
  showGitDecorations: z.boolean().default(true),
});
export type AppearanceSettings = z.infer<typeof AppearanceSettings>;

/** Bumped when a default changes meaning; `migrateSettings` moves older files forward. */
export const SETTINGS_VERSION = 6;

export const Settings = z.object({
  settingsVersion: z.number().int().default(SETTINGS_VERSION),
  /** Last explicit dark/light choice. When `appearance.colorScheme` is `system`, the renderer resolves from the OS. */
  theme: z.enum(["dark", "light"]).default("dark"),
  /** Editor font size (kept at the top level so older settings.json files keep working). */
  fontSize: z.number().int().min(10).max(24).default(13),
  appearance: AppearanceSettings.default({}),
  editor: EditorSettings.default({}),
  files: FilesSettings.default({}),
  search: SearchSettings.default({}),
  terminal: TerminalSettings.default({}),
  userId: z.string().default("local-user"),
  persona: z.string().default(""),
  providers: z.array(ProviderConfig).default([
    { id: BUILTIN.chatProviderId, kind: "local_onnx", label: "Built-in (local)", baseUrl: "", hasKey: false },
  ]),
  models: z.array(ModelConfig).default([
    {
      id: BUILTIN.agentModelId,
      providerId: BUILTIN.chatProviderId,
      name: BUILTIN.agentDir,
      label: "FrogNano 4B (local)",
      kind: "chat",
      contextLength: null,
      maxOutputTokens: null,
      dim: null,
    },
    {
      id: BUILTIN.embedModelId,
      providerId: BUILTIN.chatProviderId,
      name: BUILTIN.embedDir,
      label: "bge-m3 (local)",
      kind: "embed",
      contextLength: 8192,
      maxOutputTokens: null,
      dim: BUILTIN.embedDim,
    },
  ]),
  roles: z
    .object({
      agent: z.string().default(BUILTIN.agentModelId),
      summarizer: z.string().default(""),
      embed: z.string().default(BUILTIN.embedModelId),
      /** Tried in order when the agent model fails; the summarizer follows the same chain when it has no model of its own. */
      agentFallbacks: z.array(z.string()).default([]),
    })
    .default({}),
  failover: FailoverSettings.default({}),
  omniroute: OmniRouteSettings.default({}),
  compact: CompactSettings.default({}),
  rlm: RlmSettings.default({}),
  memory: MemorySettings.default({}),
  skills: z.array(SkillConfig).default([]),
  mcp: z.array(McpServerConfig).default([]),
  tools: ToolSettings.default({}),
  local: LocalInferenceSettings.default({}),
  hub: HubSettings.default({}),
  autoUpdate: z.boolean().default(true),
  updateChannel: z.enum(["stable", "beta"]).default("stable"),
  recentWorkspaces: z.array(z.string()).default([]),
});
export type Settings = z.infer<typeof Settings>;
export type CompactSettings = z.infer<typeof CompactSettings>;
export type RlmSettings = z.infer<typeof RlmSettings>;
export type MemorySettings = z.infer<typeof MemorySettings>;
export type ToolSettings = z.infer<typeof ToolSettings>;
export type FailoverSettings = z.infer<typeof FailoverSettings>;
export type OmniRouteSettings = z.infer<typeof OmniRouteSettings>;
export type EditorSettings = z.infer<typeof EditorSettings>;
export type FilesSettings = z.infer<typeof FilesSettings>;
export type SearchSettings = z.infer<typeof SearchSettings>;
export type TerminalSettings = z.infer<typeof TerminalSettings>;

/** Keys a workspace `.rlm/settings.json` may override. Appearance, models and secrets stay user-only. */
export const WORKSPACE_SETTINGS_KEYS = ["editor", "files", "search", "terminal", "tools"] as const;
export type WorkspaceSettingsKey = (typeof WORKSPACE_SETTINGS_KEYS)[number];

/** Whitelist for tools.* inside a workspace file. */
const WORKSPACE_TOOLS_KEYS = new Set(["approvalMode", "applyEdits", "contextSelection", "contextActiveFile", "contextProblems"]);

/** Strip a raw workspace patch down to allowed keys, then deep-merge onto user settings. */
export function mergeWorkspaceSettings(user: Settings, workspaceRaw: unknown): Settings {
  if (!workspaceRaw || typeof workspaceRaw !== "object" || Array.isArray(workspaceRaw)) return user;
  const src = workspaceRaw as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const key of WORKSPACE_SETTINGS_KEYS) {
    if (!(key in src) || src[key] === undefined) continue;
    if (key === "tools" && src.tools && typeof src.tools === "object" && !Array.isArray(src.tools)) {
      const t: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(src.tools as Record<string, unknown>)) {
        if (WORKSPACE_TOOLS_KEYS.has(k)) t[k] = v;
      }
      if (Object.keys(t).length) patch.tools = t;
      continue;
    }
    patch[key] = src[key];
  }
  if (!Object.keys(patch).length) return user;
  return Settings.parse(deepMergeSettings(user, patch));
}

function deepMergeSettings<T>(base: T, patch: unknown): T {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const cur = out[k];
    out[k] = cur && typeof cur === "object" && !Array.isArray(cur) && v && typeof v === "object" && !Array.isArray(v) ? deepMergeSettings(cur, v) : v;
  }
  return out as T;
}

/** Folders excluded from search for each preset. */
export function searchExcludeDirs(preset: SearchSettings["excludePreset"]): string[] {
  const base = ["node_modules", "dist", ".git"];
  return preset === "hideRlm" ? [...base, ".rlm"] : base;
}

export function defaultSettings(): Settings {
  return Settings.parse({});
}

/** Resolves dark/light from appearance + OS. */
export function resolvedTheme(s: Pick<Settings, "theme" | "appearance">, systemDark = true): "dark" | "light" {
  const scheme = s.appearance?.colorScheme ?? "dark";
  if (scheme === "system") return systemDark ? "dark" : "light";
  if (scheme === "light" || scheme === "dark") return scheme;
  return s.theme === "light" ? "light" : "dark";
}

/** Settings files are saved whole, so a changed default reaches existing installs only through here. */
export function migrateSettings(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const from = typeof r.settingsVersion === "number" ? r.settingsVersion : 1;
  if (from >= SETTINGS_VERSION) return raw;
  const out: Record<string, unknown> = { ...r, settingsVersion: SETTINGS_VERSION };
  if (from < 2) {
    // v2: memory is per project (facts about the user stay shared) and recall needs a closer match.
    const m = { ...((r.memory as Record<string, unknown> | undefined) ?? {}) };
    if (m.longTermScope === undefined || m.longTermScope === "user") m.longTermScope = "workspace";
    if (m.minScore === undefined || m.minScore === 0.45) m.minScore = 0.55;
    out.memory = m;
  }
  if (from < 3) {
    // v3: appearance.colorScheme mirrors the old top-level theme unless the user already set one.
    const prev = (out.appearance as Record<string, unknown> | undefined) ?? (r.appearance as Record<string, unknown> | undefined) ?? {};
    const theme = r.theme === "light" ? "light" : "dark";
    out.appearance = { ...prev, colorScheme: typeof prev.colorScheme === "string" ? prev.colorScheme : theme };
  }
  if (from < 4) {
    // v4: chrome + palette default to the previous fixed look (sharp / ink).
    const prev = (out.appearance as Record<string, unknown> | undefined) ?? (r.appearance as Record<string, unknown> | undefined) ?? {};
    out.appearance = {
      ...prev,
      chrome: typeof prev.chrome === "string" ? prev.chrome : "sharp",
      palette: typeof prev.palette === "string" ? prev.palette : "ink",
    };
  }
  if (from < 5) {
    // v5: editor/files/search/terminal blocks; map autoApplyEdits → applyEdits.
    const tools = { ...((out.tools as Record<string, unknown> | undefined) ?? (r.tools as Record<string, unknown> | undefined) ?? {}) };
    if (tools.applyEdits === undefined) {
      tools.applyEdits = tools.autoApplyEdits === true ? "auto" : "ask";
    }
    out.tools = tools;
  }
  if (from < 6) {
    // v6: MCP servers gain transport (stdio|http|sse); legacy entries are stdio.
    const mcpRaw = (out.mcp as unknown[] | undefined) ?? (r.mcp as unknown[] | undefined) ?? [];
    if (Array.isArray(mcpRaw)) {
      out.mcp = mcpRaw.map((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
        const e = { ...(entry as Record<string, unknown>) };
        if (e.transport === undefined) e.transport = "stdio";
        if (e.url === undefined) e.url = "";
        if (e.headers === undefined) e.headers = "";
        if (e.timeoutMs === undefined) e.timeoutMs = 20000;
        if (e.command === undefined) e.command = "";
        if (e.args === undefined) e.args = "";
        if (e.env === undefined) e.env = "";
        return e;
      });
    }
  }
  return out;
}

/** Chat models for the agent's model pickers. The free models behind "OmniRoute" are listed as that one model, which
 * switches between them; one stays visible only while it is the current pick. */
export function agentPickerModels(s: Settings): ModelConfig[] {
  const auto = s.models.find((m) => m.id === OMNIROUTE_AUTO_MODEL_ID);
  return s.models.filter((m) => m.kind === "chat" && (!auto || m.providerId !== auto.providerId || m.id === auto.id || m.id === s.roles.agent));
}

/** Points roles whose model was removed back at a model that exists, preferring the built-ins. */
export function repairRoles(s: Settings): Settings {
  const has = (id: string, kind: "chat" | "embed") => s.models.some((m) => m.id === id && m.kind === kind);
  const pick = (kind: "chat" | "embed", builtin: string) => (has(builtin, kind) ? builtin : (s.models.find((m) => m.kind === kind)?.id ?? builtin));
  const roles = { ...s.roles };
  if (!has(roles.agent, "chat")) roles.agent = pick("chat", BUILTIN.agentModelId);
  if (roles.summarizer && !has(roles.summarizer, "chat")) roles.summarizer = "";
  if (roles.embed && !has(roles.embed, "embed")) roles.embed = pick("embed", BUILTIN.embedModelId);
  roles.agentFallbacks = [...new Set(roles.agentFallbacks.filter((id) => id !== roles.agent && has(id, "chat")))];
  const sameFallbacks = roles.agentFallbacks.length === s.roles.agentFallbacks.length && roles.agentFallbacks.every((id, i) => id === s.roles.agentFallbacks[i]);
  const same = roles.agent === s.roles.agent && roles.summarizer === s.roles.summarizer && roles.embed === s.roles.embed && sameFallbacks;
  return same ? s : { ...s, roles };
}
