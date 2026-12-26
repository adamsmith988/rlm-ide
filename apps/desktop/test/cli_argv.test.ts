import { describe, expect, it } from "vitest";
import { IpcSchemas } from "@rlm/contracts";
import { parseCliFlags, parseCliMode, payloadFromArgs } from "../src/main/cli_argv";

describe("parseCliMode", () => {
  it("leaves the GUI path when --cli is absent", () => {
    expect(parseCliMode(["/usr/bin/rlm-ide", "."], "/usr/bin/rlm-ide")).toEqual({ kind: "gui" });
  });

  it("takes arguments after --cli and drops Electron host flags", () => {
    const m = parseCliMode(["/opt/electron", "--no-sandbox", ".", "--cli", "ask", "hello"], "/opt/electron");
    expect(m).toEqual({ kind: "cli", args: ["ask", "hello"] });
  });

  it("treats an executable named rlm as CLI", () => {
    const m = parseCliMode(["/usr/bin/rlm", "app:info"], "/usr/bin/rlm");
    expect(m).toEqual({ kind: "cli", args: ["app:info"] });
  });
});

describe("parseCliFlags", () => {
  it("pulls --root and --yes from any position", () => {
    expect(parseCliFlags(["ask", "--root", "/tmp/p", "--yes", "do it"])).toEqual({
      root: "/tmp/p",
      json: false,
      yes: true,
      rest: ["ask", "do it"],
    });
  });
});

describe("payloadFromArgs", () => {
  it("fills the single required string field from leftover words", () => {
    const p = payloadFromArgs(IpcSchemas["workspace:open"], ["/tmp/project"]);
    expect(p).toEqual({ root: "/tmp/project" });
  });

  it("parses JSON objects for a channel", () => {
    const p = payloadFromArgs(IpcSchemas["chat:rename"], ['{"chatId":"c1","title":"Hi"}']);
    expect(p).toEqual({ chatId: "c1", title: "Hi" });
  });

  it("maps --field flags from the schema, not a hard-coded list", () => {
    const p = payloadFromArgs(IpcSchemas["memory:add"], ["--text", "likes tea", "--about", "user"]);
    expect(p).toEqual({ text: "likes tea", about: "user" });
  });
});
