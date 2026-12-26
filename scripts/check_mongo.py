import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

uri = os.environ.get("FRIENDLY_MONGODB_URI", "")
db_name = os.environ.get("FRIENDLY_MONGODB_DB", "friendly")

if not uri:
    print("FRIENDLY_MONGODB_URI is missing in .env")
    sys.exit(1)

client = MongoClient(uri, serverSelectionTimeoutMS=15000)
try:
    client.admin.command("ping")
    db = client[db_name]
    result = db["_healthcheck"].insert_one({"ok": True})
    db["_healthcheck"].delete_one({"_id": result.inserted_id})
    print("Atlas connection OK, database:", db_name)
except Exception as exc:
    print("Atlas connection FAILED:", type(exc).__name__, str(exc)[:300])
    sys.exit(1)
finally:
    client.close()
