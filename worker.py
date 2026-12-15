"""Run all Cognee operations on one persistent event loop off the HTTP thread."""

import asyncio
from concurrent.futures import ThreadPoolExecutor

import library
import memory
from config import claim_store

pool = ThreadPoolExecutor(max_workers=1)
runner = asyncio.Runner()


async def execute(fn, *args):
    return await asyncio.get_running_loop().run_in_executor(
        pool, lambda: runner.run(fn(*args))
    )


async def write(key):
    try:
        await execute(memory.index, key)
    except Exception as exc:
        library.state(key, "failed")
        print("Indexing failed", key, type(exc).__name__)
        return
    await improve(key)


async def improve(key):
    """After a belief-changing attempt is searchable, let Cognee refine the graph.

    Runs after grading and indexing, on the same single Cognee worker, so it
    never blocks an answer. Failures are recorded and shown, never raised.
    """
    from datetime import datetime, timezone
    import json

    row = library.get(key)
    if not row or row["kind"] != "event" or row["state"] != "ready":
        return
    if not memory.changes_belief(json.loads(row["payload"])):
        return
    library.sql(
        "INSERT OR REPLACE INTO refinements VALUES(?,?,?,?)",
        key, "running", "{}", datetime.now(timezone.utc).isoformat(),
    )
    try:
        await execute(memory.refine, key)
    except Exception as exc:
        print("Graph refinement failed", key, type(exc).__name__)
        library.sql(
            "INSERT OR REPLACE INTO refinements VALUES(?,?,?,?)",
            key, "failed", json.dumps(dict(error=type(exc).__name__)),
            datetime.now(timezone.utc).isoformat(),
        )


def startup():
    owner = claim_store()
    library.sql("UPDATE entries SET state='failed' WHERE state='pending'")
    return owner
