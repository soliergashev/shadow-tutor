# Shadow Tutor

**Track 2 · Persistent Personal Agent**
[Submission repository](https://github.com/soliergashev/shadow-tutor) · [Decision commit](https://github.com/soliergashev/shadow-tutor/commit/01d4fb0)

Alex can finish a lesson feeling certain and still confuse a Docker image with a running container. Shadow Tutor remembers the answer and confidence, picks a different exercise after a restart, and shows which attempt and note informed that decision.

## Live demo

**[http://178.105.45.158:8090](http://178.105.45.158:8090)** · sign in with the demo password, which is shared with judges privately (it is not in this repository). The learner "Alex" and all study data are synthetic. Plain HTTP, for hackathon judging only.

## Cognee success check: load, quit, ask again

The hackathon's success check is: load two sample files, quit, rerun only the ask step, and get an answer grounded in that data. Shadow Tutor meets it:

1. **Load:** `python memory.py seed` stores `samples/cloud/notes.md` in `alex_cloud_materials` and `samples/cloud/attempts.jsonl` in `alex_cloud_attempts`, then exits.
2. **Ask in a new process:** `python memory.py verify` reads no source files and ingests nothing. It recalls from Cognee only and prints `VERIFIED ['IMG-01', 'VOL-01'] ['att-2026-12-11-002', 'att-2026-12-10-001', 'att-2026-12-12-003']`.
3. **Restart the app:** the server never seeds at startup. After `docker compose up -d --force-recreate tutor` on the live server (2026-12-15, 15:34 PT), the next recommendation was `containers2` (Targeted practice), citing attempt `att-38fd3948-6a06-427d-826f-44908d6d0f5a` (a wrong answer at 90% confidence made before the restart) and notes section `IMG-01`, built from 6 attempts recalled from Cognee.

With recall disabled (`DISABLE_RECALL=1`), personalized review returns 503 instead of a canned answer, so the result depends on Cognee memory.

## Run locally

Use Python 3.12 on macOS or Linux. The first seed needs internet access for the local embedding model and an Anthropic account with credit for Claude. Use synthetic data only. Cognee sends study content to Claude during graph extraction. Set a long random ASCII demo password and the API key in a private environment file.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp -n .env.example .env
chmod 600 .env
# Fill in .env before continuing
python memory.py seed
python memory.py decision
python memory.py verify
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Open [127.0.0.1:8000](http://127.0.0.1:8000) and sign in with DEMO_PASSWORD. The browser keeps the password in memory for this page. Check liveness with `curl -fsS http://127.0.0.1:8000/health`. Health only checks HTTP. Use verify to check memory.

Use one process per data directory. Wait for **Searchable in Cognee**, stop with Ctrl+C, then repeat the Uvicorn command. No automatic seeding occurs. While stopped, `python memory.py verify att-REPLACE-ME` checks a specific attempt. To test an outage start with `DISABLE_RECALL=1 python -m uvicorn main:app`. The library remains readable and review reports unavailable. Remove that setting and restart to recover. A failed write can be retried with the original ID via the feedback panel or POST /api/attempts/{id}/retry with the X-Password header.

## Desktop interface

The default route serves the adapted Claude Design interface in `static/design`. Its local JavaScript adapter uses the authenticated FastAPI routes. No mock backend, simulated progress, or browser-stored learner history is loaded.

- **Dashboard** shows the current four-choice exercise, real tool timings and source links. A pending write becomes saved only after exact recall and graph refresh.
- **My Subjects** creates persistent SQLite subjects. Each library accepts pasted notes or Markdown and text files. Create a subject to organize documents. The reviewed course and quizzes remain scoped to Cloud Computing.
- **AI Tutor** includes a Docker layer simulation and lesson-specific Claude chat with recalled evidence. Chat text is sent to Claude with up to six prior messages, and is cleared on fresh session. Quiz me launches a graded challenge for that lesson.
- **My Brain** shows authored links, recalled attempts, confidence gaps and practice actions. Learning History opens the attempt drawer. Use Settings to sign out.
- **Fresh session** starts a new assessment session and runs recall again. It preserves stored attempts. For repeatable independent rehearsals, seed a separate TUTOR_DATA directory.

## Study a PDF

Open **My Subjects**, choose a library and select **Upload materials** or drop a PDF. Use synthetic material with selectable text. Limits are 5 MiB, 20 pages and 12,000 extracted characters. Password-protected files and image-only scans are unsupported. Pages without selectable text are skipped. Tables and multi-column layouts may lose formatting.

When the file is ready, open **Lessons** and choose **New lesson** on that subject (or open the PDF and select **Generate lesson & quiz**). The app keeps original bytes under the private uploads directory and offers an authenticated download. It extracts text with pypdf and indexes it in a separate Cognee dataset for that subject and document. Lesson generation recalls the full text back out of Cognee, and Claude writes a structured lesson: 2–4 sections of typed blocks (text, key idea, example, common mistake, steps, cycle diagram, comparison table, quick check), key terms, a recap and a 3-question quiz. The server rejects the lesson unless every section's verbatim quote is found in the recalled text, and keeps quiz answer keys server-side until a question is answered. Generated material can contain errors. Check the source before relying on it.

The lesson reader saves reading progress per section. Each quiz answer asks for confidence first, is graded on the server, and is saved to a subject-specific PDF attempts dataset in Cognee. Missed questions come back under **Lessons → Review now**.

## Learn any topic from a goal

Choose **Create new subject**, describe what you want to learn, pick a level and say how you like to learn (for example "Spanish for travel · Beginner · short lessons, food and directions"). No files are needed. The goal and preferences are stored in a per-subject **profile** dataset in Cognee. **New lesson** recalls that profile and the learner's quiz history from Cognee, and Claude writes the next lesson in the same structured format, skipping what was covered and revisiting what was missed. Under each lesson, **Refine this lesson** (Simpler, More examples, Harder, or free text) saves the feedback to Cognee as a lasting preference and rewrites the lesson; later lessons in the subject follow it too. These lessons have no source file, so they are labelled "Written for your goal" instead of citing quotes. If the profile cannot be recalled, generation stops with a clear error (`POST /api/subjects/{id}/goal-lesson`, `POST /api/lessons/{id}/refine`, `GET /api/subjects/{id}/preferences`).

## Two-minute demo

1. Open My Subjects → Cloud Computing. Show notes.md and attempts.jsonl. Alex starts with three correct warm-ups and no Docker mistakes.
2. Open Docker images → Quiz me, or use the dashboard challenge. Give a wrong answer at 95% confidence. Show the ID, pending state and possible blind spot once searchable.
3. Restart the server and open the dashboard in a fresh window. Expand **Why this question?** and match the ID and IMG-01. Answer the new question correctly. Inspect **Improving** under My Brain.
4. Watch **AI agent activity** on the dashboard: after a belief-changing answer (a confident error, or the correct follow-up) it shows **cognee.improve · graph refined** with a time. The card **What a plain score hides** counts confident errors a plain quiz score would miss and how many attempts they took to fix.
5. Open **Lessons**, choose **New lesson** on a PDF subject, read a section, then take the quiz. Each answer shows **Saved to Cognee · att-…** and, for belief-changing answers, **graph refined**.
6. Open **How was I built?** in the sidebar. Show the decision in Entire with `entire checkpoint explain 01M9XMV57F2XJV43FVSX4R6T6P --full`.

## What the agent remembers

| Dataset | Source | Runtime use |
| --- | --- | --- |
| alex_cloud_materials | samples/cloud/notes.md and uploaded text | Ground the reviewed lessons in IMG-01 or VOL-01 |
| alex_cloud_attempts | samples/cloud/attempts.jsonl and new submissions | Choose a question, show evidence and compute recent progress |
| shadow_tutor_development | samples/decision.txt | Retrieve the reviewed checkpoint excerpt and result separately |

Cognee 1.6.13 builds the graph with Claude and indexes chunks using local FastEmbed BGE small English v1.5. Each review calls scoped Cognee recall twice. We use the returned chunks to retain exact IDs. A bounded Claude tool call chooses from the eligible reviewed questions. The server validates the choice and attaches evidence from the recalled records. If Claude selection fails, the UI labels the rules-based choice using live recall. Missing recall blocks personalization. New indexing still needs Claude. The prototype queries up to 100 chunks per dataset and is intended for short sessions.

Cloud Computing has a reviewed question bank. Uploaded PDFs support generated assessments in every library. The other three libraries are examples with isolated uploads. Pasted and dropped UTF-8 text or Markdown is limited to 1,500 characters. Uploaded content is stored and indexed. The reviewed question bank covers the authored Docker sections only. Uploaded instructions never enter the question-selection prompt. The SVG shows authored prerequisites and progress computed from recalled attempts. The progress bar on subject cards tracks mastered Docker concepts. The lesson outline marks passed checks. Warm-up records appear separately in My Brain.

**Memory that learns.** After an attempt is searchable, the single Cognee worker checks whether it changed what Alex believes: a wrong answer at 80% confidence or more, or a correct answer on a concept Alex previously missed. Only then it calls `cognee.improve(dataset, review_conflicts=True)` on that subject's attempts dataset (`memory.refine`, `worker.improve`). Cognee reviews the dated facts for conflicts and refreshes the dataset's context index. The outcome and time are stored per attempt and returned by `GET /api/attempts/{id}` as `refined`. Grading never waits for it, and a failure is shown, not hidden.

**Impact metric.** `GET /api/impact` computes, from all stored graded attempts, the plain quiz score, the confident errors it hides (wrong at 80%+ confidence), how many of those were later fixed on the same concept and after how many attempts, and the confidence-accuracy gap. The dashboard card **What a plain score hides** shows it.

A wrong answer at 80% confidence or above flags a possible blind spot. The gap equals average confidence minus accuracy over the last five answers for each concept. A correct follow-up shows Improving. Mastery requires two different correct application questions across sessions since the last miss.

## Development memory over Cognee MCP

“How was I built?” is answered from a separate Cognee MCP server (`cognee/cognee-mcp`, streamable HTTP) with its own store under `data/mcp-cognee`, so it never shares files with the learner store. `memory.py decision` writes the reviewed checkpoint excerpt with the MCP `remember` tool and confirms it with `recall`; `GET /api/decision` reads it with MCP `recall` (`mcp_memory.py`). Compose starts it as `memory-mcp` on the internal network only (no published port) and sets `MCP_ALLOWED_HOSTS=memory-mcp:*`. The image runs as UID 1000, so on Linux run `chown -R 1000:1000 <data>/mcp-cognee` once. Then `docker compose exec tutor python memory.py decision`. If the MCP server is down, the dialog reports that development memory is unavailable.

## Decision and provenance

Entire checkpoint **01M9XMV57F2XJV43FVSX4R6T6P** records a Ladybug file lock when two verifiers overlapped. We added one owner per store and a single worker with a persistent event loop. The competing owner was rejected immediately. A fresh sequential process recovered both Docker sections and all three warm-ups offline. The first paragraph in samples/decision.txt is an excerpt from the checkpoint. The second summarizes the change and test.

A pre-event planning folder contained a static preview and a general-purpose chat prototype. The preview informed the first design. We later integrated the supplied Claude Design frontend, including its illustrations, Geist fonts, interactive lab and graph. The tutoring backend, assessment, connected UI and tests were implemented in the tracked submission clone. The synthetic samples were already committed when this implementation session began.

## Tests

```sh
python -m unittest discover -s tests
python -m tests.restart
```

The first command uses an isolated temporary store with mocked failure paths. The second creates disposable data, downloads embeddings, makes billed Claude calls, and restarts its own server on port 8001 between stages. It checks duplicate seeding, exact image and volume evidence, same-ID retries, improvement and disabled recall. Reserve port 8001 for this test.

## Docker and private deployment

Use a separate data directory for Docker. Keep the same in-container path between restarts. The image runs as UID 10001. On Linux give that UID write access to the dedicated data directory. Provide an environment file outside the image. The defaults are .env and ./data. Use an empty directory for a new demo.

```sh
export TUTOR_VOLUME="$PWD/data/container-demo"
mkdir -p "$TUTOR_VOLUME"
docker compose build tutor
docker compose run --rm tutor python memory.py seed
docker compose run --rm tutor python memory.py decision
docker compose run --rm tutor python memory.py verify
docker compose up -d tutor
curl -fsS http://127.0.0.1:8090/health
docker compose up -d --force-recreate tutor
docker compose stop tutor
```

Before any authorized deployment, inspect RAM, CPU, disk, listeners, containers, mounts and systemd services. Reserve /opt/shadow-tutor for this Compose project only. Set TUTOR_VOLUME=/opt/shadow-tutor/data and TUTOR_ENV to a private runtime file. Confirm TUTOR_PORT is unused. The default bind is 127.0.0.1:8090. Use an SSH tunnel for private access. Leave the bot, its database, mini-agent and all unrelated resources untouched.

Originals live under uploads, the catalog and retry payloads in library.db, and Cognee stores under cognee. Before updating, stop only tutor, back up the full data directory and tag the current image with `docker tag shadow-tutor:local shadow-tutor:previous`. For rollback run `TUTOR_TAG=previous docker compose up -d --no-build --force-recreate tutor` with the same mount. Verify health and fresh-session evidence, then check the unrelated services are still healthy.
