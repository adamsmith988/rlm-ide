import { defaultSettings, type Settings } from "@rlm/contracts";

/** Stub Electron preload bridge so the React UI can run in a normal browser. */
const settings: Settings = defaultSettings();
const off = () => () => undefined;

window.rlm = {
  invoke: async (channel) => {
    switch (channel) {
      case "settings:get":
        return settings;
      case "settings:update":
        return settings;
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
  onMcpState: off,
  onTaskBoard: off,
  onTeamEvent: off,
  browserBounds() {},
  pushEditorState() {},
  window: { minimize() {}, maximize() {}, close() {}, platform: "web" },
};
