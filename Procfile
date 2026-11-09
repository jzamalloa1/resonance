agent: cd agent && N_JOBS_PER_WORKER=8 uvx --python 3.14 --from managed-deepagents==0.10.2 mda dev . --no-browser
web: cd web && npm run dev
bridge: uv run uvicorn --app-dir bridge workspace_bridge.app:app --host 127.0.0.1 --port 2025
