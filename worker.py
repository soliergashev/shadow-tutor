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


def startup():
    owner = claim_store()
    library.sql("UPDATE entries SET state='failed' WHERE state='pending'")
    return owner
