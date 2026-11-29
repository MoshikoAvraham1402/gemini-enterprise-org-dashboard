#!/usr/bin/env bash
# ==============================================================================
# Gemini Enterprise Cloud Logging -> BigQuery Sink Provisioning
# Routes discoveryengine.googleapis.com user activity, GenAI token telemetry,
# and data connector activity across the Organization (or Project) into BigQuery.
# ==============================================================================
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-}"
ORG_ID="${ORG_ID:-}"
FOLDER_ID="${FOLDER_ID:-}"
RAW_DATASET="${RAW_DATASET:-gemini_enterprise_raw_logs}"
BQ_LOCATION="${BQ_LOCATION:-US}"
SINK_NAME="${SINK_NAME:-gemini-enterprise-org-bq-sink}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Error: PROJECT_ID must be set." >&2
  exit 1
fi

export CLOUDSDK_CORE_PROJECT="${PROJECT_ID}"

echo "==> [1/3] Ensuring BigQuery destination dataset ${PROJECT_ID}:${RAW_DATASET} (${BQ_LOCATION}) exists..."
bq --location="${BQ_LOCATION}" mk --dataset --label datacloud:gemini_enterprise \
  --description="Cloud Logging sink destination for Gemini Enterprise user activity, GenAI token telemetry & connector logs" \
  "${PROJECT_ID}:${RAW_DATASET}" 2>/dev/null || echo "    Dataset ${PROJECT_ID}:${RAW_DATASET} already exists."

LOG_FILTER='logName:"discoveryengine.googleapis.com%2Fgemini_enterprise_user_activity" OR logName:"discoveryengine.googleapis.com%2Fgen_ai.client.inference.operation.details" OR logName:"discoveryengine.googleapis.com%2Fconnector_activity"'
DESTINATION="bigquery.googleapis.com/projects/${PROJECT_ID}/datasets/${RAW_DATASET}"

if [[ -n "${ORG_ID}" ]]; then
  SCOPE_LABEL="Organization ${ORG_ID} (includeChildren=true)"
  SCOPE_FLAGS=(--organization="${ORG_ID}")
  CREATE_EXTRA_FLAGS=(--include-children)
elif [[ -n "${FOLDER_ID}" ]]; then
  SCOPE_LABEL="Folder ${FOLDER_ID} (includeChildren=true)"
  SCOPE_FLAGS=(--folder="${FOLDER_ID}")
  CREATE_EXTRA_FLAGS=(--include-children)
else
  SCOPE_LABEL="Project ${PROJECT_ID}"
  SCOPE_FLAGS=(--project="${PROJECT_ID}")
  CREATE_EXTRA_FLAGS=()
fi

echo "==> [2/3] Provisioning Cloud Logging sink '${SINK_NAME}' on ${SCOPE_LABEL}..."
if gcloud logging sinks describe "${SINK_NAME}" "${SCOPE_FLAGS[@]}" >/dev/null 2>&1; then
  gcloud logging sinks update "${SINK_NAME}" "${DESTINATION}" \
    "${SCOPE_FLAGS[@]}" \
    --use-partitioned-tables \
    --log-filter="${LOG_FILTER}"
else
  gcloud logging sinks create "${SINK_NAME}" "${DESTINATION}" \
    "${SCOPE_FLAGS[@]}" \
    "${CREATE_EXTRA_FLAGS[@]}" \
    --use-partitioned-tables \
    --log-filter="${LOG_FILTER}"
fi

WRITER_IDENTITY="$(gcloud logging sinks describe "${SINK_NAME}" "${SCOPE_FLAGS[@]}" --format='value(writerIdentity)')"
echo "    Sink writer identity: ${WRITER_IDENTITY}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
PY_CMD="${PYTHON_BIN:-python3}"
if [[ -x "${ROOT_DIR}/.venv/bin/python" ]]; then
  PY_CMD="${ROOT_DIR}/.venv/bin/python"
fi

echo "==> [3/3] Granting dataset-scoped BigQuery WRITER access on ${PROJECT_ID}:${RAW_DATASET} to ${WRITER_IDENTITY}..."
"${PY_CMD}" - "${ROOT_DIR}" "${PROJECT_ID}" "${RAW_DATASET}" "${WRITER_IDENTITY}" <<'PYEOF'
import sys
from google.cloud import bigquery

root_dir, project_id, dataset_id, writer_identity = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
if root_dir not in sys.path:
    sys.path.insert(0, root_dir)

from backend.ge_utils import get_gcp_credentials

email = writer_identity.split(":", 1)[1] if ":" in writer_identity else writer_identity
creds, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
bq = bigquery.Client(project=project_id, credentials=creds)
ds = bq.get_dataset(f"{project_id}.{dataset_id}")
entries = list(ds.access_entries)
writer_entry = bigquery.AccessEntry("WRITER", "userByEmail", email)
if writer_entry not in entries:
    entries.append(writer_entry)
    ds.access_entries = entries
    bq.update_dataset(ds, ["access_entries"])
    print(f"    Granted dataset WRITER on {project_id}.{dataset_id} to {email}.")
else:
    print(f"    Dataset WRITER already active for {email}.")
PYEOF

echo "✅ Cloud Logging -> BigQuery sink '${SINK_NAME}' is active!"
