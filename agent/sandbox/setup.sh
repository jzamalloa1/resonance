#!/usr/bin/env bash
# The analysis environment, baked once into a recipe snapshot by `mda dev` and
# `mda deploy`; every conversation's sandbox is cloned from it.
#
# The box (1 vCPU, 2 GB, Python 3.14) can reach package registries only, so
# everything is installed here, never at run time. The system Python is
# "externally managed" (PEP 668) and the box is disposable: install into it.
set -euo pipefail

python3 -m pip install --no-cache-dir --quiet --disable-pip-version-check \
  --break-system-packages --root-user-action=ignore \
  pandas pyarrow duckdb scipy scikit-learn statsmodels openpyxl pypdf \
  shap geopandas shapely pyproj h3 python-pptx

mkdir -p /workspace/attachments /workspace/data/public /workspace/data/brand /workspace/out /workspace/scripts
python3 -c "import pandas, sklearn, shap, geopandas; print('resonance sandbox ready')"
