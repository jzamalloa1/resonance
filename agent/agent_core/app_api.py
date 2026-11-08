"""The web app's internal API, for tools that read or update the data room.

Requests carry INTERNAL_API_TOKEN and the run's user id. That id comes from
the run context, which the web route stamps from the session: an agent can only
ever reach the data of the user it is working for.
"""

from __future__ import annotations

import base64
import os
from typing import Any

import httpx

from agent_core.context import run_context

USER_HEADER = "x-resonance-user"


class AppApiError(RuntimeError):
    pass


def _base() -> str:
    return (os.environ.get("APP_INTERNAL_URL") or "http://127.0.0.1:3000").rstrip("/")


def _headers() -> dict[str, str]:
    token = os.environ.get("INTERNAL_API_TOKEN")
    user = str(run_context().get("user_id") or "")
    if not token:
        raise AppApiError("INTERNAL_API_TOKEN is not set: the agent can't reach the data room.")
    if not user:
        raise AppApiError("This run has no user, so it has no data room (runs come from the web app).")
    return {"authorization": f"Bearer {token}", USER_HEADER: user}


async def request(method: str, path: str, *, json: Any = None, timeout: float = 60.0) -> httpx.Response:
    async with httpx.AsyncClient(base_url=_base(), timeout=httpx.Timeout(timeout, connect=10.0)) as http:
        response = await http.request(method, f"/api/internal{path}", headers=_headers(), json=json)
    if response.status_code == 404:
        raise AppApiError(f"Not found in the data room: {path}")
    if response.status_code >= 400:
        try:
            reason = response.json().get("error")
        except ValueError:
            reason = None
        raise AppApiError(f"Data room error {response.status_code} on {path}" + (f": {reason}" if reason else ""))
    return response


async def datasets() -> list[dict[str, Any]]:
    return (await request("GET", "/datasets")).json()["datasets"]


async def dataset(dataset_id: str) -> dict[str, Any]:
    return (await request("GET", f"/datasets/{dataset_id}")).json()["dataset"]


async def dataset_bytes(dataset_id: str) -> bytes:
    return (await request("GET", f"/datasets/{dataset_id}/file")).content


async def update_dataset(dataset_id: str, **patch: Any) -> dict[str, Any]:
    return (await request("PATCH", f"/datasets/{dataset_id}", json=patch)).json()["dataset"]


async def publish_artifact(
    kind: str, title: str, meta: dict[str, Any], data: dict[str, Any], thread_id: str | None
) -> dict[str, Any]:
    """Store a map layer or a chart (later a report figure) for the browser to fetch by id."""
    body = {"kind": kind, "title": title, "threadId": thread_id, "meta": meta, "data": data}
    return (await request("POST", "/artifacts", json=body)).json()["artifact"]


async def publish_export(
    kind: str, title: str, filename: str, content: bytes, meta: dict[str, Any], thread_id: str | None
) -> dict[str, Any]:
    """Store a file for the user to download (a target list): ``{id, filename, size}``."""
    body = {
        "kind": kind,
        "title": title,
        "filename": filename,
        "threadId": thread_id,
        "meta": meta,
        "content": base64.b64encode(content).decode(),
    }
    return (await request("POST", "/exports", json=body)).json()["export"]


async def dashboard(thread_id: str) -> dict[str, Any] | None:
    """The conversation's dashboard as it is now (the user's edits included), or None."""
    return (await request("GET", f"/dashboards?threadId={thread_id}")).json()["dashboard"]


async def save_dashboard(body: dict[str, Any]) -> dict[str, Any]:
    """Save a new version of the conversation's dashboard: ``{threadId, title, description, tiles, note}``."""
    return (await request("PUT", "/dashboards", json=body)).json()["dashboard"]


async def report(thread_id: str, report_id: str | None = None) -> dict[str, Any] | None:
    """The report ``report_id`` (else the conversation's latest), as the user has it now, or None."""
    query = f"threadId={thread_id}" + (f"&id={report_id}" if report_id else "")
    return (await request("GET", f"/reports?{query}")).json()["report"]


async def save_report(body: dict[str, Any]) -> dict[str, Any]:
    """Save a new version of a report: ``{threadId, id (None for a new one), title, doc, note, runId}``."""
    return (await request("PUT", "/reports", json=body)).json()["report"]


async def export_report(report_id: str, formats: list[str], mask: bool) -> list[dict[str, Any]]:
    """Print the report to PDF and build its deck (the web app's headless browser): the new exports."""
    body = {"formats": formats, "mask": mask}
    return (await request("POST", f"/reports/{report_id}/export", json=body, timeout=240.0)).json()["exports"]


async def browser(thread_id: str, action: str, **fields: Any) -> dict[str, Any]:
    """One step of the access inspector's browser (the web app runs it): the page it shows after."""
    body = {"threadId": thread_id, "action": action, **fields}
    return (await request("POST", "/browser", json=body, timeout=90.0)).json()


async def job_event(job_id: str, parent_thread_id: str, name: str, payload: dict[str, Any]) -> None:
    """A background job's live event (progress) for its card in the browser. Never raises."""
    try:
        body = {"parentThreadId": parent_thread_id, "name": name, "payload": payload}
        await request("POST", f"/jobs/{job_id}/events", json=body, timeout=5.0)
    except Exception:  # noqa: BLE001 - a lost progress line must not fail the job
        pass


#: What the agent may write to the audit log (the internal route allows these only).
AUDIT_ACTIONS = ("compliance.flag", "compliance.block", "material.draft", "focus.decision")


async def audit(action: str, target: str | None, detail: dict[str, Any]) -> None:
    """One audit row for the run's user. Never raises: a lost row must not fail the run."""
    try:
        await request("POST", "/audit", json={"action": action, "target": target, "detail": detail})
    except Exception as error:  # noqa: BLE001
        print(f"[resonance] audit {action} not recorded: {error}")
