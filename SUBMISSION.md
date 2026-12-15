# Shadow Tutor · Track 2, Persistent Personal Agent

A confident mistake can be hard to spot in a quiz score. Shadow Tutor remembers exactly what Alex got wrong, revisits it with a different Docker question and shows the evidence behind the choice.

**Prototype** · [Local demo](http://127.0.0.1:8000) · [Source and setup](https://github.com/soliergashev/shadow-tutor)

The two synthetic sources are Docker notes in `alex_cloud_materials` and practice records in `alex_cloud_attempts`. Cognee builds a knowledge graph and indexes text. At runtime the app recalls both datasets, filters a reviewed question bank, and asks Claude to select an exercise and explain the choice. It shows exact attempt and section IDs, measured tool durations, and a clickable progress graph. Disabling recall makes personalized practice unavailable.

In a live test, a 95%-confident error on images0 prompted images1 after a restart. A correct follow-up moved the concept to Improving. A separate volume mistake led to volumes2, grounded in VOL-01. A recreated local Docker container recovered the exact image mistake from mounted storage.

**Entire decision** · `01M9XMV57F2XJV43FVSX4R6T6P` · [Commit 01d4fb0](https://github.com/soliergashev/shadow-tutor/commit/01d4fb0)

Overlapping processes hit a Ladybug database lock. We serialized memory access and enforced one owner per store. The offline restart test then recovered both note sections and all three warm-ups. “How was I built?” retrieves the reviewed decision excerpt from an isolated Cognee dataset.

Earlier work included a visual preview and a generic chat experiment. The tracked build implemented the connected learning interface and tutoring logic. The demo uses a synthetic learner and three assessed concepts. Other subject libraries are labeled examples.
