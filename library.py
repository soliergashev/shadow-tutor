import hashlib
import sqlite3
from contextlib import closing

from config import ROOT

FILES = ROOT / "uploads"
FILES.mkdir(exist_ok=True)


def sql(query, *params):
    with closing(sqlite3.connect(ROOT / "library.db")) as db, db:
        db.row_factory = sqlite3.Row
        return [dict(r) for r in db.execute(query, params)]


sql("""CREATE TABLE IF NOT EXISTS entries(
 id TEXT PRIMARY KEY, subject TEXT, kind TEXT, title TEXT,
 digest TEXT, state TEXT, payload TEXT, UNIQUE(subject,kind,digest))""")


def get(key):
    rows = sql("SELECT * FROM entries WHERE id=?", key)
    return rows[0] if rows else None


def save(key, subject, kind, title, body, original=None):
    raw = original if original is not None else body.encode()
    digest = hashlib.sha256(raw).hexdigest()
    if kind != "event":
        path = FILES / digest
        if not path.exists():
            path.write_bytes(raw)
    sql(
        "INSERT OR IGNORE INTO entries VALUES(?,?,?,?,?,'pending',?)",
        key,
        subject,
        kind,
        title,
        digest,
        body if kind in ("event", "pdf") else None,
    )
    return (
        get(key)
        or sql(
            "SELECT * FROM entries WHERE subject=? AND kind=? AND digest=?",
            subject,
            kind,
            digest,
        )[0]
    )


def read(row):
    return row["payload"] or (FILES / row["digest"]).read_text()


def state(key, value):
    sql("UPDATE entries SET state=? WHERE id=?", value, key)


sql(
    "CREATE TABLE IF NOT EXISTS subjects(id TEXT PRIMARY KEY, title TEXT UNIQUE COLLATE NOCASE, description TEXT)"
)

sql("""CREATE TABLE IF NOT EXISTS pdf_lessons(
 id TEXT PRIMARY KEY, document TEXT, content TEXT, response TEXT)""")

sql("""CREATE TABLE IF NOT EXISTS lesson_progress(
 lesson TEXT, section TEXT, PRIMARY KEY(lesson, section))""")
sql("""CREATE TABLE IF NOT EXISTS lesson_answers(
 id TEXT PRIMARY KEY, lesson TEXT, question TEXT, option INTEGER,
 confidence INTEGER, correct INTEGER, finished INTEGER DEFAULT 0)""")

sql("""CREATE TABLE IF NOT EXISTS refinements(
 attempt TEXT PRIMARY KEY, status TEXT, detail TEXT, at TEXT)""")

sql("CREATE TABLE IF NOT EXISTS hidden_subjects(id TEXT PRIMARY KEY)")
