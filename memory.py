import asyncio
import json
import os
import sys
from pathlib import Path

import library as db
from config import claim_store

# isort: split
# Cognee reads environment and storage settings on first import.
import cognee
from cognee import SearchType

CHECKPOINT = "01M9XMV57F2XJV43FVSX4R6T6P"


def records(row):
    body = db.read(row)
    if row["kind"] in ("event", "goal", "preference"):
        return [json.loads(body)]
    if row["kind"] == "warmup":
        return list(map(json.loads, body.splitlines()))
    if row["id"] == "notes":
        return [dict(id=s[:6], text=s) for s in body.split("## ")[1:]]
    if row["kind"] in ("material", "pdf") and (len(body) > 400 or row["kind"] == "pdf"):
        return [
            dict(id=f"{row['id']}-{i}", text=body[i : i + 400])
            for i in range(0, len(body), 400)
        ]
    return [dict(id=row["id"], text=body)]


def pdf_kind(key):
    return "pdf_" + key.replace("-", "")


def dataset(subject, kind):
    if subject == "development":
        return "shadow_tutor_development"
    return f"alex_{subject}_{kind}"


async def recall(subject, kind, query):
    if os.getenv("DISABLE_RECALL") == "1":
        raise RuntimeError("Recall disabled")
    name = dataset(subject, kind)
    hits = await cognee.recall(
        query,
        datasets=[name],
        query_type=SearchType.CHUNKS,
        auto_route=False,
        top_k=100,
    )
    result = {}
    for hit in hits:
        if hit.dataset_name != name or not hit.text.startswith("Study record "):
            continue
        try:
            obj = json.loads(hit.text.removeprefix("Study record "))
        except ValueError:
            continue
        result[obj["id"]] = obj
    return result


async def index(key):
    row = db.get(key)
    if row["state"] == "ready":
        return
    db.state(key, "pending")
    try:
        async with asyncio.timeout(300 if row["kind"] == "pdf" else 100):
            items = records(row)
            kind = "attempts" if row["kind"] in ("event", "warmup") else "materials"
            if row["kind"] in ("goal", "preference"):
                kind = "profile"  # the learner's goal and lesson preferences
            if row["kind"] == "pdf":
                kind = pdf_kind(key)
            if row["kind"] == "event" and items[0]["concept"].startswith("pdf-"):
                kind = "pdf_attempts"
            subject = row["subject"]
            await cognee.remember(
                [
                    "Study record " + json.dumps(item, ensure_ascii=False)
                    for item in items
                ],
                dataset_name=dataset(subject, kind),
                self_improvement=False,
                summary_method="from_extraction",
            )
            for delay in (0, 1, 2, 4):
                await asyncio.sleep(delay)
                found = await recall(
                    subject, kind, " ".join(x["id"] for x in items[:3])
                )
                if all(found.get(x["id"]) == x for x in items):
                    db.state(key, "ready")
                    return
            raise RuntimeError("Missing exact records")
    except BaseException:
        db.state(key, "failed")
        raise


def changes_belief(event):
    """A confident error, or a correct answer that fixes an earlier mistake."""
    if not event["correct"]:
        return event["confidence"] >= 80
    earlier = db.sql(
        "SELECT payload FROM entries WHERE kind='event' AND id != ?", event["id"]
    )
    return any(
        (e := json.loads(r["payload"]))["concept"] == event["concept"]
        and not e["correct"]
        and e.get("date", "") < event.get("date", "")
        for r in earlier
    )


async def refine(key):
    """Let Cognee review the attempt dataset after the learner's belief changed.

    cognee.improve() reviews dated facts for conflicts (for example a confident
    wrong answer followed by a correct one) and refreshes the dataset's context
    index. The result is recorded; failures never affect grading.
    """
    from datetime import datetime, timezone

    row = db.get(key)
    event = json.loads(row["payload"])
    kind = "pdf_attempts" if event["concept"].startswith("pdf-") else "attempts"
    name = dataset(row["subject"], kind)
    async with asyncio.timeout(120):
        result = await cognee.improve(name, review_conflicts=True)
    stages = [
        f"{getattr(st, 'stage', getattr(st, 'name', '?'))}:{getattr(st, 'status', '?')}"
        for st in getattr(result, "stages", [])
    ]
    status = str(getattr(result, "status", "completed"))
    db.sql(
        "INSERT OR REPLACE INTO refinements VALUES(?,?,?,?)",
        key,
        status,
        json.dumps(dict(dataset=name, stages=stages, error=getattr(result, "error", None))),
        datetime.now(timezone.utc).isoformat(),
    )
    return status


async def forget_subject(subject, pdf_ids):
    """Remove every Cognee dataset that belongs to one subject.

    Returns the dataset names that were removed. A dataset that was never
    created (for example no quiz answers yet) is skipped; any other failure
    raises so the caller can keep the subject intact.
    """
    kinds = ["materials", "attempts", "profile", "pdf_attempts"] + [pdf_kind(p) for p in pdf_ids]
    removed = []
    for kind in kinds:
        name = dataset(subject, kind)
        try:
            await cognee.forget(dataset=name)
            removed.append(name)
        except Exception as exc:
            if type(exc).__name__ == "DatasetNotFoundError" or "not found" in str(exc).lower():
                continue
            raise
    return removed


async def cli(command):
    if command == "seed":
        for key, kind, title in [
            ("notes", "material", "notes.md"),
            ("warmup", "warmup", "attempts.jsonl"),
        ]:
            db.save(key, "cloud", kind, title, Path("samples/cloud", title).read_text())
            await index(key)
            print("READY", key)
    elif command == "decision":
        # Development memory goes through the Cognee MCP server, not the SDK.
        import mcp_memory

        text = Path("samples/decision.txt").read_text()
        record = dict(id=CHECKPOINT, text=text)
        if (await mcp_memory.recall(CHECKPOINT)).get(CHECKPOINT) != record:
            print(await mcp_memory.remember(record))
        if (await mcp_memory.recall(CHECKPOINT)).get(CHECKPOINT) != record:
            raise RuntimeError("Decision not recalled through MCP")
        print("READY via MCP", CHECKPOINT)
    elif command == "verify":
        notes = await recall(
            "cloud", "materials", "Which section explains image reuse?"
        )
        attempts = await recall(
            "cloud", "attempts", "What did Alex answer correctly on Linux?"
        )
        if not (
            "image" in notes["IMG-01"]["text"]
            and attempts["att-2026-12-10-001"]["correct"]
        ):
            raise RuntimeError("Warm-up or image evidence missing")
        if len(sys.argv) > 2 and sys.argv[2] not in attempts:
            raise RuntimeError("Expected attempt was not recalled")
        print("VERIFIED", list(notes), list(attempts))
    else:
        raise ValueError(command)


if __name__ == "__main__":
    # The decision command only talks to the MCP server, so it needs no local store lock.
    owner = None if sys.argv[1] == "decision" else claim_store()
    asyncio.run(cli(sys.argv[1]))
