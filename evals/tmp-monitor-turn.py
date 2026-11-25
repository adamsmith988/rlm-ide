import sqlite3, os, json, time

db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
turn_id = "turn_mwt62r5l2boor14"

for i in range(36):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    r = con.execute(
        "select id, status, length(coalesce(events,'')) ev, length(coalesce(assistant_text,'')) asst, meta, events, substr(coalesce(assistant_text,''),1,300) preview from turns where id=?",
        (turn_id,),
    ).fetchone()
    if not r:
        print("turn missing")
        break
    print(f"#{i} status={r['status']} ev={r['ev']} asst={r['asst']}")
    if r["meta"]:
        try:
            print(" meta", json.dumps(json.loads(r["meta"]))[:400])
        except Exception:
            print(" meta_raw", r["meta"][:300])
    if r["ev"] and r["ev"] > 2:
        try:
            events = json.loads(r["events"] or "[]")
        except Exception:
            events = []
        tools = []
        for e in events:
            if e.get("type") == "tool_call":
                tools.append((e.get("call") or {}).get("toolId"))
            elif e.get("type") in ("error", "failed", "model_error", "turn_failed"):
                tools.append(e.get("type") + ":" + str(e)[:160])
        print(" tools", tools[:40])
        print(" preview", r["preview"])
    if r["status"] != "running":
        print("FINAL preview:", r["preview"])
        # dump tool summary
        try:
            events = json.loads(r["events"] or "[]")
        except Exception:
            events = []
        print("event_types", {})
        from collections import Counter

        c = Counter(e.get("type") for e in events)
        print(dict(c))
        for e in events:
            if e.get("type") == "tool_call":
                call = e.get("call") or {}
                print("CALL", call.get("toolId"), json.dumps(call.get("args"), ensure_ascii=False)[:180])
            if e.get("type") == "tool_result" and not e.get("ok"):
                print("FAIL", e.get("callId"), str(e.get("result"))[:240])
        break
    con.close()
    time.sleep(5)
else:
    print("still running after poll window")
