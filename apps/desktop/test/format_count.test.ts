import { describe, expect, it } from "vitest";
import { formatCountBadge, formatCountLabel } from "../src/renderer/src/ui/formatCount";

describe("formatCountBadge", () => {
  it("hides non-positive", () => {
    expect(formatCountBadge(0)).toBeNull();
    expect(formatCountBadge(-1)).toBeNull();
  });

  it("shows exact counts under 100", () => {
    expect(formatCountBadge(1)).toBe("1");
    expect(formatCountBadge(12)).toBe("12");
    expect(formatCountBadge(99)).toBe("99");
  });

  it("caps large counts", () => {
    expect(formatCountBadge(100)).toBe("99+");
    expect(formatCountBadge(1200)).toBe("99+");
  });
});

describe("formatCountLabel", () => {
  it("pluralizes and caps", () => {
    expect(formatCountLabel(1, "change")).toBe("1 change");
    expect(formatCountLabel(3, "change")).toBe("3 changes");
    expect(formatCountLabel(150, "file")).toBe("99+ files");
  });
});
