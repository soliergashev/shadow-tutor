import asyncio
import json
import os
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Request,
)
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import agent
import library as db
import worker
import pdf_study
from assessment import BANK, LESSONS, graph

SUBJECTS = {
    "cloud": "Cloud Computing",
    "python": "Python Essentials",
    "english": "Everyday English",
    "ml": "Machine Learning",
}


@asynccontextmanager
async def lifespan(app):
    owner = worker.startup()
    try:
        yield
    finally:
        owner.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory="static"))


@app.middleware("http")
async def limit(request: Request, call_next):
    if request.method == "POST":
        size = request.headers.get("content-length", "")
        if (
            not size.isdigit()
            or int(size)
            > (pdf_study.MAX_BYTES if request.url.path.endswith("/pdf") else 16384)
            or "transfer-encoding" in request.headers
        ):
            return JSONResponse({"detail": "Request too large"}, 413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
    )
    return response


@app.get("/")
def home():
    return FileResponse("static/design/index.html")


@app.get("/health")
def health():
    return {"ok": True}


def auth(x_password: str = Header(default="")):
    password = os.getenv("DEMO_PASSWORD")
    if not password or not secrets.compare_digest(
        password.encode(), x_password.encode()
    ):
        raise HTTPException(401, "Check demo password")


api = APIRouter(prefix="/api", dependencies=[Depends(auth)])


def catalog():
    hidden = {r["id"] for r in db.sql("SELECT id FROM hidden_subjects")}
    return {
        k: v
        for k, v in {
            **SUBJECTS,
            **{row["id"]: row["title"] for row in db.sql("SELECT * FROM subjects")},
        }.items()
        if k not in hidden
    }


class Subject(BaseModel):
    title: str = Field(min_length=1, max_length=48)
    description: str = Field(default="", max_length=140)
    # Goal-based subjects: lessons are written from these, remembered in Cognee.
    level: str = Field(default="", max_length=20)
    preferences: str = Field(default="", max_length=300)


@api.post("/subjects")
def create_subject(body: Subject, tasks: BackgroundTasks):
    title = body.title.strip()
    if not title or title.casefold() in {v.casefold() for v in catalog().values()}:
        raise HTTPException(409, "Choose a unique subject name")
    key = "s" + uuid.uuid4().hex
    db.sql(
        "INSERT OR IGNORE INTO subjects VALUES(?,?,?)",
        key,
        title,
        body.description.strip(),
    )
    if key not in catalog():
        raise HTTPException(409, "Subject exists")
    goal = body.description.strip()
    if body.level and goal:
        record = dict(
            id="goal-" + key,
            type="goal",
            subject=title,
            goal=goal,
            level=body.level.strip(),
            preferences=body.preferences.strip(),
            date=datetime.now(timezone.utc).isoformat(),
        )
        row = db.save(record["id"], key, "goal", "Learning goal", json.dumps(record))
        queue(row, tasks)
    return {"id": key}


@api.delete("/subjects/{subject}")
async def delete_subject(subject: str):
    """Forget a subject in Cognee first, then remove its lessons, answers and files."""
    import memory

    if subject == "cloud":
        raise HTTPException(409, "Cloud Computing is the core demo course and can't be deleted.")
    check(subject)
    entries = await asyncio.to_thread(db.sql, "SELECT id, kind, digest FROM entries WHERE subject=?", subject)
    pdf_ids = [e["id"] for e in entries if e["kind"] == "pdf"]
    try:
        forgotten = await worker.execute(memory.forget_subject, subject, pdf_ids)
    except Exception as exc:
        print("Forget failed", subject, type(exc).__name__)
        raise HTTPException(503, "Could not remove this subject from memory. Nothing was deleted.")

    def remove():
        ids = [e["id"] for e in entries]
        marks = ",".join("?" * len(ids)) or "''"
        lessons = [r["id"] for r in db.sql(f"SELECT id FROM pdf_lessons WHERE document IN ({marks})", *ids)]
        lmarks = ",".join("?" * len(lessons)) or "''"
        db.sql(f"DELETE FROM lesson_progress WHERE lesson IN ({lmarks})", *lessons)
        db.sql(f"DELETE FROM lesson_answers WHERE lesson IN ({lmarks})", *lessons)
        db.sql(f"DELETE FROM pdf_lessons WHERE document IN ({marks})", *ids)
        db.sql(f"DELETE FROM refinements WHERE attempt IN ({marks})", *ids)
        db.sql("DELETE FROM entries WHERE subject=?", subject)
        for e in entries:  # remove stored files no other entry still uses
            if e["digest"] and not db.sql("SELECT 1 FROM entries WHERE digest=?", e["digest"]):
                (db.FILES / e["digest"]).unlink(missing_ok=True)
        if subject in SUBJECTS:
            db.sql("INSERT OR IGNORE INTO hidden_subjects VALUES(?)", subject)
        db.sql("DELETE FROM subjects WHERE id=?", subject)
        return dict(deleted=subject, lessons=len(lessons), entries=len(ids), forgotten=forgotten)

    return await asyncio.to_thread(remove)


def check(subject, live=False):
    if subject not in catalog() or live and subject != "cloud":
        raise HTTPException(404, "Lesson unavailable for this subject")


@api.get("/subjects")
def subjects():
    descriptions = {r["id"]: r["description"] for r in db.sql("SELECT * FROM subjects")}
    return [
        dict(
            id=k,
            title=v,
            example=k in SUBJECTS and k != "cloud",
            description=descriptions.get(k, ""),
            goal=bool(db.sql("SELECT 1 FROM entries WHERE id=?", "goal-" + k)),
            **db.sql(
                "SELECT count(*) documents FROM entries WHERE kind NOT IN ('event','goal','preference') AND subject=?",
                k,
            )[0],
            completed=db.sql(
                "SELECT count(distinct json_extract(payload,'$.concept')) n FROM entries WHERE subject=? AND kind='event' AND json_extract(payload,'$.correct')=1",
                k,
            )[0]["n"]
        )
        for k, v in catalog().items()
    ]


class Document(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=1500)


def status(row):
    out = dict(
        id=row["id"],
        state=(
            "searchable"
            if row["kind"] == "event" and row["state"] == "ready"
            else row["state"]
        ),
    )
    if row["kind"] == "event":
        ref = db.sql("SELECT status, at FROM refinements WHERE attempt=?", row["id"])
        if ref:
            out["refined"] = ref[0]
    return out


def queue(row, tasks):
    if row["state"] != "ready":
        db.state(row["id"], "pending")
        row["state"] = "pending"
        tasks.add_task(worker.write, row["id"])
    return status(row)


@api.post("/subjects/{subject}/documents")
def add(subject: str, doc: Document, tasks: BackgroundTasks):
    check(subject)
    if (
        not doc.title.lower().endswith((".txt", ".md"))
        or not doc.text.strip()
        or "\0" in doc.text
    ):
        raise HTTPException(415, "Use plain text or Markdown")
    row = db.save(str(uuid.uuid4()), subject, "material", doc.title, doc.text)
    return queue(row, tasks)


@api.get("/subjects/{subject}/documents")
def documents(subject: str):
    check(subject)
    return [
        dict(
            **status(r),
            title=r["title"],
            pdf=r["kind"] == "pdf",
            size=(db.FILES / r["digest"]).stat().st_size,
            text=db.read(r),
            sections=["IMG-01", "VOL-01"] if r["id"] == "notes" else [r["id"]]
        )
        for r in db.sql(
            "SELECT * FROM entries WHERE subject=? AND kind NOT IN ('event','goal','preference')", subject
        )
    ]


@api.get("/subjects/{subject}/lessons/{key}")
def lesson(subject: str, key: str):
    check(subject, True)
    if key not in LESSONS:
        raise HTTPException(404)
    name, section, body, example, hint = LESSONS[key]
    return dict(
        name=name,
        section=section,
        body=body,
        example=example,
        hint=hint,
        outline={k: v[0] for k, v in LESSONS.items()},
    )


async def personalize(coro):
    try:
        return await asyncio.wait_for(coro, 45)
    except Exception as exc:
        print("Personalization failed", type(exc).__name__)
        raise HTTPException(
            503, "Personalized review unavailable. Check Cognee and retry."
        )


@api.post("/subjects/{subject}/review")
async def review(subject: str, focus: str | None = None):
    check(subject, True)
    if focus and focus not in LESSONS:
        raise HTTPException(404)
    return await personalize(agent.review(focus))


@api.get("/subjects/{subject}/graph")
async def network(subject: str):
    check(subject)
    if subject != "cloud":
        return dict(nodes=[], authored=[])
    events, _ = await personalize(agent.evidence([]))
    return dict(**graph(events), events=events)


class Submission(BaseModel):
    submission_id: uuid.UUID
    session: uuid.UUID
    option: int = Field(ge=0, strict=True)
    confidence: int = Field(ge=0, le=100, strict=True)


@api.post("/questions/{question}/attempts")
def grade(question: str, sub: Submission, tasks: BackgroundTasks):
    if question not in BANK:
        raise HTTPException(404)
    key = "att-" + str(sub.submission_id)
    concept = question[:-1]
    prompt, choices, correct = BANK[question]
    if sub.option >= len(choices):
        raise HTTPException(422, "Choose one of the offered answers")
    event = dict(
        id=key,
        learner="Alex",
        subject="cloud",
        concept=concept,
        question_id=question,
        question=prompt,
        answer=choices[sub.option],
        confidence=sub.confidence,
        session=str(sub.session),
        source=LESSONS[concept][1],
        correct=sub.option == correct,
        date=datetime.now(timezone.utc).isoformat(),
    )
    row = db.save(key, "cloud", "event", question, json.dumps(event))
    stored = json.loads(row["payload"])
    if any(stored[k] != v for k, v in event.items() if k != "date"):
        raise HTTPException(409, "Submission ID already used")
    return dict(
        **queue(row, tasks),
        answer=correct,
        correct=stored["correct"],
        feedback=LESSONS[concept][2]
    )


def attempt(key):
    row = db.get(key)
    if not row or row["kind"] != "event":
        raise HTTPException(404)
    return row


@api.get("/attempts/{key}")
def progress(key: str):
    return status(attempt(key))


@api.post("/attempts/{key}/retry")
def retry(key: str, tasks: BackgroundTasks):
    return queue(attempt(key), tasks)


@api.get("/decision")
async def decision():
    """Answer "How was I built?" from development memory, read over Cognee MCP."""
    import memory
    import mcp_memory

    try:
        evidence = await asyncio.wait_for(
            mcp_memory.recall(memory.CHECKPOINT + " How was the database lock resolved?"),
            30,
        )
    except Exception as exc:
        print("Development memory (MCP) unavailable", type(exc).__name__)
        raise HTTPException(503, "Development memory unavailable. Check the Cognee MCP server.")
    if memory.CHECKPOINT not in evidence:
        raise HTTPException(503, "Development memory unavailable")
    return dict(evidence[memory.CHECKPOINT], via="Cognee MCP server")


class TutorQuestion(BaseModel):
    concept: str
    question: str = Field(min_length=1, max_length=600)
    previous: list[str] = Field(default_factory=list, max_length=6)


@api.post("/tutor")
async def tutor(body: TutorQuestion):
    if body.concept not in LESSONS:
        raise HTTPException(404)
    return await personalize(
        agent.tutor(body.concept, body.question, [m[:700] for m in body.previous])
    )


def pdf_row(subject, key):
    check(subject)
    row = db.get(key)
    if not row or row["subject"] != subject or row["kind"] != "pdf":
        raise HTTPException(404, "PDF unavailable")
    return row


@api.post("/subjects/{subject}/pdf")
async def upload_pdf(
    subject: str, title: str, request: Request, tasks: BackgroundTasks
):
    check(subject)
    if (
        not title.lower().endswith(".pdf")
        or len(title) > 100
        or request.headers.get("content-type") != "application/pdf"
    ):
        raise HTTPException(415, "Select a PDF with a short filename.")
    raw = await request.body()
    text = await asyncio.to_thread(pdf_study.parse, raw)
    row = await asyncio.to_thread(
        db.save, str(uuid.uuid4()), subject, "pdf", title, text, raw
    )
    return queue(row, tasks)


@api.get("/subjects/{subject}/pdf/{key}")
def original(subject: str, key: str):
    row = pdf_row(subject, key)
    # The stored name is a SHA-256 digest; never let it leave the uploads folder.
    digest = row["digest"]
    path = (db.FILES / digest).resolve()
    if (
        len(digest) != 64
        or any(c not in "0123456789abcdef" for c in digest)
        or path.parent != db.FILES.resolve()
    ):
        raise HTTPException(404, "PDF unavailable")
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=row["title"],
        headers={"X-Content-Type-Options": "nosniff"},
    )


@api.post("/subjects/{subject}/pdf/{key}/retry")
def retry_pdf(subject: str, key: str, tasks: BackgroundTasks):
    return queue(pdf_row(subject, key), tasks)


@api.post("/subjects/{subject}/pdf/{key}/lesson")
async def pdf_lesson(subject: str, key: str):
    row = await asyncio.to_thread(pdf_row, subject, key)
    if row["state"] != "ready":
        raise HTTPException(409, "Wait for indexing to finish.")
    try:
        lesson = await asyncio.wait_for(pdf_study.generate_rich(row), 130)
    except Exception as exc:
        print("PDF lesson unavailable", type(exc).__name__, str(exc)[:200])
        raise HTTPException(
            503,
            "Could not verify a lesson from this PDF. Check Cognee and Claude, then retry.",
        )
    lesson_id = str(uuid.uuid4())
    await asyncio.to_thread(
        db.sql,
        "INSERT INTO pdf_lessons VALUES(?,?,?,NULL)",
        lesson_id,
        key,
        lesson.model_dump_json(),
    )
    return await asyncio.to_thread(one_lesson, lesson_id)


@api.get("/subjects/{subject}/lessons")
def pdf_lessons(subject: str):
    check(subject)
    return list_lessons(subject)


@api.get("/lessons")
def all_lessons():
    return list_lessons()


OPTION_IDS = "abcd"


def lesson_view(r):
    """A generated lesson in the shape the Lessons pages render.

    Quiz answer keys stay on the server until a question is answered.
    """
    lesson = pdf_study.upgrade(r["content"])
    sections = [
        dict(
            id=f"s{i + 1}",
            title=s.title,
            source=dict(doc=r["document"], label=s.quote),
            blocks=[
                {
                    k: v
                    for k, v in b.model_dump().items()
                    if v not in ("", [], None) or k == "type"
                }
                for b in s.blocks
            ],
        )
        for i, s in enumerate(lesson.sections)
    ]
    answers = db.sql(
        "SELECT question, correct, finished FROM lesson_answers WHERE lesson=? ORDER BY rowid",
        r["id"],
    )
    if r["response"] and not answers:  # v1 lessons answered before this format
        old = json.loads(r["response"])
        answers = [
            dict(question="q1", correct=int(old["option"] == lesson.quiz[0].correct), finished=1)
        ]
    latest = {a["question"]: a["correct"] for a in answers}
    read = [
        x["section"]
        for x in db.sql("SELECT section FROM lesson_progress WHERE lesson=?", r["id"])
    ]
    qids = [f"q{i + 1}" for i in range(len(lesson.quiz))]
    finished = any(a["finished"] for a in answers)
    score = (
        dict(correct=sum(bool(latest.get(q)) for q in qids), total=len(qids))
        if finished
        else None
    )
    status = (
        "done"
        if score
        else "quiz"
        if len(set(read)) >= len(sections)
        else "reading"
        if read or answers
        else "new"
    )
    return dict(
        id=r["id"],
        subject=r["subject"],
        document=r["document"],
        sourceName=r["source"],
        goal=r["document"].startswith("goal-"),
        title=lesson.title,
        summary=lesson.summary,
        minutes=lesson.minutes,
        objectives=lesson.objectives,
        source=dict(doc=r["document"]),
        sections=sections,
        terms=lesson.terms,
        recap=lesson.recap,
        quiz=[
            dict(
                id=qids[i],
                section=f"s{q.section + 1}",
                question=q.question,
                options=[
                    dict(id=OPTION_IDS[j], text=o.text) for j, o in enumerate(q.options)
                ],
            )
            for i, q in enumerate(lesson.quiz)
        ],
        read=read,
        status=status,
        score=score,
        wrong=[q for q in qids if q in latest and not latest[q]],
    )


LESSON_SQL = """SELECT l.id, l.document, l.content, l.response, e.title source,
 e.subject FROM pdf_lessons l
 JOIN entries e ON e.id = l.document AND e.kind IN ('pdf', 'goal')"""


def list_lessons(subject=None):
    rows = db.sql(
        LESSON_SQL + " WHERE (? IS NULL OR e.subject = ?) ORDER BY l.rowid",
        subject,
        subject,
    )
    return [lesson_view(r) for r in rows]


def one_lesson(lesson_id):
    rows = db.sql(LESSON_SQL + " WHERE l.id = ?", lesson_id)
    if not rows:
        raise HTTPException(404, "Lesson not found")
    return lesson_view(rows[0])


# ---- Goal-based subjects: lessons from the learner's goal and memory, no files needed.


async def goal_context(subject, extra=None, exclude=None):
    """Recall the goal, preferences and quiz history for a subject from Cognee."""
    import memory

    try:
        profile = await worker.execute(
            memory.recall, subject, "profile", "learning goal level preferences feedback"
        )
        try:
            attempts = await worker.execute(
                memory.recall, subject, "pdf_attempts", "quiz answers mistakes confidence"
            )
        except Exception as exc:
            # A new subject has no quiz history yet, so its dataset does not exist.
            if type(exc).__name__ != "DatasetNotFoundError":
                raise
            attempts = {}
    except Exception as exc:
        print("Goal memory unavailable", type(exc).__name__)
        raise HTTPException(503, "Your learning memory is unavailable. Check Cognee and retry.")
    goal = profile.get("goal-" + subject)
    if not goal:
        raise HTTPException(503, "Your learning goal is not in memory yet. Wait a moment and retry.")
    prefs = sorted(
        (p for p in profile.values() if p.get("type") == "feedback"),
        key=lambda p: p.get("date", ""),
    )
    covered = [
        pdf_study.upgrade(r["content"]).title
        for r in db.sql("SELECT id, content FROM pdf_lessons WHERE document=? ORDER BY rowid", "goal-" + subject)
        if r["id"] != exclude
    ]
    recent = sorted(attempts.values(), key=lambda a: a.get("date", ""))[-12:]
    return dict(
        goal=goal["goal"],
        subject=goal.get("subject"),
        level=goal.get("level"),
        preferences=[goal.get("preferences")] + [p["text"] for p in prefs],
        recent_quiz_answers=[
            {k: a.get(k) for k in ("question", "answer", "correct", "confidence")} for a in recent
        ],
        covered_lesson_titles=covered,
        feedback=extra,
    )


@api.post("/subjects/{subject}/goal-lesson")
async def goal_lesson(subject: str):
    check(subject)
    row = await asyncio.to_thread(db.get, "goal-" + subject)
    if not row:
        raise HTTPException(404, "This subject has no learning goal")
    if row["state"] != "ready":
        raise HTTPException(409, "Saving your goal to memory. Try again in a few seconds.")
    context = await goal_context(subject)
    try:
        lesson = await asyncio.wait_for(pdf_study.generate_topic(context), 130)
    except Exception as exc:
        print("Goal lesson unavailable", type(exc).__name__, str(exc)[:200])
        raise HTTPException(503, "Could not write a lesson right now. Retry.")
    lesson_id = str(uuid.uuid4())
    await asyncio.to_thread(
        db.sql, "INSERT INTO pdf_lessons VALUES(?,?,?,NULL)", lesson_id, row["id"], lesson.model_dump_json()
    )
    return await asyncio.to_thread(one_lesson, lesson_id)


class Refine(BaseModel):
    feedback: str = Field(min_length=2, max_length=300)


@api.post("/lessons/{lesson_id}/refine")
async def refine_lesson(lesson_id: str, body: Refine, tasks: BackgroundTasks):
    """Remember the learner's feedback in Cognee, then rewrite this lesson with it."""
    view = await asyncio.to_thread(one_lesson, lesson_id)
    if not view["goal"]:
        raise HTTPException(409, "Only goal-based lessons can be refined")
    subject = view["subject"]
    record = dict(
        id="pref-" + uuid.uuid4().hex,
        type="feedback",
        text=body.feedback.strip(),
        lesson=view["title"],
        date=datetime.now(timezone.utc).isoformat(),
    )
    row = await asyncio.to_thread(db.save, record["id"], subject, "preference", "Preference", json.dumps(record))
    queue(row, tasks)
    context = await goal_context(subject, extra=f"Rewrite the lesson '{view['title']}' applying: {record['text']}", exclude=lesson_id)
    try:
        lesson = await asyncio.wait_for(pdf_study.generate_topic(context), 130)
    except Exception as exc:
        print("Refine unavailable", type(exc).__name__, str(exc)[:200])
        raise HTTPException(503, "Could not rewrite the lesson right now. Your feedback is saved.")
    def replace():
        db.sql("UPDATE pdf_lessons SET content=?, response=NULL WHERE id=?", lesson.model_dump_json(), lesson_id)
        db.sql("DELETE FROM lesson_progress WHERE lesson=?", lesson_id)
        db.sql("DELETE FROM lesson_answers WHERE lesson=?", lesson_id)
        return one_lesson(lesson_id)
    return await asyncio.to_thread(replace)


@api.get("/subjects/{subject}/preferences")
async def preferences(subject: str):
    """What Cognee remembers about how this learner wants to learn this subject."""
    check(subject)
    import memory

    try:
        profile = await worker.execute(memory.recall, subject, "profile", "learning goal level preferences feedback")
    except Exception:
        raise HTTPException(503, "Learning memory unavailable")
    goal = profile.get("goal-" + subject)
    notes = sorted((p for p in profile.values() if p.get("type") == "feedback"), key=lambda p: p.get("date", ""))
    return dict(
        goal=goal and {k: goal.get(k) for k in ("goal", "level", "preferences")},
        feedback=[dict(text=p["text"], lesson=p.get("lesson"), date=p.get("date")) for p in notes],
    )


class Ask(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    previous: list[str] = Field(default_factory=list, max_length=6)


@api.post("/lessons/{lesson_id}/ask")
async def ask_lesson(lesson_id: str, body: Ask):
    """Answer a question about one lesson, using the lesson and recalled learner memory."""
    import memory

    view = await asyncio.to_thread(one_lesson, lesson_id)
    subject = view["subject"]
    try:
        try:
            attempts = await worker.execute(
                memory.recall, subject, "pdf_attempts", "quiz answers mistakes confidence " + body.question
            )
        except Exception as exc:
            if type(exc).__name__ != "DatasetNotFoundError":  # no answers yet is fine
                raise
            attempts = {}
        profile = (
            await worker.execute(memory.recall, subject, "profile", "learning goal level preferences feedback")
            if view["goal"]
            else {}
        )
    except Exception as exc:
        print("Ask memory unavailable", type(exc).__name__)
        raise HTTPException(503, "The tutor can't reach your learning memory right now. Retry.")
    goal = profile.get("goal-" + subject)
    if view["goal"] and not goal:
        raise HTTPException(503, "Your learning goal is not in memory yet. Retry in a moment.")
    recent = sorted(attempts.values(), key=lambda a: a.get("date", ""))[-8:]
    remembered = dict(
        goal=goal and {k: goal.get(k) for k in ("goal", "level", "preferences")},
        preferences=[p["text"] for p in profile.values() if p.get("type") == "feedback"],
        recent_quiz_answers=[{k: a.get(k) for k in ("question", "answer", "correct", "confidence")} for a in recent],
    )
    context = dict(
        lesson=dict(
            title=view["title"],
            sections=[
                dict(title=s["title"], text=" ".join(
                    b.get("text", "") + " " + " ".join(" - ".join(i) for i in b.get("items", []))
                    for b in s["blocks"] if b["type"] != "check"
                )[:1500])
                for s in view["sections"]
            ],
            key_terms=view["terms"],
        ),
        learner_memory=remembered,
        recent_chat=[m[:600] for m in body.previous],
        question=body.question,
    )
    try:
        answer = await asyncio.wait_for(pdf_study.ask(context), 50)
    except Exception as exc:
        print("Ask unavailable", type(exc).__name__)
        raise HTTPException(503, "The tutor couldn't answer right now. Retry.")
    used = []
    if goal:
        used.append("your goal and preferences")
    if recent:
        used.append(f"{len(recent)} recent quiz answers")
    return dict(answer=answer, remembered=used)


class Progress(BaseModel):
    section: str | None = Field(default=None, max_length=8)


@api.post("/lessons/{lesson_id}/progress")
def lesson_progress(lesson_id: str, body: Progress):
    view = one_lesson(lesson_id)
    if body.section:
        if body.section not in {s["id"] for s in view["sections"]}:
            raise HTTPException(404, "Section not found")
        db.sql("INSERT OR IGNORE INTO lesson_progress VALUES(?,?)", lesson_id, body.section)
    return one_lesson(lesson_id)


class QuizAnswer(BaseModel):
    question: str = Field(max_length=4)
    option: str = Field(pattern="^[abcd]$")
    confidence: int = Field(ge=0, le=100, strict=True)


@api.post("/lessons/{lesson_id}/answers")
def lesson_answer(lesson_id: str, body: QuizAnswer, tasks: BackgroundTasks):
    rows = db.sql(LESSON_SQL + " WHERE l.id = ?", lesson_id)
    if not rows:
        raise HTTPException(404, "Lesson not found")
    r = rows[0]
    lesson = pdf_study.upgrade(r["content"])
    qids = [f"q{i + 1}" for i in range(len(lesson.quiz))]
    if body.question not in qids:
        raise HTTPException(404, "Question not found")
    q = lesson.quiz[qids.index(body.question)]
    chosen = OPTION_IDS.index(body.option)
    correct = chosen == q.correct
    answer_id = str(uuid.uuid4())
    db.sql(
        "INSERT INTO lesson_answers(id,lesson,question,option,confidence,correct) VALUES(?,?,?,?,?,?)",
        answer_id,
        lesson_id,
        body.question,
        chosen,
        body.confidence,
        int(correct),
    )
    event = dict(
        id="att-" + answer_id,
        learner="Alex",
        subject=r["subject"],
        concept="pdf-" + r["document"],
        source=r["document"],
        question_id=lesson_id + ":" + body.question,
        question=q.question,
        answer=q.options[chosen].text,
        correct=correct,
        confidence=body.confidence,
        date=datetime.now(timezone.utc).isoformat(),
    )
    row = db.save(event["id"], r["subject"], "event", lesson_id, json.dumps(event))
    memory_state = queue(row, tasks)
    return dict(
        attempt=event["id"],
        memory=memory_state["state"],
        correct=correct,
        chosen=body.option,
        answer=OPTION_IDS[q.correct],
        slip="" if correct else q.options[chosen].slip,
        explain=q.explain,
        confidence=body.confidence,
        blindSpot=not correct and body.confidence >= 80,
    )


@api.post("/lessons/{lesson_id}/finish")
def lesson_finish(lesson_id: str):
    one_lesson(lesson_id)
    db.sql("UPDATE lesson_answers SET finished=1 WHERE lesson=?", lesson_id)
    return one_lesson(lesson_id)


class PdfAnswer(BaseModel):
    option: int = Field(ge=0, le=3, strict=True)
    confidence: int = Field(ge=0, le=100, strict=True)


@api.post("/subjects/{subject}/pdf/{key}/lesson/{lesson_id}/answer")
def pdf_answer(
    subject: str, key: str, lesson_id: str, answer: PdfAnswer, tasks: BackgroundTasks
):
    pdf_row(subject, key)
    result = db.sql(
        "UPDATE pdf_lessons SET response=coalesce(response,?) WHERE document=? AND id=? RETURNING content,response",
        answer.model_dump_json(),
        key,
        lesson_id,
    )
    if not result:
        raise HTTPException(404)
    entry = result[0]
    if json.loads(entry["response"]) != answer.model_dump():
        raise HTTPException(
            409, "Already answered. Generate another lesson for a new quiz."
        )
    lesson = pdf_study.Lesson.model_validate_json(entry["content"])
    correct = answer.option == lesson.correct
    event = dict(
        id="att-" + lesson_id,
        learner="Alex",
        subject=subject,
        concept="pdf-" + key,
        source=key,
        question_id=lesson_id,
        question=lesson.question,
        answer=lesson.choices[answer.option],
        correct=correct,
        confidence=answer.confidence,
        date=datetime.now(timezone.utc).isoformat(),
    )
    row = db.save(event["id"], subject, "event", lesson_id, json.dumps(event))
    return dict(
        **queue(row, tasks),
        correct=correct,
        solution=lesson.choices[lesson.correct],
        feedback=lesson.feedback
    )


def impact_metrics(events):
    """What a plain quiz score hides: confident errors and how fast they get fixed.

    A confident error is a wrong answer given with at least 80% confidence.
    It counts as fixed once a later attempt on the same concept is correct.
    """
    events = sorted(events, key=lambda e: e.get("date", ""))
    n = len(events)
    if not n:
        return dict(attempts=0)
    right = sum(bool(e["correct"]) for e in events)
    wrong = n - right
    confident = [i for i, e in enumerate(events) if not e["correct"] and e["confidence"] >= 80]
    fixes = []
    for i in confident:
        later = [e for e in events[i + 1 :] if e["concept"] == events[i]["concept"]]
        step = next((k + 1 for k, e in enumerate(later) if e["correct"]), None)
        if step:
            fixes.append(step)
    return dict(
        attempts=n,
        score=round(100 * right / n),
        wrong=wrong,
        confident_errors=len(confident),
        confident_share=round(100 * len(confident) / wrong) if wrong else 0,
        fixed=len(fixes),
        attempts_to_fix=round(sum(fixes) / len(fixes), 1) if fixes else None,
        gap=round(sum(e["confidence"] for e in events) / n - 100 * right / n),
        examples=[
            dict(id=events[i]["id"], question=events[i]["question"], confidence=events[i]["confidence"])
            for i in confident[-3:]
        ],
    )


@api.get("/impact")
def impact():
    rows = db.sql("SELECT payload FROM entries WHERE kind='event'")
    return impact_metrics([json.loads(r["payload"]) for r in rows])


app.include_router(api)
