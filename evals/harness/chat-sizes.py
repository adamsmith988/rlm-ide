import sqlite3, os
db = os.path.join(os.environ["APPDATA"], "RLM IDE", "rlm-ide.db")
c = sqlite3.connect(db)
print("chats:")
for r in c.execute("SELECT id, title, workspace_id, updated_at FROM chats ORDER BY updated_at DESC"):
    print(r)
print("\nevents sizes by chat:")
for r in c.execute(
    """
    SELECT chat_id, COUNT(*), SUM(length(events)), MAX(length(events))
    FROM turns GROUP BY chat_id ORDER BY 3 DESC
    """
):
    print(r)
