# گزارش تغییرات RLM IDE 0.2.0

مبنا آخرین کامیت گیت است: `8640cbd` (۱۷ اکتبر ۲۰۲۶) با پیام «Free models via OmniRoute with automatic failover that keeps agent memory». آن کامیت نسخهٔ **0.1.0** است. درخت کاری نسخهٔ **0.2.0** است.

نسبت به آن مبنا، ۷۶ فایل تغییر محتوایی دارند (حدود +۲۸۱۴ / −۴۲۲ خط) و ۶۱ فایل جدید است. صدها فایل دیگر در `git status` فقط به‌خاطر تبدیل LF به CRLF روی ویندوز modified دیده می‌شوند؛ آن‌ها تغییر برنامه نیستند و در این گزارش و در کامیت‌ها نیستند.

شمارهٔ خط‌ها متعلق به همین درخت است. هر بخش پایین یک تغییر مستقل است و کامیت ویژهٔ خودش را دارد.

## نسخه

نسخه در مانیفست ریشه، اپ دسکتاپ و پکیج‌های `adapters`، `contracts`، `core`، `hub`، `inference` و `team` از `0.1.0` به `0.2.0` رسیده است. دستور نصب در README همان شماره را دارد:

```bash
chmod +x RLM-IDE-0.2.0.AppImage && ./RLM-IDE-0.2.0.AppImage
sudo apt install ./rlm-ide_0.2.0_amd64.deb
```

`vitest.config.ts` تست‌های `apps/*/test/**/*.test.ts` را هم اجرا می‌کند، چون تست‌های پنجرهٔ دوم، ترمینال و ویژگی‌های دسکتاپ آنجا نشسته‌اند.

## بسته‌بندی ویندوز

### بازسازی نیتیو هنگام پکیج

`node-pty` روی این ماشین به‌خاطر کتابخانهٔ Spectre (`MSB8040`) بیلد نمی‌شود. `apps/desktop/electron-builder.yml` بازسازی را خاموش کرده تا بسته‌بندی از باینری ازپیش‌ساخته استفاده کند:

```yaml
# Prebuilt native binaries (node-pty N-API, onnxruntime/sharp/sqlite-vec). Rebuild would need Spectre libs.
npmRebuild: false
```

### استاندارد خروجی پروسهٔ گرافیکی

اگر اینستالر یا به‌روزرسان، stdout/stderr را طوری به ارث بگذارد که باز نشود، getter تنبل Node با `EBADF` پروسه را می‌کشد. `apps/desktop/src/main/stdio_guard.cjs` قبل از هر ماژول اجرا می‌شود و هندل خراب را با یک stream بی‌اثر عوض می‌کند:

```js
for (const name of ["stdout", "stderr"]) {
  try {
    process[name].on("error", () => undefined);
  } catch {
    Object.defineProperty(process, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value: new Writable({ write: (_chunk, _enc, cb) => cb() }),
    });
  }
}
```

`apps/desktop/electron.vite.config.ts` همین فایل را به‌صورت `output.intro` در باندل پروسهٔ اصلی می‌گذارد.

### اسکریپت بیلد از صفر

`scripts/build-windows.ps1` روی PowerShell 5.1 و 7، بدون ادمین، در صورت نبود git و Node و pnpm آن‌ها را محلی می‌گیرد، runtime پایتون و bge-m3 را می‌آورد، تست می‌گیرد، اینستالر می‌سازد و با پروفایل دورریختنی بالا آمدن برنامه را چک می‌کند. `.github/workflows/windows-build-script.yml` همین اسکریپت را یک‌بار با Node قابل‌حمل و یک‌بار با Node نصب‌شده اجرا می‌کند. `scripts/smoke-start.mjs` همان آزمون بالا آمدن است. `.gitignore` پوشهٔ `.tools/` را نادیده می‌گیرد و `.npmrc` با `confirmModulesPurge=false` پرسش تعاملی pnpm را در این بیلد خاموش می‌کند.

اینستالر ساخته‌شده: `apps/desktop/release/0.2.0/RLM IDE Setup 0.2.0.exe`.

## چند پنجره روی یک پروفایل

`apps/desktop/src/main/instance.ts` چند نسخه را روی یک پروفایل مجاز می‌کند؛ سرویس‌های پس‌زمینه فقط در نسخه‌ای است که قفل تک‌نمونه را دارد. مسیر پوشه روی ویندوز و macOS یکسان‌سازی می‌شود تا یک پروژه دو بار ثبت نشود:

```ts
/** Several copies of the IDE may run on one profile, one project folder each. The first copy (the one holding the
 * app's single-instance lock) runs the shared background services; the others use them. */
```

`writeFileAtomic` در همان فایل، نوشتن را از روی فایلی که پروسهٔ دیگر باز نگه داشته رد می‌کند. `settings_store.ts` با آن می‌نویسد، `migrateSettings` را موقع خواندن اعمال می‌کند و تغییر فایل تنظیمات را از پنجره‌های دیگر برمی‌دارد. `team_manager.ts` هاب تیم را فقط در پنجرهٔ اول بالا می‌آورد؛ پنجره‌های بعدی پیام «hosted by the first RLM IDE window» می‌گیرند.

راه‌های باز کردن: دکمه و میانبر در `TitleBar.tsx` و `Palette.tsx` (`app:newWindow`)، میانبر `Ctrl+O` در `App.tsx`، و دکمهٔ باز کردن پوشه در `Welcome.tsx`.

## ترمینال یکپارچه

`windowsShell` در `apps/desktop/src/main/pty_service.ts` به‌جای `powershell.exe` خالی، اول PowerShell ویندوز، بعد `pwsh`، بعد `cmd.exe` را برمی‌دارد. `PATH` کوتاه‌شده یا نصب‌نبودن PowerShell دیگر «File not found» نمی‌دهد. تست در `apps/desktop/test/pty_shell.test.ts`.

## طرح تنظیمات

`packages/contracts/src/settings.ts` نسخهٔ فایل را به ۲ رسانده است. نصب قدیمی فقط از `migrateSettings` جلو می‌رود، چون فایل تنظیمات یک‌جا ذخیره می‌شود و عوض شدن default به‌تنهایی به نصب موجود نمی‌رسد:

```ts
// packages/contracts/src/settings.ts:264-278
export function migrateSettings(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const from = typeof r.settingsVersion === "number" ? r.settingsVersion : 1;
  if (from >= SETTINGS_VERSION) return raw;
  const out: Record<string, unknown> = { ...r, settingsVersion: SETTINGS_VERSION };
  if (from < 2) {
    const m = { ...((r.memory as Record<string, unknown> | undefined) ?? {}) };
    if (m.longTermScope === undefined || m.longTermScope === "user") m.longTermScope = "workspace";
    if (m.minScore === undefined || m.minScore === 0.45) m.minScore = 0.55;
    out.memory = m;
  }
  return out;
}
```

تست این مهاجرت: `packages/contracts/test/settings.test.ts`.

فیلدهای جدید همین فایل، هر کدام در بخش خودش پایین‌تر آمده‌اند: سقف استدلال، `SkillConfig`، `McpServerConfig`، حافظهٔ پروژه‌ای، زنجیرهٔ OmniRoute، پنجرهٔ Ollama، سقف embed، نخ CPU و headroom کارت گرافیک.

`agentPickerModels` مدل‌های رایگان پشت OmniRoute را به‌صورت یک مدل در انتخاب‌گر نشان می‌دهد (`omniroute:auto` در `packages/contracts/src/omniroute.ts`).

## کانال‌های IPC

`packages/contracts/src/ipc.ts` این کانال‌ها را اضافه کرده است:

| کانال | کار |
|---|---|
| `app:newWindow` | پنجرهٔ دوم، اختیاری روی یک پوشه |
| `chat:export` | رونوشت مارک‌داون به‌علاوهٔ پشتیبان JSON |
| `dialog:openFiles` | پیوست فایل یا تصویر |
| `memory:add` | فیلد `about: "user" \| "project"` |
| `skills:list` | مهارت‌های کاربر و پروژه |
| `mcp:status` / `mcp:refresh` | وضعیت زندهٔ سرورهای MCP |
| `browser:tab` / `browser:console` | تب و کنسول مرورگر داخلی |
| `hub:tools` | اکشن `downloadLlamaCpp` و backend از نوع `auto` / `gpu` / `cpu` |

سیم‌کشی این کانال‌ها در `apps/desktop/src/main/index.ts` است.

## رویدادهای نوبت

`packages/contracts/src/events.ts`:

- `approval_resolved.skipped`: تأییدی که کاربر جواب نداده، موقع تمام شدن نوبت رد شده حساب می‌شود.
- `subagent_delta`: متن زیرعامل جدا از متن ریشه.
- `about` روی فکت بلندمدت: دربارهٔ کاربر یا دربارهٔ پروژه.

`turn_runner.ts` وقتی نوبت تمام می‌شود و تأیید هنوز باز است، `skipped: true` می‌فرستد. رندر این حالت در `apps/desktop/src/renderer/src/chat/model.ts` است و `apps/desktop/test/features.test.ts` هم همین را و هم شکستن آرگومان MCP را چک می‌کند.

## چت و حافظهٔ هر پروژه

مهاجرت `packages/adapters/src/db/migrations/002_chat_workspace.sql` ستون `workspace_id` را به چت‌ها اضافه می‌کند و چت‌های قدیمی را با پوشه‌ای که نوبت‌هایشان در حافظهٔ کوتاه‌مدت ذخیره شده پر می‌کند:

```sql
ALTER TABLE chats ADD COLUMN workspace_id TEXT;
UPDATE chats SET workspace_id = (
  SELECT m.workspace_id FROM memory m
  WHERE m.session_id = chats.id AND m.workspace_id IS NOT NULL
  ORDER BY m.created_at DESC LIMIT 1
);
```

`packages/core/src/ports/index.ts` قرارداد را عوض کرده: `createChat` / `listChats` / `setChatWorkspace`، و فیلتر حافظه با `include_global` تا فکت‌های بی‌پوشه (دربارهٔ کاربر) در هر پروژه بیایند. `repos.ts` و `sqlite.ts` همین را روی SQLite پیاده می‌کنند.

`packages/core/src/application/orchestrator.ts` چتی را که `workspaceId` آن با پوشهٔ باز فرق دارد رد می‌کند، با عوض شدن پوشه کرنل‌های بیکار را می‌بندد، و `exportChat` رونوشت را داخل همان پروژه می‌سازد.

سقف یادگیری در `MemorySettings` (`settings.ts` خط‌های ۱۰۳ تا ۱۲۲):

```ts
// packages/contracts/src/settings.ts:103-122
  /** Recalled facts and excerpts must be at least this similar to the request (bge-m3 cosine; unrelated text scores ~0.3-0.5). */
  minScore: z.number().min(0).max(1).default(0.55),
  // ...
  factMaxAddsPerTurn: z.number().int().min(0).default(3),
  factMaxChars: z.number().int().min(40).default(200),
  factMinUserChars: z.number().int().min(0).default(12),
  longTermScope: z.enum(["user", "workspace"]).default("workspace"),
```

`memory_service.ts` این سقف‌ها را اعمال می‌کند و `prompts/memory/fact_distill.md` به مدل می‌گوید فکت یک جملهٔ کوتاه است، نه متن چسبانده‌شده. `MemoryScreen.tsx` می‌گوید هر پروژه چت و فکت خودش را دارد و فکت‌های مربوط به کاربر همه‌جا می‌آیند. آزمون زندهٔ embedder: `apps/desktop/test/memory.live.test.ts`. بخش «project isolation» و «database migration» در `packages/adapters/test/integration.test.ts` همین رفتار را با کرنل واقعی می‌سنجد.

## Skills

مهارت یک رویه است که ایجنت با ابزار می‌خواند. در تنظیمات سیم‌کشی نشده است.

طرح در `SkillConfig` (`settings.ts` خط ۷۶ تا ۸۴): نام، توضیح، بدنه تا ۲۰٬۰۰۰ کاراکتر، و `enabled`.

بارگذار `packages/adapters/src/skills.ts`:

- مهارت کاربر از آرایهٔ settings.
- مهارت پروژه از `.rlm/skills/<name>/SKILL.md` با front matter ساده.
- اگر نام یکی باشد، نسخهٔ پروژه می‌ماند (`mergeSkills`).
- `readSkillFile` فایل جانبی را داخل پوشهٔ مهارت حبس می‌کند و از ۲۰٬۰۰۰ کاراکتر بزرگ‌تر را رد می‌کند.

```ts
// packages/adapters/src/skills.ts:102-109
export function catalogBlock(skills: LoadedSkill[]): string {
  if (!skills.length) return "";
  const lines = skills.map((s) => `- /${s.name} (${s.source})${s.description ? ` — ${s.description}` : ""}${s.files.length ? `; extra files: ${s.files.join(", ")}` : ""}`);
  return [
    "When a request matches a skill, call skills.read(name=\"...\") and follow every step. Load extra files with skills.read_file(name=..., path=...). Run scripts the skill names with shell.run from the project root. Do not skip steps or invent a shorter procedure.",
    "",
    ...lines,
  ].join("\n");
}
```

`apps/desktop/src/orchestrator/skills.ts` کلاس `SkillHub` تنظیمات و پوشهٔ پروژه را با هم `sync` می‌کند. `transcript.ts` بلوک `## Skills` را به system prompt اضافه می‌کند. ابزارها در `builtin.ts`:

```ts
// packages/adapters/src/tools/builtin.ts:540-574
function skillTools(skills: NonNullable<ToolHostServices["skills"]>): ToolImpl[] {
  return [
    tool({ id: "skills.list", /* ... */ }, async () => skills.list()),
    tool({ id: "skills.read", /* ... */ }, async (a) => skills.read(String(a.name).replace(/^\//, ""))),
    tool({ id: "skills.read_file", /* ... */ }, (a) => skills.readFile(String(a.name).replace(/^\//, ""), String(a.path))),
  ];
}
```

رابط: بخش «Your skills» و «Project skills» در `SkillsMcpSection` داخل `apps/desktop/src/renderer/src/components/settings/SettingsScreen.tsx` (از خط ۱۱۲). کامپوزر با `/` مهارت را انتخاب می‌کند و این پیشوند را به پیام می‌چسباند (`Composer.tsx` خط ۲۰ و ۲۱):

```ts
const skillPreface = (name: string) =>
  `**Skill: ${name}.** Follow the ${name} skill completely. Call skills.read(name="${name}") and follow every step, including extra files via skills.read_file.`;
```

تست واحد بارگذار: `packages/adapters/test/skills.test.ts`.

`prompts/rlm/system.md` علاوه بر مهارت‌ها، از مدل می‌خواهد بعد از تغییر کد، بیلد یا تست را اجرا کند و برای صفحهٔ وب کار را وارسی کند.

## MCP

مسیر اجرایی، اسپان stdio از تنظیمات است. کاتالوگ و پکیج جدا در این مسیر نیست.

`McpServerConfig` در `settings.ts` خط ۸۶ تا ۹۶: `command` مستقیم است، نه خط شل. `env` داخل settings ذخیره می‌شود و جای راز نیست.

`apps/desktop/src/orchestrator/mcp.ts` کلاس `McpHub` سرور را بالا می‌آورد، initialize می‌فرستد، ابزارها را `tools/list` می‌گیرد و `tools/call` را به متن تبدیل می‌کند. روی ویندوز شیم‌های `npx` و `*.cmd` تصویر CreateProcess نیستند:

```ts
// apps/desktop/src/orchestrator/mcp.ts:289-301
/**
 * Spawn an MCP server command the way Settings stores it (direct argv, not a shell line).
 * On Windows, npm shims (`npx`, `*.cmd`) are not valid CreateProcess images, so we run
 * through `cmd.exe /d /s /c` with quoted argv — still dynamic for any user-added server.
 */
export function spawnMcpProcess(command: string, args: string[], extraEnv: Record<string, string>): ChildProcessWithoutNullStreams {
  const env = { ...process.env, ...extraEnv };
  const opts = { stdio: ["pipe", "pipe", "pipe"] as const, env, windowsHide: true };
  if (process.platform !== "win32") {
    return spawn(command, args, opts) as ChildProcessWithoutNullStreams;
  }
  const line = [quoteWin(command), ...args.map(quoteWin)].join(" ");
  return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", line], opts) as ChildProcessWithoutNullStreams;
}
```

توقف فرزند روی ویندوز با `taskkill /T /F` است (`killMcpChild`، خط ۳۱۰).

ابزارهای کرنل (`builtin.ts` خط ۵۷۸ تا ۶۰۹): `mcp.list` و `mcp.call`. فراخوانی اثر جانبی دارد و تأیید می‌خواهد.

رابط تنظیمات، همان `SkillsMcpSection`، هر چند ثانیه `mcp:status` را می‌خواند و «N tools» یا متن خطا را کنار سرور نشان می‌دهد (خط ۱۷۵ به بعد).

`apps/desktop/src/orchestrator/index.ts` موقع عوض شدن تنظیمات، `SkillHub` و `McpHub` را دوباره sync می‌کند.

### طرح پلاگین که به اجرا وصل نیست

این فایل‌ها از طراحی قبلی‌اند که می‌خواست MCP یک پکیج `@rlm/plugin-api` باشد. آن پکیج در درخت نیست و هیچ فایلی این‌ها را import نمی‌کند:

- `apps/desktop/src/main/plugin_host.ts`
- `apps/desktop/src/orchestrator/mcp_bridge.ts` (نوع `McpToolContribution` را از `@rlm/contracts` می‌خواهد، در حالی که `packages/contracts/src/index.ts` فایل `mcp.ts` را export نمی‌کند)
- `apps/desktop/src/renderer/src/components/settings/McpSection.tsx`
- `packages/contracts/src/mcp.ts`
- `docs/mcp-dogfood.md` (چک‌لیست کاتالوگ و فاز پلاگین)

مسیر زنده همان `McpHub` و `SkillsMcpSection` است. `apps/desktop/tsconfig.json` این سه فایل را از `tsc` کنار می‌گذارد، چون `plugin_host.ts` به پکیج نبودِ `@rlm/plugin-api` وصل است و دو تای دیگر نوع exportنشده می‌خواهند. خود فایل‌ها در مخزن مانده‌اند.

## قطع حلقهٔ استدلال

`packages/core/src/application/rlm/guard.ts` وسط استریم می‌گوید کی جواب قطع شود. مدل کوچک یا خیلی آهسته یا همان بند را تکرار می‌کند و از بیرون شبیه هنگ است:

```ts
// packages/core/src/application/rlm/guard.ts:23-29
  push(kind: "thinking" | "text", text: string): CutReason | null {
    if (kind === "thinking") {
      const now = (this.o.now ?? Date.now)();
      if (!this.thinkingChars) this.thinkingSince = now;
      this.thinkingChars += text.length;
      if (this.thinkingChars > this.o.thinkingMaxChars) return "thinking_budget";
      if (this.o.thinkingMaxMs !== undefined && now - this.thinkingSince > this.o.thinkingMaxMs) return "thinking_budget";
    }
```

`repeatingTail` فقط تکراری را می‌شمارد که واژهٔ واقعی داشته باشد، تا ردیف‌هایی مثل `0, 0, 0` در جدول داده قطع نشوند.

سقف‌ها در `RlmSettings` (`settings.ts` خط ۴۰ تا ۵۲): سهم ۰٫۶ از بودجهٔ خروجی، حداکثر ۸۱۹۲ توکن، ۱۸۰ ثانیه، `repeatLimit` ۴، `maxCutsInARow` ۳، `maxIdenticalCells` ۳.

موتور در `engine.ts` برای هر قدم یک `ReplyGuard` می‌سازد (خط ۳۵۸ تا ۳۶۲) و با اولین قطع، استریم را می‌شکند. اگر قطع‌ها از `maxCutsInARow` بگذرند نوبت با توضیح تمام می‌شود؛ وگرنه یادداشت `cut_thinking.md` یا `cut_repeating.md` به رونوشت اضافه می‌شود و قدم بعد با دمای ۰٫۷ برای تکرار، یا بدون thinking، ادامه پیدا می‌کند:

```ts
// packages/core/src/application/rlm/engine.ts:447-464
      if (cutBy) {
        cuts++;
        const tokens = Math.round(guard.thinkingSoFar / 4);
        if (cuts > input.rlm.maxCutsInARow) {
          const why = cutBy === "repeating" ? "kept repeating itself" : "kept reasoning without acting";
          const advice = `The model ${why} ${cuts} times in a row, so this turn was stopped. A larger model, or a shorter, more specific request, usually helps.`;
          return { finalText: lastText ? `${lastText}\n\n(${advice})` : advice, workLog: workLog.join("\n"), steps: step + 1, usage };
        }
        session.entries.push({
          kind: "note",
          text: render(this.deps.prompts.get(cutBy === "repeating" ? "rlm/cut_repeating.md" : "rlm/cut_thinking.md"), { tokens: String(tokens) }).trim(),
          turnIdx: input.turnIdx,
        });
        calmNext = cutBy;
        continue;
      }
```

همان سلول با همان خروجی، بعد از `maxIdenticalCells` بار، دوباره اجرا نمی‌شود (خط ۵۳۶).

`cells.ts` بلوک `<think>` بازمانده، از جمله بلوکی که سقف خروجی وسطش بریده، را قبل از اجرا برمی‌دارد. تست واحد گارد: `packages/core/test/guard.test.ts`. بخش `runaway replies` در `integration.test.ts` بودجه، تکرار، حلقه، و سلول تکراری را با مدل اسکریپتی می‌سنجد.

`prompts/rlm/subagent.md` به زیرعامل می‌گوید کار را تا جواب واقعی تمام کند و فقط طرح ندهد. دلتای زیرعامل با رویداد `subagent_delta` به `chat/model.ts`، `Blocks.tsx` و `AgentPanel.tsx` می‌رسد.

## پیام بزرگ‌تر از پنجره

اگر متن کاربر از `largeInputShare` (پیش‌فرض ۰٫۲۵ پنجره) بزرگ‌تر باشد، `userEntryText` در `engine.ts` (خط ۲۱۵) آن را base64 داخل REPL در متغیر `user_message` می‌گذارد و پرامپت فقط سر و ته را از `prompts/rlm/large_input.md` نشان می‌دهد. اگر بارگذاری در REPL شکست بخورد، متن کامل در پرامپت می‌ماند.

## نوشتن پایتون خارج از پروژه

روی لینوکس bubblewrap سیستم را فقط‌خواندنی می‌کند. روی ویندوز این زندان نیست و یک سلول می‌تواند با `open(..., "w")` تأیید ابزار را دور بزند. `python/rlm_worker/fs_guard.py` دور `open` و `os.remove` و `shutil` و `pathlib` می‌نشیند:

```python
# python/rlm_worker/fs_guard.py:34-41
class FsGuard:
    """Installed around each cell by the kernel (see worker.py `Kernel.execute`)."""

    def __init__(self, root: str) -> None:
        self.root = _norm(root)
        self.temp = _norm(tempfile.gettempdir())
```

خواندن بیرون پروژه آزاد است. temp پایتون نوشتنی می‌ماند. مسیرهایی که ابزار `fs` برای همان سلول تأیید کرده است هم نوشتنی‌اند. تست: `python/rlm_worker/tests/test_fs_guard.py`.

## مدل‌ها

### Anthropic

`packages/adapters/src/llm/anthropic.ts` کلاس `AnthropicChat` است. تفاوتش با آداپتر OpenAI-compatible در بالای همان فایل آمده: هدر `x-api-key` و `anthropic-version`، فیلد `system` جدا از پیام‌ها، `max_tokens` اجباری، و SSE با رویدادهای `content_block_delta`. thinking به‌صورت بلوک جدا درخواست نمی‌شود.

`packages/adapters/src/llm/net.ts` سقف `max_tokens` را از خطای سرور یاد می‌گیرد و در درخواست بعدی پایین می‌آورد. `providers.test.ts` شکل سیم Anthropic و روتر را با یک سرور HTTP محلی می‌سنجد. `AnthropicChat` و تابع‌های `net.ts` از `packages/adapters/src/index.ts` export می‌شوند تا همان تست به barrel وصل شود. کلید داخل تست مقدار ساختگی `sk-test-…` است.

### Ollama

endpoint سازگار با OpenAI در Ollama مقدار `num_ctx` را ست نمی‌کند و اغلب روی ۴۰۹۶ می‌ماند. `packages/adapters/src/llm/ollama.ts` سرور را با `/api/version` می‌شناسد و از API بومی استفاده می‌کند:

```ts
// packages/adapters/src/llm/ollama.ts:8-9
/** Ollama's OpenAI-compatible endpoint cannot set the context window: the server then runs its default (often 4096
 * tokens) and silently drops the start of longer prompts, or a large window the user configured fills the RAM. */
```

`ollamaPlan` پنجره را به `ollamaContextCap` (پیش‌فرض ۳۲۷۶۸) و سهم `ollamaKvRamShare` (پیش‌فرض ۰٫۳۵ حافظهٔ آزاد) محدود می‌کند. هر دو در `LocalInferenceSettings` هستند (`settings.ts` خط ۱۸۰ تا ۱۸۴). تشخیص منفی پنج دقیقه کش می‌شود تا Ollama اگر دیرتر بالا بیاید دوباره دیده شود.

`router.ts` اگر `isOllama` درست باشد به‌جای `OpenAICompatChat` یک `OllamaChat` می‌سازد، و برای مدل `omniroute:auto` زنجیره را از `settings.omniroute.chain` برمی‌دارد. `openai_compat.ts` تابع‌های `stallGuard` و `headers` را export می‌کند تا Ollama و بقیه همان محافظ توقف را داشته باشند. تست‌ها: `ollama.test.ts` و `ollama.live.test.ts`.

### OmniRoute به‌صورت یک مدل

`OMNIROUTE_AUTO_MODEL_ID` برابر `omniroute:auto` است. زنجیرهٔ مدل‌های رایگان تست‌شده در `OmniRouteSettings.chain` است و setup آن را می‌نویسد. `packages/hub/src/omniroute.ts` این زنجیره را نگه می‌دارد و پنجرهٔ مدلی را که پرامپت را جا نمی‌دهد تنگ می‌کند. `ModelsSection.tsx` انتخاب‌گر ایجنت را از `agentPickerModels` پر می‌کند و `apps/desktop/src/renderer/src/models.ts` مدل انتخاب‌شده را نقش agent می‌گذارد. `FreeModelsSection.tsx` بعد از setup، OmniRoute را مدل ایجنت می‌کند.

`evals/omniroute-run.mjs` چک می‌کند در لیست مدل فقط یک ورودی `omniroute:auto` باشد، نه تک‌تک مدل‌های رایگان، و برای آزمون قطع، اولین مدل زنجیره را که واقعاً جواب می‌دهد جلوی fault proxy می‌گذارد.

به‌روزرسانی رفتار failover (ادامهٔ وسط جواب، پنجرهٔ مدل پشتیبان، پاسخ خالی): `packages/adapters/test/failover.test.ts` و خود سرویس در `packages/hub/src/omniroute.ts`.

### نخ CPU، prefill، و بازگشت از GPU پر

`packages/inference/src/cpu.ts` تعداد نخ را برابر هسته‌های فیزیکی می‌گذارد. روی ویندوز این عدد از `Win32_Processor.NumberOfCores` می‌آید. پیش‌فرض onnxruntime (یک نخ به‌ازای هر پردازندهٔ منطقی) روی CPU با hyper-threading حدود سه برابر کندتر بود. پروسهٔ `apps/desktop/src/inference-cpu/index.ts` همین عدد را به session می‌دهد. تنظیم `local.cpuThreads` اگر غیرصفر باشد همین تابع را دور می‌زند.

```ts
// packages/inference/src/generate.ts:27-30
/** onnxruntime session options for the CPU inside Electron: no memory arena, so every tensor is its own allocation of
 * its own size (the arena's doubling regions crash Electron's allocator well before memory runs out). */
export function cpuSessionOptions(threads: number): Record<string, unknown> {
  return { enableCpuMemArena: false, ...(threads > 0 ? { intraOpNumThreads: threads } : {}) };
```

`prefillChunk` (همان فایل، خط ۲۳) پرامپت بلند را تکه‌تکه می‌خواند تا تنسور امتیاز attention از ۲۵۶ مگابایت، و از سقف تخصیص حدود ۱ گیگابایت Electron، رد نشود. تست: `packages/inference/test/prefill.test.ts` و `cpu.test.ts`.

قبل از لود FrogNano روی NVIDIA، `inference_host.ts` حافظهٔ آزاد را با وزن مدل به‌علاوهٔ `gpuHeadroomMB` (پیش‌فرض ۱۵۳۶) مقایسه می‌کند. اگر کم باشد WebGPU را رها می‌کند و دلیل را در status می‌گذارد (خط ۱۲۱ تا ۱۲۴). خطای OOM خود runtime با `id: "*"` به میزبان می‌رسد (`generate.ts` حدود خط ۱۵۴، و `local_bridge.ts` که شناسهٔ `*` را خطای خود runtime می‌داند). `StatusBar.tsx` دستگاه و سرعت توکن را کنار مدل محلی نشان می‌دهد. پنجرهٔ مخفی inference در `apps/desktop/src/renderer/inference/main.ts` همین خطا را به status می‌فرستد.

### سقف embed

bge-m3 تا ۸۱۹۲ توکن می‌خواند ولی حافظه‌اش با مربع طول رشد می‌کند. `embedMaxTokens` پیش‌فرض ۱۰۲۴ است. `embed_bge.ts` قبل از tokenizer متن را به حدود `maxLength * 8` کاراکتر می‌برد و `max_length` را خودش به tokenizer می‌دهد، چون پارامتر pipeline این مدل را روی ۸۱۹۲ نگه می‌دارد (خط ۴۰ تا ۴۸).

### llama.cpp آماده

`packages/hub/src/llama_release.ts` باینری ازپیش‌ساختهٔ ریلیز GitHub را انتخاب می‌کند (`bNNNN`)، نه بیلد از سورس. `pickLlamaAssets` برای `auto` بالاترین CUDA سازگار با درایور را برمی‌دارد و در صورت نیاز آرشیو cudart را هم. Vulkan و Metal هم در همین انتخاب هستند.

`toolchain.ts` دانلود و باز کردن را انجام می‌دهد. `deploy.ts` دستگاه را برای بیلد CUDA به‌صورت `cuda` سپس `cpu`، و برای Vulkan/Metal به‌صورت `gpu` سپس `cpu` می‌چیند. `packages/hub/src/service.ts` اکشن `downloadLlamaCpp` را به این مسیر وصل می‌کند. دکمه‌های Download / CPU only در `HubScreen.tsx` هستند. قرارداد در `packages/contracts/src/hub.ts` (`llamaCppRepo`، `llamaCppRelease`، دستگاه `gpu`). تست انتخاب آرشیو: `packages/hub/test/llama_release.test.ts`.

## مرورگر داخلی

`apps/desktop/src/main/browser_service.ts` چند تب دارد و کنسول تب فعال را نگه می‌دارد. `BrowserPanel.tsx` تب جدید، بستن، انتخاب، و لیست کنسول را نشان می‌دهد.

ابزارهای کرنل در `browserTools` (`builtin.ts` خط ۶۱۳ تا ۷۳۴): `browser.navigate` (آدرس http، میزبان، یا فایل پروژه)، `snapshot`، `click`، `type`، `press`، `scroll`، `eval`، `screenshot`، `console`. کلیک و تایپ و کلید `repeatable` هستند تا سه کلیک یکسان یکی نشوند. `web.check` (خط ۷۳۷) صفحه را در پنجرهٔ مخفی و آفلاین باز می‌کند و خطای کنسول، فایل گم‌شده، و متن ناخوانا را برمی‌گرداند.

## کامپوزر

`Composer.tsx` بزرگ‌ترین تغییر رابط است. حالت‌ها یک پیشوند به پیام می‌چسبانند و فایل را عوض نمی‌کنند؛ محدودیت در خود مدل، از روی همین متن، اعمال می‌شود:

```tsx
// apps/desktop/src/renderer/src/components/agent/Composer.tsx:23-28
const MODES: Array<{ id: ModeId; label: string; hint: string; preface: string; color: string; Icon: typeof IPlan }> = [
  { id: "plan", label: "Plan", hint: "Generate an implementation plan", preface: "**Mode: Plan.** Generate an implementation plan. Do not edit files or apply changes.", color: "#d9a441", Icon: IPlan },
  { id: "debug", label: "Debug", hint: "Pinpoint the root cause of an issue", preface: "**Mode: Debug.** Find the root cause before changing code, then fix it.", color: "#d46a6a", Icon: IBug },
  { id: "multitask", label: "Multitask", hint: "Orchestrate multiple subagents in parallel", preface: "**Mode: Multitask.** Split the independent parts across sub-agents with spawn_agents and run them in parallel.", color: "#8b7cf7", Icon: INodes },
  { id: "ask", label: "Ask", hint: "Answer questions without making edits", preface: "**Mode: Ask.** Answer the question. Do not edit files or run commands that change the project.", color: "#6faf7a", Icon: IAsk },
];
```

بقیهٔ همین فایل: منوی `+` (مدل، مهارت، MCP، پیوست)، اشارهٔ `@` به فایل پروژه، و پیوست فایل و تصویر از `dialog:openFiles`. آیکون‌های این منو در `apps/desktop/src/renderer/src/ui/icons.tsx` است. وضعیت پیوست، حالت، و تب مرورگر در `store.ts` است.

`BottomPanel.tsx` زبانهٔ Agent دارد و متن لاگ ایجنت را کپی می‌کند. `Explorer.tsx` فایل حذف‌شده در git را که دیگر روی دیسک نیست در درخت نشان می‌دهد.

## پیش‌نمایش وب رندرر

`apps/desktop/vite.web.config.ts` به‌همراه `apps/desktop/src/renderer/index.web.html` و `apps/desktop/src/renderer/src/web-mock.ts` رابط را بدون Electron در مرورگر بالا می‌آورد. مسیر اجرای دسکتاپ این نیست.

## هارنس eval

`evals/lib/app.mjs` می‌تواند به‌جای Electron سورس، یک exe بسته‌شده را با CDP بالا بیاورد، و روی ویندوز فقط درخت پروسهٔ همان آزمون را با `taskkill /T` می‌بندد.

مسیر پوشه و exe از کنار مخزن حل می‌شود (`RLM_DOGFOOD_WS`، `RLM_EXE`) و نام کاربر داخل اسکریپت نیست. سرور MCP از `npm root -g` یا `RLM_MCP_MEMORY` / `RLM_MCP_FILESYSTEM` پیدا می‌شود. `pipeline-e2e-live.mjs` و `glm-live-smoke.mjs` پروفایل واقعی را باز می‌کنند، جایی که کلید مدل رمز شده است، و بدون `RLM_ALLOW_REAL_PROFILE=1` خارج می‌شوند. هیچ‌کدام `electron.exe` را سراسری نمی‌بندند. `mcp-skills-pipeline.mjs` پروفایل جدا دارد و IDE نصب‌شده را فقط با `RLM_REOPEN=1` دوباره باز می‌کند.

اسکریپت‌های جدید، هر کدام یک سناریو:

| فایل | چه را می‌سنجد |
|---|---|
| `evals/pipeline-e2e-live.mjs` | خط لولهٔ زندهٔ GLM: مهارت، MCP، ساخت سایت، `web.check` |
| `evals/mcp-skills-pipeline.mjs` | همان خط لوله، کوتاه‌تر |
| `evals/skills-check.mjs` | بار شدن مهارت‌ها |
| `evals/glm-live-smoke.mjs` | بایند GLM و یک نوبت زنده |
| `evals/feature-check.mjs` | سطح رابط ویژگی‌های ۰.۲.۰ |
| `evals/live-chat.mjs` | یک چت واقعی، نه فقط واحد |
| `evals/two-instances.mjs` | دو پنجره |
| `evals/attach-mcp-check.mjs` | وصل شدن MCP |
| `evals/bge-m3-check.mjs` | embedder |
| `evals/frognano-cpu.mjs` / `frognano-speed.mjs` | مدل داخلی روی CPU |
| `evals/llama-download.mjs` | دانلود llama.cpp |

مانیتورهای یک‌بارمصرف `evals/tmp-monitor-*.py` در تاریخچه ماندند و بعد حذف شدند. شناسهٔ یک نوبت واقعی و پایگاه دادهٔ پروفایل کاربر را باز می‌کردند.

## آزمون زندهٔ ۲۳ نوامبر ۲۰۲۶

گزارش `evals/results/pipeline-e2e-live-2026-11-23T12-39-13/REPORT.md` (این پوشه در `.gitignore` است و کامیت نمی‌شود):

- **۲۹ از ۲۹ پاس**، ۵۱۶ ثانیه.
- مدل `ide-caa1:glm-5.3-flash`. تعویض مدل نبود. قطع استدلال ۰ بود.
- ورک‌اسپیس `D:\RLM\dogfood-pipeline-2`.
- مهارت‌ها: `frontend-html`، `software-engineering`، `web-app-delivery`. فراخوانی list / read / read_file: ۲۵۰ / ۷۴۷ / ۴۹۴.
- MCP: memory با ۹ ابزار و filesystem با ۱۶ ابزار، ریشهٔ filesystem همان پوشه. list ۲۴۶، call ۵۷۵. ابزارهای دیده‌شده: `create_entities`، `write_file`، `list_directory`.
- خروجی: `index.html`، `features.html`، `pricing.html`، `contact.html`، `styles.css`، `app.js`، `PROGRESS.md` برای Harbor Notes.
- تأیید با `web.check` و کلیک در مرورگر.

یک نوبت قبلی همان کلاس کار، چهار بار پشت‌سرهم فقط استدلال کرد و گارد `maxCutsInARow` آن را با جملهٔ «The model kept reasoning without acting…» متوقف کرد. اجرای ۱۲:۳۹ بعد از اصلاح اسپان MCP روی ویندوز تا آخر رفت.
