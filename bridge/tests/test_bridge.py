"""The bridge against a fake sandbox: auth, path confinement, listings, previews."""

import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402
from workspace_bridge import app as bridge  # noqa: E402

TOKEN = "test-token"
AUTH = {"authorization": f"Bearer {TOKEN}"}


class FakeSandbox:
    def __init__(self, files, status="ready"):
        self.files = files
        self.status = status
        self.started = False

    async def start(self):
        self.started, self.status = True, "ready"

    async def run(self, command, *, timeout):
        lines = [f"1793589960.5\t{len(v)}\t{k}" for k, v in self.files.items()]
        return SimpleNamespace(stdout="\n".join(lines), exit_code=0)

    async def stat(self, path):
        if path not in self.files:
            raise FileNotFoundError(path)
        return SimpleNamespace(size_bytes=len(self.files[path]))

    async def read(self, path):
        return self.files[path]


class FakeSandboxes:
    def __init__(self, sandbox):
        self.sandbox = sandbox

    async def get(self, name):
        if name == "missing-box":
            raise RuntimeError("Sandbox 'missing-box' not found")
        return self.sandbox


def _parquet() -> bytes:
    out = io.BytesIO()
    pd.DataFrame({"zcta": ["75001", "75002"], "score": [0.4, 0.9]}).to_parquet(out, index=False)
    return out.getvalue()


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    sandbox = FakeSandbox(
        {
            "/workspace/data/public/places_zcta_tx.csv": b"zcta,diabetes_pct\n75001,7.3\n75002,9.6\n",
            "/workspace/out/scores.parquet": _parquet(),
            "/workspace/out/layer.json": json.dumps({"rows": list(range(500))}).encode(),
            "/workspace/scripts/fit.py": b"import pandas as pd\nprint('hi')\n",
            "/workspace/out/chart.png": b"\x89PNG....",
        }
    )
    monkeypatch.setattr(bridge, "_sandboxes", FakeSandboxes(sandbox))
    test_client = TestClient(bridge.app)
    test_client.sandbox = sandbox
    return test_client


def test_requires_the_internal_token(client):
    assert client.get("/sandboxes/box-1/files").status_code == 401
    assert client.get("/sandboxes/box-1/files", headers={"authorization": "Bearer nope"}).status_code == 401
    assert client.get("/health").status_code == 200


def test_paths_stay_inside_the_workspace(client):
    for path in ["/etc/passwd", "/workspace/../etc/passwd", "workspace2/x"]:
        response = client.get("/sandboxes/box-1/file", params={"path": path}, headers=AUTH)
        assert response.status_code == 400, path


def test_bad_or_unknown_sandbox_names(client):
    assert client.get("/sandboxes/Bad_Name!/files", headers=AUTH).status_code == 400
    assert client.get("/sandboxes/missing-box/files", headers=AUTH).status_code == 404


def test_listing(client):
    body = client.get("/sandboxes/box-1/files", headers=AUTH).json()
    assert body["status"] == "ready"
    assert {f["path"] for f in body["files"]} >= {"/workspace/out/layer.json", "/workspace/scripts/fit.py"}


def test_listing_does_not_wake_a_stopped_sandbox(client):
    client.sandbox.status = "stopped"
    assert client.get("/sandboxes/box-1/files", headers=AUTH).json() == {"status": "stopped", "files": []}
    assert client.sandbox.started is False
    # A preview is an explicit request: it wakes the box.
    client.get("/sandboxes/box-1/preview", params={"path": "/workspace/scripts/fit.py"}, headers=AUTH)
    assert client.sandbox.started is True


def test_previews(client):
    def preview(path):
        return client.get("/sandboxes/box-1/preview", params={"path": path}, headers=AUTH).json()

    csv = preview("/workspace/data/public/places_zcta_tx.csv")
    assert csv["kind"] == "table" and csv["total_rows"] == 2
    assert csv["rows"][0] == ["75001", "7.3"]  # strings: ZIPs keep their zeros
    parquet = preview("/workspace/out/scores.parquet")
    assert parquet["total_rows"] == 2 and parquet["columns"][1]["name"] == "score"
    layer = preview("/workspace/out/layer.json")
    assert layer["kind"] == "json" and len(layer["value"]["rows"]) == 201  # 200 + "… 300 more"
    code = preview("/workspace/scripts/fit.py")
    assert code["kind"] == "text" and code["language"] == "python"
    assert preview("/workspace/out/chart.png")["kind"] == "image"


def test_file_download_has_a_content_type(client):
    response = client.get("/sandboxes/box-1/file", params={"path": "/workspace/out/chart.png"}, headers=AUTH)
    assert response.status_code == 200 and response.headers["content-type"] == "image/png"
    missing = client.get("/sandboxes/box-1/file", params={"path": "/workspace/out/none.csv"}, headers=AUTH)
    assert missing.status_code == 404


def test_size_cap(client, monkeypatch):
    monkeypatch.setattr(bridge, "MAX_BYTES", 10)
    response = client.get(
        "/sandboxes/box-1/file", params={"path": "/workspace/data/public/places_zcta_tx.csv"}, headers=AUTH
    )
    assert response.status_code == 413


def test_scan_blocks_redacts_and_passes(client):
    def scan(name, body):
        response = client.post("/scan", params={"name": name}, content=body, headers=AUTH)
        assert response.status_code == 200
        return response.json()

    blocked = scan("p.csv", b"patient_name,dob\nAna Reyes,03/14/1961\n")
    assert blocked["report"]["status"] == "blocked" and blocked["sanitized"] is None
    redacted = scan("n.txt", b"Patient John Alvarez called from 956-555-0142.")
    assert redacted["report"]["status"] == "redacted"
    import base64

    assert base64.b64decode(redacted["sanitized"]).decode() == "Patient [NAME] called from [PHONE]."
    clean = scan("agg.csv", b"zip5,nbrx\n78501,40\n")
    assert clean["report"]["status"] == "clean" and clean["report"]["rows"] == 1
    assert client.post("/scan", params={"name": "x.csv"}, content=b"a", headers={}).status_code == 401


def test_catalog(client):
    sources = client.get("/catalog", headers=AUTH).json()
    assert {s["id"] for s in sources} >= {"places", "acs", "partd", "hpsa", "svi"}
