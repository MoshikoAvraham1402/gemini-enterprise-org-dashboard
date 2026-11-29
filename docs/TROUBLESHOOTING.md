# Troubleshooting Guide

## 1. Dashboard Loads with 0 Requests or Empty Charts

- **Check if Gemini Enterprise logging is active:** Click the **Telemetry Connected / Setup Sink** pill in the top bar to inspect `Historical Events` and `Live Sink Activity`.
- **Trigger an on-demand sync:** Click **Sync Data** in the top bar to scan Cloud Logging across accessible projects and backfill recent events into `ge_historical_events`.
- **Verify live streaming view union:** On initial installation, `v_ge_events` queries `ge_historical_events` (populated by `backfill_ge_logs.py` and the **Sync Data** button). Once the Cloud Logging sink creates live tables inside `gemini_enterprise_raw_logs`, re-run `.venv/bin/python scripts/bootstrap_bigquery.py --project YOUR_HOST_PROJECT_ID` to union and trace-correlate the live sink tables directly in `v_ge_events`.
- **Verify log availability manually:**
  ```bash
  gcloud logging read 'logName:"discoveryengine.googleapis.com"' --project=YOUR_PROJECT_ID --limit=5
  ```
  If no logs appear, ensure Gemini Enterprise activity logging is enabled in your GCP project(s) and at least one Gemini Enterprise app has recent queries.

---

## 2. Seat Licenses or Apps Are Missing (`0 seats`)

- Verify the runtime Service Account (`ge-dashboard-sa@<HOST_PROJECT>.iam.gserviceaccount.com`) has the custom read-only role `geDashboardReadOnly` on the project(s) where Gemini Enterprise is provisioned.
- Re-run security hardening to apply cross-project read-only IAM automatically:
  ```bash
  .venv/bin/python scripts/harden_cloud_run_security.py \
    --project YOUR_HOST_PROJECT_ID \
    --org YOUR_GCP_ORG_ID \
    --region us-central1 \
    --scan-projects PROJECT_A,PROJECT_B
  ```

---

## 3. FinOps & Cloud Billing Tab Shows `$0.00`

1. Confirm `BILLING_EXPORT_TABLE` is set on the Cloud Run service (`proj.dataset.gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX`).
2. Confirm `ge-dashboard-sa@<HOST_PROJECT>.iam.gserviceaccount.com` has BigQuery **Data Viewer (`READER`)** on the billing export dataset.
3. Confirm `--bq-location` matches the BigQuery dataset location of your billing export table (e.g., `US` vs. `EU`). BigQuery cannot join/run jobs across incompatible locations if misconfigured.
4. Try switching the date selector to **90D** if billing line items were posted earlier in the billing cycle.

---

## 4. `401` or `403` When Opening the Dashboard in IAP Mode

- In `--access iap` mode, users must be granted `roles/iap.httpsResourceAccessor` on the Cloud Run service:
  ```bash
  gcloud beta iap web add-iam-policy-binding \
    --resource-type=cloud-run \
    --service=gemini-enterprise-dashboard \
    --region=us-central1 \
    --project=YOUR_HOST_PROJECT_ID \
    --member='user:alice@example.com' \
    --role='roles/iap.httpsResourceAccessor'
  ```
- Wait ~60 seconds for IAM propagation, then refresh in a new tab.

---

## 5. First Visit After Idle Period Takes 2–3 Seconds

By default, Cloud Run deploys with `--min-instances 0` to keep hosting costs near \$0/mo. After ~15 minutes with no traffic, Cloud Run scales down to zero and takes ~2–3 seconds to cold-boot the next container (during which the startup pre-warmer immediately warms BigQuery).

If your team prefers **zero cold starts**, re-deploy or update with `--min-instances 1`:

```bash
gcloud run services update gemini-enterprise-dashboard \
  --project=YOUR_HOST_PROJECT_ID \
  --region=us-central1 \
  --min-instances=1
```

---

## 6. `429 Rate Limit Exceeded` or `Sync Cooldown Active`

To protect your BigQuery quota and prevent accidental cost spikes, `/api/sync` enforces a 15-second global cooldown and 3 syncs per 5 minutes per client. Normal browsing uses cached dashboard responses (`5 min` TTL for telemetry, `15 min` TTL for Cloud Billing) and does not require frequent manual syncs.
