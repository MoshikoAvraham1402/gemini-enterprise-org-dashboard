"""Unit & security tests for Gemini Enterprise telemetry extractors, WTU calculation, trace merging, and defense-in-depth controls."""
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.ge_utils import (
    compute_wtu,
    extract_connector_metadata,
    extract_inference_detail_metadata,
    extract_user_activity_metadata,
    merge_trace_events,
    parse_engine_path,
)
from backend.main import app


def test_parse_engine_path():
    p, loc, eng = parse_engine_path(
        "projects/123456789012/locations/global/collections/default_collection/engines/demo-app_1000000000001/assistants/default_assistant"
    )
    assert p == "123456789012"
    assert loc == "global"
    assert eng == "demo-app_1000000000001"


def test_compute_wtu():
    assert compute_wtu(100_000, 80_000, 2_000, 1_000) == 40_000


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
                "modelInfo": {"model": "gemini-3.5-flash", "modelSelectionMode": "MODEL_SELECTION_MODE_AUTO"},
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
    assert inf_row["model_id"] == "gemini-3.5-flash"
    assert inf_row["conversation_id"] == "conv-999"

    conn_row = next(r for r in merged if r["event_source"] == "connector_activity")
    assert conn_row["user_email"] == "alice@acme.example"
    assert conn_row["connector_type"] == "crm"
    assert conn_row["is_error"] is True


def test_api_security_headers_and_health():
    client = TestClient(app)
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"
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
