import sqlite3, os, json
from datetime import datetime, timezone

db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
cur = con.cursor()

print("=== CHATS (newest first) ===")
for r in cur.execute("select id, title, workspace_id, created_at, updated_at from chats order by updated_at desc limit 10"):
    print(dict(r))

print("\n=== TURNS (newest first) ===")
for r in cur.execute("select id, chat_id, idx, status, created_at, substr(user_text,1,240) as user, substr(assistant_text,1,400) as asst, length(events) as evlen from turns order by created_at desc limit 8"):
    d = dict(r)
    print("---")
    for k, v in d.items():
        print(f"  {k}: {v}")

print("\n=== LATEST TURN TOOL EVENTS ===")
row = cur.execute("select id, events, meta, status, user_text from turns order by created_at desc limit 1").fetchone()
if row:
    print("turn", row["id"], "status", row["status"])
    print("user:", (row["user_text"] or "")[:500])
    events = []
    try:
        events = json.loads(row["events"] or "[]")
    except Exception as e:
        print("events parse fail", e, "rawlen", len(row["events"] or ""))
    tools = []
    for e in events:
        t = e.get("type")
        if t == "tool_call":
            tools.append({"tool": (e.get("call") or {}).get("toolId"), "args": (e.get("call") or {}).get("args")})
        elif t == "tool_result":
            tools.append({"result": e.get("callId"), "ok": e.get("ok"), "preview": str(e.get("result"))[:180]})
        elif t in ("error", "failed", "turn_failed", "status"):
            tools.append({t: e})
    print("event_count", len(events), "toolish", len(tools))
    for x in tools[:60]:
        print(json.dumps(x, ensure_ascii=False)[:300])

print("\n=== EDITS newest ===")
for r in cur.execute("select edit_id, path, state, created_at, length(after_text) as after_len from edits order by created_at desc limit 15"):
    print(dict(r))
