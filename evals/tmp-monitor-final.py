import sqlite3, os, json, time
from collections import Counter

db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
turn = "turn_mwt62r5l2boor14"
for i in range(30):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    r = con.execute(
        "select status, length(coalesce(events,'')) ev, length(coalesce(assistant_text,'')) asst, substr(coalesce(assistant_text,''),1,500) preview from turns where id=?",
        (turn,),
    ).fetchone()
    print(f"#{i} status={r['status']} ev={r['ev']} asst={r['asst']}")
    if r["status"] != "running":
        row = con.execute("select events, assistant_text from turns where id=?", (turn,)).fetchone()
        events = json.loads(row["events"] or "[]")
        print("types", dict(Counter(e.get("type") for e in events)))
        skills = mcp = fs = web = other = 0
        for e in events:
            if e.get("type") != "tool_call":
                continue
            tid = (e.get("call") or {}).get("toolId") or ""
            if tid.startswith("skills."):
                skills += 1
                print("SKILL", tid, json.dumps((e.get("call") or {}).get("args"), ensure_ascii=False)[:160])
            elif tid.startswith("mcp."):
                mcp += 1
                print("MCP", tid, json.dumps((e.get("call") or {}).get("args"), ensure_ascii=False)[:200])
            elif tid.startswith("fs."):
                fs += 1
            elif tid.startswith("web."):
                web += 1
                print("WEB", tid, json.dumps((e.get("call") or {}).get("args"), ensure_ascii=False)[:160])
            else:
                other += 1
                print("OTHER", tid)
        print(f"counts skills={skills} mcp={mcp} fs={fs} web={web} other={other}")
        print("ASST:\n", row["assistant_text"] or "")
        break
    con.close()
    time.sleep(6)
else:
    print("still running; board/files already complete")
