"""Shared utilities, pricing catalog, WTU calculations, and privacy-safe log extractors for Gemini Enterprise."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
from typing import Any

_DNS_DOMAIN_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")
_ENGINE_PATH_RE = re.compile(
    r"projects/(?P<project>[^/]+)/locations/(?P<location>[^/]+)/collections/[^/]+/engines/(?P<engine>[^/]+)"
)
_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")

# Reference API token pricing rates (USD per 1M tokens) for API-equivalent valuation & Prompt Cache ROI
DEFAULT_PRICING_RATES: list[dict[str, Any]] = [
    {"model_id": "gemini-4-hydrogen", "display_name": "Gemini 4 Hydrogen", "provider": "Google", "input_usd_per_1m": 2.50, "cached_input_usd_per_1m": 0.25, "output_usd_per_1m": 15.00, "thinking_usd_per_1m": 15.00},
    {"model_id": "gemini-4-neon", "display_name": "Gemini 4 Neon", "provider": "Google", "input_usd_per_1m": 1.25, "cached_input_usd_per_1m": 0.125, "output_usd_per_1m": 10.00, "thinking_usd_per_1m": 10.00},
    {"model_id": "gemini-4-carbon", "display_name": "Gemini 4 Carbon", "provider": "Google", "input_usd_per_1m": 0.50, "cached_input_usd_per_1m": 0.05, "output_usd_per_1m": 3.00, "thinking_usd_per_1m": 3.00},
    {"model_id": "gemini-3.8-flash", "display_name": "Gemini 3.8 Flash", "provider": "Google", "input_usd_per_1m": 0.50, "cached_input_usd_per_1m": 0.05, "output_usd_per_1m": 3.00, "thinking_usd_per_1m": 3.00},
    {"model_id": "gemini-3.5-flash", "display_name": "Gemini 3.5 Flash", "provider": "Google", "input_usd_per_1m": 0.30, "cached_input_usd_per_1m": 0.03, "output_usd_per_1m": 2.50, "thinking_usd_per_1m": 2.50},
    {"model_id": "gemini-3.1-pro-preview", "display_name": "Gemini 3.1 Pro Preview", "provider": "Google", "input_usd_per_1m": 2.00, "cached_input_usd_per_1m": 0.20, "output_usd_per_1m": 12.00, "thinking_usd_per_1m": 12.00},
    {"model_id": "gemini-3.1-pro", "display_name": "Gemini 3.1 Pro", "provider": "Google", "input_usd_per_1m": 2.00, "cached_input_usd_per_1m": 0.20, "output_usd_per_1m": 12.00, "thinking_usd_per_1m": 12.00},
    {"model_id": "gemini-3.0-pro", "display_name": "Gemini 3.0 Pro", "provider": "Google", "input_usd_per_1m": 1.25, "cached_input_usd_per_1m": 0.125, "output_usd_per_1m": 10.00, "thinking_usd_per_1m": 10.00},
    {"model_id": "gemini-3.0-flash", "display_name": "Gemini 3.0 Flash", "provider": "Google", "input_usd_per_1m": 0.30, "cached_input_usd_per_1m": 0.03, "output_usd_per_1m": 2.50, "thinking_usd_per_1m": 2.50},
    {"model_id": "gemini-2.5-pro", "display_name": "Gemini 2.5 Pro", "provider": "Google", "input_usd_per_1m": 1.25, "cached_input_usd_per_1m": 0.125, "output_usd_per_1m": 10.00, "thinking_usd_per_1m": 10.00},
    {"model_id": "gemini-2.5-flash", "display_name": "Gemini 2.5 Flash", "provider": "Google", "input_usd_per_1m": 0.30, "cached_input_usd_per_1m": 0.03, "output_usd_per_1m": 2.50, "thinking_usd_per_1m": 2.50},
    {"model_id": "gemini-2.5-flash-lite", "display_name": "Gemini 2.5 Flash Lite", "provider": "Google", "input_usd_per_1m": 0.10, "cached_input_usd_per_1m": 0.01, "output_usd_per_1m": 0.40, "thinking_usd_per_1m": 0.40},
    {"model_id": "claude-opus-4-6", "display_name": "Claude Opus 4.6 (3P)", "provider": "Anthropic", "input_usd_per_1m": 5.00, "cached_input_usd_per_1m": 0.50, "output_usd_per_1m": 25.00, "thinking_usd_per_1m": 25.00},
    {"model_id": "claude-sonnet-4-6", "display_name": "Claude Sonnet 4.6 (3P)", "provider": "Anthropic", "input_usd_per_1m": 3.00, "cached_input_usd_per_1m": 0.30, "output_usd_per_1m": 15.00, "thinking_usd_per_1m": 15.00},
    {"model_id": "claude-sonnet-4-5", "display_name": "Claude Sonnet 4.5 (3P)", "provider": "Anthropic", "input_usd_per_1m": 3.00, "cached_input_usd_per_1m": 0.30, "output_usd_per_1m": 15.00, "thinking_usd_per_1m": 15.00},
    {"model_id": "auto", "display_name": "Auto-Routed Model", "provider": "Google", "input_usd_per_1m": 0.50, "cached_input_usd_per_1m": 0.05, "output_usd_per_1m": 3.00, "thinking_usd_per_1m": 3.00},
]


def is_valid_dns_domain(value: str) -> bool:
    if not value:
        return False
    return bool(_DNS_DOMAIN_RE.match(value.strip().lower()))


def is_valid_email(value: str) -> bool:
    if not value:
        return False
    return bool(_EMAIL_RE.match(value.strip()))


def infer_provider(model_id: str) -> str:
    m = (model_id or "").lower()
    if "claude" in m:
        return "Anthropic"
    if "llama" in m:
        return "Meta"
    if "mistral" in m:
        return "Mistral"
    return "Google"


def parse_engine_path(path: str) -> tuple[str, str, str]:
    """Extract (project_ref, location, engine_id) from a Discovery Engine resource name."""
    if not path:
        return "", "", ""
    m = _ENGINE_PATH_RE.search(path)
    if not m:
        return "", "", ""
    return m.group("project"), m.group("location"), m.group("engine")


def safe_int(value: Any, default: int = 0) -> int:
    """Safely coerce numeric or string log fields to int without crashing ingestion."""
    if value is None or isinstance(value, bool):
        return int(value) if isinstance(value, bool) else default
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(round(value))
    try:
        s = str(value).strip()
        if not s:
            return default
        return int(round(float(s)))
    except (TypeError, ValueError, OverflowError):
        return default


def compute_wtu(
    input_tokens: int,
    cached_tokens: int,
    output_tokens: int,
    thinking_tokens: int,
) -> int:
    """Estimate Weighted Token Units (WTUs) from raw token counts.

    Formula:
      uncached_input * 1.0 + cached_input * 0.1 + (output + thinking) * 4.0
    """
    inp = max(0, safe_int(input_tokens))
    cached = min(inp, max(0, safe_int(cached_tokens)))
    uncached = max(0, inp - cached)
    out = max(0, safe_int(output_tokens))
    think = max(0, safe_int(thinking_tokens))
    return int(round(uncached + (cached * 0.1) + ((out + think) * 4.0)))


def extract_trace_id(entry: dict[str, Any]) -> str:
    raw = str(entry.get("trace") or "").strip()
    if "/" in raw:
        return raw.rsplit("/", 1)[-1]
    return raw


def clean_user_principal(raw: str | None) -> str:
    val = (raw or "").strip()
    if not val or val.lower() in ("<elided>", "elided", "unknown", "none"):
        return "unattributed"
    return val.lower()


def extract_user_activity_metadata(entry: dict[str, Any], project_id: str) -> dict[str, Any]:
    """Privacy-first extractor for discoveryengine.googleapis.com/gemini_enterprise_user_activity.

    Strictly extracts operational metadata only — never prompt queries, text replies, or answers.
    """
    jp = entry.get("jsonPayload") or {}
    res = entry.get("resource") or {}
    res_labels = res.get("labels") or {}
    log_meta = jp.get("logMetadata") or {}
    req = jp.get("request") or {}
    resp = jp.get("response") or {}
    model_info = resp.get("modelInfo") or {}
    agent_info = resp.get("agentInfo") or {}
    ds_info = resp.get("dataSourceInfo") or {}
    status = jp.get("status") or {}

    name_path = str(log_meta.get("name") or req.get("name") or "")
    proj_ref, parsed_loc, parsed_engine = parse_engine_path(name_path)

    location = str(res_labels.get("location") or parsed_loc or "global").strip() or "global"
    engine_id = parsed_engine or str(res_labels.get("engine_id") or "default_engine")
    method_name = str(log_meta.get("methodName") or res_labels.get("method") or "StreamAssist")
    model_id = str(model_info.get("model") or "").strip() or "auto"
    model_selection_mode = str(model_info.get("modelSelectionMode") or "").strip()
    agent_name = str(agent_info.get("agent") or "").strip() or "core_assistant"
    ds_mode = str(ds_info.get("selectionMode") or "").strip()

    status_code = safe_int(status.get("code"), 0)
    severity = str(entry.get("severity") or ("ERROR" if status_code != 0 else "INFO")).upper()
    is_error = bool(status_code != 0 or severity in ("ERROR", "CRITICAL", "ALERT"))

    return {
        "insert_id": str(entry.get("insertId") or ""),
        "trace_id": extract_trace_id(entry),
        "event_ts": str(entry.get("timestamp") or log_meta.get("timestamp") or ""),
        "project_id": str(res_labels.get("project_id") or project_id),
        "resource_container": proj_ref or str(res_labels.get("project_id") or project_id),
        "location": location,
        "engine_id": engine_id,
        "user_email": clean_user_principal(jp.get("userIamPrincipal")),
        "conversation_id": "",
        "model_id": model_id,
        "model_provider": infer_provider(model_id),
        "model_selection_mode": model_selection_mode,
        "agent_name": agent_name,
        "method_name": method_name,
        "data_source_mode": ds_mode,
        "connector_type": "",
        "tool_name": "",
        "status_code": status_code,
        "is_error": is_error,
        "input_tokens": 0,
        "cached_tokens": 0,
        "output_tokens": 0,
        "thinking_tokens": 0,
        "total_tokens": 0,
        "event_source": "user_activity",
    }


def extract_inference_detail_metadata(entry: dict[str, Any], project_id: str) -> dict[str, Any]:
    """Privacy-first extractor for discoveryengine.googleapis.com/gen_ai.client.inference.operation.details."""
    jp = entry.get("jsonPayload") or {}
    res = entry.get("resource") or {}
    res_labels = res.get("labels") or {}

    inp = max(0, safe_int(jp.get("gen_ai.usage.input_tokens"), 0))
    cached = max(0, safe_int(jp.get("gen_ai.usage.cache_read.input_tokens"), 0))
    out = max(0, safe_int(jp.get("gen_ai.usage.output_tokens"), 0))
    thinking = max(0, safe_int(jp.get("gen_ai.usage.reasoning.output_tokens"), 0))
    total = inp + out + thinking

    model_id = str(
        jp.get("gen_ai.response.model")
        or jp.get("gen_ai.request.model")
        or ""
    ).strip() or "auto"

    agent_name = str(
        jp.get("gen_ai.agent.name")
        or res_labels.get("agent_id")
        or "core_assistant"
    ).strip()

    return {
        "insert_id": str(entry.get("insertId") or ""),
        "trace_id": extract_trace_id(entry),
        "event_ts": str(entry.get("timestamp") or ""),
        "project_id": project_id,
        "resource_container": str(res_labels.get("resource_container") or project_id),
        "location": str(res_labels.get("location") or "global"),
        "engine_id": str(res_labels.get("engine_id") or "default_engine"),
        "user_email": "unattributed",
        "conversation_id": str(jp.get("gen_ai.conversation.id") or ""),
        "model_id": model_id,
        "model_provider": infer_provider(model_id),
        "model_selection_mode": "",
        "agent_name": agent_name,
        "method_name": "InferenceOperation",
        "data_source_mode": "",
        "connector_type": "",
        "tool_name": "",
        "status_code": 0,
        "is_error": str(entry.get("severity") or "INFO").upper() in ("ERROR", "CRITICAL"),
        "input_tokens": inp,
        "cached_tokens": min(inp, cached),
        "output_tokens": out,
        "thinking_tokens": thinking,
        "total_tokens": total,
        "event_source": "inference_detail",
    }


def extract_connector_metadata(entry: dict[str, Any], project_id: str) -> dict[str, Any]:
    """Privacy-first extractor for discoveryengine.googleapis.com/connector_activity."""
    jp = entry.get("jsonPayload") or {}
    res = entry.get("resource") or {}
    res_labels = res.get("labels") or {}
    log_meta = jp.get("logMetadata") or {}
    dc = jp.get("dataConnectorInfo") or {}
    severity = str(entry.get("severity") or "INFO").upper()

    return {
        "insert_id": str(entry.get("insertId") or ""),
        "trace_id": extract_trace_id(entry),
        "event_ts": str(entry.get("timestamp") or log_meta.get("timestamp") or ""),
        "project_id": project_id,
        "resource_container": str(res_labels.get("resource_container") or project_id),
        "location": str(res_labels.get("location") or "global"),
        "engine_id": str(res_labels.get("connector_id") or "connector"),
        "user_email": "unattributed",
        "conversation_id": "",
        "model_id": "",
        "model_provider": "",
        "model_selection_mode": "",
        "agent_name": str(dc.get("agent") or "root_agent"),
        "method_name": str(log_meta.get("methodName") or "DataConnector"),
        "data_source_mode": "",
        "connector_type": str(dc.get("connectorType") or res_labels.get("data_source") or "unknown").lower(),
        "tool_name": str(dc.get("tool") or ""),
        "status_code": 1 if severity in ("ERROR", "CRITICAL") else 0,
        "is_error": severity in ("ERROR", "CRITICAL"),
        "input_tokens": 0,
        "cached_tokens": 0,
        "output_tokens": 0,
        "thinking_tokens": 0,
        "total_tokens": 0,
        "event_source": "connector_activity",
    }


def merge_trace_events(
    user_events: list[dict[str, Any]],
    inference_events: list[dict[str, Any]],
    connector_events: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Correlate inference token logs & connector logs with user_activity logs via trace_id.

    - Inference operations inherit user_email, model_id (when 'auto'), and engine_id from the
      matching trace's user_activity event so every token is attributed to the real user.
    - User activity events that have NO matching inference_detail record are preserved as-is so
      all queries, errors, and apps are visible even when GenAI OTel logging is off.
    - Connector events inherit user_email from the matching trace for connector health analytics.
    """
    trace_user_map: dict[str, dict[str, Any]] = {}
    for ev in user_events:
        tid = ev.get("trace_id")
        if not tid:
            continue
        existing = trace_user_map.get(tid)
        if existing is None:
            trace_user_map[tid] = dict(ev)
        else:
            # Merge non-default fields instead of overwriting so a concrete model_id
            # on a second event never clobbers an already-attributed user_email.
            if existing.get("user_email") in ("", "unattributed") and ev.get("user_email") not in ("", "unattributed"):
                existing["user_email"] = ev["user_email"]
            if existing.get("model_id") in ("", "auto") and ev.get("model_id") not in ("", "auto"):
                existing["model_id"] = ev["model_id"]
                existing["model_provider"] = infer_provider(ev["model_id"])
            if existing.get("engine_id") in ("", "default_engine") and ev.get("engine_id") not in ("", "default_engine"):
                existing["engine_id"] = ev["engine_id"]
            if not existing.get("model_selection_mode") and ev.get("model_selection_mode"):
                existing["model_selection_mode"] = ev["model_selection_mode"]
            if not existing.get("data_source_mode") and ev.get("data_source_mode"):
                existing["data_source_mode"] = ev["data_source_mode"]

    merged: list[dict[str, Any]] = []
    traces_with_inference: set[str] = set()

    for inf in inference_events:
        rec = dict(inf)
        tid = rec.get("trace_id")
        if tid:
            traces_with_inference.add(tid)
            ua = trace_user_map.get(tid)
            if ua:
                if ua.get("user_email") and ua["user_email"] != "unattributed":
                    rec["user_email"] = ua["user_email"]
                if rec.get("model_id") in ("", "auto") and ua.get("model_id"):
                    rec["model_id"] = ua["model_id"]
                    rec["model_provider"] = infer_provider(ua["model_id"])
                if not rec.get("engine_id") or rec["engine_id"] == "default_engine":
                    rec["engine_id"] = ua.get("engine_id") or rec["engine_id"]
                if ua.get("model_selection_mode"):
                    rec["model_selection_mode"] = ua["model_selection_mode"]
                if ua.get("data_source_mode"):
                    rec["data_source_mode"] = ua["data_source_mode"]
        merged.append(rec)

    for ua in user_events:
        rec = dict(ua)
        tid = rec.get("trace_id")
        # Keep unmatched user_activity events (or errors) so every request & error is captured
        if not tid or tid not in traces_with_inference or rec.get("is_error"):
            merged.append(rec)

    for conn in connector_events:
        rec = dict(conn)
        tid = rec.get("trace_id")
        if tid and tid in trace_user_map:
            ua = trace_user_map[tid]
            if ua.get("user_email") and ua["user_email"] != "unattributed":
                rec["user_email"] = ua["user_email"]
            if ua.get("engine_id"):
                rec["engine_id"] = ua["engine_id"]
        merged.append(rec)

    return merged


def get_gcp_credentials(scopes: list[str] | None = None) -> tuple[Any, str | None]:
    """Return Application Default Credentials, falling back locally to `gcloud auth print-access-token`."""
    import google.auth
    from google.auth.exceptions import DefaultCredentialsError

    try:
        creds, project = google.auth.default(scopes=scopes)
        return creds, project
    except DefaultCredentialsError:
        if os.getenv("K_SERVICE"):
            raise
        gcloud = shutil.which("gcloud") or shutil.which("gcloud.cmd")
        if not gcloud:
            raise
        tok_res = subprocess.run(
            [gcloud, "auth", "print-access-token"],
            capture_output=True,
            text=True,
            timeout=45,
            check=False,
        )
        token = tok_res.stdout.strip()
        if tok_res.returncode != 0 or not token:
            raise
        proj_res = subprocess.run(
            [gcloud, "config", "get-value", "project"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        proj = proj_res.stdout.strip() or None
        from google.oauth2.credentials import Credentials

        return Credentials(token=token), proj
