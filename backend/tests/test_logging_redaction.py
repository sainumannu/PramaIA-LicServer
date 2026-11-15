"""I token passati nell'indirizzo (?token=<JWT> dal Portal) non finiscono nei log."""
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def test_uvicorn_access_log_is_off():
    """Il log di accesso di uvicorn scrive l'indirizzo intero, token compreso."""
    for name in ['service_entry.py']:
        text = (REPO / name).read_text(encoding="utf-8")
        assert "access_log=True" not in text, name
        assert text.count("uvicorn.run(") == text.count("access_log=False"), name
