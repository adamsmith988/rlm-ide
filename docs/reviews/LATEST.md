# Review — QC campaign — 2026-11-28

| | |
|---|---|
| Date | 2026-11-28 → 2026-11-29 |
| Build | electron + web mock |
| Display | primary (computer-use); secondary avoided |
| Fixture | `d:\RLM\rlm-ide-src\.qc-tmp\fixture-workspace` |
| User data | isolated `RLM_USER_DATA` under `.qc-tmp/user-data` |

## Results

Full report: [qc-2026-11-28/REPORT.md](qc-2026-11-28/REPORT.md)

- Vitest final: **224 passed** / 32 skipped / 0 failed
- Web git panel blank (D-W001) **fixed** and retested
- Error reporter (`reportFailure` + dismissible error toasts) landed
- Open leftovers: `approvalMode` unused (D-S001), MCP plaintext headers (D-S002), deeper hub/settings blank cascades after prior crashes (D-W002+)

## Prior journey

Previous smoke: [run-2026-11-25T15-06-05](run-2026-11-25T15-06-05/REPORT.md) (24/24 UI probe).
