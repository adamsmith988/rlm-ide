# QC Report — RLM IDE — 2026-11-28 / 2026-11-29

| | |
|---|---|
| Campaign | Six-role QC with parallel catalog, locked live lanes, root-cause, reporter, fixes |
| Tree | `rlm-ide-src` @ local worktree |
| Fixture | `d:\RLM\rlm-ide-src\.qc-tmp\fixture-workspace` (copy of Desktop/test) |
| User data | `d:\RLM\rlm-ide-src\.qc-tmp\user-data` |
| Electron | primary display (secondary blocked computer-use) |
| Web | `http://127.0.0.1:5174` mock IPC |

## Summary

| Lane | Result |
|---|---|
| Wave1 catalogs | 6/6 written under `catalog/` |
| Vitest Wave2 | 13 failed / 211 passed / 32 skipped |
| Vitest after Wave5 | **224 passed** / 32 skipped / **0 failed** |
| Web Wave2 | 7 blank/crash fails (git mock cascade) |
| Web retest | **Source control mounts** (branch `main`, No changes) after D-W001 fix |
| Electron Wave2 | Workbench exercised; Welcome-without-workspace n/a (RLM_OPEN_WORKSPACE) |

## Defect ledger

| ID | Category | Status | Fix |
|---|---|---|---|
| D-V001 | silent-wrong | **fixed** | OpenAI quirks + max_tokens heal; router protocol/listProviderModels; script-aware `estimateTokens`; optional `protocol` on ProviderConfig |
| D-V002 | silent-wrong | **fixed** | BeaconListener rejects bind failure; hub test retries ports |
| D-V003 | silent-wrong | **fixed** | Integration assertion normalizes CRLF/whitespace |
| D-V004 | false-failure | **fixed** | long_tasks resolves real python like kernel |
| D-W001 | silent-wrong | **fixed** | web-mock `git:status`/`git:branches` shapes; GitPanel/Explorer Array.isArray + `reportFailure` |
| D-W002–007 | cascade blanks | **mitigated** | Root was D-W001 uncaught throw; retest git OK; remaining hub/settings deep paths deferred |
| D-S001 | security-control | **open** | `approvalMode` still unused by ToolExecutor |
| D-S002 | security-control | **open** | MCP headers/env still plaintext in settings.json |

## Wave4 — error reporter

- `reportFailure(scope, error)` + `sanitizeErrorText` in [`api.ts`](../../apps/desktop/src/renderer/src/api.ts)
- Error toasts sticky with **Dismiss** in [`Toasts.tsx`](../../apps/desktop/src/renderer/src/components/Toasts.tsx) / [`store.ts`](../../apps/desktop/src/renderer/src/store.ts)
- Wired silent catches: GitPanel, Explorer, Composer, TerminalPanel, AgentPanel feedback, history snapshot, task board

## Out of campaign (unchanged)

- `dist:win` / code signing
- Paid model live turns
- Team hub bind `0.0.0.0` / LAN hosting

## Artifacts

- `LOCKS.md`, `catalog/*`, `ledger/*`, `results-*.md`, `vitest-*.txt`, `screenshots/`
