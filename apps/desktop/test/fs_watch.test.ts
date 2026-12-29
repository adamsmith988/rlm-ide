import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FsService } from "../src/main/fs_service";

describe("FsService watch", () => {
  let dir = "";
  afterEach(() => {
    if (!dir) return;
    try {
      chmodSync(path.join(dir, "secret"), 0o700);
    } catch {
      /* already gone */
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it("does not throw when a nested directory is unreadable", async () => {
    dir = path.join(os.tmpdir(), `rlm-watch-${process.pid}`);
    mkdirSync(path.join(dir, "ok"), { recursive: true });

    const errors: unknown[] = [];
    const onUncaught = (err: unknown) => errors.push(err);
    process.on("uncaughtException", onUncaught);
    try {
      const fs = new FsService(() => undefined);
      fs.open(dir);
      mkdirSync(path.join(dir, "secret"));
      chmodSync(path.join(dir, "secret"), 0o000);
      writeFileSync(path.join(dir, "ok", "a.txt"), "x");
      await new Promise((r) => setTimeout(r, 400));
    } finally {
      process.off("uncaughtException", onUncaught);
    }
    expect(errors).toEqual([]);
  });
});
