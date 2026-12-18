"""The conversation's sandbox, from our own tools and middleware.

Tools reach it through ``runtime.backend`` (MDA's lazy, per-thread sandbox
backend): upload files, list the workspace, run commands. Trusted scripts run
through the LangSmith sandbox client directly, by the sandbox's name, because
only that API streams stdout and stderr as a command runs; their output goes to
the browser's Console as it arrives.

Layout, shared with the instructions and skills:

    /workspace/attachments/  files the user uploaded
    /workspace/data/public/  public data the fetch tools pulled
    /workspace/data/brand/   the brand's data, normalized
    /workspace/out/          results: tables, JSON for layers and charts
    /workspace/scripts/      code, trusted and the model's own
"""

from __future__ import annotations

import asyncio
import shlex
import time
import uuid
from dataclasses import dataclass
from typing import Any

from agent_core import events

ROOT = "/workspace"
PUBLIC = f"{ROOT}/data/public"
ATTACHMENTS = f"{ROOT}/attachments"
OUT = f"{ROOT}/out"
SCRIPTS = f"{ROOT}/scripts"

#: Files listed at most, newest first: the index is for people, not a backup.
MAX_FILES = 400


class SandboxUnavailable(RuntimeError):
    """The run has no sandbox (none declared, or not in a run)."""


def backend_of(runtime: Any) -> Any:
    backend = getattr(runtime, "backend", None)
    if backend is None:
        raise SandboxUnavailable("This run has no sandbox.")
    return backend


async def upload(runtime: Any, files: list[tuple[str, bytes]]) -> None:
    """Write files into the sandbox (parents are created). Raises on any failure."""
    responses = await backend_of(runtime).aupload_files(files)
    failed = [f"{r.path}: {r.error}" for r in responses if getattr(r, "error", None)]
    if failed:
        raise RuntimeError("Upload to the sandbox failed: " + "; ".join(failed))


def resolved_name(backend: Any) -> str | None:
    """The sandbox's name once it exists (``None`` before first use)."""
    name = str(getattr(backend, "id", "") or "")
    return None if not name or name.startswith("pending:") else name


_LIST = (
    f"mkdir -p {ROOT} && find {ROOT} -xdev -type f -not -path '*/.*' -not -path '*/__pycache__/*' "
    "-printf '%T@\\t%s\\t%p\\n' 2>/dev/null | sort -rn | head -n {limit}"
)


def parse_listing(output: str) -> dict[str, dict[str, float | int]]:
    files: dict[str, dict[str, float | int]] = {}
    for line in output.splitlines():
        parts = line.split("\t", 2)
        if len(parts) != 3 or not parts[2].startswith(ROOT + "/"):
            continue
        try:
            files[parts[2]] = {"mtime": round(float(parts[0]), 3), "size": int(parts[1])}
        except ValueError:
            continue
    return files


async def list_workspace(backend: Any) -> dict[str, dict[str, float | int]]:
    """Every file under /workspace: ``{path: {mtime, size}}``, newest first."""
    response = await backend.aexecute(_LIST.replace("{limit}", str(MAX_FILES)))
    return parse_listing(getattr(response, "output", "") or "")


# ---------------------------------------------------------------- streaming runs


@dataclass
class RunResult:
    exit_code: int | None
    stdout: str
    stderr: str
    seconds: float

    @property
    def ok(self) -> bool:
        return self.exit_code == 0


_client: Any = None
_client_loop: asyncio.AbstractEventLoop | None = None


def _sandbox_client() -> Any:
    """One async LangSmith sandbox client per event loop (its pool belongs to the loop).

    The main client's `sandboxes` (langsmith 0.18; `langsmith.sandbox.AsyncSandboxClient`
    is deprecated): the same methods, through the main client's endpoint and key.
    """
    global _client, _client_loop
    loop = asyncio.get_running_loop()
    if _client is None or _client_loop is not loop:
        from langsmith import AsyncClient  # noqa: PLC0415

        _client, _client_loop = AsyncClient().sandboxes, loop
    return _client


async def run(
    runtime: Any,
    command: str,
    *,
    call_id: str | None,
    label: str,
    timeout: int = 600,
) -> RunResult:
    """Run a trusted command in the conversation's sandbox, streaming its output.

    Lines go to the browser's Console as ``resonance.console`` events, batched
    a few times a second. Falls back to the backend's plain ``aexecute`` (output
    at the end) when the sandbox can't be reached by name.
    """
    backend = backend_of(runtime)
    command_id = uuid.uuid4().hex[:12]
    started = time.monotonic()
    await events.console(call_id, command_id, "start", command=command, label=label)

    name = resolved_name(backend)
    if name is None:
        await backend.aexecute("true")  # the first call creates the sandbox
        name = resolved_name(backend)

    pending: list[tuple[str, str]] = []
    stdout: list[str] = []
    stderr: list[str] = []

    def collect(stream: str, sink: list[str]):
        def on_chunk(text: str) -> None:
            sink.append(text)
            pending.append((stream, text))

        return on_chunk

    async def flush() -> None:
        while pending:
            stream = pending[0][0]
            text = ""
            while pending and pending[0][0] == stream and len(text) < 8_000:
                text += pending.pop(0)[1]
            await events.console(call_id, command_id, "out", stream=stream, text=text)

    async def pump(done: asyncio.Event) -> None:
        while not done.is_set():
            await asyncio.sleep(0.25)
            await flush()

    exit_code: int | None
    try:
        if name is None:
            raise SandboxUnavailable("sandbox name unknown")
        sandbox = await _sandbox_client().get_sandbox(name)
        done = asyncio.Event()
        pumper = asyncio.create_task(pump(done))
        # The stream can lose the command's exit (seen live: the script had
        # finished, the stream waited half an hour, then "Command not found").
        # The command leaves its exit code in a marker file; a watcher reads it,
        # and if the stream hasn't closed shortly after, the run ends with the
        # output collected so far.
        marker = f"/tmp/resonance-{command_id}.exit"
        stream = asyncio.create_task(
            sandbox.run(
                f"( {command} ); code=$?; echo $code > {marker}; exit $code",
                timeout=timeout,
                on_stdout=collect("stdout", stdout),
                on_stderr=collect("stderr", stderr),
            )
        )
        try:
            exit_code = await _await_exit(stream, backend, marker, timeout)
        finally:
            done.set()
            await pumper
        await flush()
    except SandboxUnavailable:
        response = await backend.aexecute(command, timeout=timeout)
        exit_code = response.exit_code
        stdout.append(response.output or "")
        await events.console(call_id, command_id, "out", stream="stdout", text=response.output or "")

    seconds = round(time.monotonic() - started, 2)
    await events.console(call_id, command_id, "end", exit_code=exit_code, seconds=seconds)
    return RunResult(exit_code, "".join(stdout), "".join(stderr), seconds)


#: How often the watcher reads the exit marker, and how long the stream gets to close after it.
MARKER_POLL = 4.0
MARKER_GRACE = 6.0


async def _read_marker(backend: Any, marker: str) -> int | None:
    try:
        response = await asyncio.wait_for(backend.aexecute(f"cat {marker} 2>/dev/null"), 15)
    except Exception:  # noqa: BLE001 - the watcher must never fail the run
        return None
    code = (getattr(response, "output", "") or "").strip()
    return int(code) if code.lstrip("-").isdigit() else None


async def _await_exit(stream: asyncio.Task, backend: Any, marker: str, timeout: int) -> int | None:
    """The command's exit code: from the stream, or from its marker when the stream loses it."""
    deadline = time.monotonic() + timeout + 15
    while True:
        finished, _ = await asyncio.wait({stream}, timeout=MARKER_POLL)
        if finished:
            try:
                return stream.result().exit_code
            except Exception as error:  # noqa: BLE001 - the stream broke; the marker may still know
                code = await _read_marker(backend, marker)
                if code is None:
                    raise
                print(f"[resonance] sandbox stream failed ({error}); exit {code} from the marker")
                return code
        code = await _read_marker(backend, marker)
        if code is not None:
            finished, _ = await asyncio.wait({stream}, timeout=MARKER_GRACE)
            if finished and not stream.exception():
                return stream.result().exit_code
            stream.cancel()
            print(f"[resonance] sandbox stream didn't close; exit {code} from the marker")
            return code
        if time.monotonic() > deadline:
            stream.cancel()
            raise TimeoutError(f"The command didn't finish within {timeout} s.")


def python(script_path: str, *args: str) -> str:
    """A shell command running one of our scripts with its arguments, quoted."""
    return " ".join(["python3", shlex.quote(script_path), *(shlex.quote(a) for a in args)])
