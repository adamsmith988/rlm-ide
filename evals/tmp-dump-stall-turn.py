import sqlite3, os, json
from collections import Counter

db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

# latest turns for the Northwind chat
rows = con.execute(
    """
    select id, chat_id, status, created_at,
           length(coalesce(events,'')) ev,
           length(coalesce(assistant_text,'')) asst,
           substr(coalesce(assistant_text,''),1,1200) preview,
           substr(coalesce(user_text,''),1,200) user
    from turns
    where chat_id='chat_mwt62r5b1mleqip' or id='turn_mwt62r5l2boor14'
    order by created_at desc
    """
).fetchall()
print("=== TURNS ===")
for r in rows:
    print(dict(r))

# Prefer the stalled one, else newest
target = "turn_mwt62r5l2boor14"
if not any(r["id"] == target for r in rows) and rows:
    target = rows[0]["id"]

row = con.execute("select * from turns where id=?", (target,)).fetchone()
if not row:
    print("no turn")
    raise SystemExit
print("\n=== TARGET", target, "status", row["status"], "===")
print("ASST:\n", (row["assistant_text"] or "")[:2000])
events = json.loads(row["events"] or "[]")
print("\nevent_types", dict(Counter(e.get("type") for e in events)))
print("event_count", len(events))

# Show cut / error / thinking related
for e in events:
    t = e.get("type")
    if t in ("error", "failed", "turn_failed", "cut", "warning", "status", "model", "step"):
        print("EVT", t, json.dumps(e, ensure_ascii=False)[:400])
    if t == "tool_call":
        print("CALL", (e.get("call") or {}).get("toolId"))
    if t == "tool_result" and not e.get("ok"):
        print("FAIL", str(e.get("result"))[:240])

# Look for the exact stop message in events dump
blob = json.dumps(events)
for needle in ["reasoning without acting", "repeating itself", "stopped", "cutBy", "thinking"]:
    if needle in blob:
        print("FOUND", needle)

# Print last 15 events compactly
print("\n=== LAST EVENTS ===")
for e in events[-20:]:
    t = e.get("type")
    if t == "tool_call":
        print(t, (e.get("call") or {}).get("toolId"))
    elif t == "tool_result":
        print(t, "ok="+str(e.get("ok")), str(e.get("result"))[:120].replace("\n", " "))
    else:
        print(t, json.dumps(e, ensure_ascii=False)[:220])
