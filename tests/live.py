"""Run against the disposable rehearsal server only. Restart between stages."""

import json
import os
import sys
import time
import uuid

import httpx

from assessment import BANK
from config import ROOT

client = httpx.Client(
    base_url="http://127.0.0.1:8001/api/",
    headers={"X-Password": os.environ["DEMO_PASSWORD"]},
    timeout=60,
)


def request(path, body=None):
    r = client.get(path) if body is None else client.post(path, json=body)
    r.raise_for_status()
    return r.json()


stage = sys.argv[1]
receipt = ROOT / "last.json"
path = "subjects/cloud/review"
if stage == "disabled":
    assert client.post(path, json={}).status_code == 503
    assert request("subjects/cloud/documents")
    print("Outage verified")
    sys.exit()
review = request(path + ("?focus=volumes" if stage == "volume" else ""), {})
q = review["question_id"]
print(
    stage,
    review["mode"],
    q,
    review["prior"]["id"],
    review["section"]["id"],
    review["activity"],
)
assert review["mode"] == "Claude"
if stage in ["restart", "persistence"]:
    previous = json.loads(receipt.read_text())
    assert review["prior"]["id"] == previous["id"] and q != previous["q"]
    assert review["section"]["id"] == ("IMG-01" if stage == "restart" else "VOL-01")
    if stage == "persistence":
        sys.exit()
right = stage == "restart"
answer = BANK[q][2]
body = dict(
    submission_id=str(uuid.uuid4()),
    session=str(uuid.uuid4()),
    option=answer if right else 1 - answer,
    confidence=95,
)
endpoint = f"questions/{q}/attempts"
a = request(endpoint, body)
assert a["correct"] == right and a["state"] == "pending"
print(a)
assert request(endpoint, body)["id"] == a["id"]
for _ in range(110):
    state = request("attempts/" + a["id"])["state"]
    if state != "pending":
        break
    time.sleep(1)
assert state == "searchable", state
receipt.write_text(json.dumps(dict(id=a["id"], q=q)))
nodes = request("subjects/cloud/graph")["nodes"]
node = next(n for n in nodes if n["id"] == q[:-1])
assert sum(e["id"] == a["id"] for e in node["attempts"]) == 1
print(node["state"], node["count"], node["gap"])
assert node["state"] == ("Improving" if right else "Possible blind spot")
