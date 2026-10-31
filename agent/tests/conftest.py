"""Tests import the agent the way MDA does: from the agent directory."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
