# Gemini Enterprise Organization Usage, Token Pools & FinOps Dashboard

[![CI](https://github.com/MoshikoAvraham1402/gemini-enterprise-org-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/MoshikoAvraham1402/gemini-enterprise-org-dashboard/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Platform: Google Cloud Run](https://img.shields.io/badge/Google%20Cloud-Cloud%20Run%20%2B%20BigQuery-4285F4?logo=googlecloud&logoColor=white)](https://cloud.google.com/run)
[![Security: Zero-Trust IAP Ready](https://img.shields.io/badge/Security-IAP%20Zero--Trust%20%7C%20Least--Privilege-10B981)](docs/ARCHITECTURE_AND_SECURITY.md)
[![Estimated Hosting TCO](https://img.shields.io/badge/Hosting%20TCO-%240--%2410%2Fmo%20Serverless-0EA5E9)](#estimated-infrastructure-cost-tco)

[![Open in Cloud Shell](https://gstatic.com/cloudssh/images/open-btn.svg)](https://ssh.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2FMoshikoAvraham1402%2Fgemini-enterprise-org-dashboard.git&cloudshell_tutorial=docs%2Fcloudshell_tutorial.md)

A turnkey, enterprise-hardened observability and FinOps dashboard for **Google Gemini Enterprise** (`discoveryengine.googleapis.com`). Monitor **organization-level token/WTU pools remaining**, **per-user usage & single-user weekly caps**, **licensed vs. inactive seats**, **active apps & models**, and **actual Google Cloud Billing invoices** across your entire Google Cloud Organization — deployed 100% inside **your own GCP tenant** in under 5 minutes.

![Executive Overview Preview](docs/images/preview-overview.png)
*Executive Overview — shown with synthetic `acme.example` demo data.*

---

## Why This Dashboard?

When deploying Gemini Enterprise across an organization, platform, IT, and FinOps teams need real-time visibility across every GCP project **without exposing user prompts or AI responses**:

- **Org-Level Token & WTU Headroom:** See exactly how many **Weighted Token Units (WTUs)** and feature allowances remain across your organization's shared weekly and daily pools (Core Assistant, Agentic Workflows, AI Dev Tools, Text Answers, 3P Models, Deep Research, Image/Video Generation) fetched live from Google Cloud Service Usage & Cloud Monitoring.
- **Per-User Usage & Fair-Share Caps:** Track tokens, requests, sessions, cache hit ratio, primary model/app, and `% of Single-User Weekly WTU Cap` per employee, with a click-to-inspect **User Investigation Drawer**.
- **License Governance & Seat Reclamation:** Compare total purchased seats vs. assigned seats, identify **Inactive (>30d)** assigned seats eligible for reclamation, and flag users who hit `NO_LICENSE_ATTEMPTED_LOGIN`.
- **FinOps & Cloud Billing Reconciliation:** Reconcile actual Google Cloud Billing Export invoices (Gross, Credits, Net spend, Seat Subscriptions, Data Index storage, and Overages) alongside Prompt Cache cost avoidance (`$ saved`).
- **Privacy-First & Zero-Trust Ready:** Curated tables, views, and APIs extract **zero prompt text and zero AI replies** (with 30-day default retention on the optional raw Cloud Logging sink dataset). Runs as a non-root container (`UID 10001`, read-only `/app`) with a custom **7-permission strictly read-only IAM role**, cached cryptographic ES256 IAP JWT verification, strict CSP, and anti-CSRF protections.

---

## Architecture

```mermaid
flowchart LR
  subgraph Org["Your Google Cloud Organization"]
    P1["GCP Project A<br/>Gemini Enterprise"]
    P2["GCP Project B<br/>Gemini Enterprise"]
    PN["GCP Project N<br/>Gemini Enterprise"]
    Sink["Aggregated Cloud Logging Sink<br/>includeChildren = true"]
    SU["Service Usage Quotas &<br/>Discovery Engine Licenses API"]
  end

  subgraph Host["Dashboard Host GCP Project"]
    BQRaw[("BigQuery Raw Sink Dataset<br/>User Activity & GenAI Telemetry")]
    BQMon[("BigQuery Curated Dataset<br/>Partitioned Events, Snapshot Cache,<br/>Pricing & Analytical View")]
    Billing[("Optional: Cloud Billing<br/>Standard Export Table")]
    CR["Hardened Cloud Run Service<br/>FastAPI + React + Tree-Shaken ECharts<br/>Non-Root UID 10001 / Read-Only /app"]
    IAP["Identity-Aware Proxy (IAP)<br/>Zero-Trust Org Access"]
  end

  Users["IT, Platform & FinOps Leaders"]

  P1 & P2 & PN --> Sink
  Sink -->|"Streaming Export"| BQRaw
  BQRaw -->|"Authorized View (Metadata Only)"| BQMon
  SU -.->|"Live Read-Only Quotas & Seats"| CR
  BQMon -->|"1 Consolidated Parameterized SQL"| CR
  Billing -.->|"1 Cached FinOps Scan"| CR
  Users -->|"HTTPS"| IAP --> CR
```

---

## Four Analytical Workspaces

| Workspace | What It Shows |
| :--- | :--- |
| **1. Executive Overview** | 4 KPI Hero Cards (*Org Token Pool Left (Weekly)*, *Active Users & Seat Pool (`DAU/WAU/MAU` + Inactive seats)*, *Tokens & Requests + Prompt Cache %*, *Actual GCP Net Spend*), automated **Key Signals**, multi-lens **Daily Token / WTU / Requests / Savings Chart**, clickable **Top Models** & **Active Apps** cross-filters, and the **Per-User Leaderboard** with CSV export. |
| **2. Org Quotas & Token Pools** | Live pooled org capacity vs. consumption across regional **Weekly WTU Pools**, **Daily AI Dev Tool WTU Pools**, and **Feature Allowances**, including per-user caps, runway estimates, and throttle counters. |
| **3. Users, Licenses & Apps** | Full searchable/filterable **Per-User Tracker** (`All` / `Queries` / `Licensed` / `Inactive`), slide-out **User Investigation Drawer** (daily tokens, 7D WTU vs. single-user cap, assigned licenses, models, apps, recent sessions), **Active License Pools**, **Active Apps Fleet**, and **Data Connector Health**. |
| **4. FinOps & Cloud Billing** | Actual GCP **Net Invoice Spend**, **Gross vs. Credits**, **Seat Subscriptions vs. Data Index vs. Overages**, **Prompt Cache Savings**, daily invoice trend chart, and searchable **Live Cloud Billing SKU Ledger**. |

Also included: **Light & Dark mode**, full **mobile & tablet responsiveness**, global **Date Range (`7D/14D/30D/90D`) / Project / Region** filters, instant **in-memory session caching** (no PII persisted to `localStorage`), and an on-demand **Sync Data** button.

### Workspace Previews *(Shown with synthetic `acme.example` demo data)*

| Org Quotas & Token Pools | FinOps & Live Cloud Billing |
| :---: | :---: |
| ![Org Quotas & Token Pools](docs/images/preview-quotas.png) | ![FinOps & Cloud Billing](docs/images/preview-finops.png) |

<details>
<summary><strong>Click to expand: Per-User Investigation Drawer (7-Day WTU Cap, Daily Tokens &amp; Assigned Licenses)</strong></summary>
<br/>

![User Investigation Drawer](docs/images/preview-users-drawer.png)

</details>

---

## Quickstart: Deploy in Under 5 Minutes

### Option 1: 1-Click Deployment in Google Cloud Shell (Recommended)

Click the button below to open this repository directly inside **Google Cloud Shell** with an interactive guided tutorial (`gcloud`, `bq`, and `python3` are pre-installed):

[![Open in Cloud Shell](https://gstatic.com/cloudssh/images/open-btn.svg)](https://ssh.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2FMoshikoAvraham1402%2Fgemini-enterprise-org-dashboard.git&cloudshell_tutorial=docs%2Fcloudshell_tutorial.md)

### Option 2: CLI Turnkey Installer

#### Prerequisites
1. **Google Cloud SDK (`gcloud` & `bq`)** and **Python 3.11+**.
2. A **Host GCP Project** with Billing enabled to run Cloud Run and BigQuery.
3. IAM roles for the person running `./install.sh`:
   - Host project: `Owner` (or `Editor` + `Project IAM Admin` + `Cloud Run Admin`).
   - Organization level *(recommended for org-wide telemetry & custom read-only role)*: `Organization Role Administrator` (`roles/iam.organizationRoleAdmin`) and `Logs Configuration Writer` (`roles/logging.configWriter`). *(If you lack org-level roles, the installer automatically falls back to project-scoped sink & project-level custom role.)*

#### Deploy (Production Zero-Trust IAP Mode — Recommended)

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

#### Deploy with Cloud Billing Export Linked (Full FinOps Reconciliation)

```bash
./install.sh \
  --project YOUR_HOST_PROJECT_ID \
  --org YOUR_GCP_ORG_ID \
  --region europe-west1 \
  --bq-location EU \
  --timezone Europe/London \
  --billing-table YOUR_BILLING_PROJECT.billing_dataset.gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX \
  --access iap
```

> **Tip:** Want zero cold starts for always-instant loads? Add `--min-instances 1`. Need a quick demo without IAP? Pass `--access public` (not recommended for production orgs). Run `./install.sh --help` for all flags.

#### Grant Viewers Access (IAP Mode)

After deployment with `--access iap`, authorize your organization domain or FinOps/IT group:

```bash
gcloud beta iap web add-iam-policy-binding \
  --resource-type=cloud-run \
  --service=gemini-enterprise-dashboard \
  --region=us-central1 \
  --project=YOUR_HOST_PROJECT_ID \
  --member='domain:example.com' \
  --role='roles/iap.httpsResourceAccessor'
```

---

## What `./install.sh` Automates

1. **Enables required GCP APIs** (`run`, `cloudbuild`, `artifactregistry`, `bigquery`, `logging`, `monitoring`, `cloudresourcemanager`, `iam`, `iap`, `serviceusage`, `discoveryengine`).
2. **Bootstraps BigQuery** (`gemini_enterprise_raw_logs` with 30-day default partition retention, `gemini_enterprise_monitoring`, partitioned/clustered `ge_historical_events`, 7-day partitioned `ge_org_snapshot`, parameterized `model_pricing_rates`, and `v_ge_events` registered as an **Authorized View**).
3. **Provisions the Cloud Logging Sink** (`gemini-enterprise-org-bq-sink`) at Organization, Folder, or Project scope with automatic dataset `WRITER` binding.
4. **Backfills the last 30 days** of Gemini Enterprise Cloud Logging metadata (`gemini_enterprise_user_activity`, `gen_ai.client.inference.operation.details`, `connector_activity`) so the dashboard has data immediately on first open.
5. **Provisions least-privilege IAM & deploys the hardened Cloud Run service** — creates dedicated runtime Service Account `ge-dashboard-sa@<PROJECT>.iam.gserviceaccount.com` with custom strictly read-only role (`geDashboardReadOnly`, 7 read-only permissions, zero write/admin rights) and dataset/table-scoped BigQuery IAM *before* deploying the Cloud Run container (`Dockerfile` multi-stage Node 24 + Python 3.13 slim, React 19 + Vite 7 + Tailwind CSS v4, non-root UID `10001`, read-only `/app`).
6. **Finalizes Zero-Trust IAP & runtime hardening** — enables Cloud Run IAP, provisions the Google-managed IAP service agent (`roles/run.invoker`), enforces `maxInstances=5`, and applies strict runtime headers.

---

## Performance & Security Highlights

- **Sub-second Loads:** All telemetry queries are consolidated into **1 single BigQuery CTE query** (plus 1 cached project-aware billing query), paired with Cloud Run startup pre-warming, single-flight request deduplication, tree-shaken ECharts (`echarts/core`), and in-memory session caching that honors `Cache-Control: no-store`.
- **Metadata-Only Curated Layer & Authorized View Isolation:** Raw query text, replies, and error bodies are explicitly discarded during extraction into `ge_historical_events` and never exposed by `v_ge_events` or any API endpoint. `v_ge_events` is registered as a **BigQuery Authorized View** on `gemini_enterprise_raw_logs` (30-day default partition retention) and direct `READER` access on the raw sink dataset is revoked from `ge-dashboard-sa`.
- **Defense-in-Depth:** Cached cryptographic ES256 IAP JWT verification (`google.auth.jwt` against Google's official PEM public keys with hardcoded `ES256` algorithm and exact audience allowlist), strict CSP without `'unsafe-inline'` scripts, anti-CSRF (`X-Requested-With`, `Sec-Fetch-Site`, `Origin`/`Host`), rightmost-IP rate limiting + atomic global `/api/sync` cooldown, scanner-probe 404 blocking, and parameterized BigQuery SQL with byte-scan caps.

See [docs/ARCHITECTURE_AND_SECURITY.md](docs/ARCHITECTURE_AND_SECURITY.md) for the full technical and security design.

---

## Estimated Infrastructure Cost (TCO)

| Component | Default Configuration | Est. Monthly Cost |
| :--- | :--- | :--- |
| **Cloud Run** | `512Mi` / `1 vCPU`, `min-instances=0`, `max-instances=5` | **\$0–\$3 / mo** (scales to zero when idle) |
| **Cloud Run (Always-Warm)** | Optional `--min-instances 1` for zero cold starts | **~\$15–\$25 / mo** |
| **BigQuery Storage & Queries** | Partitioned/clustered tables + 1 consolidated query + 5m/15m caches | **\$0–\$5 / mo** (within free tier for most orgs) |
| **Cloud Logging Sink** | Routed directly to BigQuery | **\$0** (no duplicate ingestion fees) |

---

## Documentation

- [Installation & Upgrade Guide](docs/INSTALLATION.md)
- [Architecture, Privacy & Security Design](docs/ARCHITECTURE_AND_SECURITY.md)
- [Troubleshooting Guide](docs/TROUBLESHOOTING.md)
- [Cloud Shell Interactive Tutorial](docs/cloudshell_tutorial.md)
- [Contributing Guide](CONTRIBUTING.md)

---

## License

Licensed under the [Apache License 2.0](LICENSE).
