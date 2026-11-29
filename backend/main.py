"""Gemini Enterprise Organization Usage, Token Pools & FinOps Dashboard — FastAPI Backend."""
from __future__ import annotations

import collections
import datetime
import hmac
import json
import logging
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse
from zoneinfo import ZoneInfo

import google.auth.transport.requests
import requests as http_requests
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from google.api_core.exceptions import Forbidden
from google.auth import jwt as gauth_jwt
from google.cloud import bigquery

from backend.ge_collector import (
    collect_org_quotas_and_licenses,
    discover_accessible_projects,
    sync_recent_ge_logs_to_bigquery,
)
from backend.ge_utils import (
    DEFAULT_PRICING_RATES,
    compute_wtu,
    get_gcp_credentials,
    is_valid_email,
    safe_int,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("ge_dashboard")

# ---------------------------------------------------------------------------
# Configuration (100% environment-variable driven)
# ---------------------------------------------------------------------------
GCP_PROJECT_ID = os.getenv("GCP_PROJECT_ID", "").strip()
GCP_PROJECT_NUMBER = os.getenv("GCP_PROJECT_NUMBER", "").strip()
GCP_REGION = os.getenv("GCP_REGION", "us-central1").strip()
GCP_ORG_ID = os.getenv("GCP_ORG_ID", "").strip()
GCP_ORG_DOMAIN = os.getenv("GCP_ORG_DOMAIN", "").strip().lower()
_raw_tz = os.getenv("ORG_TIMEZONE", "UTC").strip() or "UTC"
try:
    ZoneInfo(_raw_tz)
    ORG_TIMEZONE = _raw_tz
except Exception:
    logger.warning("Invalid ORG_TIMEZONE %r; falling back to 'UTC'.", _raw_tz)
    ORG_TIMEZONE = "UTC"
MONITORING_DATASET = os.getenv("MONITORING_DATASET", "gemini_enterprise_monitoring").strip()
RAW_LOGS_DATASET = os.getenv("RAW_LOGS_DATASET", "gemini_enterprise_raw_logs").strip()
LOGGING_SINK_NAME = os.getenv("LOGGING_SINK_NAME", "gemini-enterprise-org-bq-sink").strip()
BILLING_EXPORT_TABLE = os.getenv("BILLING_EXPORT_TABLE", "").strip()
ORG_PROJECTS = [p.strip() for p in os.getenv("ORG_PROJECTS", "").split(",") if p.strip()]
REQUIRE_IAP_AUTH = os.getenv("REQUIRE_IAP_AUTH", "false").lower() == "true"
DASHBOARD_AUTH_TOKEN = os.getenv("DASHBOARD_AUTH_TOKEN", "").strip()
MAX_BYTES_BILLED = max(10 * 1024 * 1024, safe_int(os.getenv("MAX_BYTES_BILLED"), 150 * 1024 * 1024))
BILLING_MAX_BYTES_BILLED = max(
    MAX_BYTES_BILLED,
    safe_int(os.getenv("BILLING_MAX_BYTES_BILLED"), 2 * 1024 * 1024 * 1024),
)

_SAFE_IDENT_RE = re.compile(r"^[A-Za-z0-9._:@/-]{1,128}$")
_SAFE_BQ_IDENT_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
_SAFE_BQ_FQN_RE = re.compile(r"^[A-Za-z0-9_-]+\.[A-Za-z0-9_]+\.[A-Za-z0-9_-]+$")
_BLOCKED_PROBE_EXTS = (
    ".env", ".git", ".php", ".asp", ".aspx", ".jsp", ".bak", ".sql",
    ".yml", ".yaml", ".ini", ".conf", ".xml", ".map", ".log", ".sh",
)

IS_CLOUD_RUN = bool(os.getenv("K_SERVICE"))
SERVICE_NAME = os.getenv("K_SERVICE", os.getenv("SERVICE_NAME", "gemini-enterprise-dashboard")).strip()
EXPLICIT_IAP_AUDIENCE = os.getenv("IAP_AUDIENCE", "").strip()
# Google IAP PEM public keys endpoint — natively verified with google.auth.jwt + cryptography (ES256), no PyJWT required.
IAP_CERTS_URL = "https://www.gstatic.com/iap/verify/public_key"
IAP_CERTS_TTL_SEC = 3600.0
_iap_http = http_requests.Session()
_iap_certs_lock = threading.Lock()
_iap_certs_cache: dict[str, Any] = {"ts": 0.0, "certs": {}}

# Validate dataset/project identifiers at startup to prevent SQL/config injection
for _cfg_name, _cfg_val in (
    ("MONITORING_DATASET", MONITORING_DATASET),
    ("RAW_LOGS_DATASET", RAW_LOGS_DATASET),
):
    if not _SAFE_BQ_IDENT_RE.match(_cfg_val):
        raise ValueError(f"Unsafe {_cfg_name} identifier: {_cfg_val!r}")
if GCP_PROJECT_ID and not _SAFE_BQ_IDENT_RE.match(GCP_PROJECT_ID):
    raise ValueError(f"Unsafe GCP_PROJECT_ID identifier: {GCP_PROJECT_ID!r}")

SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Permitted-Cross-Domain-Policies": "none",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "script-src 'self'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "img-src 'self' data: blob:; "
        "connect-src 'self'; "
        "object-src 'none'; "
        "frame-ancestors 'none'; "
        "form-action 'self'; "
        "base-uri 'self'; "
        "upgrade-insecure-requests;"
    ),
}

# ---------------------------------------------------------------------------
# Lazy GCP clients & thread-safe caches
# ---------------------------------------------------------------------------
_bq_client: bigquery.Client | None = None
_bq_lock = threading.Lock()
_creds_cache: Any = None
_creds_lock = threading.Lock()

_dashboard_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_dashboard_cache_lock = threading.Lock()
_dashboard_inflight: dict[str, threading.Event] = {}
DASHBOARD_CACHE_TTL_SEC = 300.0
DASHBOARD_CACHE_MAX_ENTRIES = 128

_billing_cache: dict[tuple[int, str], tuple[float, dict[str, Any]]] = {}
_billing_cache_lock = threading.Lock()
BILLING_CACHE_TTL_SEC = 900.0
BILLING_CACHE_MAX_ENTRIES = 128

_user_detail_cache: dict[str, tuple[float, dict[str, Any]]] = {}
_user_detail_cache_lock = threading.Lock()
USER_DETAIL_CACHE_TTL_SEC = 180.0
USER_DETAIL_CACHE_MAX_ENTRIES = 256


def _cache_put(
    store: dict[Any, tuple[float, dict[str, Any]]],
    key: Any,
    value: dict[str, Any],
    max_entries: int,
    ttl_sec: float,
) -> None:
    """Bounded TTL cache insertion that evicts expired or oldest entries to prevent memory DoS."""
    now = time.time()
    if len(store) >= max_entries:
        expired = [k for k, (ts, _) in store.items() if (now - ts) >= ttl_sec]
        for k in expired:
            store.pop(k, None)
        while len(store) >= max_entries:
            oldest_key = min(store.items(), key=lambda it: it[1][0])[0]
            store.pop(oldest_key, None)
    store[key] = (now, value)


def _parse_json_list(raw: Any) -> list[dict[str, Any]]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def _parse_json_obj(raw: Any, default: dict[str, Any]) -> dict[str, Any]:
    if not raw:
        return dict(default)
    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
        return parsed if isinstance(parsed, dict) else dict(default)
    except Exception:
        return dict(default)

_live_meta_cache: dict[str, Any] = {"ts": 0.0, "data": None, "refreshing": False}
_live_meta_lock = threading.Lock()
LIVE_META_TTL_SEC = 300.0
BQ_SNAPSHOT_STALE_SEC = 900.0

_rate_lock = threading.Lock()
_read_buckets: dict[str, collections.deque[float]] = collections.defaultdict(collections.deque)
_sync_buckets: dict[str, collections.deque[float]] = collections.defaultdict(collections.deque)
_global_sync_ts: float = 0.0
GLOBAL_SYNC_COOLDOWN_SEC = 15.0


def _get_bq() -> bigquery.Client:
    global _bq_client, GCP_PROJECT_ID
    if _bq_client is not None:
        return _bq_client
    with _bq_lock:
        if _bq_client is not None:
            return _bq_client
        creds, default_proj = get_gcp_credentials(
            scopes=["https://www.googleapis.com/auth/cloud-platform"]
        )
        if not GCP_PROJECT_ID and default_proj:
            GCP_PROJECT_ID = default_proj
        _bq_client = bigquery.Client(project=GCP_PROJECT_ID or None, credentials=creds)
        return _bq_client


def _get_auth_headers() -> dict[str, str]:
    global _creds_cache
    with _creds_lock:
        if _creds_cache is None:
            _creds_cache, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        if not _creds_cache.valid or not _creds_cache.token:
            try:
                _creds_cache.refresh(google.auth.transport.requests.Request())
            except Exception:
                # Re-acquire credentials if a short-lived local token cannot be refreshed
                _creds_cache, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
                if not _creds_cache.valid or not _creds_cache.token:
                    _creds_cache.refresh(google.auth.transport.requests.Request())
        token = _creds_cache.token
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


def _load_bq_snapshot() -> tuple[dict[str, Any] | None, float]:
    """Read the latest persisted quotas/licenses snapshot from BigQuery (~200ms) for instant cold starts."""
    try:
        bq = _get_bq()
        host_proj = GCP_PROJECT_ID or bq.project
        fqn = f"`{host_proj}.{MONITORING_DATASET}.ge_org_snapshot`"
        rows = _run_bq(
            f"""
            SELECT payload_json, UNIX_SECONDS(updated_at) AS ts_sec
            FROM {fqn}
            ORDER BY updated_at DESC
            LIMIT 1
            """,
            [],
        )
        if rows and rows[0].get("payload_json"):
            return json.loads(rows[0]["payload_json"]), float(rows[0].get("ts_sec") or 0.0)
    except Exception:
        pass
    return None, 0.0


def _save_bq_snapshot(snapshot: dict[str, Any]) -> None:
    """Persist the latest live quotas/licenses snapshot into BigQuery via free batch load for subsequent cold starts."""
    try:
        bq = _get_bq()
        host_proj = GCP_PROJECT_ID or bq.project
        fqn = f"{host_proj}.{MONITORING_DATASET}.ge_org_snapshot"
        payload = json.dumps(snapshot, separators=(",", ":"))
        load_cfg = bigquery.LoadJobConfig(
            write_disposition=bigquery.WriteDisposition.WRITE_APPEND,
            source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
            labels={"datacloud": "gemini_enterprise"},
        )
        load_job = bq.load_table_from_json(
            [
                {
                    "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    "payload_json": payload,
                }
            ],
            fqn,
            job_config=load_cfg,
        )
        load_job.result(timeout=30)
    except Exception as exc:
        logger.debug("Snapshot save skipped: %s", exc)


def _refresh_live_meta_worker() -> dict[str, Any]:
    try:
        headers = _get_auth_headers()
        projects = discover_accessible_projects(headers, ORG_PROJECTS, GCP_PROJECT_ID)
        snapshot = collect_org_quotas_and_licenses(headers, projects, quota_project=GCP_PROJECT_ID)
        snapshot["discovered_projects"] = projects
        if snapshot.get("quotas") or snapshot.get("license_configs") or snapshot.get("engines"):
            _save_bq_snapshot(snapshot)
    except Exception as exc:
        logger.warning("Live quota/license collection failed: %s", exc)
        snapshot = {
            "quotas": [],
            "license_configs": [],
            "user_licenses": [],
            "engines": [],
            "project_summaries": {},
            "discovered_projects": [{"project_id": GCP_PROJECT_ID, "project_number": GCP_PROJECT_NUMBER, "display_name": GCP_PROJECT_ID}] if GCP_PROJECT_ID else [],
            "collected_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }

    with _live_meta_lock:
        _live_meta_cache["ts"] = time.time()
        _live_meta_cache["data"] = snapshot
        _live_meta_cache["refreshing"] = False
    with _dashboard_cache_lock:
        _dashboard_cache.clear()
    with _billing_cache_lock:
        _billing_cache.clear()
    with _user_detail_cache_lock:
        _user_detail_cache.clear()
    return snapshot


def _get_live_quotas_and_licenses(force: bool = False) -> dict[str, Any]:
    now = time.time()
    with _live_meta_lock:
        if not force and _live_meta_cache["data"] is not None:
            age = now - _live_meta_cache["ts"]
            if age < LIVE_META_TTL_SEC:
                return _live_meta_cache["data"]
            # Stale-while-revalidate: serve immediately and refresh asynchronously
            if not _live_meta_cache["refreshing"]:
                _live_meta_cache["refreshing"] = True
                threading.Thread(target=_refresh_live_meta_worker, daemon=True).start()
            return _live_meta_cache["data"]

    # On cold start (no in-memory cache), try loading persisted BigQuery snapshot first (~200ms)
    if not force:
        bq_snap, bq_ts = _load_bq_snapshot()
        if bq_snap is not None:
            with _live_meta_lock:
                _live_meta_cache["ts"] = bq_ts or now
                _live_meta_cache["data"] = bq_snap
                if (now - bq_ts) > BQ_SNAPSHOT_STALE_SEC and not _live_meta_cache["refreshing"]:
                    _live_meta_cache["refreshing"] = True
                    threading.Thread(target=_refresh_live_meta_worker, daemon=True).start()
            return bq_snap

    with _live_meta_lock:
        _live_meta_cache["refreshing"] = True
    return _refresh_live_meta_worker()


def _check_rate_limit(
    buckets: dict[str, collections.deque[float]],
    key: str,
    limit: int,
    window_sec: int,
) -> bool:
    """Bounded-memory sliding-window rate limiter resilient to IP-spoofing memory DoS."""
    now = time.monotonic()
    with _rate_lock:
        if len(buckets) > 4096:
            expired = [k for k, dq in buckets.items() if not dq or (now - dq[-1]) > window_sec]
            for k in expired:
                del buckets[k]
            if len(buckets) > 4096:
                oldest = sorted(buckets.items(), key=lambda it: it[1][-1] if it[1] else 0.0)[:1024]
                for k, _ in oldest:
                    del buckets[k]
        dq = buckets[key]
        while dq and (now - dq[0]) > window_sec:
            dq.popleft()
        if len(dq) >= limit:
            return False
        dq.append(now)
        return True


def _extract_client_ip(request: Request) -> str:
    """Use Cloud Run GFE's rightmost trusted X-Forwarded-For IP (prevents client header spoofing)."""
    xff = request.headers.get("x-forwarded-for", "").strip()
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            return parts[-1]
    return request.client.host if request.client else "unknown"


def _get_iap_certs(force_refresh: bool = False) -> dict[str, str]:
    """Fetch and cache Google IAP ES256 PEM public keys (1h TTL; forced refresh on key rotation)."""
    now = time.time()
    with _iap_certs_lock:
        if (
            not force_refresh
            and _iap_certs_cache["certs"]
            and (now - _iap_certs_cache["ts"]) < IAP_CERTS_TTL_SEC
        ):
            return dict(_iap_certs_cache["certs"])

    resp = _iap_http.get(IAP_CERTS_URL, timeout=10)
    if resp.status_code != 200:
        raise RuntimeError(f"Failed to fetch IAP public keys (HTTP {resp.status_code}).")
    certs = resp.json()
    if not isinstance(certs, dict) or not certs:
        raise RuntimeError("Invalid IAP public keys response format.")

    with _iap_certs_lock:
        _iap_certs_cache["ts"] = time.time()
        _iap_certs_cache["certs"] = dict(certs)
    return dict(certs)


def _allowed_iap_audiences() -> set[str]:
    """Return the strict exact allowlist of valid IAP JWT audience strings for this service."""
    if EXPLICIT_IAP_AUDIENCE:
        return {a.strip() for a in EXPLICIT_IAP_AUDIENCE.split(",") if a.strip()}
    allowed: set[str] = set()
    if GCP_PROJECT_NUMBER:
        allowed.update(
            {
                f"/projects/{GCP_PROJECT_NUMBER}/locations/{GCP_REGION}/services/{SERVICE_NAME}",
                f"/projects/{GCP_PROJECT_NUMBER}/iap_web/cloud_run-{GCP_REGION}/services/{SERVICE_NAME}",
            }
        )
        if GCP_PROJECT_ID:
            allowed.add(f"/projects/{GCP_PROJECT_ID}/locations/{GCP_REGION}/services/{SERVICE_NAME}")
    return allowed


def verify_iap_assertion(request: Request) -> str:
    """Cryptographically verifies Google Cloud IAP ES256 JWT assertion (and optional bearer token).

    Security invariants:
    - If X-Goog-IAP-JWT-Assertion is present, ALWAYS cryptographically verify it with hardcoded ES256.
    - Rejects alg=none or any non-ES256 algorithm, invalid signature, expired/future tokens, wrong issuer,
      or audience outside the exact allowlist (preventing cross-service and cross-project token replay).
    - Fails closed whenever REQUIRE_IAP_AUTH=true (regardless of runtime environment).
    - Supports DASHBOARD_AUTH_TOKEN bearer authentication for headless /api/ automation.
    """
    assertion = request.headers.get("x-goog-iap-jwt-assertion", "").strip()
    if not assertion:
        if DASHBOARD_AUTH_TOKEN and request.url.path.startswith("/api/"):
            auth_hdr = request.headers.get("authorization", "").strip()
            token_val = auth_hdr[7:].strip() if auth_hdr.lower().startswith("bearer ") else ""
            if token_val and hmac.compare_digest(token_val, DASHBOARD_AUTH_TOKEN):
                return ""
            raise HTTPException(status_code=401, detail="Invalid or missing bearer token.")
        if REQUIRE_IAP_AUTH:
            raise HTTPException(status_code=401, detail="Authentication required via Google Identity-Aware Proxy.")
        return ""

    # Enforce hardcoded ES256 algorithm before verifying (rejects alg=none, HS256, RS256, etc.)
    try:
        header = gauth_jwt.decode_header(assertion)
    except Exception as exc:
        logger.warning("IAP JWT header parse failed: %s", exc)
        raise HTTPException(status_code=401, detail="Invalid authentication assertion.") from exc

    if header.get("alg") != "ES256":
        logger.warning("Rejected IAP JWT with unexpected algorithm: %r", header.get("alg"))
        raise HTTPException(status_code=401, detail="Invalid authentication algorithm.")

    kid = header.get("kid")
    try:
        certs = _get_iap_certs(force_refresh=False)
        if kid and kid not in certs:
            certs = _get_iap_certs(force_refresh=True)
        claims = gauth_jwt.decode(
            assertion,
            certs=certs,
            audience=None,
            clock_skew_in_seconds=10,
        )
    except Exception as exc:
        logger.warning("IAP JWT cryptographic verification failed: %s", exc)
        raise HTTPException(status_code=401, detail="Invalid authentication assertion.") from exc

    if claims.get("iss") != "https://cloud.google.com/iap":
        raise HTTPException(status_code=401, detail="Invalid token issuer.")

    aud = str(claims.get("aud") or "")
    email = str(claims.get("email") or "").lower()

    allowed_audiences = _allowed_iap_audiences()
    if not allowed_audiences:
        logger.error("IAP JWT received but neither IAP_AUDIENCE nor GCP_PROJECT_NUMBER is configured.")
        raise HTTPException(status_code=403, detail="IAP audience configuration missing.")
    if aud not in allowed_audiences:
        raise HTTPException(status_code=403, detail="Token audience mismatch.")

    if GCP_ORG_DOMAIN and not email.endswith(f"@{GCP_ORG_DOMAIN}"):
        raise HTTPException(status_code=403, detail="Organization access restricted.")

    return email


def _validate_filter(val: str) -> str:
    val = (val or "ALL").strip()
    if val == "ALL":
        return "ALL"
    if ".." in val or not _SAFE_IDENT_RE.match(val):
        raise HTTPException(status_code=400, detail="Invalid filter parameter.")
    return val


def _run_bq(
    sql: str,
    params: list[bigquery.ScalarQueryParameter] | None = None,
    max_bytes: int | None = None,
) -> list[dict[str, Any]]:
    bq = _get_bq()
    cfg = bigquery.QueryJobConfig(
        query_parameters=params or [],
        maximum_bytes_billed=max_bytes or MAX_BYTES_BILLED,
        labels={"datacloud": "gemini_enterprise"},
    )
    rows = bq.query(sql, job_config=cfg).result()
    return [dict(r.items()) for r in rows]


def _get_sink_status() -> dict[str, Any]:
    bq = _get_bq()
    proj = GCP_PROJECT_ID or bq.project
    status: dict[str, Any] = {
        "live_activity_exists": False,
        "live_activity_rows": 0,
        "live_inference_exists": False,
        "live_inference_rows": 0,
        "hist_exists": False,
        "hist_rows": 0,
        "raw_dataset_isolated": False,
        "live_activity_fqn": f"{proj}.{RAW_LOGS_DATASET}.discoveryengine_googleapis_com_gemini_enterprise_user_activity",
        "live_inference_fqn": f"{proj}.{RAW_LOGS_DATASET}.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details",
        "hist_fqn": f"{proj}.{MONITORING_DATASET}.ge_historical_events",
    }
    checks = [
        (status["live_activity_fqn"], "live_activity_exists", "live_activity_rows", True),
        (status["live_inference_fqn"], "live_inference_exists", "live_inference_rows", True),
        (status["hist_fqn"], "hist_exists", "hist_rows", False),
    ]
    for fqn, k_exists, k_rows, is_raw in checks:
        try:
            t = bq.get_table(fqn)
            status[k_exists] = True
            buf_rows = int(getattr(t.streaming_buffer, "estimated_rows", 0) or 0) if t.streaming_buffer else 0
            status[k_rows] = max(int(t.num_rows or 0), buf_rows)
        except Forbidden:
            if is_raw:
                status["raw_dataset_isolated"] = True
        except Exception:
            pass
    return status


def _query_billing(days: int, project: str = "ALL", force: bool = False) -> dict[str, Any]:
    empty: dict[str, Any] = {
        "enabled": False,
        "table": BILLING_EXPORT_TABLE,
        "gross_usd": 0.0,
        "credits_usd": 0.0,
        "net_usd": 0.0,
        "subscriptions_usd": 0.0,
        "data_index_usd": 0.0,
        "overage_usd": 0.0,
        "daily_trend": [],
        "skus": [],
        "error": "",
    }
    if not BILLING_EXPORT_TABLE or not _SAFE_BQ_FQN_RE.match(BILLING_EXPORT_TABLE):
        return empty

    cache_key = (days, project)
    now = time.time()
    if not force:
        with _billing_cache_lock:
            hit = _billing_cache.get(cache_key)
            if hit and (now - hit[0]) < BILLING_CACHE_TTL_SEC:
                return hit[1]

    project_clause = "AND project.id = @project" if project != "ALL" else ""
    # Single scan of Cloud Billing export returning exact aggregate totals, top-100 SKU ledger, and daily trend
    sql = f"""
    WITH filtered AS (
      SELECT
        FORMAT_DATE('%Y-%m-%d', DATE(usage_start_time, @tz)) AS day,
        service.description AS service_desc,
        sku.description AS sku_desc,
        project.id AS project_id,
        CAST(cost AS FLOAT64) AS gross_cost,
        CAST(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0.0) AS FLOAT64) AS credits_amt
      FROM `{BILLING_EXPORT_TABLE}`
      WHERE usage_start_time >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
        {project_clause}
        AND (
          LOWER(sku.description) LIKE '%gemini enterprise%'
          OR LOWER(sku.description) LIKE '%agentspace%'
          OR LOWER(sku.description) LIKE '%notebooklm%'
          OR LOWER(service.description) LIKE '%vertex ai search%'
          OR LOWER(service.description) LIKE '%discovery engine%'
        )
    )
    SELECT
      TO_JSON_STRING((
        SELECT AS STRUCT
          ROUND(IFNULL(SUM(gross_cost), 0.0), 2) AS gross_usd,
          ROUND(IFNULL(SUM(credits_amt), 0.0), 2) AS credits_usd,
          ROUND(IFNULL(SUM(gross_cost + credits_amt), 0.0), 2) AS net_usd,
          ROUND(IFNULL(SUM(IF(
            LOWER(IFNULL(sku_desc, '')) LIKE '%subscription%'
            OR LOWER(IFNULL(sku_desc, '')) LIKE '%seat%'
            OR LOWER(IFNULL(sku_desc, '')) LIKE '%license%',
            gross_cost + credits_amt, 0.0
          )), 0.0), 2) AS subscriptions_usd,
          ROUND(IFNULL(SUM(IF(
            NOT (
              LOWER(IFNULL(sku_desc, '')) LIKE '%subscription%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%seat%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%license%'
            ) AND (
              LOWER(IFNULL(sku_desc, '')) LIKE '%index%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%storage%'
            ),
            gross_cost + credits_amt, 0.0
          )), 0.0), 2) AS data_index_usd,
          ROUND(IFNULL(SUM(IF(
            NOT (
              LOWER(IFNULL(sku_desc, '')) LIKE '%subscription%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%seat%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%license%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%index%'
              OR LOWER(IFNULL(sku_desc, '')) LIKE '%storage%'
            ),
            gross_cost + credits_amt, 0.0
          )), 0.0), 2) AS overage_usd
        FROM filtered
      )) AS totals_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(service_desc, sku_desc, project_id, gross_usd, credits_usd, net_usd, line_items) ORDER BY gross_usd DESC LIMIT 100)
        FROM (
          SELECT
            service_desc,
            sku_desc,
            project_id,
            ROUND(SUM(gross_cost), 4) AS gross_usd,
            ROUND(SUM(credits_amt), 4) AS credits_usd,
            ROUND(SUM(gross_cost + credits_amt), 4) AS net_usd,
            COUNT(*) AS line_items
          FROM filtered
          GROUP BY 1, 2, 3
        )
      )) AS skus_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(day, gross_usd, net_usd) ORDER BY day ASC)
        FROM (
          SELECT
            day,
            ROUND(SUM(gross_cost), 4) AS gross_usd,
            ROUND(SUM(gross_cost + credits_amt), 4) AS net_usd
          FROM filtered
          GROUP BY 1
        )
      )) AS daily_json
    """
    try:
        params: list[bigquery.ScalarQueryParameter] = [
            bigquery.ScalarQueryParameter("days", "INT64", days),
            bigquery.ScalarQueryParameter("tz", "STRING", ORG_TIMEZONE),
        ]
        if project != "ALL":
            params.append(bigquery.ScalarQueryParameter("project", "STRING", project))
        rows = _run_bq(sql, params, max_bytes=BILLING_MAX_BYTES_BILLED)
        totals = _parse_json_obj(rows[0].get("totals_json"), {}) if rows else {}
        sku_rows = _parse_json_list(rows[0].get("skus_json")) if rows else []
        daily_rows = _parse_json_list(rows[0].get("daily_json")) if rows else []
    except Exception as exc:
        logger.warning("Billing export query failed: %s", exc)
        return {
            **empty,
            "enabled": True,
            "error": "Cloud Billing query failed. Verify BigQuery READER permissions, dataset region, and BILLING_MAX_BYTES_BILLED.",
        }

    result = {
        "enabled": True,
        "table": BILLING_EXPORT_TABLE,
        "gross_usd": round(float(totals.get("gross_usd") or 0.0), 2),
        "credits_usd": round(float(totals.get("credits_usd") or 0.0), 2),
        "net_usd": round(float(totals.get("net_usd") or 0.0), 2),
        "subscriptions_usd": round(float(totals.get("subscriptions_usd") or 0.0), 2),
        "data_index_usd": round(float(totals.get("data_index_usd") or 0.0), 2),
        "overage_usd": round(float(totals.get("overage_usd") or 0.0), 2),
        "daily_trend": daily_rows,
        "skus": sku_rows,
        "error": "",
    }
    with _billing_cache_lock:
        _cache_put(_billing_cache, cache_key, result, BILLING_CACHE_MAX_ENTRIES, BILLING_CACHE_TTL_SEC)
    return result


def _build_dashboard_payload(
    days: int,
    project: str,
    location: str,
    engine: str,
    model: str,
    agent: str,
    viewer_email: str = "",
    force_live: bool = False,
) -> dict[str, Any]:
    bq = _get_bq()
    host_proj = GCP_PROJECT_ID or bq.project
    view_fqn = f"`{host_proj}.{MONITORING_DATASET}.v_ge_events`"

    scan_days = max(days, 30)
    dim_where_parts: list[str] = []
    params: list[bigquery.ScalarQueryParameter] = [
        bigquery.ScalarQueryParameter("days", "INT64", days),
        bigquery.ScalarQueryParameter("scan_days", "INT64", scan_days),
        bigquery.ScalarQueryParameter("tz", "STRING", ORG_TIMEZONE),
    ]
    if project != "ALL":
        dim_where_parts.append("project_id = @project")
        params.append(bigquery.ScalarQueryParameter("project", "STRING", project))
    if location != "ALL":
        dim_where_parts.append("location = @location")
        params.append(bigquery.ScalarQueryParameter("location", "STRING", location))
    if engine != "ALL":
        dim_where_parts.append("engine_id = @engine")
        params.append(bigquery.ScalarQueryParameter("engine", "STRING", engine))
    if model != "ALL":
        dim_where_parts.append("model_id = @model")
        params.append(bigquery.ScalarQueryParameter("model", "STRING", model))
    if agent != "ALL":
        dim_where_parts.append("agent_name = @agent")
        params.append(bigquery.ScalarQueryParameter("agent", "STRING", agent))
    dim_where_sql = " AND ".join(dim_where_parts) if dim_where_parts else "TRUE"

    def _safe_bq(sql: str, q_params: list[bigquery.ScalarQueryParameter]) -> list[dict[str, Any]]:
        try:
            return _run_bq(sql, q_params)
        except Exception as exc:
            logger.warning("BigQuery dashboard sub-query failed: %s", exc)
            return []

    # Run sink status, live snapshot, billing, and ONE consolidated BigQuery telemetry query in parallel
    consolidated_sql = f"""
    WITH window_all AS (
      SELECT
        event_ts, project_id, location, engine_id, user_email, conversation_id,
        model_id, model_display_name, model_provider, agent_name,
        connector_type, tool_name, is_error, event_source,
        input_tokens, cached_tokens, output_tokens, thinking_tokens, total_tokens,
        wtu_estimate, est_cost_usd, cache_savings_usd
      FROM {view_fqn}
      WHERE event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @scan_days DAY)
    ),
    dim_filtered AS (
      SELECT *
      FROM window_all
      WHERE {dim_where_sql}
    ),
    base AS (
      SELECT *
      FROM dim_filtered
      WHERE event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
    ),
    non_conn AS (
      SELECT * FROM base WHERE event_source != 'connector_activity'
    )
    SELECT
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          day, active_users, requests, conversations,
          input_tokens, cached_tokens, output_tokens, thinking_tokens,
          total_tokens, wtu_burn, est_cost_usd, cache_savings_usd, errors
        ) ORDER BY day ASC)
        FROM (
          SELECT
            FORMAT_DATE('%Y-%m-%d', DATE(event_ts, @tz)) AS day,
            COUNT(DISTINCT IF(user_email != 'unattributed', user_email, NULL)) AS active_users,
            COUNTIF(event_source != 'connector_activity') AS requests,
            COUNT(DISTINCT NULLIF(conversation_id, '')) AS conversations,
            SUM(input_tokens) AS input_tokens,
            SUM(cached_tokens) AS cached_tokens,
            SUM(output_tokens) AS output_tokens,
            SUM(thinking_tokens) AS thinking_tokens,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_burn,
            ROUND(SUM(est_cost_usd), 4) AS est_cost_usd,
            ROUND(SUM(cache_savings_usd), 4) AS cache_savings_usd,
            COUNTIF(is_error) AS errors
          FROM base
          GROUP BY 1
        )
      )) AS daily_json,
      TO_JSON_STRING((
        SELECT AS STRUCT
          COUNT(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AND user_email != 'unattributed', user_email, NULL)) AS dau,
          COUNT(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY) AND user_email != 'unattributed', user_email, NULL)) AS wau,
          COUNT(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY) AND user_email != 'unattributed', user_email, NULL)) AS mau,
          ARRAY_AGG(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AND user_email != 'unattributed', user_email, NULL) IGNORE NULLS LIMIT 5000) AS dau_users,
          ARRAY_AGG(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY) AND user_email != 'unattributed', user_email, NULL) IGNORE NULLS LIMIT 5000) AS wau_users,
          ARRAY_AGG(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY) AND user_email != 'unattributed', user_email, NULL) IGNORE NULLS LIMIT 5000) AS mau_users,
          COUNT(DISTINCT IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY), NULLIF(conversation_id, ''), NULL)) AS total_conversations
        FROM dim_filtered
      )) AS dau_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          user_email, requests, conversations, active_days,
          input_tokens, cached_tokens, output_tokens, thinking_tokens,
          total_tokens, wtu_total, wtu_7d, requests_24h,
          est_cost_usd, cache_savings_usd, errors,
          primary_model, primary_app, projects, last_active_ts
        ) ORDER BY total_tokens DESC, requests DESC LIMIT 250)
        FROM (
          SELECT
            user_email,
            COUNT(*) AS requests,
            COUNT(DISTINCT NULLIF(conversation_id, '')) AS conversations,
            COUNT(DISTINCT DATE(event_ts, @tz)) AS active_days,
            SUM(input_tokens) AS input_tokens,
            SUM(cached_tokens) AS cached_tokens,
            SUM(output_tokens) AS output_tokens,
            SUM(thinking_tokens) AS thinking_tokens,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_total,
            SUM(IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY), wtu_estimate, 0)) AS wtu_7d,
            SUM(IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY), 1, 0)) AS requests_24h,
            ROUND(SUM(est_cost_usd), 4) AS est_cost_usd,
            ROUND(SUM(cache_savings_usd), 4) AS cache_savings_usd,
            COUNTIF(is_error) AS errors,
            APPROX_TOP_COUNT(NULLIF(model_id, ''), 1)[SAFE_OFFSET(0)].value AS primary_model,
            APPROX_TOP_COUNT(NULLIF(engine_id, ''), 1)[SAFE_OFFSET(0)].value AS primary_app,
            ARRAY_AGG(DISTINCT project_id IGNORE NULLS) AS projects,
            FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', MAX(event_ts)) AS last_active_ts
          FROM non_conn
          GROUP BY 1
        )
      )) AS users_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          model_id, display_name, provider, requests, users,
          input_tokens, cached_tokens, output_tokens, thinking_tokens,
          total_tokens, wtu_burn, est_cost_usd, cache_savings_usd, errors
        ) ORDER BY total_tokens DESC, requests DESC LIMIT 40)
        FROM (
          SELECT
            COALESCE(NULLIF(model_id, ''), 'auto') AS model_id,
            COALESCE(NULLIF(model_display_name, ''), COALESCE(NULLIF(model_id, ''), 'Auto-Routed')) AS display_name,
            COALESCE(NULLIF(model_provider, ''), 'Google') AS provider,
            COUNT(*) AS requests,
            COUNT(DISTINCT IF(user_email != 'unattributed', user_email, NULL)) AS users,
            SUM(input_tokens) AS input_tokens,
            SUM(cached_tokens) AS cached_tokens,
            SUM(output_tokens) AS output_tokens,
            SUM(thinking_tokens) AS thinking_tokens,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_burn,
            ROUND(SUM(est_cost_usd), 4) AS est_cost_usd,
            ROUND(SUM(cache_savings_usd), 4) AS cache_savings_usd,
            COUNTIF(is_error) AS errors
          FROM non_conn
          GROUP BY 1, 2, 3
        )
      )) AS models_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          project_id, location, engine_id, requests, users, conversations,
          total_tokens, wtu_burn, est_cost_usd, errors
        ) ORDER BY total_tokens DESC, requests DESC LIMIT 50)
        FROM (
          SELECT
            project_id,
            location,
            engine_id,
            COUNT(*) AS requests,
            COUNT(DISTINCT IF(user_email != 'unattributed', user_email, NULL)) AS users,
            COUNT(DISTINCT NULLIF(conversation_id, '')) AS conversations,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_burn,
            ROUND(SUM(est_cost_usd), 4) AS est_cost_usd,
            COUNTIF(is_error) AS errors
          FROM non_conn
          GROUP BY 1, 2, 3
        )
      )) AS apps_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          connector_type, tool_name, project_id, calls, errors, last_seen_ts
        ) ORDER BY calls DESC LIMIT 40)
        FROM (
          SELECT
            COALESCE(NULLIF(connector_type, ''), 'unknown') AS connector_type,
            COALESCE(NULLIF(tool_name, ''), 'connector_call') AS tool_name,
            project_id,
            COUNT(*) AS calls,
            COUNTIF(is_error) AS errors,
            FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', MAX(event_ts)) AS last_seen_ts
          FROM base
          WHERE event_source = 'connector_activity'
          GROUP BY 1, 2, 3
        )
      )) AS connectors_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          project_id, location, wtu_7d, wtu_24h, agentic_wtu_7d, sobi_wtu_7d, reqs_24h, reqs_3p_24h
        ))
        FROM (
          SELECT
            project_id,
            location,
            SUM(IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY), wtu_estimate, 0)) AS wtu_7d,
            SUM(IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY), wtu_estimate, 0)) AS wtu_24h,
            SUM(IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY) AND agent_name NOT IN ('core_assistant', 'workflow_summary_agent'), wtu_estimate, 0)) AS agentic_wtu_7d,
            SUM(IF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY) AND agent_name IN ('core_assistant', 'workflow_summary_agent'), wtu_estimate, 0)) AS sobi_wtu_7d,
            COUNTIF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AND event_source != 'connector_activity') AS reqs_24h,
            COUNTIF(event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 1 DAY) AND model_provider = 'Anthropic') AS reqs_3p_24h
          FROM window_all
          WHERE event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)
          GROUP BY 1, 2
        )
      )) AS burn_json,
      TO_JSON_STRING((
        SELECT AS STRUCT
          ARRAY_AGG(DISTINCT project_id IGNORE NULLS) AS projects,
          ARRAY_AGG(DISTINCT location IGNORE NULLS) AS locations,
          ARRAY_AGG(DISTINCT engine_id IGNORE NULLS) AS engines,
          ARRAY_AGG(DISTINCT NULLIF(model_id, '') IGNORE NULLS) AS models,
          ARRAY_AGG(DISTINCT NULLIF(agent_name, '') IGNORE NULLS) AS agents
        FROM window_all
        WHERE event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      )) AS filters_json
    """

    with ThreadPoolExecutor(max_workers=4) as pool:
        f_sink = pool.submit(_get_sink_status)
        f_live = pool.submit(_get_live_quotas_and_licenses, force_live)
        f_billing = pool.submit(_query_billing, days, project, force_live)
        f_telemetry = pool.submit(_safe_bq, consolidated_sql, params)

        sink_status = f_sink.result()
        live = f_live.result()
        billing = f_billing.result()
        t_rows = f_telemetry.result()

    t_row = t_rows[0] if t_rows else {}
    daily_rows = _parse_json_list(t_row.get("daily_json"))
    dau_wau_mau = _parse_json_obj(
        t_row.get("dau_json"),
        {"dau": 0, "wau": 0, "mau": 0, "total_conversations": 0},
    )
    user_rows = _parse_json_list(t_row.get("users_json"))
    model_rows = _parse_json_list(t_row.get("models_json"))
    app_rows = _parse_json_list(t_row.get("apps_json"))
    connector_rows = _parse_json_list(t_row.get("connectors_json"))
    burn_rows = _parse_json_list(t_row.get("burn_json"))
    parsed_filters = _parse_json_obj(t_row.get("filters_json"), {})
    filter_rows = [parsed_filters] if parsed_filters else []
    agent_rows = []
    heatmap_rows = []

    # 2. Enrich live Quotas with actual burn & compute Org Tokens/WTUs Remaining
    burn_map: dict[tuple[str, str], dict[str, int]] = {}
    for br in burn_rows:
        burn_map[(str(br.get("project_id") or ""), str(br.get("location") or "global"))] = {
            "wtu_7d": int(br.get("wtu_7d") or 0),
            "wtu_24h": int(br.get("wtu_24h") or 0),
            "agentic_wtu_7d": int(br.get("agentic_wtu_7d") or 0),
            "sobi_wtu_7d": int(br.get("sobi_wtu_7d") or 0),
            "reqs_24h": int(br.get("reqs_24h") or 0),
            "reqs_3p_24h": int(br.get("reqs_3p_24h") or 0),
        }

    wtu_pools: list[dict[str, Any]] = []
    feature_pools: list[dict[str, Any]] = []
    per_user_weekly_wtu_cap = 0
    per_user_daily_answers_cap = 0

    for q in live.get("quotas", []):
        if project != "ALL" and q["project_id"] != project:
            continue
        if location != "ALL" and q["location"] != location:
            continue

        eff_limit = int(q.get("effective_limit") or 0)
        pu_limit = int(q.get("per_user_limit") or 0)
        mon_used = q.get("monitoring_used")
        b = burn_map.get((q["project_id"], q["location"]), {})

        if mon_used is not None:
            used = int(mon_used)
            usage_source = "cloud_monitoring"
        elif q["category"] == "wtu_pool":
            if "agentic" in q["key"]:
                used = int(b.get("agentic_wtu_7d") or 0)
            elif "sobi" in q["key"]:
                used = int(b.get("sobi_wtu_7d") or b.get("wtu_7d") or 0)
            else:
                used = int(b.get("wtu_24h") or 0)
            usage_source = "telemetry_burn"
        elif q["key"] == "text_answer_3p_ent_plus":
            used = int(b.get("reqs_3p_24h") or 0)
            usage_source = "telemetry_burn"
        elif "text_answer" in q["key"]:
            used = int(b.get("reqs_24h") or 0)
            usage_source = "telemetry_burn"
        else:
            used = 0
            usage_source = "cloud_monitoring"

        remaining = max(0, eff_limit - used)
        pct_used = round((used / eff_limit) * 100.0, 2) if eff_limit > 0 else 0.0
        pct_remaining = round(max(0.0, 100.0 - pct_used), 2)

        enriched = {
            **q,
            "used": used,
            "remaining": remaining,
            "pct_used": pct_used,
            "pct_remaining": pct_remaining,
            "usage_source": usage_source,
            "status": "critical" if pct_used >= 90 else ("warning" if pct_used >= 70 else "healthy"),
        }
        if q["category"] == "wtu_pool":
            wtu_pools.append(enriched)
            if q["key"] == "sobi_wtu_ent_plus" and pu_limit > per_user_weekly_wtu_cap:
                per_user_weekly_wtu_cap = pu_limit
        else:
            feature_pools.append(enriched)
            if q["key"] == "text_answer_ent_plus" and pu_limit > per_user_daily_answers_cap:
                per_user_daily_answers_cap = pu_limit

    if per_user_weekly_wtu_cap == 0:
        per_user_weekly_wtu_cap = 31_250_000  # Standard Enterprise Plus default single-user weekly cap
    if per_user_daily_answers_cap == 0:
        per_user_daily_answers_cap = 1_000

    # Aggregate regional duplicates per pool key so the UI shows crisp org-level pools instead of 30+ repetitive cards
    def _aggregate_pools(raw_pools: list[dict[str, Any]]) -> list[dict[str, Any]]:
        # Skip Enterprise Standard / Free Trial noise when Enterprise Plus pools dominate unless filtered
        has_ent_plus = any(p.get("tier") == "Enterprise Plus" for p in raw_pools)
        grouped: dict[str, dict[str, Any]] = {}
        for p in raw_pools:
            if has_ent_plus and p.get("tier") == "Enterprise Standard" and int(p.get("used") or 0) == 0:
                continue
            k = p["key"]
            cur = grouped.get(k)
            if cur is None:
                grouped[k] = {
                    **p,
                    "projects": [p["project_id"]],
                    "locations": [p["location"]],
                }
            else:
                if p["project_id"] not in cur["projects"]:
                    cur["projects"].append(p["project_id"])
                if p["location"] not in cur["locations"]:
                    cur["locations"].append(p["location"])
                cur["effective_limit"] += int(p["effective_limit"] or 0)
                cur["used"] += int(p["used"] or 0)
                cur["remaining"] += int(p["remaining"] or 0)
                cur["exceeded_count"] += int(p["exceeded_count"] or 0)
                cur["per_user_limit"] = max(int(cur["per_user_limit"] or 0), int(p["per_user_limit"] or 0))
                if p.get("usage_source") == "cloud_monitoring":
                    cur["usage_source"] = "cloud_monitoring"

        out: list[dict[str, Any]] = []
        for g in grouped.values():
            lim = int(g["effective_limit"] or 0)
            used = int(g["used"] or 0)
            rem = max(0, lim - used)
            pct_used = round((used / lim) * 100.0, 2) if lim > 0 else 0.0
            pct_rem = round(max(0.0, 100.0 - pct_used), 2)
            g["remaining"] = rem
            g["pct_used"] = pct_used
            g["pct_remaining"] = pct_rem
            g["status"] = "critical" if pct_used >= 90 else ("warning" if pct_used >= 70 else "healthy")
            g["location"] = " · ".join(sorted(g["locations"]))
            g["project_id"] = g["projects"][0] if len(g["projects"]) == 1 else f"{len(g['projects'])} projects"
            out.append(g)
        out.sort(key=lambda x: x["effective_limit"], reverse=True)
        return out

    wtu_pools_grouped = _aggregate_pools(wtu_pools)
    feature_pools_grouped = _aggregate_pools(feature_pools)

    # Aggregate primary weekly & daily org WTU totals from the grouped visible pools so KPIs match the Quotas tab
    visible_weekly_keys = {p["key"] for p in wtu_pools_grouped if p["window"] == "7d"}
    raw_weekly_wtu_pools = [p for p in wtu_pools if p["window"] == "7d" and p["key"] in visible_weekly_keys]
    weekly_wtu_pools = [p for p in wtu_pools_grouped if p["window"] == "7d"]
    org_wtu_limit = sum(p["effective_limit"] for p in weekly_wtu_pools)
    org_wtu_used = sum(p["used"] for p in weekly_wtu_pools)
    org_wtu_remaining = max(0, org_wtu_limit - org_wtu_used)
    org_wtu_pct_remaining = round((org_wtu_remaining / org_wtu_limit) * 100.0, 2) if org_wtu_limit > 0 else 0.0

    daily_wtu_pools = [p for p in wtu_pools_grouped if p["window"] == "1d"]
    daily_wtu_limit = sum(p["effective_limit"] for p in daily_wtu_pools)
    daily_wtu_used = sum(p["used"] for p in daily_wtu_pools)
    daily_wtu_remaining = max(0, daily_wtu_limit - daily_wtu_used)

    # 3. License Governance & User Leaderboard merge
    filtered_lcs = [
        lc for lc in live.get("license_configs", [])
        if (project == "ALL" or lc["project_id"] == project)
        and (location == "ALL" or lc["location"] == location)
    ]
    filtered_uls = [
        ul for ul in live.get("user_licenses", [])
        if (project == "ALL" or ul["project_id"] == project)
        and (location == "ALL" or ul["location"] == location)
    ]
    filtered_engines = [
        e for e in live.get("engines", [])
        if (project == "ALL" or e["project_id"] == project)
        and (location == "ALL" or e["location"] == location)
    ]
    engine_name_map = {e["engine_id"]: e["display_name"] for e in live.get("engines", [])}

    active_lcs = [lc for lc in filtered_lcs if lc["state"] == "ACTIVE"]
    seats_total = sum(int(lc["license_count"] or 0) for lc in active_lcs)
    seats_assigned = sum(int(lc["used_count"] or 0) for lc in active_lcs)
    seats_available = max(0, seats_total - seats_assigned)

    # Deduplicate user_licenses per email (excluding GCP service accounts; preferring ASSIGNED & most recent login)
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    user_license_map: dict[str, dict[str, Any]] = {}
    for ul in filtered_uls:
        em = ul.get("user_email")
        if not em or em.endswith(".gserviceaccount.com"):
            continue
        cur = user_license_map.get(em)
        if cur is None:
            user_license_map[em] = {
                **ul,
                "projects": [ul["project_id"]],
                "locations": [ul["location"]],
            }
        else:
            if ul["project_id"] not in cur["projects"]:
                cur["projects"].append(ul["project_id"])
            if ul["location"] not in cur["locations"]:
                cur["locations"].append(ul["location"])
            if ul["license_state"] == "ASSIGNED" and cur["license_state"] != "ASSIGNED":
                cur["license_state"] = "ASSIGNED"
                cur["license_config_id"] = ul["license_config_id"]
            if ul["last_login_time"] and ul["last_login_time"] > (cur["last_login_time"] or ""):
                cur["last_login_time"] = ul["last_login_time"]

    def _is_dormant(last_login: str, recent_reqs: int) -> bool:
        if recent_reqs > 0:
            return False
        if not last_login:
            return True
        try:
            dt = datetime.datetime.fromisoformat(last_login.replace("Z", "+00:00"))
            return (now_utc - dt).days > 30
        except Exception:
            return False

    # Merge BigQuery user usage with live license records
    telemetry_by_user: dict[str, dict[str, Any]] = {}
    enriched_users: list[dict[str, Any]] = []
    for ur in user_rows:
        em = str(ur.get("user_email") or "unattributed")
        telemetry_by_user[em] = ur
        ul = user_license_map.get(em)
        inp = int(ur.get("input_tokens") or 0)
        cached = int(ur.get("cached_tokens") or 0)
        wtu_7d = int(ur.get("wtu_7d") or 0)
        primary_app_id = str(ur.get("primary_app") or "")
        enriched_users.append(
            {
                "user_email": em,
                "requests": int(ur.get("requests") or 0),
                "conversations": int(ur.get("conversations") or 0),
                "active_days": int(ur.get("active_days") or 0),
                "input_tokens": inp,
                "cached_tokens": cached,
                "output_tokens": int(ur.get("output_tokens") or 0),
                "thinking_tokens": int(ur.get("thinking_tokens") or 0),
                "total_tokens": int(ur.get("total_tokens") or 0),
                "wtu_total": int(ur.get("wtu_total") or 0),
                "wtu_7d": wtu_7d,
                "pct_of_user_cap": round((wtu_7d / per_user_weekly_wtu_cap) * 100.0, 2) if per_user_weekly_wtu_cap > 0 else 0.0,
                "requests_24h": int(ur.get("requests_24h") or 0),
                "cache_hit_pct": round((cached / inp) * 100.0, 1) if inp > 0 else 0.0,
                "est_cost_usd": float(ur.get("est_cost_usd") or 0.0),
                "cache_savings_usd": float(ur.get("cache_savings_usd") or 0.0),
                "errors": int(ur.get("errors") or 0),
                "primary_model": str(ur.get("primary_model") or "auto"),
                "primary_app_id": primary_app_id,
                "primary_app": engine_name_map.get(primary_app_id, primary_app_id or "—"),
                "projects": list(ur.get("projects") or []),
                "license_state": ul["license_state"] if ul else ("UNATTRIBUTED" if em == "unattributed" else "UNLICENSED"),
                "license_config_id": ul["license_config_id"] if ul else "",
                "last_login_time": ul["last_login_time"] if ul else "",
                "last_active_ts": str(ur.get("last_active_ts") or ""),
                "is_dormant": False,
            }
        )

    # Also build full license audit roster (including licensed users with 0 recent queries!)
    license_roster: list[dict[str, Any]] = []
    dormant_seats = 0
    blocked_users = 0
    for em, ul in sorted(user_license_map.items()):
        t = telemetry_by_user.get(em)
        reqs = int(t.get("requests") or 0) if t else 0
        toks = int(t.get("total_tokens") or 0) if t else 0
        wtu_7d = int(t.get("wtu_7d") or 0) if t else 0
        is_dorm = ul["license_state"] == "ASSIGNED" and _is_dormant(ul.get("last_login_time", ""), reqs)
        if is_dorm:
            dormant_seats += 1
        if ul["license_state"] == "NO_LICENSE_ATTEMPTED_LOGIN":
            blocked_users += 1
        license_roster.append(
            {
                "user_email": em,
                "license_state": ul["license_state"],
                "license_config_id": ul["license_config_id"],
                "projects": ul["projects"],
                "locations": ul["locations"],
                "last_login_time": ul["last_login_time"],
                "requests": reqs,
                "total_tokens": toks,
                "wtu_7d": wtu_7d,
                "is_dormant": is_dorm,
            }
        )
        # Include active-logged-in licensed users (logged in within window) in users table even if Cloud Logging had 0 tokens
        if em not in telemetry_by_user and ul["license_state"] == "ASSIGNED":
            enriched_users.append(
                {
                    "user_email": em,
                    "requests": 0,
                    "conversations": 0,
                    "active_days": 0,
                    "input_tokens": 0,
                    "cached_tokens": 0,
                    "output_tokens": 0,
                    "thinking_tokens": 0,
                    "total_tokens": 0,
                    "wtu_total": 0,
                    "wtu_7d": 0,
                    "pct_of_user_cap": 0.0,
                    "requests_24h": 0,
                    "cache_hit_pct": 0.0,
                    "est_cost_usd": 0.0,
                    "cache_savings_usd": 0.0,
                    "errors": 0,
                    "primary_model": "—",
                    "primary_app_id": "",
                    "primary_app": "—",
                    "projects": ul["projects"],
                    "license_state": ul["license_state"],
                    "license_config_id": ul["license_config_id"],
                    "last_login_time": ul["last_login_time"],
                    "last_active_ts": ul["last_login_time"],
                    "is_dormant": is_dorm,
                }
            )

    # Enrich apps with display names + include apps with 0 requests
    apps_by_key: dict[tuple[str, str, str], dict[str, Any]] = {}
    for e in filtered_engines:
        key = (e["project_id"], e["location"], e["engine_id"])
        apps_by_key[key] = {
            "project_id": e["project_id"],
            "location": e["location"],
            "engine_id": e["engine_id"],
            "display_name": e["display_name"],
            "app_type": e["app_type"],
            "requests": 0,
            "users": 0,
            "conversations": 0,
            "total_tokens": 0,
            "wtu_burn": 0,
            "est_cost_usd": 0.0,
            "errors": 0,
        }
    for ar in app_rows:
        key = (str(ar.get("project_id") or ""), str(ar.get("location") or "global"), str(ar.get("engine_id") or ""))
        base = apps_by_key.get(key) or {
            "project_id": key[0],
            "location": key[1],
            "engine_id": key[2],
            "display_name": engine_name_map.get(key[2], key[2]),
            "app_type": "APP_TYPE_INTRANET",
        }
        base.update(
            {
                "requests": int(ar.get("requests") or 0),
                "users": int(ar.get("users") or 0),
                "conversations": int(ar.get("conversations") or 0),
                "total_tokens": int(ar.get("total_tokens") or 0),
                "wtu_burn": int(ar.get("wtu_burn") or 0),
                "est_cost_usd": float(ar.get("est_cost_usd") or 0.0),
                "errors": int(ar.get("errors") or 0),
            }
        )
        apps_by_key[key] = base
    enriched_apps = sorted(
        (a for a in apps_by_key.values() if a["requests"] > 0 or a["total_tokens"] > 0),
        key=lambda x: (x["total_tokens"], x["requests"]),
        reverse=True,
    )
    for a in enriched_apps:
        if a["display_name"] == "default_engine":
            a["display_name"] = "Default Assistant Engine"

    # 4. Compute top-level KPIs
    total_requests = sum(int(r.get("requests") or 0) for r in daily_rows)
    total_errors = sum(int(r.get("errors") or 0) for r in daily_rows)
    total_input = sum(int(r.get("input_tokens") or 0) for r in daily_rows)
    total_cached = sum(int(r.get("cached_tokens") or 0) for r in daily_rows)
    total_output = sum(int(r.get("output_tokens") or 0) for r in daily_rows)
    total_thinking = sum(int(r.get("thinking_tokens") or 0) for r in daily_rows)
    total_tokens = sum(int(r.get("total_tokens") or 0) for r in daily_rows)
    total_wtu_period = sum(int(r.get("wtu_burn") or 0) for r in daily_rows)
    est_cost_usd = round(sum(float(r.get("est_cost_usd") or 0) for r in daily_rows), 2)
    cache_savings_usd = round(sum(float(r.get("cache_savings_usd") or 0) for r in daily_rows), 2)
    cache_hit_pct = round((total_cached / total_input) * 100.0, 1) if total_input > 0 else 0.0
    error_rate_pct = round((total_errors / total_requests) * 100.0, 2) if total_requests > 0 else 0.0

    # Active users: combine telemetry active users + users whose lastLoginTime was in the window
    active_user_emails: set[str] = {
        u["user_email"] for u in enriched_users if u["requests"] > 0 and u["user_email"] != "unattributed"
    }
    cutoff_dt = now_utc - datetime.timedelta(days=days)
    for ul in license_roster:
        if ul.get("last_login_time"):
            try:
                dt = datetime.datetime.fromisoformat(ul["last_login_time"].replace("Z", "+00:00"))
                if dt >= cutoff_dt:
                    active_user_emails.add(ul["user_email"])
            except Exception:
                pass
    active_users_count = len(active_user_emails)

    dau_emails: set[str] = set(dau_wau_mau.get("dau_users") or [])
    wau_emails: set[str] = set(dau_wau_mau.get("wau_users") or [])
    mau_emails: set[str] = set(dau_wau_mau.get("mau_users") or [])
    # Incorporate lastLoginTime across the entire license roster so DAU/WAU/MAU reflect real distinct logins
    for ul in license_roster:
        if ul.get("last_login_time"):
            try:
                dt = datetime.datetime.fromisoformat(ul["last_login_time"].replace("Z", "+00:00"))
                age_days = (now_utc - dt).total_seconds() / 86400.0
                if age_days <= 1.0:
                    dau_emails.add(ul["user_email"])
                if age_days <= 7.0:
                    wau_emails.add(ul["user_email"])
                if age_days <= 30.0:
                    mau_emails.add(ul["user_email"])
            except Exception:
                pass
    dau = max(int(dau_wau_mau.get("dau") or 0), len(dau_emails))
    wau = max(int(dau_wau_mau.get("wau") or 0), len(wau_emails), dau)
    mau = max(int(dau_wau_mau.get("mau") or 0), len(mau_emails), wau)
    stickiness_pct = round((dau / mau) * 100.0, 1) if mau > 0 else 0.0
    seat_util_pct = round((seats_assigned / seats_total) * 100.0, 1) if seats_total > 0 else 0.0
    avg_daily_wtu = org_wtu_used / 7.0 if org_wtu_used > 0 else (total_wtu_period / max(days, 1))
    days_to_exhaustion = (
        round(org_wtu_remaining / avg_daily_wtu, 1) if avg_daily_wtu > 0 and org_wtu_limit > 0 else None
    )

    effective_spend = billing["net_usd"] if billing["enabled"] and billing["net_usd"] > 0 else est_cost_usd
    cost_per_active_user = round(effective_spend / max(active_users_count, 1), 2)
    tokens_per_active_user = int(total_tokens / max(active_users_count, 1)) if active_users_count > 0 else 0

    # Project breakdown summary
    proj_stats: dict[str, dict[str, Any]] = {}
    for p in live.get("discovered_projects", []):
        pid = p["project_id"]
        if project != "ALL" and pid != project:
            continue
        proj_stats[pid] = {
            "project_id": pid,
            "display_name": p.get("display_name") or pid,
            "apps_count": 0,
            "active_seats": 0,
            "assigned_seats": 0,
            "requests": 0,
            "total_tokens": 0,
            "wtu_limit": 0,
            "wtu_remaining": 0,
        }
    for e in filtered_engines:
        ps = proj_stats.setdefault(e["project_id"], {"project_id": e["project_id"], "display_name": e["project_id"], "apps_count": 0, "active_seats": 0, "assigned_seats": 0, "requests": 0, "total_tokens": 0, "wtu_limit": 0, "wtu_remaining": 0})
        ps["apps_count"] += 1
    for lc in active_lcs:
        ps = proj_stats.setdefault(lc["project_id"], {"project_id": lc["project_id"], "display_name": lc["project_id"], "apps_count": 0, "active_seats": 0, "assigned_seats": 0, "requests": 0, "total_tokens": 0, "wtu_limit": 0, "wtu_remaining": 0})
        ps["active_seats"] += int(lc["license_count"] or 0)
        ps["assigned_seats"] += int(lc["used_count"] or 0)
    for wp in raw_weekly_wtu_pools:
        ps = proj_stats.setdefault(wp["project_id"], {"project_id": wp["project_id"], "display_name": wp["project_id"], "apps_count": 0, "active_seats": 0, "assigned_seats": 0, "requests": 0, "total_tokens": 0, "wtu_limit": 0, "wtu_remaining": 0})
        ps["wtu_limit"] += wp["effective_limit"]
        ps["wtu_remaining"] += wp["remaining"]
    for ar in app_rows:
        pid = str(ar.get("project_id") or "")
        if pid in proj_stats:
            proj_stats[pid]["requests"] += int(ar.get("requests") or 0)
            proj_stats[pid]["total_tokens"] += int(ar.get("total_tokens") or 0)
    projects_list = [
        p for p in proj_stats.values()
        if p["apps_count"] > 0 or p["active_seats"] > 0 or p["requests"] > 0 or p["wtu_limit"] > 0
    ]
    projects_list.sort(key=lambda x: (x["wtu_limit"], x["requests"], x["apps_count"]), reverse=True)

    # 5. Automated Executive Insights
    insights: list[dict[str, str]] = []
    if org_wtu_limit > 0:
        sev = "critical" if org_wtu_pct_remaining < 15 else ("warning" if org_wtu_pct_remaining < 35 else "positive")
        insights.append(
            {
                "severity": sev,
                "title": f"{org_wtu_pct_remaining:.1f}% Org Weekly WTU Pool Remaining",
                "detail": (
                    f"{org_wtu_remaining:,} of {org_wtu_limit:,} pooled WTUs remain across "
                    f"{len(weekly_wtu_pools)} regional pool(s). Single-user weekly cap: {per_user_weekly_wtu_cap:,} WTUs."
                ),
            }
        )
    if dormant_seats > 0:
        insights.append(
            {
                "severity": "warning",
                "title": f"{dormant_seats} Inactive Licensed Seat{'s' if dormant_seats != 1 else ''}",
                "detail": f"{dormant_seats} assigned seat(s) have no login or query activity in the last 30 days and can be reclaimed.",
            }
        )
    if blocked_users > 0:
        insights.append(
            {
                "severity": "warning",
                "title": f"{blocked_users} User{'s' if blocked_users != 1 else ''} Blocked Without License",
                "detail": "Users attempted to sign into Gemini Enterprise with state NO_LICENSE_ATTEMPTED_LOGIN.",
            }
        )
    if cache_hit_pct >= 20:
        insights.append(
            {
                "severity": "positive",
                "title": f"{cache_hit_pct:.1f}% Prompt Cache Hit Ratio",
                "detail": f"Context caching served {total_cached:,} input tokens from cache, avoiding ~${cache_savings_usd:,.2f} in equivalent API token spend.",
            }
        )
    conn_errors = sum(int(c.get("errors") or 0) for c in connector_rows)
    if conn_errors > 0:
        top_conn = connector_rows[0]["connector_type"] if connector_rows else "connector"
        insights.append(
            {
                "severity": "warning",
                "title": f"{conn_errors} Data Connector Error{'s' if conn_errors != 1 else ''}",
                "detail": f"Top impacted connector: {top_conn}. Inspect Users, Licenses & Apps → Connector Health.",
            }
        )

    # Filter dropdown options (union of BigQuery telemetry + live engines/projects)
    f_row = filter_rows[0] if filter_rows else {}
    opt_projects = sorted(set(list(f_row.get("projects") or []) + [p["project_id"] for p in projects_list]))
    opt_locations = sorted(set(list(f_row.get("locations") or []) + [e["location"] for e in live.get("engines", [])] + [q["location"] for q in live.get("quotas", [])]))
    opt_engines = sorted(set(list(f_row.get("engines") or []) + [e["engine_id"] for e in live.get("engines", [])]))
    opt_models = sorted(set(list(f_row.get("models") or [])))
    opt_agents = sorted(set(list(f_row.get("agents") or [])))

    return {
        "meta": {
            "project_id": host_proj,
            "org_id": GCP_ORG_ID,
            "org_domain": GCP_ORG_DOMAIN,
            "org_timezone": ORG_TIMEZONE,
            "viewer_email": viewer_email,
            "monitoring_dataset": MONITORING_DATASET,
            "raw_logs_dataset": RAW_LOGS_DATASET,
            "logging_sink_name": LOGGING_SINK_NAME,
            "billing_enabled": billing["enabled"],
            "billing_table": BILLING_EXPORT_TABLE,
            "sink_status": sink_status,
            "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "quotas_collected_at": live.get("collected_at"),
        },
        "kpis": {
            "org_wtu_pool_limit": org_wtu_limit,
            "org_wtu_pool_used": org_wtu_used,
            "org_wtu_pool_remaining": org_wtu_remaining,
            "org_wtu_pct_remaining": org_wtu_pct_remaining,
            "daily_wtu_pool_limit": daily_wtu_limit,
            "daily_wtu_pool_used": daily_wtu_used,
            "daily_wtu_pool_remaining": daily_wtu_remaining,
            "per_user_weekly_wtu_cap": per_user_weekly_wtu_cap,
            "per_user_daily_answers_cap": per_user_daily_answers_cap,
            "days_to_exhaustion": days_to_exhaustion,
            "active_users": active_users_count,
            "dau": dau,
            "wau": wau,
            "mau": mau,
            "stickiness_pct": stickiness_pct,
            "licensed_seats_total": seats_total,
            "licensed_seats_assigned": seats_assigned,
            "licensed_seats_available": seats_available,
            "seat_utilization_pct": seat_util_pct,
            "dormant_seats": dormant_seats,
            "inactive_seats": dormant_seats,
            "blocked_users": blocked_users,
            "total_apps": len(filtered_engines),
            "total_requests": total_requests,
            "total_conversations": int(dau_wau_mau.get("total_conversations") or 0),
            "total_errors": total_errors,
            "error_rate_pct": error_rate_pct,
            "input_tokens": total_input,
            "cached_tokens": total_cached,
            "output_tokens": total_output,
            "thinking_tokens": total_thinking,
            "total_tokens": total_tokens,
            "total_wtu_period": total_wtu_period,
            "cache_hit_pct": cache_hit_pct,
            "est_cost_usd": est_cost_usd,
            "cache_savings_usd": cache_savings_usd,
            "billing_gross_usd": billing["gross_usd"],
            "billing_net_usd": billing["net_usd"],
            "cost_per_active_user": cost_per_active_user,
            "tokens_per_active_user": tokens_per_active_user,
        },
        "quotas": {
            "wtu_pools": wtu_pools_grouped,
            "feature_pools": feature_pools_grouped,
            "per_user_weekly_wtu_cap": per_user_weekly_wtu_cap,
            "per_user_daily_answers_cap": per_user_daily_answers_cap,
            "org_weekly_wtu_limit": org_wtu_limit,
            "org_weekly_wtu_used": org_wtu_used,
            "org_weekly_wtu_remaining": org_wtu_remaining,
            "org_weekly_wtu_pct_remaining": org_wtu_pct_remaining,
            "days_to_exhaustion": days_to_exhaustion,
        },
        "licenses": {
            "seats_total": seats_total,
            "seats_assigned": seats_assigned,
            "seats_available": seats_available,
            "seat_utilization_pct": seat_util_pct,
            "dormant_seats": dormant_seats,
            "inactive_seats": dormant_seats,
            "blocked_users": blocked_users,
            "configs": [lc for lc in active_lcs if lc["used_count"] > 0 or not lc["free_trial"]],
            "roster": license_roster,
        },
        "daily_trend": daily_rows,
        "heatmap": heatmap_rows,
        "users": enriched_users,
        "models": model_rows,
        "apps": enriched_apps,
        "agents": agent_rows,
        "connectors": connector_rows,
        "projects": projects_list,
        "billing": billing,
        "insights": insights,
        "filter_options": {
            "projects": opt_projects,
            "locations": opt_locations,
            "engines": [{"id": eid, "label": engine_name_map.get(eid, eid)} for eid in opt_engines],
            "models": opt_models,
            "agents": opt_agents,
        },
    }


# ---------------------------------------------------------------------------
# FastAPI Application & Security Middleware
# ---------------------------------------------------------------------------
def _with_viewer_email(payload: dict[str, Any], viewer_email: str) -> dict[str, Any]:
    """Return a shallow copy of a cached dashboard payload with the caller's viewer_email injected."""
    meta = dict(payload.get("meta") or {})
    meta["viewer_email"] = viewer_email
    return {**payload, "meta": meta}


def _get_or_compute_dashboard(
    days: int,
    project: str,
    location: str,
    engine: str,
    model: str,
    agent: str,
    viewer_email: str = "",
) -> dict[str, Any]:
    """Single-flight cached dashboard loader so concurrent requests & startup pre-warm share 1 BigQuery job."""
    cache_key = f"{days}|{project}|{location}|{engine}|{model}|{agent}"
    waits = 0
    while True:
        now = time.time()
        with _dashboard_cache_lock:
            hit = _dashboard_cache.get(cache_key)
            if hit and (now - hit[0]) < DASHBOARD_CACHE_TTL_SEC:
                return _with_viewer_email(hit[1], viewer_email)
            inflight_ev = _dashboard_inflight.get(cache_key)
            if inflight_ev is None:
                inflight_ev = threading.Event()
                _dashboard_inflight[cache_key] = inflight_ev
                is_owner = True
            else:
                is_owner = False

        if not is_owner:
            if not inflight_ev.wait(timeout=30.0):
                waits += 1
                if waits >= 2:
                    raise HTTPException(status_code=504, detail="Dashboard telemetry query timed out.")
            continue

        try:
            # Cache viewer-agnostic payload to prevent cross-user viewer_email leakage
            payload = _build_dashboard_payload(
                days=days,
                project=project,
                location=location,
                engine=engine,
                model=model,
                agent=agent,
                viewer_email="",
            )
            with _dashboard_cache_lock:
                _cache_put(
                    _dashboard_cache,
                    cache_key,
                    payload,
                    DASHBOARD_CACHE_MAX_ENTRIES,
                    DASHBOARD_CACHE_TTL_SEC,
                )
            return _with_viewer_email(payload, viewer_email)
        finally:
            with _dashboard_cache_lock:
                _dashboard_inflight.pop(cache_key, None)
            inflight_ev.set()


def _prewarm_default_dashboard() -> None:
    """Warm BigQuery client and default 30D dashboard cache in the background right on container startup."""
    try:
        _get_or_compute_dashboard(
            days=30, project="ALL", location="ALL", engine="ALL", model="ALL", agent="ALL"
        )
        logger.info("Startup pre-warm complete for default 30D dashboard.")
    except Exception as exc:
        logger.debug("Startup pre-warm skipped: %s", exc)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    if IS_CLOUD_RUN:
        threading.Thread(target=_prewarm_default_dashboard, daemon=True).start()
    yield


app = FastAPI(
    title="Gemini Enterprise Organization Usage & Token Pools Dashboard",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=_lifespan,
)


def _attach_security_headers(resp: Any, path: str) -> Any:
    for hk, hv in SECURITY_HEADERS.items():
        resp.headers[hk] = hv
    if path.startswith("/assets/"):
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    else:
        resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        resp.headers["Pragma"] = "no-cache"
    return resp


@app.exception_handler(Exception)
async def global_safe_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s", request.url.path)
    return _attach_security_headers(
        JSONResponse({"detail": "Internal server error."}, status_code=500),
        request.url.path,
    )


def _try_acquire_sync_slot(rate_key: str) -> tuple[bool, str]:
    """Atomically check & reserve both the global sync cooldown and per-client sync quota."""
    global _global_sync_ts
    now = time.monotonic()
    with _rate_lock:
        if _global_sync_ts > 0.0 and (now - _global_sync_ts) < GLOBAL_SYNC_COOLDOWN_SEC:
            return False, "Sync cooldown active. Please wait a few seconds."
        if len(_sync_buckets) > 4096:
            expired = [k for k, dq in _sync_buckets.items() if not dq or (now - dq[-1]) > 300]
            for k in expired:
                del _sync_buckets[k]
        dq = _sync_buckets[rate_key]
        while dq and (now - dq[0]) > 300:
            dq.popleft()
        if len(dq) >= 3:
            return False, "Sync rate limit exceeded. Please wait before syncing again."
        dq.append(now)
        _global_sync_ts = now
        return True, ""


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    path = request.url.path

    # Enforce strict HTTP method allowlist
    if request.method not in ("GET", "POST", "HEAD", "OPTIONS"):
        return _attach_security_headers(
            JSONResponse({"detail": "Method not allowed."}, status_code=405),
            path,
        )

    if path == "/api/health" and request.method in ("GET", "HEAD"):
        return _attach_security_headers(
            JSONResponse({"status": "ok", "service": "gemini-enterprise-org-dashboard"}),
            path,
        )

    # Verify cryptographic IAP JWT / optional bearer token
    try:
        viewer_email = verify_iap_assertion(request)
    except HTTPException as auth_exc:
        return _attach_security_headers(
            JSONResponse({"detail": auth_exc.detail}, status_code=auth_exc.status_code),
            path,
        )

    client_ip = _extract_client_ip(request)
    rate_key = f"{viewer_email}:{client_ip}"

    if path.startswith("/api/"):
        if request.headers.get("x-requested-with") != "GeminiEnterpriseDashboard":
            return _attach_security_headers(
                JSONResponse({"detail": "Missing required security header."}, status_code=403),
                path,
            )

        # Anti-CSRF: block cross-site browser requests
        sec_fetch_site = request.headers.get("sec-fetch-site", "").lower()
        if sec_fetch_site and sec_fetch_site not in ("same-origin", "none"):
            return _attach_security_headers(
                JSONResponse({"detail": "Cross-site API requests are forbidden."}, status_code=403),
                path,
            )

        if request.method == "POST":
            origin = request.headers.get("origin", "").strip()
            referer = request.headers.get("referer", "").strip()
            host = request.headers.get("host", "").strip().lower()
            check_url = origin or referer
            if check_url and host:
                parsed = urlparse(check_url)
                if parsed.scheme not in ("http", "https") or parsed.netloc.lower() != host:
                    return _attach_security_headers(
                        JSONResponse({"detail": "Origin mismatch."}, status_code=403),
                        path,
                    )

            # Only /api/sync accepts POST; reject other POST /api/* routes before consuming global sync cooldown
            if path != "/api/sync":
                return _attach_security_headers(
                    JSONResponse({"detail": "Not found."}, status_code=404),
                    path,
                )

            ok, msg = _try_acquire_sync_slot(rate_key)
            if not ok:
                return _attach_security_headers(
                    JSONResponse({"detail": msg}, status_code=429),
                    path,
                )
        else:
            if not _check_rate_limit(_read_buckets, rate_key, limit=45, window_sec=60):
                return _attach_security_headers(
                    JSONResponse({"detail": "Rate limit exceeded. Please retry shortly."}, status_code=429),
                    path,
                )

    request.state.viewer_email = viewer_email
    response = await call_next(request)
    return _attach_security_headers(response, path)


@app.get("/api/health")
def api_health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "gemini-enterprise-org-dashboard",
    }


@app.get("/api/dashboard")
def api_dashboard(
    request: Request,
    days: int = Query(default=30, ge=1, le=90),
    project: str = Query(default="ALL"),
    location: str = Query(default="ALL"),
    engine: str = Query(default="ALL"),
    model: str = Query(default="ALL"),
    agent: str = Query(default="ALL"),
) -> dict[str, Any]:
    p = _validate_filter(project)
    loc = _validate_filter(location)
    eng = _validate_filter(engine)
    mod = _validate_filter(model)
    ag = _validate_filter(agent)

    return _get_or_compute_dashboard(
        days=days,
        project=p,
        location=loc,
        engine=eng,
        model=mod,
        agent=ag,
        viewer_email=getattr(request.state, "viewer_email", ""),
    )


@app.get("/api/users/{email}")
def api_user_detail(
    email: str,
    days: int = Query(default=30, ge=1, le=90),
    project: str = Query(default="ALL"),
    location: str = Query(default="ALL"),
) -> dict[str, Any]:
    em = email.strip().lower()
    if em != "unattributed" and not is_valid_email(em):
        raise HTTPException(status_code=400, detail="Invalid user email parameter.")
    p = _validate_filter(project)
    loc = _validate_filter(location)

    detail_key = f"{em}|{days}|{p}|{loc}"
    now = time.time()
    with _user_detail_cache_lock:
        hit = _user_detail_cache.get(detail_key)
        if hit and (now - hit[0]) < USER_DETAIL_CACHE_TTL_SEC:
            return hit[1]

    bq = _get_bq()
    host_proj = GCP_PROJECT_ID or bq.project
    view_fqn = f"`{host_proj}.{MONITORING_DATASET}.v_ge_events`"
    params: list[bigquery.ScalarQueryParameter] = [
        bigquery.ScalarQueryParameter("email", "STRING", em),
        bigquery.ScalarQueryParameter("days", "INT64", days),
        bigquery.ScalarQueryParameter("tz", "STRING", ORG_TIMEZONE),
    ]
    extra_clauses: list[str] = []
    if p != "ALL":
        extra_clauses.append("AND project_id = @project")
        params.append(bigquery.ScalarQueryParameter("project", "STRING", p))
    if loc != "ALL":
        extra_clauses.append("AND location = @location")
        params.append(bigquery.ScalarQueryParameter("location", "STRING", loc))
    extra_sql = "\n        ".join(extra_clauses)

    daily: list[dict[str, Any]] = []
    models: list[dict[str, Any]] = []
    apps: list[dict[str, Any]] = []
    conversations: list[dict[str, Any]] = []

    consolidated_user_sql = f"""
    WITH u_events AS (
      SELECT
        event_ts, project_id, location, engine_id, model_id, agent_name,
        conversation_id, trace_id, input_tokens, cached_tokens, output_tokens,
        thinking_tokens, total_tokens, wtu_estimate, est_cost_usd
      FROM {view_fqn}
      WHERE user_email = @email
        AND event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
        AND event_source != 'connector_activity'
        {extra_sql}
    )
    SELECT
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(day, requests, total_tokens, wtu_burn, est_cost_usd) ORDER BY day ASC)
        FROM (
          SELECT
            FORMAT_DATE('%Y-%m-%d', DATE(event_ts, @tz)) AS day,
            COUNT(*) AS requests,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_burn,
            ROUND(SUM(est_cost_usd), 4) AS est_cost_usd
          FROM u_events
          GROUP BY 1
        )
      )) AS daily_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(model_id, requests, total_tokens, wtu_burn) ORDER BY total_tokens DESC, requests DESC LIMIT 10)
        FROM (
          SELECT
            COALESCE(NULLIF(model_id, ''), 'auto') AS model_id,
            COUNT(*) AS requests,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_burn
          FROM u_events
          GROUP BY 1
        )
      )) AS models_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(project_id, location, engine_id, requests, total_tokens) ORDER BY requests DESC LIMIT 10)
        FROM (
          SELECT
            project_id,
            location,
            engine_id,
            COUNT(*) AS requests,
            SUM(total_tokens) AS total_tokens
          FROM u_events
          GROUP BY 1, 2, 3
        )
      )) AS apps_json,
      TO_JSON_STRING((
        SELECT ARRAY_AGG(STRUCT(
          session_id, project_id, engine_id, model_id, agent_name,
          turns, input_tokens, cached_tokens, output_tokens,
          thinking_tokens, total_tokens, wtu_burn, last_ts
        ) ORDER BY last_ts DESC LIMIT 20)
        FROM (
          SELECT
            COALESCE(NULLIF(conversation_id, ''), trace_id) AS session_id,
            ANY_VALUE(project_id) AS project_id,
            ANY_VALUE(engine_id) AS engine_id,
            ANY_VALUE(model_id) AS model_id,
            ANY_VALUE(agent_name) AS agent_name,
            COUNT(*) AS turns,
            SUM(input_tokens) AS input_tokens,
            SUM(cached_tokens) AS cached_tokens,
            SUM(output_tokens) AS output_tokens,
            SUM(thinking_tokens) AS thinking_tokens,
            SUM(total_tokens) AS total_tokens,
            SUM(wtu_estimate) AS wtu_burn,
            FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', MAX(event_ts)) AS last_ts
          FROM u_events
          GROUP BY 1
        )
      )) AS conversations_json
    """

    try:
        rows = _run_bq(consolidated_user_sql, params)
        if rows:
            daily = _parse_json_list(rows[0].get("daily_json"))
            models = _parse_json_list(rows[0].get("models_json"))
            apps = _parse_json_list(rows[0].get("apps_json"))
            conversations = _parse_json_list(rows[0].get("conversations_json"))
    except Exception as exc:
        logger.warning("User drilldown query failed for %s: %s", em, exc)

    live = _get_live_quotas_and_licenses(force=False)
    engine_name_map = {e["engine_id"]: e["display_name"] for e in live.get("engines", [])}
    for a in apps:
        a["display_name"] = engine_name_map.get(a["engine_id"], a["engine_id"])
    for c in conversations:
        c["app_name"] = engine_name_map.get(c["engine_id"], c["engine_id"])
    user_lcs = [
        ul for ul in live.get("user_licenses", [])
        if ul.get("user_email") == em
        and (p == "ALL" or ul.get("project_id") == p)
        and (loc == "ALL" or ul.get("location") == loc)
    ]

    result = {
        "user_email": em,
        "days": days,
        "licenses": user_lcs,
        "daily": daily,
        "models": models,
        "apps": apps,
        "conversations": conversations,
    }
    with _user_detail_cache_lock:
        _cache_put(
            _user_detail_cache,
            detail_key,
            result,
            USER_DETAIL_CACHE_MAX_ENTRIES,
            USER_DETAIL_CACHE_TTL_SEC,
        )
    return result


@app.post("/api/sync")
def api_sync(
    request: Request,
    days: int = Query(default=30, ge=1, le=90),
    project: str = Query(default="ALL"),
    location: str = Query(default="ALL"),
    engine: str = Query(default="ALL"),
    model: str = Query(default="ALL"),
    agent: str = Query(default="ALL"),
) -> dict[str, Any]:
    p = _validate_filter(project)
    loc = _validate_filter(location)
    eng = _validate_filter(engine)
    mod = _validate_filter(model)
    ag = _validate_filter(agent)

    bq = _get_bq()
    host_proj = GCP_PROJECT_ID or bq.project
    headers = _get_auth_headers()
    projects = discover_accessible_projects(headers, ORG_PROJECTS, host_proj)

    sync_res = sync_recent_ge_logs_to_bigquery(
        bq=bq,
        host_project=host_proj,
        dataset_id=MONITORING_DATASET,
        headers=headers,
        projects=projects,
        days=min(days, 30),
    )

    with _dashboard_cache_lock:
        _dashboard_cache.clear()
    with _billing_cache_lock:
        _billing_cache.clear()
    with _user_detail_cache_lock:
        _user_detail_cache.clear()

    dashboard = _build_dashboard_payload(
        days=days,
        project=p,
        location=loc,
        engine=eng,
        model=mod,
        agent=ag,
        viewer_email=getattr(request.state, "viewer_email", ""),
        force_live=True,
    )
    return {
        "synced_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "delta_logs_ingested": sync_res.get("new_rows_ingested", 0),
        "scanned_projects": sync_res.get("scanned_projects", 0),
        "dashboard": dashboard,
    }


# ---------------------------------------------------------------------------
# Static Frontend SPA Serving
# ---------------------------------------------------------------------------
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    decoded = unquote(full_path or "").strip()
    lower = decoded.lower()
    # Explicitly block scanner probes, dotfiles, source maps, traversal & template tokens with 404
    if (
        lower.startswith("api/")
        or lower in ("openapi.json", "swagger.json", "api-docs", "docs", "redoc")
        or any(seg.startswith(".") for seg in lower.split("/") if seg)
        or any(tok in decoded for tok in ("..", "{", "}", "\\", "%00"))
        or lower.endswith(_BLOCKED_PROBE_EXTS)
    ):
        raise HTTPException(status_code=404, detail="Not found.")
    index_file = FRONTEND_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return JSONResponse({"status": "running", "detail": "Frontend dist not built yet."})
