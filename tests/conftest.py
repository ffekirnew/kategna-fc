import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "DB_PATH", str(tmp_path / "test.db"))
    monkeypatch.setattr(server, "LEAGUE_URL", "")  # no network in tests
    with TestClient(server.app) as c:
        yield c
