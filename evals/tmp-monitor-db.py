import sqlite3, os, json, time
from datetime import datetime

db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
cur = con.cursor()
tables = [r[0] for r in cur.execute("select name from sqlite_master where type='table' order by 1")]
print("TABLES", tables)
for t in tables:
    try:
        cols = [r[1] for r in cur.execute(f"pragma table_info({t})")]
        print(f"\n## {t} cols={cols}")
        n = cur.execute(f"select count(*) from {t}").fetchone()[0]
        print(f"count={n}")
    except Exception as e:
        print(t, e)
