"""Client HTTP du service : lectures rejouees apres une coupure, jamais les ecritures."""
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
pytest.importorskip("fastapi")
pytest.importorskip("supabase")
import app  # noqa: E402


def _coupures(monkeypatch, nombre):
    appels = []

    def envoi(self, request):
        appels.append(request.method)
        if len(appels) <= nombre:
            raise httpx.RemoteProtocolError("ConnectionTerminated")
        return httpx.Response(200, json=[])

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", envoi)
    return appels


def test_lecture_rejouee_apres_une_coupure(monkeypatch):
    appels = _coupures(monkeypatch, 2)
    assert app._http_client().get("https://base.test/x").status_code == 200
    assert appels == ["GET"] * 3


def test_lecture_abandonnee_apres_trois_echecs(monkeypatch):
    appels = _coupures(monkeypatch, 9)
    with pytest.raises(httpx.RemoteProtocolError):
        app._http_client().get("https://base.test/x")
    assert len(appels) == 3


def test_ecriture_jamais_rejouee(monkeypatch):
    appels = _coupures(monkeypatch, 1)
    with pytest.raises(httpx.RemoteProtocolError):
        app._http_client().post("https://base.test/x", json={})
    assert appels == ["POST"]
