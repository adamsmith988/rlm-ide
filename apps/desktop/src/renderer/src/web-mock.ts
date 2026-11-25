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
      case "dialog:openFolder":
        return null;
      case "chat:list":
      case "models:status":
        return [];
      case "git:status":
        return { branch: null, dirty: 0 };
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
