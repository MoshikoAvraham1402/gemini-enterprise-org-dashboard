#!/usr/bin/env bash
# ==============================================================================
# Gemini Enterprise Organization Usage, Token Pools & FinOps Dashboard — Installer
# ==============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${ROOT_DIR}"

PROJECT_ID="${GCP_PROJECT_ID:-}"
ORG_ID="${GCP_ORG_ID:-}"
FOLDER_ID="${GCP_FOLDER_ID:-}"
REGION="${GCP_REGION:-us-central1}"
BQ_LOCATION="${BQ_LOCATION:-US}"
ORG_DOMAIN="${GCP_ORG_DOMAIN:-}"
ORG_TIMEZONE="${ORG_TIMEZONE:-UTC}"
BILLING_TABLE="${BILLING_EXPORT_TABLE:-}"
SERVICE_NAME="${SERVICE_NAME:-gemini-enterprise-dashboard}"
MONITORING_DATASET="${MONITORING_DATASET:-gemini_enterprise_monitoring}"
RAW_LOGS_DATASET="${RAW_LOGS_DATASET:-gemini_enterprise_raw_logs}"
SINK_NAME="${LOGGING_SINK_NAME:-gemini-enterprise-org-bq-sink}"
SCAN_PROJECTS="${ORG_PROJECTS:-}"
ACCESS_MODE="${ACCESS_MODE:-iap}"
MIN_INSTANCES="${MIN_INSTANCES:-0}"
BACKFILL_DAYS=30
SKIP_BACKFILL="false"
SKIP_SINK="false"

usage() {
  cat <<'EOF'
Usage: ./install.sh --project <GCP_PROJECT_ID> [options]

Options:
  --project <id>           Host GCP project ID for BigQuery & Cloud Run (defaults to gcloud active project)
  --org <id>               GCP Organization ID for org-wide sink & custom read-only IAM role (auto-detected if omitted)
  --folder <id>            Optional GCP Folder ID for folder-scoped sink (used if --org is not set)
  --region <region>        Cloud Run region (default: us-central1)
  --bq-location <loc>      BigQuery dataset location, e.g. US or EU (default: US)
  --domain <domain>        Organization domain shown in UI header (auto-detected from Org if omitted)
  --timezone <tz>          IANA timezone for daily charts, e.g. UTC, America/New_York (default: UTC)
  --billing-table <fqn>    Optional BigQuery Cloud Billing Export table (proj.dataset.gcp_billing_export_v1_...)
  --scan-projects <csv>    Optional comma-separated GCP project IDs to scan (auto-discovers accessible projects if omitted)
  --access <iap|public>    Access control mode: 'iap' (Zero-Trust Identity-Aware Proxy, default) or 'public'
  --min-instances <0|1>    Cloud Run minimum instances: 0 = scale-to-zero (default), 1 = always-warm zero cold starts
  --service <name>         Cloud Run service name (default: gemini-enterprise-dashboard)
  --backfill-days <n>      Days of historical Cloud Logging telemetry to backfill (default: 30)
  --skip-backfill          Skip initial historical Cloud Logging backfill
  --skip-sink              Skip Cloud Logging -> BigQuery sink provisioning
  -h, --help               Show this help message
EOF
}

require_arg() {
  if [[ "$2" -lt 2 ]]; then
    echo "Error: Option '$1' requires a value." >&2
    usage
    exit 1
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project) require_arg "$1" "$#"; PROJECT_ID="$2"; shift 2 ;;
    --org) require_arg "$1" "$#"; ORG_ID="$2"; shift 2 ;;
    --folder) require_arg "$1" "$#"; FOLDER_ID="$2"; shift 2 ;;
    --region) require_arg "$1" "$#"; REGION="$2"; shift 2 ;;
    --bq-location) require_arg "$1" "$#"; BQ_LOCATION="$2"; shift 2 ;;
    --domain) require_arg "$1" "$#"; ORG_DOMAIN="$2"; shift 2 ;;
    --timezone) require_arg "$1" "$#"; ORG_TIMEZONE="$2"; shift 2 ;;
    --billing-table) require_arg "$1" "$#"; BILLING_TABLE="$2"; shift 2 ;;
    --scan-projects) require_arg "$1" "$#"; SCAN_PROJECTS="$2"; shift 2 ;;
    --access) require_arg "$1" "$#"; ACCESS_MODE="$2"; shift 2 ;;
    --min-instances) require_arg "$1" "$#"; MIN_INSTANCES="$2"; shift 2 ;;
    --service) require_arg "$1" "$#"; SERVICE_NAME="$2"; shift 2 ;;
    --backfill-days) require_arg "$1" "$#"; BACKFILL_DAYS="$2"; shift 2 ;;
    --skip-backfill) SKIP_BACKFILL="true"; shift ;;
    --skip-sink) SKIP_SINK="true"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage; exit 1 ;;
  esac
done

if [[ "${ACCESS_MODE}" != "iap" && "${ACCESS_MODE}" != "public" ]]; then
  echo "Error: --access must be 'iap' or 'public'." >&2
  exit 1
fi
if ! [[ "${MIN_INSTANCES}" =~ ^[0-9]+$ ]]; then
  echo "Error: --min-instances must be a non-negative integer." >&2
  exit 1
fi
if ! [[ "${BACKFILL_DAYS}" =~ ^[1-9][0-9]*$ ]]; then
  echo "Error: --backfill-days must be a positive integer." >&2
  exit 1
fi
if [[ -n "${BILLING_TABLE}" ]] && ! [[ "${BILLING_TABLE}" =~ ^[A-Za-z0-9_-]+\.[A-Za-z0-9_]+\.[A-Za-z0-9_-]+$ ]]; then
  echo "Error: --billing-table must have format <project>.<dataset>.<table>." >&2
  exit 1
fi

if [[ -z "${PROJECT_ID}" ]]; then
  PROJECT_ID="$(gcloud config get-value project 2>/dev/null || true)"
fi
if [[ -z "${PROJECT_ID}" ]]; then
  echo "Error: --project <GCP_PROJECT_ID> is required." >&2
  usage
  exit 1
fi

export CLOUDSDK_CORE_PROJECT="${PROJECT_ID}"
PYTHON_SYS="$(command -v python3 || command -v python)"

echo "=============================================================================="
echo "  Gemini Enterprise Organization Usage & Token Pools Dashboard — Installer"
echo "=============================================================================="
echo "  Host GCP Project : ${PROJECT_ID}"
echo "  Cloud Run Region : ${REGION}"
echo "  BigQuery Location: ${BQ_LOCATION}"
echo "  Access Mode      : ${ACCESS_MODE}"
echo "  Min Instances    : ${MIN_INSTANCES}"
echo "=============================================================================="

echo ""
echo "==> [Step 1/6] Enabling required Google Cloud APIs in ${PROJECT_ID}..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  bigquery.googleapis.com \
  logging.googleapis.com \
  monitoring.googleapis.com \
  cloudresourcemanager.googleapis.com \
  iam.googleapis.com \
  iap.googleapis.com \
  serviceusage.googleapis.com \
  discoveryengine.googleapis.com \
  --project="${PROJECT_ID}"

PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"

if [[ -z "${ORG_ID}" && -z "${FOLDER_ID}" ]]; then
  ORG_ID="$(gcloud projects get-ancestors "${PROJECT_ID}" --format='json' 2>/dev/null \
    | "${PYTHON_SYS}" -c "import sys,json; data=json.load(sys.stdin); orgs=[x['id'] for x in data if x.get('type')=='organization']; print(orgs[0] if orgs else '')" 2>/dev/null || true)"
fi

if [[ -z "${ORG_DOMAIN}" && -n "${ORG_ID}" ]]; then
  CANDIDATE_DOMAIN="$(gcloud organizations describe "${ORG_ID}" --format='value(displayName)' 2>/dev/null | tr '[:upper:]' '[:lower:]' || true)"
  if [[ "${CANDIDATE_DOMAIN}" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]]; then
    ORG_DOMAIN="${CANDIDATE_DOMAIN}"
    echo "    Auto-detected Organization Domain: ${ORG_DOMAIN}"
  fi
fi

echo ""
echo "==> [Step 2/6] Preparing Python provisioning virtual environment..."
if [[ ! -d "${ROOT_DIR}/.venv" ]]; then
  "${PYTHON_SYS}" -m venv "${ROOT_DIR}/.venv"
fi
VENV_PY="${ROOT_DIR}/.venv/bin/python"
"${VENV_PY}" -m pip install --quiet --upgrade pip
"${VENV_PY}" -m pip install --quiet -r "${ROOT_DIR}/requirements.txt"

echo ""
echo "==> [Step 3/6] Bootstrapping BigQuery datasets, pricing & analytical views..."
"${VENV_PY}" "${ROOT_DIR}/scripts/bootstrap_bigquery.py" \
  --project "${PROJECT_ID}" \
  --location "${BQ_LOCATION}" \
  --monitoring-dataset "${MONITORING_DATASET}" \
  --raw-dataset "${RAW_LOGS_DATASET}"

echo ""
if [[ "${SKIP_SINK}" == "true" ]]; then
  echo "==> [Step 4/6] Skipping Cloud Logging sink provisioning (--skip-sink)."
else
  echo "==> [Step 4/6] Configuring Cloud Logging -> BigQuery sink (${SINK_NAME})..."
  chmod +x "${ROOT_DIR}/scripts/setup_org_sink.sh"
  if ! PROJECT_ID="${PROJECT_ID}" \
       ORG_ID="${ORG_ID}" \
       FOLDER_ID="${FOLDER_ID}" \
       RAW_DATASET="${RAW_LOGS_DATASET}" \
       BQ_LOCATION="${BQ_LOCATION}" \
       SINK_NAME="${SINK_NAME}" \
       PYTHON_BIN="${VENV_PY}" \
       "${ROOT_DIR}/scripts/setup_org_sink.sh"; then
    echo "    [Warning] Org/Folder sink denied; falling back to Project-scoped sink."
    PROJECT_ID="${PROJECT_ID}" \
      ORG_ID="" \
      FOLDER_ID="" \
      RAW_DATASET="${RAW_LOGS_DATASET}" \
      BQ_LOCATION="${BQ_LOCATION}" \
      SINK_NAME="${SINK_NAME}" \
      PYTHON_BIN="${VENV_PY}" \
      "${ROOT_DIR}/scripts/setup_org_sink.sh"
  fi
fi

echo ""
if [[ "${SKIP_BACKFILL}" == "true" ]]; then
  echo "==> [Step 5/6] Skipping historical backfill (--skip-backfill)."
else
  echo "==> [Step 5/6] Backfilling last ${BACKFILL_DAYS} days of Gemini Enterprise telemetry..."
  BACKFILL_ARGS=(--project "${PROJECT_ID}" --dataset "${MONITORING_DATASET}" --days "${BACKFILL_DAYS}")
  if [[ -n "${SCAN_PROJECTS}" ]]; then
    BACKFILL_ARGS+=(--projects "${SCAN_PROJECTS}")
  fi
  "${VENV_PY}" "${ROOT_DIR}/scripts/backfill_ge_logs.py" "${BACKFILL_ARGS[@]}" \
    || echo "    [Warning] Backfill encountered a non-fatal error; continuing."
fi

echo ""
echo "==> [Step 6/6] Provisioning least-privilege runtime SA & deploying hardened Cloud Run service (${SERVICE_NAME})..."
SA_EMAIL="ge-dashboard-sa@${PROJECT_ID}.iam.gserviceaccount.com"
"${VENV_PY}" "${ROOT_DIR}/scripts/harden_cloud_run_security.py" \
  --project "${PROJECT_ID}" \
  --org "${ORG_ID}" \
  --region "${REGION}" \
  --service "${SERVICE_NAME}" \
  --access "${ACCESS_MODE}" \
  --min-instances "${MIN_INSTANCES}" \
  --raw-dataset "${RAW_LOGS_DATASET}" \
  --monitoring-dataset "${MONITORING_DATASET}" \
  --billing-table "${BILLING_TABLE}" \
  --scan-projects "${SCAN_PROJECTS}" \
  --iam-only

REQUIRE_IAP="true"
AUTH_FLAG="--no-allow-unauthenticated"
if [[ "${ACCESS_MODE}" == "public" ]]; then
  REQUIRE_IAP="false"
  AUTH_FLAG="--allow-unauthenticated"
fi

ENV_VARS="^|^GCP_PROJECT_ID=${PROJECT_ID}|GCP_PROJECT_NUMBER=${PROJECT_NUMBER}|GCP_REGION=${REGION}|GCP_ORG_ID=${ORG_ID}|GCP_ORG_DOMAIN=${ORG_DOMAIN}|ORG_TIMEZONE=${ORG_TIMEZONE}|MONITORING_DATASET=${MONITORING_DATASET}|RAW_LOGS_DATASET=${RAW_LOGS_DATASET}|LOGGING_SINK_NAME=${SINK_NAME}|ORG_PROJECTS=${SCAN_PROJECTS}|BILLING_EXPORT_TABLE=${BILLING_TABLE}|REQUIRE_IAP_AUTH=${REQUIRE_IAP}"

gcloud run deploy "${SERVICE_NAME}" \
  --source "${ROOT_DIR}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --service-account "${SA_EMAIL}" \
  --memory 512Mi \
  --cpu 1 \
  --min-instances "${MIN_INSTANCES}" \
  --max-instances 5 \
  --concurrency 40 \
  --port 8080 \
  ${AUTH_FLAG} \
  --set-env-vars "${ENV_VARS}" \
  --labels "datacloud=gemini_enterprise,app=gemini-enterprise-dashboard" \
  --quiet

echo ""
echo "==> Finalizing Cloud Run IAP & runtime security hardening..."
"${VENV_PY}" "${ROOT_DIR}/scripts/harden_cloud_run_security.py" \
  --project "${PROJECT_ID}" \
  --org "${ORG_ID}" \
  --region "${REGION}" \
  --service "${SERVICE_NAME}" \
  --access "${ACCESS_MODE}" \
  --min-instances "${MIN_INSTANCES}" \
  --raw-dataset "${RAW_LOGS_DATASET}" \
  --monitoring-dataset "${MONITORING_DATASET}" \
  --billing-table "${BILLING_TABLE}" \
  --scan-projects "${SCAN_PROJECTS}"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --project "${PROJECT_ID}" --region "${REGION}" --format='value(status.url)')"

echo ""
echo "=============================================================================="
echo "  Deployment Complete!"
echo "  Dashboard URL : ${SERVICE_URL}"
echo "  Runtime SA    : ge-dashboard-sa@${PROJECT_ID}.iam.gserviceaccount.com"
echo "  Access Mode   : ${ACCESS_MODE}"
echo "=============================================================================="
if [[ "${ACCESS_MODE}" == "iap" ]]; then
  echo ""
  echo "  Next step (IAP mode): Grant authorized viewers the IAP-secured Web App User role:"
  echo "    gcloud beta iap web add-iam-policy-binding \\"
  echo "      --resource-type=cloud-run \\"
  echo "      --service=${SERVICE_NAME} \\"
  echo "      --region=${REGION} \\"
  echo "      --project=${PROJECT_ID} \\"
  echo "      --member='domain:${ORG_DOMAIN:-example.com}' \\"
  echo "      --role='roles/iap.httpsResourceAccessor'"
fi
