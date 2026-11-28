# Installation & Operations Guide

This guide covers everything needed to install, configure, upgrade, and uninstall the **Gemini Enterprise Organization Usage, Token Pools & FinOps Dashboard** in your own Google Cloud environment.

---

## 1. Prerequisites

### Required Tools (Skip if using Google Cloud Shell)
- [Google Cloud SDK (`gcloud` and `bq`)](https://cloud.google.com/sdk/docs/install) authenticated (`gcloud auth login` and `gcloud auth application-default login`).
- **Python 3.10+** (`python3 -m venv` available).

### Required GCP Permissions for the Installer

| Scope | Required Roles | Purpose |
| :--- | :--- | :--- |
| **Host GCP Project** | `roles/owner` *(or `roles/editor` + `roles/resourcemanager.projectIamAdmin` + `roles/run.admin` + `roles/serviceusage.serviceUsageAdmin`)* | Enable APIs, create BigQuery datasets, create runtime Service Account `ge-dashboard-sa`, deploy Cloud Run. |
| **GCP Organization** *(recommended)* | `roles/logging.configWriter` + `roles/iam.organizationRoleAdmin` | Create org-wide aggregated Cloud Logging sink (`includeChildren=true`) and custom read-only IAM role `organizations/<ORG_ID>/roles/geDashboardReadOnly`. |
| **Child Projects** *(optional)* | `roles/resourcemanager.projectIamAdmin` | Bind read-only viewer roles to `ge-dashboard-sa` on projects hosting Gemini Enterprise apps. |
| **Billing Export Project** *(optional)* | BigQuery Dataset Owner on the billing export dataset | Grant `READER` access on your Cloud Billing Export dataset to `ge-dashboard-sa`. |

> **No Org-level permissions?** No problem — `./install.sh` gracefully falls back to a **project-level custom IAM role** and a **project-scoped logging sink**. You can also pass `--scan-projects proj-a,proj-b` to explicitly target specific projects.

---

## 2. Standard Production Installation (IAP Zero-Trust)

```bash
git clone https://github.com/MoshikoAvraham1402/gemini-enterprise-org-dashboard.git
cd gemini-enterprise-org-dashboard

./install.sh \
  --project YOUR_HOST_PROJECT_ID \
  --org YOUR_GCP_ORG_ID \
  --region us-central1 \
  --bq-location US \
  --timezone America/New_York \
  --access iap
```

### Linking Your Cloud Billing Export (FinOps Tab)

To enable actual invoice Gross / Credits / Net spend and the live SKU ledger:

1. Ensure [Standard Usage Cost Data Export to BigQuery](https://cloud.google.com/billing/docs/how-to/export-data-bigquery) is enabled in your GCP Billing Account.
2. Locate the full table ID: `<BILLING_PROJECT>.<BILLING_DATASET>.gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX`.
3. Pass `--billing-table` to `./install.sh` (make sure `--bq-location` matches the location of your billing dataset, e.g., `US` or `EU`, or keep them compatible):

```bash
./install.sh \
  --project YOUR_HOST_PROJECT_ID \
  --org YOUR_GCP_ORG_ID \
  --region europe-west1 \
  --bq-location US \
  --billing-table YOUR_BILLING_PROJECT.billing_dataset.gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX \
  --access iap
```

### Granting Access to Users (IAP Mode)

After deploying with `--access iap`, grant access to your domain, Google Group, or specific executives:

```bash
gcloud beta iap web add-iam-policy-binding \
  --resource-type=cloud-run \
  --service=gemini-enterprise-dashboard \
  --region=us-central1 \
  --project=YOUR_HOST_PROJECT_ID \
  --member='group:finops-leaders@example.com' \
  --role='roles/iap.httpsResourceAccessor'
```

---

## 3. Installer Flags Reference

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--project` | Active `gcloud` project | Host GCP project ID for BigQuery and Cloud Run. |
| `--org` | Auto-detected | GCP Organization ID for org-wide sink & custom read-only IAM role. |
| `--folder` | *(empty)* | Folder ID for folder-scoped sink (when `--org` is not used). |
| `--region` | `us-central1` | Cloud Run deployment region. |
| `--bq-location` | `US` | BigQuery dataset location (`US`, `EU`, or regional). |
| `--domain` | Auto-detected | Organization domain badge shown in the top bar. |
| `--timezone` | `UTC` | IANA timezone for daily charts (`America/New_York`, `Europe/London`, etc.). |
| `--billing-table` | *(empty)* | BigQuery Cloud Billing Export table FQN. |
| `--scan-projects` | *(auto-discover)* | Comma-separated project IDs to scan for Gemini Enterprise logs/quotas/licenses. |
| `--access` | `iap` | `iap` (Zero-Trust Identity-Aware Proxy) or `public` (open URL for demos). |
| `--min-instances` | `0` | `0` = serverless scale-to-zero; `1` = always-warm zero cold starts. |
| `--service` | `gemini-enterprise-dashboard` | Cloud Run service name. |
| `--backfill-days` | `30` | Days of historical Cloud Logging events to backfill on install. |
| `--skip-sink` | `false` | Skip Cloud Logging sink creation (useful for fast re-deploys). |
| `--skip-backfill` | `false` | Skip initial backfill (useful for fast re-deploys). |

---

## 4. Upgrading an Existing Deployment

Pull the latest code and re-run `./install.sh` with `--skip-sink --skip-backfill`:

```bash
git pull origin main
./install.sh \
  --project YOUR_HOST_PROJECT_ID \
  --org YOUR_GCP_ORG_ID \
  --region us-central1 \
  --bq-location US \
  --access iap \
  --skip-sink \
  --skip-backfill
```

---

## 5. Local Development

### Backend
```bash
cp .env.example .env
# Edit .env with your host project ID and optional billing table
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -v
uvicorn backend.main:app --reload --port 8080
```

### Frontend
```bash
cd frontend
npm install
npm run dev
# Opens Vite dev server on http://localhost:5173 proxying /api -> http://127.0.0.1:8080
```

---

## 6. Clean Uninstall / Teardown

To remove all provisioned resources from your GCP environment:

```bash
export PROJECT_ID="YOUR_HOST_PROJECT_ID"
export REGION="us-central1"
export ORG_ID="YOUR_GCP_ORG_ID"

# 1. Delete Cloud Run service
gcloud run services delete gemini-enterprise-dashboard --project="${PROJECT_ID}" --region="${REGION}" --quiet

# 2. Delete Cloud Logging sink (use --project if project-scoped)
gcloud logging sinks delete gemini-enterprise-org-bq-sink --organization="${ORG_ID}" --quiet

# 3. Delete BigQuery datasets (WARNING: deletes historical dashboard telemetry)
bq rm -r -f -d "${PROJECT_ID}:gemini_enterprise_monitoring"
bq rm -r -f -d "${PROJECT_ID}:gemini_enterprise_raw_logs"

# 4. Delete runtime Service Account
gcloud iam service-accounts delete "ge-dashboard-sa@${PROJECT_ID}.iam.gserviceaccount.com" --project="${PROJECT_ID}" --quiet
```
