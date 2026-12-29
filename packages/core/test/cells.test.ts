import { describe, expect, it } from "vitest";
import { CellFenceFilter, extractCells, stripCells, syntaxHint, unclosedCellAt } from "../src/application/rlm/cells";

describe("cells", () => {
  it("extracts closed repl cells only", () => {
    const t = "Plan.\n```repl\nprint(1)\n```\nthen\n```python\nnot_run()\n```\n```repl\nprint(2)\n```";
    expect(extractCells(t)).toEqual(["print(1)", "print(2)"]);
    expect(unclosedCellAt(t)).toBe(-1);
  });

  it("does not close a cell on backticks inside a string", () => {
    const t = '```repl\nfs.write_file(path="README.md", content="```js\\nx()\\n```")\nprint("ok")\n```';
    expect(extractCells(t)).toEqual(['fs.write_file(path="README.md", content="```js\\nx()\\n```")\nprint("ok")']);
  });

  it("detects a cell cut off at the output limit", () => {
    const t = "Writing files.\n```repl\nprint(1)\n```\n```repl\nfs.write_file(path='a.html', content='''<html>";
    expect(extractCells(t)).toEqual(["print(1)"]);
    expect(unclosedCellAt(t)).toBe(t.indexOf("```repl\nfs"));
    expect(stripCells(t.slice(0, unclosedCellAt(t)))).toBe("Writing files.");
  });

  it("hints when JavaScript is run as Python", () => {
    expect(syntaxHint("const x = require('./a');", "SyntaxError: invalid syntax")).toMatch(/shell\.run/);
    expect(syntaxHint('fs.write_file(path="a.js", content="x\\n', "SyntaxError: unterminated string literal")).toMatch(/triple-quoted/);
    expect(syntaxHint("print(1)", "NameError: x")).toBe("");
  });

  it("stream filter hides cells split across chunks", () => {
    const f = new CellFenceFilter();
    const text = "Hi.\n```repl\ncode = '```python'\nprint(code)\n```\nDone.";
    let out = "";
    for (let i = 0; i < text.length; i += 3) out += f.push(text.slice(i, i + 3));
    out += f.flush();
    expect(out).toBe("Hi.\n\nDone.");
  });

  it("runs XML action envelopes as repl cells and hides them from prose", () => {
    const t = `Look.\n<tool_call>\n<function=repl>\n<parameter=code>\nprint(fs.list_dir("."))\n</parameter>\n</function>\n</tool_call>\nThanks.`;
    expect(extractCells(t)).toEqual(['print(fs.list_dir("."))']);
    expect(stripCells(t)).toBe("Look.\n\nThanks.");
  });

  it("unwraps a kernel envelope whose body is in command=, not a call to a missing repl()", () => {
    const t = `<tool_call><function=repl><parameter=command>print(fs.list_dir("."))</parameter></function></tool_call>`;
    expect(extractCells(t)).toEqual(['print(fs.list_dir("."))']);
  });

  it("turns dotted tool envelopes into python calls without a model-specific name list", () => {
    const t = `<tool_call><function=fs.read_file><parameter=path>NOTES.md</parameter></function></tool_call>`;
    expect(extractCells(t)).toEqual(['print(fs.read_file(path="NOTES.md"))']);
    const sh = `<tool_call><function=shell.run><parameter=command>git status</parameter></function></tool_call>`;
    expect(extractCells(sh)).toEqual(['print(shell.run(command="git status"))']);
  });

  it("accepts json objects inside an envelope using whatever key names the model picked", () => {
    const t = `<function_call>{"tool":"repl","arguments":{"code":"print(2)"}}</function_call>`;
    expect(extractCells(t)).toEqual(["print(2)"]);
  });

  it("stream filter hides envelopes split across chunks", () => {
    const text = "Hi.\n<tool_call><function=repl><parameter=code>\nprint(1)\n</parameter></function></tool_call>\nBye.";
    for (const size of [1, 2, 3, 5, 8]) {
      const f = new CellFenceFilter();
      let out = "";
      for (let i = 0; i < text.length; i += size) out += f.push(text.slice(i, i + size));
      out += f.flush();
      expect(out.replace(/\n+/g, "\n").trim()).toBe("Hi.\nBye.");
    }
  });
});
