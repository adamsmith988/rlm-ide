import sqlite3, os, json, time

db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
turn = "turn_mwt62r5l2boor14"
board = os.path.join(os.environ["APPDATA"], "RLM IDE", "task-boards", "chat_mwt62r5b1mleqip.json")

for i in range(24):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    r = con.execute(
        "select status, length(coalesce(events,'')) ev, length(coalesce(assistant_text,'')) asst from turns where id=?",
        (turn,),
    ).fetchone()
    edits = list(
        con.execute(
            "select path, state, created_at, length(after_text) n from edits where turn_id=? order by created_at",
            (turn,),
        )
    )
    print(f"#{i} status={r['status']} ev={r['ev']} asst={r['asst']} edits={len(edits)}")
    for e in edits[-10:]:
        print(" ", dict(e))
    if os.path.exists(board):
        b = json.load(open(board, encoding="utf-8"))
        print(" board", [(s["status"], s["text"][:40], (s.get("note") or "")[:80]) for s in b.get("steps", [])])
        print(" board_updated", b.get("updatedAt"))
    if r["status"] != "running":
        # final tool dump
        row = con.execute("select events, assistant_text from turns where id=?", (turn,)).fetchone()
        events = json.loads(row["events"] or "[]")
        from collections import Counter

        print("types", dict(Counter(e.get("type") for e in events)))
        for e in events:
            if e.get("type") == "tool_call":
                c = e.get("call") or {}
                print("CALL", c.get("toolId"), json.dumps(c.get("args"), ensure_ascii=False)[:200])
            if e.get("type") == "tool_result":
                print("RES", e.get("ok"), str(e.get("result"))[:200])
        print("ASST", (row["assistant_text"] or "")[:800])
        break
    con.close()
    time.sleep(8)
else:
    print("still running")
