"""Development memory through the Cognee MCP server.

The learner's memory uses the Cognee Python SDK in this process. The
development memory ("How was I built?") is read and written through a separate
Cognee MCP server with its own store, so the agent talks to Cognee over MCP
for that domain. The two stores never share files, which avoids the Ladybug
lock described in the decision checkpoint.
"""

import json
import os

from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

URL = os.getenv("COGNEE_MCP_URL", "http://127.0.0.1:8011/mcp")
DATASET = "shadow_tutor_development"
PREFIX = "Study record "


async def call(tool, args):
    async with streamable_http_client(URL) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            result = await session.call_tool(tool, args)
    text = "".join(getattr(c, "text", "") for c in result.content)
    if result.is_error:
        raise RuntimeError(f"MCP {tool} failed: {text[:200]}")
    return text


async def remember(record):
    """Write one record (with its own id) through the MCP remember tool."""
    return await call(
        "remember",
        dict(
            data=PREFIX + json.dumps(record, ensure_ascii=False),
            dataset_name=DATASET,
            self_improvement=False,
        ),
    )


async def recall(query):
    """Read records back through the MCP recall tool, keyed by their ids."""
    text = await call(
        "recall",
        dict(query=query, search_type="CHUNKS", datasets=DATASET, top_k=20),
    )
    found = {}
    for line in text.splitlines():
        start = line.find(PREFIX)
        if start < 0:
            continue
        try:
            obj = json.loads(line[start + len(PREFIX):])
        except ValueError:
            continue
        if isinstance(obj, dict) and "id" in obj:
            found[obj["id"]] = obj
    return found
