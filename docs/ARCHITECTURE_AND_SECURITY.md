# Architecture, Privacy & Security Design

## 1. Data Sources & Telemetry Pipeline

The dashboard combines four Google Cloud telemetry planes inside your own tenant:

1. **Cloud Logging → BigQuery (`discoveryengine.googleapis.com`):**
   - `gemini_enterprise_user_activity` — user principal, engine/app ID, model ID, agent name, status code.
   - `gen_ai.client.inference.operation.details` — input tokens, cached read tokens, output tokens, reasoning/thinking tokens, conversation ID.
   - `connector_activity` — data connector type, tool name, error status.
   - Events are correlated by Cloud Trace ID (`trace_id`), deduplicated by `insert_id` in BigQuery view `v_ge_events`, and enriched with model pricing rates.
2. **Service Usage Consumer Quotas (`serviceusage.googleapis.com`):**
   - Live effective pooled limits and per-user caps for Weekly WTU Pools (Core Assistant, Agentic Workflows), Daily AI Dev Tools WTU Pool, and Feature Allowances (Text Answers, 3P Models, Deep Research, Custom Agents, Image/Video Gen).
3. **Discovery Engine Metadata & License Governance (`discoveryengine.googleapis.com`):**
   - Live active `licenseConfigs` (purchased vs. assigned seat pools), `userLicenses` (assigned users, `lastLoginTime`, inactive >30d seats, `NO_LICENSE_ATTEMPTED_LOGIN`), and `engines` (Gemini Enterprise apps).
   - Cached in BigQuery table `ge_org_snapshot` so cold container starts return in sub-second time while refreshing asynchronously in the background.
4. **Cloud Billing Export (Optional):**
   - Queries your existing BigQuery Cloud Billing Export (`gcp_billing_export_v1_*`) filtered to Gemini Enterprise / Discovery Engine / Vertex AI Search SKUs, with a strict 2 GB `maximum_bytes_billed` safety cap and 15-minute in-memory cache.

---

## 2. Weighted Token Unit (WTU) Formula

Gemini Enterprise pools consumption across users using Weighted Token Units:

```text
WTU = Uncached_Input_Tokens
    + (0.1 × Cached_Input_Tokens)
    + (4.0 × (Output_Tokens + Reasoning_Tokens))
```

- **Org Weekly WTU Pool Remaining:** Sum of effective regional weekly limits minus 7-day rolling burn.
- **Single-User Weekly Cap:** Fetched live from `consumerQuotaMetrics` (defaults to standard Enterprise Plus cap if not overridden).

---

## 3. Privacy-by-Design (Zero Prompt or Reply Exposure)

- **Strict Metadata-Only Extraction:** `backend/ge_utils.py` explicitly extracts only counters (`input_tokens`, `cached_tokens`, `output_tokens`, `thinking_tokens`), identifiers (`user_email`, `engine_id`, `model_id`, `conversation_id`), timestamps, and status codes.
- **Never Stored:** `query.text`, `serviceTextReply`, document snippets, connector payloads, and raw error bodies are never persisted to BigQuery or returned by any API endpoint.
- **100% Tenant Sovereignty:** All BigQuery tables, Cloud Logging sinks, and the Cloud Run service run exclusively inside your own GCP organization. Zero telemetry ever leaves your environment.

---

## 4. Security Hardening Controls

### Least-Privilege IAM (Zero Admin Roles)
`scripts/harden_cloud_run_security.py` creates a dedicated runtime Service Account (`ge-dashboard-sa@<PROJECT>.iam.gserviceaccount.com`) with **zero write/admin Discovery Engine permissions**:

- **Custom Read-Only IAM Role (`geDashboardReadOnly`):** Contains only 6 read-only permissions:
  - `discoveryengine.engines.get`
  - `discoveryengine.engines.list`
  - `discoveryengine.licenseConfigs.get`
  - `discoveryengine.licenseConfigs.list`
  - `discoveryengine.userStores.get`
  - `discoveryengine.userStores.listUserLicenses`
- **Other Project Roles:** `roles/logging.viewer`, `roles/monitoring.viewer`, `roles/serviceusage.serviceUsageViewer`, `roles/serviceusage.serviceUsageConsumer`, and `roles/bigquery.jobUser` (host project only).
- **BigQuery IAM:** Dataset-level `READER` on `gemini_enterprise_raw_logs`, `gemini_enterprise_monitoring`, and optional billing dataset; table-level `roles/bigquery.dataEditor` **only** on `ge_historical_events` and `ge_org_snapshot`.
- **Automatic Cleanup:** Explicitly revokes overly broad roles (`roles/discoveryengine.agentspaceAdmin`, `admin`, `editor`) if previously attached.

### Application & Container Hardening
- **Cryptographic IAP Verification:** When `REQUIRE_IAP_AUTH=true` (or whenever an `X-Goog-IAP-JWT-Assertion` header is present), verifies the ES256 signature against Google's official JWKS (`https://www.gstatic.com/iap/verify/public_key-jwk`) and validates issuer (`https://cloud.google.com/iap`) and audience.
- **Strict Security Headers & CSP:**
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; upgrade-insecure-requests;`
  - `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`.
- **Anti-CSRF & Method Allowlist:** Requires custom header `X-Requested-With: GeminiEnterpriseDashboard`, validates `Sec-Fetch-Site` and `Origin`/`Host` on `POST`, and rejects methods outside `GET/POST/HEAD/OPTIONS` with `405`.
- **Rate Limiting & Abuse Protection:** Bounded-memory rightmost-IP sliding-window rate limits (`45 req/min` reads, `3 req/5min` syncs + `15s` global sync cooldown), strict regex filter validation + parameterized BigQuery SQL, `404` on scanner probes (`/.env`, `/.git`, `/openapi.json`, `/swagger.json`), disabled OpenAPI/docs endpoints, and generic `500` error scrubbing.
- **Hardened Container:** Multi-stage Docker build running as non-root `UID 10001`, read-only `/app` filesystem (`chmod -R a-w /app`), Uvicorn `--no-server-header`, and Cloud Run `maxInstances=5`.
