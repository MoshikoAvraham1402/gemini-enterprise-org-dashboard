"""Unit & security tests for Gemini Enterprise telemetry extractors, WTU calculation, trace merging, IAP JWT cryptography, and defense-in-depth controls."""
from __future__ import annotations

import base64
import json
import time
from typing import Any
from unittest.mock import MagicMock

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from google.auth import jwt as gauth_jwt
from google.auth.crypt import es256

import backend.main as main_mod
from backend.ge_collector import _aggregate_series_points
from backend.ge_utils import (
    compute_wtu,
    extract_connector_metadata,
    extract_inference_detail_metadata,
    extract_user_activity_metadata,
    merge_trace_events,
    parse_engine_path,
    safe_int,
)
from backend.main import app


def _make_es256_keypair(kid: str = "test-kid-1") -> tuple[es256.ES256Signer, dict[str, str]]:
    priv = ec.generate_private_key(ec.SECP256R1())
    priv_pem = priv.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    pub_pem = priv.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    return es256.ES256Signer.from_string(priv_pem, key_id=kid), {kid: pub_pem}


def _sign_iap_jwt(signer: es256.ES256Signer, claims: dict[str, Any]) -> str:
    raw = gauth_jwt.encode(signer, claims)
    return raw.decode("utf-8") if isinstance(raw, bytes) else raw


def test_parse_engine_path():
    p, loc, eng = parse_engine_path(
        "projects/123456789012/locations/global/collections/default_collection/engines/demo-app_1000000000001/assistants/default_assistant"
    )
    assert p == "123456789012"
    assert loc == "global"
    assert eng == "demo-app_1000000000001"


def test_compute_wtu_and_safe_int():
    assert compute_wtu(100_000, 80_000, 2_000, 1_000) == 40_000
    assert safe_int("42.7") == 43
    assert safe_int("not-a-number", 7) == 7
    assert safe_int(None, 5) == 5


def test_privacy_extractors_and_trace_merge():
    ua_entry = {
        "insertId": "ua-1",
        "trace": "projects/acme-demo-project/traces/abc123",
        "timestamp": "2026-11-18T07:04:16Z",
        "severity": "INFO",
        "resource": {"labels": {"project_id": "acme-demo-project", "location": "global", "method": "StreamAssist"}},
        "jsonPayload": {
            "userIamPrincipal": "Alice@Acme.Example",
            "serviceTextReply": "TOP SECRET REPLY THAT MUST NEVER BE STORED",
            "request": {
                "query": {"text": "TOP SECRET PROMPT THAT MUST NEVER BE STORED"},
                "name": "projects/123456789012/locations/global/collections/default_collection/engines/demo-app_1000000000001",
            },
            "response": {
                "modelInfo": {"model": "gemini-4-neon", "modelSelectionMode": "MODEL_SELECTION_MODE_AUTO"},
                "agentInfo": {"agent": "workflow_summary_agent"},
            },
        },
    }
    inf_entry = {
        "insertId": "inf-1",
        "trace": "abc123",
        "timestamp": "2026-11-18T07:04:17Z",
        "severity": "INFO",
        "resource": {
            "labels": {
                "resource_container": "123456789012",
                "location": "global",
                "engine_id": "demo-app_1000000000001",
                "agent_id": "core_assistant",
            }
        },
        "jsonPayload": {
            "gen_ai.conversation.id": "conv-999",
            "gen_ai.agent.name": "root_agent",
            "gen_ai.usage.input_tokens": 104968,
            "gen_ai.usage.cache_read.input_tokens": 101712,
            "gen_ai.usage.output_tokens": 3689,
            "gen_ai.usage.reasoning.output_tokens": 1870,
        },
    }
    conn_entry = {
        "insertId": "conn-1",
        "trace": "abc123",
        "timestamp": "2026-11-18T07:04:16Z",
        "severity": "ERROR",
        "resource": {"labels": {"location": "global", "connector_id": "crm-connector_123"}},
        "jsonPayload": {
            "dataConnectorInfo": {"agent": "root_agent", "tool": "crm__get_account", "connectorType": "crm"},
            "message": "secret error detail",
        },
    }

    ua = extract_user_activity_metadata(ua_entry, "acme-demo-project")
    inf = extract_inference_detail_metadata(inf_entry, "acme-demo-project")
    conn = extract_connector_metadata(conn_entry, "acme-demo-project")

    assert "TOP SECRET" not in str(ua)
    assert ua["user_email"] == "alice@acme.example"
    assert inf["total_tokens"] == 104968 + 3689 + 1870

    merged = merge_trace_events([ua], [inf], [conn])
    assert len(merged) == 2
    inf_row = next(r for r in merged if r["event_source"] == "inference_detail")
    assert inf_row["user_email"] == "alice@acme.example"
    assert inf_row["model_id"] == "gemini-4-neon"
    assert inf_row["conversation_id"] == "conv-999"

    conn_row = next(r for r in merged if r["event_source"] == "connector_activity")
    assert conn_row["user_email"] == "alice@acme.example"
    assert conn_row["connector_type"] == "crm"
    assert conn_row["is_error"] is True


def test_merge_trace_events_does_not_clobber_email_with_second_event():
    ua1 = {
        "insert_id": "ua-a",
        "trace_id": "t-merge",
        "event_ts": "2026-11-18T07:04:16Z",
        "user_email": "alice@acme.example",
        "model_id": "auto",
        "model_provider": "Google",
        "engine_id": "eng-1",
        "model_selection_mode": "",
        "data_source_mode": "",
        "is_error": False,
        "event_source": "user_activity",
    }
    ua2 = {
        "insert_id": "ua-b",
        "trace_id": "t-merge",
        "event_ts": "2026-11-18T07:04:17Z",
        "user_email": "unattributed",
        "model_id": "gemini-4-hydrogen",
        "model_provider": "Google",
        "engine_id": "default_engine",
        "model_selection_mode": "AUTO",
        "data_source_mode": "",
        "is_error": False,
        "event_source": "user_activity",
    }
    inf = {
        "insert_id": "inf-m",
        "trace_id": "t-merge",
        "event_ts": "2026-11-18T07:04:18Z",
        "user_email": "unattributed",
        "model_id": "auto",
        "model_provider": "Google",
        "engine_id": "default_engine",
        "model_selection_mode": "",
        "data_source_mode": "",
        "is_error": False,
        "event_source": "inference_detail",
    }
    merged = merge_trace_events([ua1, ua2], [inf], [])
    assert len(merged) == 1
    assert merged[0]["user_email"] == "alice@acme.example"
    assert merged[0]["model_id"] == "gemini-4-hydrogen"
    assert merged[0]["engine_id"] == "eng-1"


def test_malformed_log_fields_do_not_crash_extractors():
    bad_inf = {
        "insertId": "inf-bad",
        "trace": "t-bad",
        "timestamp": "2026-11-18T07:04:17Z",
        "jsonPayload": {
            "gen_ai.usage.input_tokens": "invalid",
            "gen_ai.usage.output_tokens": "15.6",
            "gen_ai.usage.reasoning.output_tokens": None,
        },
    }
    rec = extract_inference_detail_metadata(bad_inf, "demo-proj")
    assert rec["input_tokens"] == 0
    assert rec["output_tokens"] == 16
    assert rec["total_tokens"] == 16


def test_monitoring_series_aggregation_kinds():
    # Points arrive newest-first from Cloud Monitoring v3
    gauge_pts = [
        {"value": {"int64Value": "420"}, "interval": {"endTime": "2026-11-18T02:00:00Z"}},
        {"value": {"int64Value": "100"}, "interval": {"endTime": "2026-11-18T01:00:00Z"}},
    ]
    assert _aggregate_series_points("GAUGE", gauge_pts) == 420

    delta_pts = [
        {"value": {"int64Value": "30"}},
        {"value": {"int64Value": "20"}},
        {"value": {"int64Value": "10"}},
    ]
    assert _aggregate_series_points("DELTA", delta_pts) == 60

    # Cumulative without reset: oldest=100 -> 150 -> newest=220 => net delta 120 (not 470!)
    cum_pts = [
        {"value": {"int64Value": "220"}, "interval": {"startTime": "2026-11-18T00:00:00Z"}},
        {"value": {"int64Value": "150"}, "interval": {"startTime": "2026-11-18T00:00:00Z"}},
        {"value": {"int64Value": "100"}, "interval": {"startTime": "2026-11-18T00:00:00Z"}},
    ]
    assert _aggregate_series_points("CUMULATIVE", cum_pts) == 120

    # Cumulative with counter reset: 100 -> 150 (+50), then reset to 40 (+40) -> 60 (+20) => 110
    cum_reset_pts = [
        {"value": {"int64Value": "60"}, "interval": {"startTime": "2026-11-18T02:00:00Z"}},
        {"value": {"int64Value": "40"}, "interval": {"startTime": "2026-11-18T02:00:00Z"}},
        {"value": {"int64Value": "150"}, "interval": {"startTime": "2026-11-18T00:00:00Z"}},
        {"value": {"int64Value": "100"}, "interval": {"startTime": "2026-11-18T00:00:00Z"}},
    ]
    assert _aggregate_series_points("CUMULATIVE", cum_reset_pts) == 110


def test_api_security_headers_and_health():
    client = TestClient(app)
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"
    assert "project_id" not in r_health.json()
    assert r_health.headers.get("x-frame-options") == "DENY"
    assert r_health.headers.get("cross-origin-opener-policy") == "same-origin"
    assert r_health.headers.get("cross-origin-resource-policy") == "same-origin"
    assert "no-store" in r_health.headers.get("cache-control", "")
    csp = r_health.headers.get("content-security-policy", "")
    assert "script-src 'self';" in csp
    assert "object-src 'none'" in csp


def test_csrf_method_probe_and_sqli_defenses():
    client = TestClient(app)

    # Missing security header
    assert client.get("/api/dashboard").status_code == 403

    # Cross-site browser request blocked
    r_cs = client.get(
        "/api/dashboard",
        headers={"X-Requested-With": "GeminiEnterpriseDashboard", "Sec-Fetch-Site": "cross-site"},
    )
    assert r_cs.status_code == 403

    # Cross-origin POST /api/sync blocked
    r_orig = client.post(
        "/api/sync",
        headers={
            "X-Requested-With": "GeminiEnterpriseDashboard",
            "Origin": "https://evil.example.com",
            "Host": "gemini-enterprise-dashboard.example.run.app",
        },
    )
    assert r_orig.status_code == 403

    # Unknown POST /api/* returns 404 and MUST NOT consume global sync cooldown
    main_mod._global_sync_ts = 0.0
    r_unknown_post = client.post(
        "/api/does-not-exist",
        headers={"X-Requested-With": "GeminiEnterpriseDashboard"},
    )
    assert r_unknown_post.status_code == 404
    assert main_mod._global_sync_ts == 0.0

    # Invalid IAP JWT rejected cryptographically
    r_jwt = client.get(
        "/api/dashboard",
        headers={
            "X-Requested-With": "GeminiEnterpriseDashboard",
            "X-Goog-IAP-JWT-Assertion": "not.a.valid.jwt",
        },
    )
    assert r_jwt.status_code == 401

    # Disallowed HTTP method blocked
    assert client.delete("/api/dashboard", headers={"X-Requested-With": "GeminiEnterpriseDashboard"}).status_code == 405

    # SQL injection / invalid filter rejected with 400
    r_sqli = client.get(
        "/api/dashboard?project=acme' OR '1'='1",
        headers={"X-Requested-With": "GeminiEnterpriseDashboard"},
    )
    assert r_sqli.status_code == 400

    # Scanner probes & dotfiles return 404
    for probe in ("/.env", "/.git/config", "/openapi.json", "/swagger.json", "/wp-login.php", "/%7Bfull_path%7D"):
        assert client.get(probe).status_code == 404, f"Expected 404 for {probe}"


def test_iap_es256_verification_and_audience_replay_defenses(monkeypatch):
    signer, certs = _make_es256_keypair("kid-es256")
    monkeypatch.setattr(main_mod, "_get_iap_certs", lambda force_refresh=False: certs)
    monkeypatch.setattr(main_mod, "GCP_PROJECT_NUMBER", "123456789012")
    monkeypatch.setattr(main_mod, "GCP_PROJECT_ID", "acme-host")
    monkeypatch.setattr(main_mod, "GCP_REGION", "us-central1")
    monkeypatch.setattr(main_mod, "SERVICE_NAME", "gemini-enterprise-dashboard")
    monkeypatch.setattr(main_mod, "EXPLICIT_IAP_AUDIENCE", "")
    monkeypatch.setattr(main_mod, "GCP_ORG_DOMAIN", "acme.example")
    monkeypatch.setattr(main_mod, "REQUIRE_IAP_AUTH", True)
    monkeypatch.setattr(main_mod, "IS_CLOUD_RUN", False)
    monkeypatch.setattr(main_mod, "DASHBOARD_AUTH_TOKEN", "")
    monkeypatch.setattr(
        main_mod,
        "_get_or_compute_dashboard",
        lambda **kw: {"meta": {"viewer_email": kw.get("viewer_email", "")}},
    )

    client = TestClient(app)
    hdrs = {"X-Requested-With": "GeminiEnterpriseDashboard"}
    now = int(time.time())
    valid_aud = "/projects/123456789012/locations/us-central1/services/gemini-enterprise-dashboard"

    # 1. REQUIRE_IAP_AUTH=true MUST fail closed even when IS_CLOUD_RUN is False
    assert client.get("/api/dashboard", headers=hdrs).status_code == 401

    # 2. Valid ES256 IAP JWT succeeds and extracts viewer_email
    good_tok = _sign_iap_jwt(
        signer,
        {
            "iss": "https://cloud.google.com/iap",
            "aud": valid_aud,
            "email": "Alice@Acme.Example",
            "iat": now - 5,
            "exp": now + 300,
        },
    )
    r_ok = client.get("/api/dashboard", headers={**hdrs, "X-Goog-IAP-JWT-Assertion": good_tok})
    assert r_ok.status_code == 200
    assert r_ok.json()["meta"]["viewer_email"] == "alice@acme.example"

    # 3. Cross-service replay in SAME project MUST be rejected (403)
    same_proj_other_svc = _sign_iap_jwt(
        signer,
        {
            "iss": "https://cloud.google.com/iap",
            "aud": "/projects/123456789012/locations/us-central1/services/other-public-app",
            "email": "alice@acme.example",
            "iat": now - 5,
            "exp": now + 300,
        },
    )
    assert client.get("/api/dashboard", headers={**hdrs, "X-Goog-IAP-JWT-Assertion": same_proj_other_svc}).status_code == 403

    # 4. Cross-project replay with SAME service name MUST be rejected (403)
    other_proj_same_svc = _sign_iap_jwt(
        signer,
        {
            "iss": "https://cloud.google.com/iap",
            "aud": "/projects/999999999999/locations/us-central1/services/gemini-enterprise-dashboard",
            "email": "alice@acme.example",
            "iat": now - 5,
            "exp": now + 300,
        },
    )
    assert client.get("/api/dashboard", headers={**hdrs, "X-Goog-IAP-JWT-Assertion": other_proj_same_svc}).status_code == 403

    # 5. Wrong org domain MUST be rejected (403)
    wrong_domain = _sign_iap_jwt(
        signer,
        {
            "iss": "https://cloud.google.com/iap",
            "aud": valid_aud,
            "email": "attacker@evil.example",
            "iat": now - 5,
            "exp": now + 300,
        },
    )
    assert client.get("/api/dashboard", headers={**hdrs, "X-Goog-IAP-JWT-Assertion": wrong_domain}).status_code == 403

    # 6. Expired token MUST be rejected (401)
    expired_tok = _sign_iap_jwt(
        signer,
        {
            "iss": "https://cloud.google.com/iap",
            "aud": valid_aud,
            "email": "alice@acme.example",
            "iat": now - 600,
            "exp": now - 60,
        },
    )
    assert client.get("/api/dashboard", headers={**hdrs, "X-Goog-IAP-JWT-Assertion": expired_tok}).status_code == 401

    # 7. alg=none token MUST be rejected (401)
    h_b64 = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
    p_b64 = base64.urlsafe_b64encode(
        json.dumps({"iss": "https://cloud.google.com/iap", "aud": valid_aud, "email": "alice@acme.example", "iat": now, "exp": now + 300}).encode()
    ).rstrip(b"=").decode()
    none_tok = f"{h_b64}.{p_b64}."
    assert client.get("/api/dashboard", headers={**hdrs, "X-Goog-IAP-JWT-Assertion": none_tok}).status_code == 401

    # 8. Bearer token fallback works when no IAP header is present
    monkeypatch.setattr(main_mod, "DASHBOARD_AUTH_TOKEN", "s3cr3t-automation-token")
    assert client.get("/api/dashboard", headers={**hdrs, "Authorization": "Bearer wrong"}).status_code == 401
    r_bearer = client.get("/api/dashboard", headers={**hdrs, "Authorization": "Bearer s3cr3t-automation-token"})
    assert r_bearer.status_code == 200


def test_dashboard_cache_isolates_viewer_email(monkeypatch):
    main_mod._dashboard_cache.clear()
    calls = {"n": 0}

    def _fake_build(**kwargs):
        calls["n"] += 1
        return {"meta": {"project_id": "demo", "viewer_email": kwargs.get("viewer_email", "")}, "kpis": {}}

    monkeypatch.setattr(main_mod, "_build_dashboard_payload", _fake_build)

    res_a = main_mod._get_or_compute_dashboard(
        days=30, project="ALL", location="ALL", engine="ALL", model="ALL", agent="ALL", viewer_email="alice@acme.example"
    )
    res_b = main_mod._get_or_compute_dashboard(
        days=30, project="ALL", location="ALL", engine="ALL", model="ALL", agent="ALL", viewer_email="bob@acme.example"
    )
    assert calls["n"] == 1
    assert res_a["meta"]["viewer_email"] == "alice@acme.example"
    assert res_b["meta"]["viewer_email"] == "bob@acme.example"


def test_harden_iam_preserves_conditional_bindings_v3(monkeypatch):
    import scripts.harden_cloud_run_security as harden

    captured: dict[str, Any] = {}

    def _fake_post(url, headers=None, json=None, timeout=15):
        resp = MagicMock()
        resp.status_code = 200
        if url.endswith(":getIamPolicy"):
            captured["get_body"] = json
            resp.json.return_value = {
                "version": 3,
                "etag": "abc",
                "bindings": [
                    {
                        "role": "roles/logging.viewer",
                        "members": ["user:temp@acme.example"],
                        "condition": {"title": "Temp", "expression": "request.time < timestamp('2027-01-01T00:00:00Z')"},
                    }
                ],
            }
        else:
            captured["set_body"] = json
            resp.json.return_value = {}
        return resp

    monkeypatch.setattr(harden.requests, "post", _fake_post)
    harden.ensure_project_roles(
        headers={"Authorization": "Bearer test"},
        project_id="acme-proj",
        sa_email="ge-dashboard-sa@acme-proj.iam.gserviceaccount.com",
        roles=("roles/logging.viewer",),
    )
    assert captured["get_body"] == {"options": {"requestedPolicyVersion": 3}}
    set_policy = captured["set_body"]["policy"]
    assert set_policy["version"] == 3
    # Conditional binding is preserved untouched, and unconditional binding is added separately
    assert len(set_policy["bindings"]) == 2
    assert any(b.get("condition") for b in set_policy["bindings"])


def test_bootstrap_bigquery_parameterized_pricing_and_live_view_sql():
    from google.cloud import bigquery
    import scripts.bootstrap_bigquery as bq_boot

    mock_bq = MagicMock()
    mock_bq.query.return_value.result.return_value = []

    bq_boot.seed_pricing_rates(mock_bq, "acme-host", "gemini_enterprise_monitoring")
    sql_arg, kwargs = mock_bq.query.call_args[0][0], mock_bq.query.call_args[1]
    assert "PARSE_JSON(@rates_json)" in sql_arg
    param_names = [p.name for p in kwargs["job_config"].query_parameters]
    assert "rates_json" in param_names

    # Verify deploy_analytical_views unions user_activity, inference_detail, and connector_activity safely
    mock_bq.reset_mock()
    fake_inf_table = MagicMock()
    fake_inf_table.schema = [
        bigquery.SchemaField("insertId", "STRING"),
        bigquery.SchemaField(
            "jsonPayload",
            "RECORD",
            fields=[
                bigquery.SchemaField("gen_ai_usage_input_tokens", "INTEGER"),
                bigquery.SchemaField("gen_ai_usage_output_tokens", "INTEGER"),
            ],
        ),
        bigquery.SchemaField("resource", "RECORD", fields=[bigquery.SchemaField("labels", "RECORD", fields=[])]),
    ]
    fake_conn_table = MagicMock()
    fake_conn_table.schema = [
        bigquery.SchemaField("jsonPayload", "RECORD", fields=[]),
        bigquery.SchemaField("resource", "RECORD", fields=[bigquery.SchemaField("labels", "RECORD", fields=[])]),
    ]

    def _get_table(fqn):
        if fqn.endswith("gen_ai_client_inference_operation_details"):
            return fake_inf_table
        if fqn.endswith("connector_activity"):
            return fake_conn_table
        return MagicMock(schema=[])

    mock_bq.get_table.side_effect = _get_table
    bq_boot.deploy_analytical_views(mock_bq, "acme-host", "gemini_enterprise_monitoring", "gemini_enterprise_raw_logs")
    view_sql = mock_bq.query.call_args[0][0]
    assert "discoveryengine_googleapis_com_gemini_enterprise_user_activity" in view_sql
    assert "discoveryengine_googleapis_com_gen_ai_client_inference_operation_details" in view_sql
    assert "discoveryengine_googleapis_com_connector_activity" in view_sql
    assert "jsonPayload.gen_ai_usage_input_tokens" in view_sql
    assert "trace_attr AS" in view_sql


def test_authorized_view_isolation_and_raw_reader_revocation(monkeypatch):
    from google.api_core.exceptions import Forbidden
    from google.cloud import bigquery
    import scripts.bootstrap_bigquery as bq_boot
    import scripts.harden_cloud_run_security as harden

    sa_email = "ge-dashboard-sa@acme-host.iam.gserviceaccount.com"
    raw_ds = bigquery.Dataset("acme-host.gemini_enterprise_raw_logs")
    raw_ds.access_entries = [
        bigquery.AccessEntry("READER", "userByEmail", sa_email),
        bigquery.AccessEntry("WRITER", "userByEmail", "sink-writer@gcp-sa-logging.iam.gserviceaccount.com"),
    ]
    mon_ds = bigquery.Dataset("acme-host.gemini_enterprise_monitoring")
    mon_ds.access_entries = []

    mock_bq = MagicMock()

    def _get_dataset(fqn):
        if fqn.endswith("gemini_enterprise_raw_logs"):
            return raw_ds
        return mon_ds

    mock_bq.get_dataset.side_effect = _get_dataset
    mock_policy = MagicMock()
    mock_policy.version = 3
    mock_policy.bindings = []
    mock_bq.get_iam_policy.return_value = mock_policy

    # 1. bootstrap_bigquery registers v_ge_events as Authorized View
    bq_boot.authorize_view_on_raw_dataset(mock_bq, "acme-host", "gemini_enterprise_monitoring", "gemini_enterprise_raw_logs")
    view_ref = {"projectId": "acme-host", "datasetId": "gemini_enterprise_monitoring", "tableId": "v_ge_events"}
    assert any(e.entity_type == "view" and e.entity_id == view_ref for e in raw_ds.access_entries)

    # 2. harden_cloud_run_security revokes direct SA READER on raw dataset while keeping Authorized View & monitoring READER
    harden.grant_bq_access(
        project_id="acme-host",
        sa_email=sa_email,
        raw_dataset="gemini_enterprise_raw_logs",
        monitoring_dataset="gemini_enterprise_monitoring",
        billing_table="",
        bq_client=mock_bq,
    )
    assert any(e.entity_type == "view" and e.entity_id == view_ref for e in raw_ds.access_entries)
    assert not any(
        e.entity_type == "userByEmail" and isinstance(e.entity_id, str) and e.entity_id.lower() == sa_email
        for e in raw_ds.access_entries
    )
    assert any(
        e.entity_type == "userByEmail" and e.entity_id == "sink-writer@gcp-sa-logging.iam.gserviceaccount.com"
        for e in raw_ds.access_entries
    )
    assert bigquery.AccessEntry("READER", "userByEmail", sa_email) in mon_ds.access_entries

    # 3. _get_sink_status reports raw_dataset_isolated=True when raw tables return Forbidden
    sink_bq = MagicMock()
    sink_bq.project = "acme-host"

    def _get_table(fqn):
        if "gemini_enterprise_raw_logs" in fqn:
            raise Forbidden("Direct raw dataset access denied by Authorized View policy")
        t = MagicMock()
        t.num_rows = 42
        t.streaming_buffer = None
        return t

    sink_bq.get_table.side_effect = _get_table
    monkeypatch.setattr(main_mod, "_get_bq", lambda: sink_bq)
    monkeypatch.setattr(main_mod, "GCP_PROJECT_ID", "acme-host")
    st = main_mod._get_sink_status()
    assert st["raw_dataset_isolated"] is True
    assert st["hist_exists"] is True
    assert st["hist_rows"] == 42


