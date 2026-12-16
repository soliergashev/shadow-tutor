# Security

Scanned on 2026-12-15 against commit `42f9b5f` plus the hardening in this commit. All learner data in the app is synthetic.

## What was scanned

| Scan | Tool | Scope | Result |
| --- | --- | --- | --- |
| Dependencies (SCA) | Snyk CLI 1.1309.1, `snyk test --file=requirements.txt --package-manager=pip` | 168 resolved Python packages from `requirements.txt` | 17 known issues, all in third-party packages; 1 has an upstream fix |
| Code (SAST) | Snyk Code, `snyk code test` | Repository (respects `.gitignore`, so no `.env` or data) | 14 findings after removing the unused legacy UI (down from 28): 12 DOM-XSS warnings, 1 "hardcoded password" warning, 1 path-traversal error. Each reviewed below; none exploitable |
| Code (SAST, Python) | Bandit, `bandit -r` on all 8 backend modules | `main.py agent.py assessment.py library.py memory.py worker.py config.py pdf_study.py` | 2 low-severity findings, reviewed below |

The Cognee development venv ships without `pip`, which Snyk's pip resolver needs, so SCA ran against a throwaway environment built from the same pinned `requirements.txt`.

## Dependency findings

None of the 17 issues has a fix we can apply today. Only one has an upstream fixed version, and Cognee 1.6.13 pins below it.

| Package (how it arrives) | Severity | Issue | Fix available | Reachable in Shadow Tutor? |
| --- | --- | --- | --- | --- |
| orjson 3.13.0 (cognee → dlt) | 2 critical, 1 high, 1 medium | Memory-safety bugs | No | Low: only serializes our own records inside Cognee's pipeline; not exposed to request parsing. |
| litellm 1.113.5 (cognee) | 3 high, 2 medium, 1 low | Auth/session issues | No | No: the findings are in LiteLLM's proxy server. We use it only as Cognee's outbound client library and never run the proxy. |
| httpx 0.29.0 (direct) | 1 high, 1 medium | Response decompression and resource limits | No | Low: only used for outbound calls to the Anthropic API with timeouts, not to fetch user-supplied URLs. |
| gunicorn 23.0.0 (cognee) | medium | HTTP request smuggling | 27.0.0 | No: the app is served by Uvicorn; gunicorn is installed but never started. Upgrading conflicts with `cognee` (`gunicorn<24`). |
| pillow 13.0.0 (fastembed) | medium | Integer overflow | No | No: only text embeddings are used, no image decoding. |
| setuptools, pyyaml, loguru | medium | Encoding, complexity, ReDoS | No | No user-controlled input reaches them. |

Action: re-run `snyk test` when Cognee releases a version that lifts the gunicorn pin or bumps LiteLLM, then upgrade.

## Code findings

**Snyk Code** first reported 28 findings. Hardening did not change the count, because its taint analysis does not model our escaping helper or the path check. Deleting the unused legacy `/classic` UI (`static/app.js`, `static/index.html`, `static/style.css`) removed 14 findings, including both DOM-XSS errors. Triage of what was found:

| Finding | Where | Verdict | What we did |
| --- | --- | --- | --- |
| Path traversal (error) into `FileResponse` | `main.py`, PDF download | Not exploitable: the file name is the SHA-256 digest stored by the server, never the request path. | Hardened: the digest must be 64 lowercase hex characters and must resolve inside the uploads folder, otherwise 404. |
| DOM XSS from `location` (2 errors) | `static/app.js` (legacy `/classic` view) | Not exploitable: the hash only selected which lesson to fetch. | **Fixed by removal:** the legacy view is deleted. |
| DOM XSS from fetch data or exceptions (12 remaining warnings) | `static/design/js/pages/learn.js`, `library.js` | Not exploitable: every server or model string is passed through the HTML-escaping helper (`esc` / `ST.esc`) before it reaches `innerHTML`; Snyk cannot see through the helper. The CSP (`default-src 'self'`) also blocks inline script. | Reviewed each line; no change. |
| Hardcoded password (1 remaining warning) | `static/design/js/api.js` | False positive: an empty variable (`password = ""`) that holds what the user types at sign-in. No secret is in the code. | None. |

**Bandit:**

- **B404 / B603, `pdf_study.py`: `subprocess` use.** This is intentional. PDFs are parsed in a separate process so a malformed file can't take down or exhaust the server. The argv is fixed (this interpreter in isolated mode `-I`, running this file), there is no shell, the environment is empty, CPU and (on Linux) memory are limited with `rlimit`, there is a 12-second timeout, and the PDF bytes go in on stdin. Marked `# nosec` with this justification. No code change needed.

## Controls in the app

- **Secrets:** the API key and demo password live only in an untracked `.env` (`.gitignore`), are injected at runtime, and are excluded from the Docker image by an allow-list `.dockerignore`. Checkpoint transcripts were scanned for the key and password values before every push.
- **Access:** every `/api` route requires the demo password (`X-Password`, compared with `secrets.compare_digest`). The container binds to loopback by default.
- **Input limits:** request bodies are capped at 16 KiB (PDF uploads 5 MiB); PDFs are limited to 20 pages and 12,000 characters, and encrypted or image-only files are rejected. Text uploads must be UTF-8 `.md` or `.txt`.
- **Untrusted content:** uploaded text and model output are treated as data. Prompts tell Claude to ignore instructions inside documents, and lesson JSON is validated with Pydantic, so a block type or quiz that doesn't match the schema is rejected. Every section must quote the source verbatim. The browser renders everything through an HTML-escaping helper (`ST.esc`), and the server sends a restrictive `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`).
- **Answer keys:** quiz answers and explanations stay on the server until a question is answered; grading happens server-side.

## Known open items

- Replace `innerHTML` templates with DOM construction or a sanitizer so the scanner can verify the escaping, instead of relying on review.
- The demo is served over plain HTTP on a public port with a shared password. Production use needs HTTPS and real accounts.
- Upgrade the transitive packages above when Cognee allows it.
