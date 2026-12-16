# Shadow Tutor · Track 2, Persistent Personal Agent

A confident mistake can be hard to spot in a quiz score. Shadow Tutor remembers exactly what Alex got wrong, revisits it with a different Docker question and shows the evidence behind the choice.

**Prototype** · [Live demo](http://178.105.45.158:8090) (demo password shared privately) · [Local setup](https://github.com/soliergashev/shadow-tutor#run-locally) · [Source and setup](https://github.com/soliergashev/shadow-tutor)

The two synthetic sources are Docker notes in `alex_cloud_materials` and practice records in `alex_cloud_attempts`. Cognee builds a knowledge graph and indexes text. At runtime the app recalls both datasets, filters a reviewed question bank, and asks Claude to select an exercise and explain the choice. It shows exact attempt and section IDs, measured tool durations, and a clickable progress graph. Disabling recall makes personalized practice unavailable.

In a live test, a 95%-confident error on images0 prompted images1 after a restart. A correct follow-up moved the concept to Improving. A separate volume mistake led to volumes2, grounded in VOL-01. A recreated local Docker container recovered the exact image mistake from mounted storage.

**Real-world impact** · A plain quiz score counts a confident wrong answer the same as a lucky guess, so the misconceptions a learner is surest about stay hidden. Shadow Tutor stores confidence with every answer in Cognee, flags wrong answers given at 80% confidence or more, comes back to them after a restart, and measures how many attempts each one takes to fix. The dashboard card **What a plain score hides** computes this from the stored attempts (`GET /api/impact`, `impact_metrics` in `main.py`). On the deployed demo's synthetic attempts: 6 graded attempts with a plain score of 33%; 2 of the 4 wrong answers (50%) were given at 80%+ confidence, which the score alone treats like guesses; 1 of those 2 was fixed on the next attempt; average confidence ran 37 points above accuracy (read from `GET /api/impact` on the live server, 15:14 PT). These are demo numbers from one synthetic learner, not a study; time saved for real learners is not measured yet.

PDF lessons extend the same loop to any text PDF: Claude writes a structured lesson from the text recalled out of Cognee, every section must quote the PDF verbatim before it is saved, and every quiz answer and its confidence go back into Cognee.

**Learn any topic from a goal** · A learner can create a subject from a goal alone ("Spanish for travel, beginner, food and directions"). The goal and every refinement ("Simpler, add pronunciation") are remembered in a per-subject Cognee profile dataset; each new lesson is written from that recalled profile plus the learner's quiz history. In a live test, feedback given on one lesson (add pronunciation) was applied automatically to the next lesson.

**Bonus criteria implemented**
- **App explains its own development** · the reviewed checkpoint excerpt is stored in its own Cognee dataset and recalled by “How was I built?” (`GET /api/decision` in `main.py`, `memory.py decision`, `samples/decision.txt`).
- **Memory that learns** · after a belief-changing attempt (a confident error, or the correct answer that fixes an earlier miss), the Cognee worker calls `cognee.improve(dataset, review_conflicts=True)`; the result and time are shown as “graph refined” (`memory.refine`, `memory.changes_belief`, `worker.improve`, test `test_memory_that_learns`).
- **Cognee MCP server** · development memory is written and read through a separate Cognee MCP server (`cognee/cognee-mcp`, streamable HTTP) with its own store: `memory.py decision` calls the MCP `remember` tool and “How was I built?” calls MCP `recall` (`mcp_memory.py`, `GET /api/decision`, `memory-mcp` service in `compose.yaml`, test `test_development_memory_over_mcp`). Learner memory stays on the Python SDK.
- **Visible memory** · “Why this question?” shows the recalled attempt and section IDs, My Brain colors concepts from recalled attempts, quiz answers show “Saved to Cognee · att-…”, and PDF lessons show the verbatim source quote for each section (`static/design/js/pages/dashboard.js`, `brain.js`, `learn.js`).
- **Snyk** · see `SECURITY.md` for what was scanned, fixed and left open.

Not attempted: ontology grounding, multi-agent memory, agent actions, Entire Trails. Next steps: move learner memory onto the MCP server too, and use graph-mode recall alongside chunk recall.

**Entire decision** · `01M9XMV57F2XJV43FVSX4R6T6P` · [Commit 01d4fb0](https://github.com/soliergashev/shadow-tutor/commit/01d4fb0)

Overlapping processes hit a Ladybug database lock. We serialized memory access and enforced one owner per store. The offline restart test then recovered both note sections and all three warm-ups. “How was I built?” retrieves the reviewed decision excerpt from an isolated Cognee dataset.

Earlier work included a visual preview and a generic chat experiment. The tracked build implemented the connected learning interface and tutoring logic. The demo uses a synthetic learner and three assessed concepts. Other subject libraries are labeled examples.
