# Deploy Gemini Enterprise Usage, Token Pools & FinOps Dashboard

Welcome! This guided walkthrough deploys the **Gemini Enterprise Organization Usage, Token Pools & FinOps Dashboard** inside your own Google Cloud project in under 5 minutes.

## Step 1: Set Your Target GCP Configuration

Choose your host GCP project (where BigQuery and Cloud Run will live), Cloud Run region, and BigQuery location (`US` or `EU`):

```bash
export HOST_PROJECT_ID="YOUR_HOST_PROJECT_ID"
export GCP_REGION="us-central1"
export BQ_LOCATION="US"
export ORG_TIMEZONE="UTC"
```

Optional — if you have a BigQuery Cloud Billing Export table and want live invoice SKU reconciliation, export it now (leave blank to skip):

```bash
export BILLING_TABLE=""
```

## Step 2: Authenticate & Verify Active Project

```bash
gcloud config set project "${HOST_PROJECT_ID}"
```

## Step 3: Run the Turnkey Installer

This automatically enables APIs, creates BigQuery datasets & views, sets up the Cloud Logging sink, backfills the last 30 days of Gemini Enterprise metadata, deploys the hardened Cloud Run container, and configures a strictly read-only runtime Service Account:

```bash
./install.sh \
  --project "${HOST_PROJECT_ID}" \
  --region "${GCP_REGION}" \
  --bq-location "${BQ_LOCATION}" \
  --timezone "${ORG_TIMEZONE}" \
  --billing-table "${BILLING_TABLE}" \
  --access iap
```

> **Quick demo mode?** Replace `--access iap` with `--access public` if you want an open URL without Identity-Aware Proxy.

## Step 4: Grant Viewer Access (IAP Mode)

If you deployed with `--access iap`, grant your team or domain permission to open the dashboard:

```bash
gcloud beta iap web add-iam-policy-binding \
  --resource-type=cloud-run \
  --service=gemini-enterprise-dashboard \
  --region="${GCP_REGION}" \
  --project="${HOST_PROJECT_ID}" \
  --member="domain:YOUR_COMPANY_DOMAIN.com" \
  --role="roles/iap.httpsResourceAccessor"
```

## Done!

Open the **Dashboard URL** printed at the end of Step 3 to monitor your organization's Gemini Enterprise token pools, per-user consumption, seat licenses, and Cloud Billing FinOps.
