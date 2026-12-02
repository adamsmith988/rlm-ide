import { defaultSettings, Settings, type Settings as SettingsT } from "@rlm/contracts";

/** Stub Electron preload bridge so the React UI can run in a normal browser. */
let settings: SettingsT = defaultSettings();
const off = () => () => undefined;

function deepMerge<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return base;
  const out = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const cur = out[k];
    out[k] = cur && typeof cur === "object" && !Array.isArray(cur) && v && typeof v === "object" && !Array.isArray(v) ? deepMerge(cur, v) : v;
  }
  return out as T;
}

const MOCK_ROOT = "D:/RLM/web-preview-workspace";

window.rlm = {
  invoke: async (channel, payload) => {
    switch (channel) {
      case "settings:get":
        return settings;
      case "settings:update": {
        settings = Settings.parse(deepMerge(settings, (payload as { patch?: unknown })?.patch ?? {}));
        return settings;
      }
      case "app:takeAutoOpen":
        return null;
      case "dialog:openFolder":
        return MOCK_ROOT;
      case "workspace:open":
        return { root: String((payload as { root?: string })?.root ?? MOCK_ROOT), name: "web-preview-workspace" };
      case "fs:readDir":
        return [
          { name: "README.md", path: `${MOCK_ROOT}/README.md`, kind: "file" },
          { name: "src", path: `${MOCK_ROOT}/src`, kind: "dir" },
        ];
      case "fs:listFiles":
        return [`${MOCK_ROOT}/README.md`, `${MOCK_ROOT}/src/main.ts`];
      case "fs:readFile":
        return { content: "# Web preview\nMock workspace for UI inspect.\n", binary: false };
      case "pty:profiles":
        return [
          { id: "powershell", label: "Windows PowerShell", path: "powershell.exe" },
          { id: "cmd", label: "Command Prompt", path: "cmd.exe" },
        ];
      case "pty:create":
        return `web-pty-${Date.now()}`;
      case "pty:write":
      case "pty:resize":
      case "pty:kill":
        return true;
      case "mcp:status":
        return [];
      case "mcp:activity":
        return [];
      case "mcp:outputDir":
        return `${MOCK_ROOT}/.rlm/mcp-output`;
      case "mcp:clearActivity":
      case "mcp:refresh":
        return true;
      case "chat:list":
      case "models:status":
        return [];
      case "models:listProvider":
        return [
          { id: "llama3.2:latest", contextLength: 131072 },
          { id: "qwen2.5-coder:7b", contextLength: 32768 },
          { id: "nomic-embed-text", contextLength: null },
          { id: "gpt-4.1-mini", contextLength: 128000 },
        ];
      case "git:info":
        return { branch: "main", dirty: 0 };
      case "git:status":
        return [];
      case "git:branches":
        return [{ name: "main", current: true, ahead: 0, behind: 0 }];
      case "team:state":
        return {
          profile: { name: "", email: "" },
          publicKey: "",
          host: { enabled: false },
          hosting: null,
          hostError: null,
          connections: [],
          discovered: [],
        };
      case "hub:state":
        return { jobs: [], models: [], deployments: [], tools: { items: [] } };
      case "omniroute:state": {
        const mk = (i: number, inChain: boolean) => ({
          id: `preview/model-${i}`,
          provider: "preview",
          name: `Preview model ${i}`,
          contextLength: 32000,
          maxOutputTokens: 4096,
          toolCalling: true,
          ok: true,
          latencyMs: 400 + i * 10,
          error: null,
          systemAsUser: false,
          inputLimitChars: null,
          agentReady: true,
          chainIndex: inChain ? i : null,
        });
        return {
          phase: "running",
          version: "0.0.0-web",
          node: { path: null, version: "22", ok: true, detail: "web preview" },
          baseUrl: "http://127.0.0.1:8317/v1",
          dashboardUrl: "http://127.0.0.1:8317",
          busy: null,
          error: null,
          logTail: "",
          providers: [],
          connections: [],
          models: Array.from({ length: 16 }, (_, i) => mk(i, i < 6)),
          comboName: "preview",
        };
      }
      case "app:info":
        return { version: "0.1.0-web-preview", platform: "web" };
      default:
        return null;
    }
  },
  onTurnEvent: off,
  onPtyData: off,
  onPtyExit: off,
  onFsChanged: off,
  onStatus: off,
  onModelProgress: off,
  onSettings: off,
  onBrowserState: off,
  onTeamState: off,
  onHubState: off,
  onOmniRouteState: off,
  onTaskBoard: off,
  onTeamEvent: off,
  browserBounds() {},
  pushEditorState() {},
  window: {
    minimize() {},
    maximize() {},
    close() {},
    closeOk() {},
    setZoom() {},
    onCloseAsk() {
      return () => undefined;
    },
    platform: "web",
  },
};
