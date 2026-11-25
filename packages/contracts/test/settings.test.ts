import { describe, expect, it } from "vitest";
import { defaultSettings, migrateSettings, resolvedTheme, Settings, SETTINGS_VERSION } from "../src";

describe("settings migration", () => {
  it("moves files from before per-project memory to it, once", () => {
    const old = { memory: { longTermScope: "user", minScore: 0.45, sessionLimit: 3 } };
    const s = Settings.parse(migrateSettings(old));
    expect(s.settingsVersion).toBe(SETTINGS_VERSION);
    expect(s.memory).toMatchObject({ longTermScope: "workspace", minScore: 0.55, sessionLimit: 3 });
    // A user who picks "all projects" again keeps it.
    const later = { ...s, memory: { ...s.memory, longTermScope: "user" } };
    expect(Settings.parse(migrateSettings(later)).memory.longTermScope).toBe("user");
  });

  it("leaves a tuned recall threshold alone and starts new installs on the current defaults", () => {
    expect(Settings.parse(migrateSettings({ memory: { minScore: 0.7 } })).memory.minScore).toBe(0.7);
    expect(Settings.parse(migrateSettings({}))).toEqual(defaultSettings());
  });

  it("copies the old theme into appearance.colorScheme for v3 and fills chrome/palette for v4", () => {
    const s = Settings.parse(migrateSettings({ theme: "light", settingsVersion: 2 }));
    expect(s.settingsVersion).toBe(SETTINGS_VERSION);
    expect(s.appearance.colorScheme).toBe("light");
    expect(s.appearance.uiFont).toBe("inter");
    expect(s.appearance.diffSideBySide).toBe(true);
    expect(s.appearance.chrome).toBe("sharp");
    expect(s.appearance.palette).toBe("ink");
  });

  it("keeps an appearance.colorScheme the user already set", () => {
    const s = Settings.parse(migrateSettings({ theme: "dark", settingsVersion: 2, appearance: { colorScheme: "system" } }));
    expect(s.appearance.colorScheme).toBe("system");
  });

  it("adds chrome and palette defaults when migrating from v3", () => {
    const s = Settings.parse(migrateSettings({ settingsVersion: 3, appearance: { colorScheme: "dark" } }));
    expect(s.settingsVersion).toBe(SETTINGS_VERSION);
    expect(s.appearance.chrome).toBe("sharp");
    expect(s.appearance.palette).toBe("ink");
  });

  it("maps autoApplyEdits to applyEdits on v5 and fills editor/files/search/terminal", () => {
    const auto = Settings.parse(migrateSettings({ settingsVersion: 4, tools: { autoApplyEdits: true } }));
    expect(auto.settingsVersion).toBe(5);
    expect(auto.tools.applyEdits).toBe("auto");
    expect(auto.editor.tabSize).toBe(2);
    expect(auto.files.autoSave).toBe("off");
    expect(auto.search.excludePreset).toBe("default");
    expect(auto.terminal.scrollback).toBe(5000);

    const ask = Settings.parse(migrateSettings({ settingsVersion: 4, tools: { autoApplyEdits: false } }));
    expect(ask.tools.applyEdits).toBe("ask");
  });
});

describe("workspace settings merge", () => {
  it("applies only whitelisted keys and ignores appearance/models", async () => {
    const { mergeWorkspaceSettings, defaultSettings } = await import("../src");
    const user = defaultSettings();
    const merged = mergeWorkspaceSettings(user, {
      appearance: { palette: "mist" },
      editor: { tabSize: 4, stickyScroll: true },
      tools: { approvalMode: "workspace", workspaceAllow: ["*"], applyEdits: "diff" },
      models: [],
    });
    expect(merged.appearance.palette).toBe("ink");
    expect(merged.editor.tabSize).toBe(4);
    expect(merged.editor.stickyScroll).toBe(true);
    expect(merged.tools.approvalMode).toBe("workspace");
    expect(merged.tools.applyEdits).toBe("diff");
    expect(merged.tools.workspaceAllow).toEqual([]);
    expect(merged.models.length).toBeGreaterThan(0);
  });
});

describe("appearance defaults", () => {
  it("parses empty settings with the appearance block filled in", () => {
    const s = defaultSettings();
    expect(s.appearance).toMatchObject({
      uiFont: "inter",
      codeFont: "jetbrains",
      uiFontSize: 13,
      chatFontSize: 13,
      terminalFontSize: 13,
      colorScheme: "dark",
      chrome: "sharp",
      palette: "ink",
      activityBarSide: "left",
      showGitDecorations: true,
    });
  });

  it("keeps a typed color string (invalid ones are ignored when applied)", () => {
    expect(Settings.parse({ appearance: { colors: { bg: "red" } } }).appearance.colors.bg).toBe("red");
    expect(Settings.parse({ appearance: { colors: { bg: "#0b0b0c" } } }).appearance.colors.bg).toBe("#0b0b0c");
  });

  it("falls back to sharp/ink for unknown chrome or palette ids", () => {
    expect(Settings.parse({ appearance: { chrome: "neon", palette: "aurora" } }).appearance).toMatchObject({
      chrome: "sharp",
      palette: "ink",
    });
  });
});

describe("resolvedTheme", () => {
  it("follows the OS when colorScheme is system", () => {
    const s = defaultSettings();
    s.appearance.colorScheme = "system";
    expect(resolvedTheme(s, true)).toBe("dark");
    expect(resolvedTheme(s, false)).toBe("light");
  });

  it("uses the explicit colorScheme otherwise", () => {
    const s = defaultSettings();
    s.appearance.colorScheme = "light";
    expect(resolvedTheme(s, true)).toBe("light");
  });
});
