import json
import os
import time

import httpx

import memory
import worker
from assessment import BANK, LESSONS, graph
from config import MODEL


async def timed(log, tool, coro):
    start = time.monotonic()
    result = await coro
    log.append(dict(tool=tool, ms=round((time.monotonic() - start) * 1000)))
    return result


async def evidence(log):
    events = await timed(
        log,
        "cognee.recall · attempts",
        worker.execute(
            memory.recall,
            "cloud",
            "attempts",
            "Alex Docker quiz attempts mistakes confidence and Linux warm-up",
        ),
    )
    notes = await timed(
        log,
        "cognee.recall · materials",
        worker.execute(
            memory.recall,
            "cloud",
            "materials",
            "Docker image container layers volume persistence IMG-01 VOL-01",
        ),
    )
    if not events or not {"IMG-01", "VOL-01"} <= notes.keys():
        raise ValueError("Incomplete evidence")
    return sorted(events.values(), key=lambda a: a["date"]), notes


def candidates(events, focus):
    recent = [e for e in events if e["concept"] in LESSONS]
    last = recent[-1] if recent else None
    concept = focus or (last["concept"] if last else "images")
    history = [e for e in recent if e["concept"] == concept]
    prior = history[-1] if history else None
    action = "Initial assessment"
    if prior and prior["correct"]:
        action = "Harder application"
    elif prior:
        action = "Targeted practice"
        if (
            len(history) > 1
            and not history[-2]["correct"]
            and not focus
            and concept != "images"
        ):
            concept = {"volumes": "containers", "containers": "images"}[concept]
            action = "Prerequisite check"
    options = [
        key
        for key in BANK
        if key.startswith(concept) and (not last or key != last["question_id"])
    ]
    if action in ("Harder application", "Targeted practice"):
        options = [q for q in options if not q.endswith("0")]
    if action == "Prerequisite check":
        options = [concept + "0"]
    if not focus and last and last["correct"]:
        options.extend(k + "1" for k in LESSONS if k != concept)
    return action, options, prior


async def choose(context, options):
    schema = {
        "type": "object",
        "properties": {
            "question": {"type": "string", "enum": options},
            "reason": {"type": "string"},
        },
        "required": ["question", "reason"],
    }
    async with httpx.AsyncClient(timeout=12) as client:
        r = await client.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": os.environ["ANTHROPIC_API_KEY"],
                "anthropic-version": "2023-06-01",
            },
            json=dict(
                model=MODEL,
                max_tokens=900,
                tools=[
                    dict(
                        name="create_challenge",
                        description="Pick one reviewed question and explain why.",
                        input_schema=schema,
                    )
                ],
                messages=[
                    dict(
                        role="user",
                        content="Call create_challenge once to choose the best next practice for Alex. Prioritize confident errors, otherwise progress. Give one short sentence addressed to Alex, no IDs, no spoilers. "
                        + json.dumps(context),
                    )
                ],
            ),
        )
        r.raise_for_status()
        choice = next(
            b["input"] for b in r.json()["content"] if b["type"] == "tool_use"
        )
        if choice["question"] not in options or not isinstance(choice["reason"], str):
            raise ValueError()
        return choice


async def review(focus=None):
    log = []
    events, notes = await evidence(log)
    action, options, prior = candidates(events, focus)
    context = dict(
        action=action,
        previous=prior,
        questions={q: BANK[q][0] for q in options},
        notes=[notes[k]["text"] for k in ("IMG-01", "VOL-01")],
    )
    try:
        choice = await timed(log, "Claude · create_challenge", choose(context, options))
        q, reason = choice["question"], choice["reason"]
        mode = "Claude"
    except Exception as exc:
        print("Claude selection unavailable", type(exc).__name__)
        q = options[0]
        mode = "Rules · Claude unavailable"
        reason = (
            "Practice the last missed topic."
            if prior and not prior["correct"]
            else "Check your understanding of the notes."
        )
    concept = q[:-1]
    section = LESSONS[concept][1]
    return dict(
        question_id=q,
        question=BANK[q][0],
        choices=BANK[q][1],
        action=action,
        mode=mode,
        reason=reason,
        concept=concept,
        section=notes[section],
        prior=prior or events[-1],
        activity=log,
        graph=dict(**graph(events), events=events),
    )


async def tutor(concept, question, conversation):
    log = []
    events, notes = await evidence(log)
    name, source, *_ = LESSONS[concept]
    history = [e for e in events if e["concept"] == concept][-3:]
    prompt = f"You are Alex's tutor for {name}. Give a concise plain text response in up to 90 words. Ground your answer in this lesson, cite {source}. Do not claim progress beyond the supplied attempts. Stay on this lesson. For hints avoid giving away the answer.\nLesson: {notes[source]['text']}\nRecalled attempts: {json.dumps(history)}"
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(
            "https://api.anthropic.com/v1/messages",
            headers={
                "x-api-key": os.environ["ANTHROPIC_API_KEY"],
                "anthropic-version": "2023-06-01",
            },
            json=dict(
                model=MODEL,
                max_tokens=900,
                system=prompt,
                messages=[
                    dict(
                        role="user",
                        content=json.dumps(
                            dict(previous=conversation, question=question)
                        ),
                    )
                ],
            ),
        )
        response.raise_for_status()
        answer = "".join(
            b["text"] for b in response.json()["content"] if b["type"] == "text"
        )
        if not answer:
            raise ValueError("Empty tutor reply")
        return {"text": answer}
