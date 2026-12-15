import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(os.getenv("TUTOR_ENV", ".env"))
ROOT = Path(os.getenv("TUTOR_DATA", "data")).resolve()
STORE = ROOT / "cognee"
STORE.mkdir(parents=True, exist_ok=True)
MODEL = os.getenv("MODEL", "claude-sonnet-5-5")
# Cognee otherwise searches near its installed package and overrides runtime secrets.
empty_env = STORE / "empty.env"
empty_env.write_text("")
os.environ.update(
    COGNEE_ENV_FILE=str(empty_env),
    SYSTEM_ROOT_DIRECTORY=str(STORE / "system"),
    DATA_ROOT_DIRECTORY=str(STORE / "sources"),
    FASTEMBED_CACHE_PATH=str(STORE / "models"),
    HF_HOME=str(STORE / "hf"),
    LLM_PROVIDER="anthropic",
    LLM_MODEL="anthropic/" + MODEL,
    LLM_API_KEY=os.getenv("ANTHROPIC_API_KEY", ""),
    EMBEDDING_PROVIDER="fastembed",
    EMBEDDING_MODEL="BAAI/bge-small-en-v1.5",
    EMBEDDING_DIMENSIONS="384",
    TELEMETRY_DISABLED="true",
    LITELLM_LOCAL_MODEL_COST_MAP="True",
)


def claim_store():
    import fcntl

    handle = (STORE / "owner.lock").open("a")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        raise RuntimeError(
            "Stop the tutor or wait for the current memory command to exit."
        )
    return handle
