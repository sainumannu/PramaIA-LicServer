"""La modalità standalone (nessun login, admin per tutti) va accesa esplicitamente."""
import pytest

from backend.auth.portal_jwt import standalone_mode_from_env


def test_off_when_variable_is_missing(monkeypatch):
    monkeypatch.delenv("STANDALONE_MODE", raising=False)
    assert standalone_mode_from_env() is False


@pytest.mark.parametrize("value", ["", "false", "0", "no", "off", "qualcosa"])
def test_off_for_other_values(monkeypatch, value):
    monkeypatch.setenv("STANDALONE_MODE", value)
    assert standalone_mode_from_env() is False


@pytest.mark.parametrize("value", ["true", "TRUE", "1", "yes", " true "])
def test_on_only_when_set_explicitly(monkeypatch, value):
    monkeypatch.setenv("STANDALONE_MODE", value)
    assert standalone_mode_from_env() is True
