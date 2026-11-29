"""Live GCP collector for Gemini Enterprise (discoveryengine.googleapis.com):
- Service Usage consumerQuotaMetrics (org/project pooled WTU token & feature limits + single-user caps)
- Cloud Monitoring quota usage/exceeded & engine request metrics
- Discovery Engine LicenseConfigs, UserLicenses, LicenseConfigUsageStats & Engines
- Cloud Logging delta ingestion into BigQuery (user_activity + gen_ai inference + connector_activity)
"""
from __future__ import annotations

import datetime
import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any

import requests
from requests.adapters import HTTPAdapter
from google.api_core.exceptions import NotFound
from google.cloud import bigquery

from backend.ge_utils import (
    extract_connector_metadata,
    extract_inference_detail_metadata,
    extract_user_activity_metadata,
    merge_trace_events,
    safe_int,
)

logger = logging.getLogger("ge_dashboard.collector")
_SAFE_BQ_IDENT_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
DEFAULT_MAX_DISCOVERED_PROJECTS = max(1, min(1000, safe_int(os.getenv("MAX_DISCOVERED_PROJECTS"), 200)))

_http = requests.Session()
_adapter = HTTPAdapter(pool_connections=24, pool_maxsize=48)
_http.mount("https://", _adapter)
_http.mount("http://", _adapter)

# Curated catalog of Gemini Enterprise pooled quota metrics (org/project level + per-user caps)
WTU_POOL_SPECS: list[dict[str, str]] = [
    {
        "metric": "discoveryengine.googleapis.com/sobi_wtu_tier_enterprise_plus_pp_weekly_regional",
        "per_user_metric": "discoveryengine.googleapis.com/sobi_wtu_tier_enterprise_plus_pppu_weekly_regional",
        "key": "sobi_wtu_ent_plus",
        "label": "Core Assistant WTU Pool (Enterprise Plus)",
        "category": "wtu_pool",
        "tier": "Enterprise Plus",
        "window": "7d",
        "unit_label": "WTUs / week",
        "description": "Shared weekly Weighted Token Units pooled across all Enterprise Plus users for Assistant search & chat.",
    },
    {
        "metric": "discoveryengine.googleapis.com/agentic_wtu_tier_enterprise_plus_pp_weekly_regional",
        "per_user_metric": "discoveryengine.googleapis.com/agentic_wtu_tier_enterprise_plus_pppu_weekly_regional",
        "key": "agentic_wtu_ent_plus",
        "label": "Agentic Workflows WTU Pool (Enterprise Plus)",
        "category": "wtu_pool",
        "tier": "Enterprise Plus",
        "window": "7d",
        "unit_label": "WTUs / week",
        "description": "Shared weekly Weighted Token Units pooled for autonomous multi-step agents & tool orchestration.",
    },
    {
        "metric": "discoveryengine.googleapis.com/ai_dev_tool_wtu_tier_enterprise_plus_regional",
        "per_user_metric": "",
        "key": "ai_dev_wtu_ent_plus",
        "label": "AI Dev Tools WTU Pool (Enterprise Plus)",
        "category": "wtu_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "WTUs / day",
        "description": "Daily pooled Weighted Token Units for Enterprise Plus AI developer tools.",
    },
    {
        "metric": "discoveryengine.googleapis.com/agentic_wtu_tier_enterprise_standard_pp_weekly_regional",
        "per_user_metric": "discoveryengine.googleapis.com/agentic_wtu_tier_enterprise_standard_pppu_weekly_regional",
        "key": "agentic_wtu_ent_std",
        "label": "Agentic Workflows WTU Pool (Enterprise Standard)",
        "category": "wtu_pool",
        "tier": "Enterprise Standard",
        "window": "7d",
        "unit_label": "WTUs / week",
        "description": "Shared weekly Weighted Token Units for Enterprise Standard seats.",
    },
    {
        "metric": "discoveryengine.googleapis.com/ai_dev_tool_wtu_tier_enterprise_standard_regional",
        "per_user_metric": "",
        "key": "ai_dev_wtu_ent_std",
        "label": "AI Dev Tools WTU Pool (Enterprise Standard)",
        "category": "wtu_pool",
        "tier": "Enterprise Standard",
        "window": "1d",
        "unit_label": "WTUs / day",
        "description": "Daily pooled Weighted Token Units for Enterprise Standard AI developer tools.",
    },
    {
        "metric": "discoveryengine.googleapis.com/free_trial_wtu_pp_daily_regional",
        "per_user_metric": "",
        "key": "free_trial_wtu",
        "label": "Free Trial Daily Token Pool",
        "category": "wtu_pool",
        "tier": "Free Trial",
        "window": "1d",
        "unit_label": "Tokens / day",
        "description": "Daily LLM token pool allocated to Free Trial Gemini Enterprise projects.",
    },
]

FEATURE_POOL_SPECS: list[dict[str, str]] = [
    {
        "metric": "discoveryengine.googleapis.com/text_answer_gen_tier_enterprise_plus_regional",
        "per_user_metric": "discoveryengine.googleapis.com/text_answer_gen_tier_enterprise_plus_per_project_per_user_regional",
        "key": "text_answer_ent_plus",
        "label": "Text Answer Generation (Enterprise Plus)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "answers / day",
        "description": "Pooled daily generative text answers across Enterprise Plus users.",
    },
    {
        "metric": "discoveryengine.googleapis.com/text_answer_gen_3p_tier_enterprise_plus_regional",
        "per_user_metric": "discoveryengine.googleapis.com/text_answer_gen_3p_tier_enterprise_plus_per_project_per_user_regional",
        "key": "text_answer_3p_ent_plus",
        "label": "3P Models Answer Gen (Claude, etc.)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "answers / day",
        "description": "Pooled daily answers routed to third-party foundation models (e.g. Anthropic Claude).",
    },
    {
        "metric": "discoveryengine.googleapis.com/text_answer_gen_desktop_tier_enterprise_plus_regional",
        "per_user_metric": "",
        "key": "text_answer_desktop_ent_plus",
        "label": "Desktop App Answers (Enterprise Plus)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "answers / day",
        "description": "Pooled daily answers invoked from the Gemini Enterprise Desktop App.",
    },
    {
        "metric": "discoveryengine.googleapis.com/deep_research_query_total_tier_enterprise_regional",
        "per_user_metric": "discoveryengine.googleapis.com/deep_research_query_total_tier_enterprise_per_project_per_user_regional",
        "key": "deep_research_ent_plus",
        "label": "Deep Research Queries (Enterprise Plus)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "queries / day",
        "description": "Pooled daily multi-step Deep Research report runs.",
    },
    {
        "metric": "discoveryengine.googleapis.com/agents_tier_enterprise_plus_regional",
        "per_user_metric": "discoveryengine.googleapis.com/agents_tier_enterprise_plus_per_project_per_user_regional",
        "key": "custom_agents_ent_plus",
        "label": "No-Code Custom Agents (Enterprise Plus)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "agents",
        "description": "Pooled custom no-code agents permitted across Enterprise Plus seats.",
    },
    {
        "metric": "discoveryengine.googleapis.com/image_gen_tier_enterprise_plus_regional",
        "per_user_metric": "discoveryengine.googleapis.com/image_gen_tier_enterprise_plus_per_project_per_user_regional",
        "key": "image_gen_ent_plus",
        "label": "Image Generation (Enterprise Plus)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "images / day",
        "description": "Pooled daily Imagen / image generation requests.",
    },
    {
        "metric": "discoveryengine.googleapis.com/video_gen_numbers_tier_enterprise_plus_regional",
        "per_user_metric": "discoveryengine.googleapis.com/video_gen_numbers_tier_enterprise_plus_per_project_per_user_regional",
        "key": "video_gen_ent_plus",
        "label": "Video Generation (Enterprise Plus)",
        "category": "feature_pool",
        "tier": "Enterprise Plus",
        "window": "1d",
        "unit_label": "videos / day",
        "description": "Pooled daily Veo video generation requests.",
    },
    {
        "metric": "discoveryengine.googleapis.com/text_answer_gen_tier_enterprise_standard_regional",
        "per_user_metric": "discoveryengine.googleapis.com/text_answer_gen_tier_enterprise_standard_per_project_per_user_regional",
        "key": "text_answer_ent_std",
        "label": "Text Answer Generation (Enterprise Standard)",
        "category": "feature_pool",
        "tier": "Enterprise Standard",
        "window": "1d",
        "unit_label": "answers / day",
        "description": "Pooled daily text answers across Enterprise Standard seats.",
    },
]

ALL_QUOTA_SPECS = WTU_POOL_SPECS + FEATURE_POOL_SPECS


def discover_accessible_projects(
    headers: dict[str, str],
    configured_projects: list[str] | None = None,
    host_project: str = "",
    max_projects: int | None = None,
) -> list[dict[str, str]]:
    """Return active accessible GCP projects via Cloud Resource Manager v3."""
    if configured_projects:
        return [
            {"project_id": p, "project_number": "", "display_name": p}
            for p in configured_projects
            if p
        ]

    cap = max_projects if (max_projects is not None and max_projects > 0) else DEFAULT_MAX_DISCOVERED_PROJECTS
    projects: list[dict[str, str]] = []
    page_token: str | None = None
    try:
        while True:
            params: dict[str, Any] = {"pageSize": min(200, cap)}
            if page_token:
                params["pageToken"] = page_token
            r = _http.get(
                "https://cloudresourcemanager.googleapis.com/v3/projects:search",
                headers=headers,
                params=params,
                timeout=8,
            )
            if r.status_code != 200:
                logger.warning(
                    "Project discovery returned HTTP %s (ensure resourcemanager.projects.get is granted).",
                    r.status_code,
                )
                break
            data = r.json()
            for p in data.get("projects", []):
                if p.get("state") == "ACTIVE" and p.get("projectId"):
                    num = str(p.get("name", "")).replace("projects/", "")
                    projects.append(
                        {
                            "project_id": p["projectId"],
                            "project_number": num,
                            "display_name": p.get("displayName") or p["projectId"],
                        }
                    )
                    if len(projects) >= cap:
                        break
            page_token = data.get("nextPageToken")
            if len(projects) >= cap:
                if page_token:
                    logger.warning(
                        "Project discovery capped at %d projects; set ORG_PROJECTS or MAX_DISCOVERED_PROJECTS to widen scope.",
                        cap,
                    )
                break
            if not page_token:
                break
    except Exception as exc:
        logger.warning("Project discovery failed: %s", exc)

    if host_project and not any(p["project_id"] == host_project for p in projects):
        projects.insert(0, {"project_id": host_project, "project_number": "", "display_name": host_project})
    return projects


def _fetch_project_serviceusage_quotas(
    headers: dict[str, str],
    project_id: str,
    quota_project: str = "",
) -> dict[str, dict[str, Any]]:
    """Fetch all discoveryengine consumerQuotaMetrics for a single project."""
    out: dict[str, dict[str, Any]] = {}
    page_token: str | None = None
    billing_project = quota_project or project_id
    try:
        while True:
            params: dict[str, Any] = {"pageSize": 200}
            if page_token:
                params["pageToken"] = page_token
            r = _http.get(
                f"https://serviceusage.googleapis.com/v1beta1/projects/{project_id}/services/discoveryengine.googleapis.com/consumerQuotaMetrics",
                headers={**headers, "X-Goog-User-Project": billing_project},
                params=params,
                timeout=10,
            )
            if r.status_code != 200:
                break
            d = r.json()
            for m in d.get("metrics", []):
                metric_name = m.get("metric", "")
                if metric_name:
                    out[metric_name] = m
            page_token = d.get("nextPageToken")
            if not page_token:
                break
    except Exception as exc:
        logger.debug("ServiceUsage quota fetch failed for %s: %s", project_id, exc)
    return out


def _extract_regional_limits(metric_obj: dict[str, Any]) -> dict[str, int]:
    """Extract effective regional limits (global/eu/us) from a Service Usage consumerQuotaMetric."""
    regional: dict[str, int] = {}
    default_val: int | None = None
    for lim in metric_obj.get("consumerQuotaLimits", []):
        for bucket in lim.get("quotaBuckets", []):
            eff_raw = bucket.get("effectiveLimit")
            if eff_raw is None:
                continue
            try:
                eff = int(eff_raw)
            except (TypeError, ValueError):
                continue
            dims = bucket.get("dimensions") or {}
            loc = dims.get("regional_location") or dims.get("location")
            if loc:
                if eff > 0:
                    regional[str(loc)] = eff
            elif eff > 0 and default_val is None:
                default_val = eff
    if not regional and default_val is not None:
        regional["default"] = default_val
    return regional


def _point_value(pt: dict[str, Any]) -> int:
    v = pt.get("value") or {}
    if "int64Value" in v and v["int64Value"] is not None:
        return safe_int(v["int64Value"], 0)
    if "doubleValue" in v and v["doubleValue"] is not None:
        return safe_int(v["doubleValue"], 0)
    return 0


def _aggregate_series_points(metric_kind: str, pts: list[dict[str, Any]]) -> int:
    """Aggregate Cloud Monitoring timeSeries points accurately for GAUGE, DELTA, and CUMULATIVE kinds.

    Cloud Monitoring v3 returns points in reverse chronological order (newest first).
    """
    if not pts:
        return 0
    kind = (metric_kind or "").upper()
    if kind == "GAUGE":
        return max(0, _point_value(pts[0]))
    if kind == "CUMULATIVE":
        if len(pts) == 1:
            return max(0, _point_value(pts[0]))
        # Walk oldest -> newest; sum positive increments and add full counter value after resets.
        ordered = list(reversed(pts))
        total = 0
        prev_val = _point_value(ordered[0])
        prev_start = (ordered[0].get("interval") or {}).get("startTime")
        for pt in ordered[1:]:
            cur_val = _point_value(pt)
            cur_start = (pt.get("interval") or {}).get("startTime")
            if (cur_start and prev_start and cur_start != prev_start) or cur_val < prev_val:
                total += max(0, cur_val)
            else:
                total += max(0, cur_val - prev_val)
            prev_val = cur_val
            prev_start = cur_start
        return max(0, total)
    # DELTA (default)
    return max(0, sum(_point_value(pt) for pt in pts))


def _fetch_monitoring_quota_usage(
    headers: dict[str, str],
    project_id: str,
    short_metric: str,
    window: str,
) -> dict[str, dict[str, int]]:
    """Fetch Cloud Monitoring usage & exceeded counts per regional_location for a discoveryengine quota."""
    now = datetime.datetime.now(datetime.timezone.utc)
    days_back = 7 if window == "7d" else 1
    start = (now - datetime.timedelta(days=days_back)).strftime("%Y-%m-%dT%H:%M:%SZ")
    end = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    results: dict[str, dict[str, int]] = {}
    for suffix, field in (("usage", "used"), ("exceeded", "exceeded")):
        mtype = f"discoveryengine.googleapis.com/quota/{short_metric}/{suffix}"
        page_token: str | None = None
        pages = 0
        got_any_series = False
        try:
            while pages < 5:
                params: dict[str, Any] = {
                    "filter": f'metric.type = "{mtype}"',
                    "interval.startTime": start,
                    "interval.endTime": end,
                    "pageSize": 100,
                }
                if page_token:
                    params["pageToken"] = page_token
                r = _http.get(
                    f"https://monitoring.googleapis.com/v3/projects/{project_id}/timeSeries",
                    headers=headers,
                    params=params,
                    timeout=5,
                )
                if r.status_code != 200:
                    break
                payload = r.json()
                ts_list = payload.get("timeSeries", [])
                if ts_list:
                    got_any_series = True
                for series in ts_list:
                    ml = series.get("metric", {}).get("labels", {})
                    rl = series.get("resource", {}).get("labels", {})
                    loc = str(ml.get("regional_location") or rl.get("location") or "global")
                    pts = series.get("points", [])
                    if not pts:
                        continue
                    total_val = _aggregate_series_points(series.get("metricKind", ""), pts)
                    entry = results.setdefault(loc, {"used": 0, "exceeded": 0})
                    entry[field] = max(entry[field], total_val)
                page_token = payload.get("nextPageToken")
                pages += 1
                if not page_token:
                    break
        except Exception:
            if suffix == "usage":
                break
            continue
        if suffix == "usage" and not got_any_series:
            break
    return results


def collect_org_quotas_and_licenses(
    headers: dict[str, str],
    projects: list[dict[str, str]],
    quota_project: str = "",
) -> dict[str, Any]:
    """Collect live pooled WTU/feature quotas, license configs, user licenses, and apps across all projects."""
    quota_entries: list[dict[str, Any]] = []
    license_configs: list[dict[str, Any]] = []
    user_licenses: list[dict[str, Any]] = []
    engines: list[dict[str, Any]] = []
    project_summaries: dict[str, dict[str, Any]] = {}

    def _scan_project(proj: dict[str, str]) -> dict[str, Any]:
        pid = proj["project_id"]
        billing_project = quota_project or pid
        p_engines: list[dict[str, Any]] = []
        p_lcs: list[dict[str, Any]] = []
        p_uls: list[dict[str, Any]] = []
        p_usage_map: dict[str, int] = {}
        active_locs: set[str] = set()
        has_active_free_trial = False

        for loc in ("global", "us", "eu"):
            prefix = "" if loc == "global" else f"{loc}-"
            base = f"https://{prefix}discoveryengine.googleapis.com"
            hdr = {**headers, "X-Goog-User-Project": billing_project}

            # 1. Engines / Gemini Enterprise Apps
            try:
                r = _http.get(
                    f"{base}/v1alpha/projects/{pid}/locations/{loc}/collections/default_collection/engines",
                    headers=hdr,
                    timeout=6,
                )
                if r.status_code == 200:
                    for e in r.json().get("engines", []):
                        eid = str(e.get("name", "")).rsplit("/", 1)[-1]
                        p_engines.append(
                            {
                                "project_id": pid,
                                "location": loc,
                                "engine_id": eid,
                                "display_name": e.get("displayName") or eid,
                                "app_type": e.get("appType") or "APP_TYPE_UNSPECIFIED",
                                "solution_type": e.get("solutionType") or "SOLUTION_TYPE_SEARCH",
                            }
                        )
                        active_locs.add(loc)
            except Exception:
                pass

            # 2. License Config Usage Stats
            try:
                r_st = _http.get(
                    f"{base}/v1/projects/{pid}/locations/{loc}/userStores/default_user_store/licenseConfigsUsageStats",
                    headers=hdr,
                    timeout=6,
                )
                if r_st.status_code == 200:
                    for st in r_st.json().get("licenseConfigUsageStats", []):
                        lc_name = st.get("licenseConfig")
                        if lc_name:
                            p_usage_map[lc_name] = safe_int(st.get("usedLicenseCount"), 0)
            except Exception:
                pass

            # 3. License Configs
            try:
                r_lc = _http.get(
                    f"{base}/v1/projects/{pid}/locations/{loc}/licenseConfigs",
                    headers=hdr,
                    timeout=6,
                )
                if r_lc.status_code == 200:
                    for lc in r_lc.json().get("licenseConfigs", []):
                        name = str(lc.get("name", ""))
                        lc_id = name.rsplit("/", 1)[-1]
                        state = str(lc.get("state") or "UNKNOWN")
                        is_trial = bool(lc.get("freeTrial"))
                        if state == "ACTIVE":
                            active_locs.add(loc)
                            if is_trial and "free_trial" in lc_id:
                                has_active_free_trial = True
                        end_d = lc.get("endDate") or {}
                        start_d = lc.get("startDate") or {}
                        end_str = (
                            f"{end_d['year']:04d}-{end_d['month']:02d}-{end_d['day']:02d}"
                            if end_d.get("year")
                            else ""
                        )
                        start_str = (
                            f"{start_d['year']:04d}-{start_d['month']:02d}-{start_d['day']:02d}"
                            if start_d.get("year")
                            else ""
                        )
                        seat_count = safe_int(lc.get("licenseCount"), 0)
                        used_count = p_usage_map.get(name, 0)
                        p_lcs.append(
                            {
                                "project_id": pid,
                                "location": loc,
                                "license_config_id": lc_id,
                                "resource_name": name,
                                "subscription_tier": str(lc.get("subscriptionTier") or "UNKNOWN"),
                                "subscription_term": str(lc.get("subscriptionTerm") or ""),
                                "state": state,
                                "license_count": seat_count,
                                "used_count": used_count,
                                "available_count": max(0, seat_count - used_count) if state == "ACTIVE" else 0,
                                "free_trial": is_trial,
                                "auto_renew": bool(lc.get("autoRenew")),
                                "start_date": start_str,
                                "end_date": end_str,
                            }
                        )
            except Exception:
                pass

            # 4. User Licenses
            try:
                page_tok = None
                while True:
                    params: dict[str, Any] = {"pageSize": 200}
                    if page_tok:
                        params["pageToken"] = page_tok
                    r_ul = _http.get(
                        f"{base}/v1/projects/{pid}/locations/{loc}/userStores/default_user_store/userLicenses",
                        headers=hdr,
                        params=params,
                        timeout=6,
                    )
                    if r_ul.status_code != 200:
                        break
                    ul_data = r_ul.json()
                    for ul in ul_data.get("userLicenses", []):
                        lc_ref = str(ul.get("licenseConfig") or "")
                        p_uls.append(
                            {
                                "project_id": pid,
                                "location": loc,
                                "user_email": str(ul.get("userPrincipal") or "").lower(),
                                "license_state": str(ul.get("licenseAssignmentState") or "UNKNOWN"),
                                "license_config_id": lc_ref.rsplit("/", 1)[-1] if lc_ref else "",
                                "create_time": str(ul.get("createTime") or ""),
                                "update_time": str(ul.get("updateTime") or ""),
                                "last_login_time": str(ul.get("lastLoginTime") or ""),
                            }
                        )
                    page_tok = ul_data.get("nextPageToken")
                    if not page_tok:
                        break
            except Exception:
                pass

        # 5. Live Service Usage Quotas (only if project has engines or active licenses)
        p_quotas: list[dict[str, Any]] = []
        if p_engines or any(lc["state"] == "ACTIVE" for lc in p_lcs):
            su_metrics = _fetch_project_serviceusage_quotas(headers, pid, quota_project=billing_project)
            candidate_specs: list[tuple[dict[str, str], dict[str, int], dict[str, int], list[str]]] = []
            for spec in ALL_QUOTA_SPECS:
                if spec["key"] == "free_trial_wtu" and not has_active_free_trial:
                    continue
                m_obj = su_metrics.get(spec["metric"])
                if not m_obj:
                    continue
                reg_limits = _extract_regional_limits(m_obj)
                if not reg_limits:
                    continue
                explicit_locs = [k for k in reg_limits.keys() if k != "default"]
                target_locs = explicit_locs if explicit_locs else (["global"] if spec["key"] == "free_trial_wtu" else [])
                if not target_locs:
                    continue
                per_user_limits: dict[str, int] = {}
                if spec["per_user_metric"] and spec["per_user_metric"] in su_metrics:
                    per_user_limits = _extract_regional_limits(su_metrics[spec["per_user_metric"]])
                candidate_specs.append((spec, reg_limits, per_user_limits, target_locs))

            # Parallelize Cloud Monitoring quota usage calls for this project
            mon_map: dict[str, dict[str, dict[str, int]]] = {}
            if candidate_specs:
                with ThreadPoolExecutor(max_workers=10) as mon_ex:
                    fut_to_key = {
                        mon_ex.submit(
                            _fetch_monitoring_quota_usage,
                            headers,
                            pid,
                            spec["metric"].split("/", 1)[1],
                            spec["window"],
                        ): spec["key"]
                        for spec, _, _, _ in candidate_specs
                    }
                    for fut in as_completed(fut_to_key):
                        k = fut_to_key[fut]
                        try:
                            mon_map[k] = fut.result()
                        except Exception:
                            mon_map[k] = {}

            for spec, reg_limits, per_user_limits, target_locs in candidate_specs:
                mon_usage = mon_map.get(spec["key"], {})
                for loc in target_locs:
                    limit_val = reg_limits.get(loc, reg_limits.get("default", 0))
                    if limit_val <= 0:
                        continue
                    pu_cap = per_user_limits.get(loc) or per_user_limits.get("default") or 0
                    mon_loc = mon_usage.get(loc)
                    mon_used = mon_loc["used"] if mon_loc else None
                    mon_exc = mon_loc["exceeded"] if mon_loc else 0
                    p_quotas.append(
                        {
                            "project_id": pid,
                            "location": loc,
                            "key": spec["key"],
                            "metric": spec["metric"],
                            "label": spec["label"],
                            "category": spec["category"],
                            "tier": spec["tier"],
                            "window": spec["window"],
                            "unit_label": spec["unit_label"],
                            "description": spec["description"],
                            "effective_limit": limit_val,
                            "per_user_limit": pu_cap,
                            "monitoring_used": mon_used,
                            "exceeded_count": mon_exc,
                        }
                    )

        return {
            "project_id": pid,
            "engines": p_engines,
            "license_configs": p_lcs,
            "user_licenses": p_uls,
            "quotas": p_quotas,
        }

    with ThreadPoolExecutor(max_workers=5) as ex:
        futs = [ex.submit(_scan_project, p) for p in projects]
        for fut in as_completed(futs):
            try:
                res = fut.result()
                pid = res["project_id"]
                engines.extend(res["engines"])
                license_configs.extend(res["license_configs"])
                user_licenses.extend(res["user_licenses"])
                quota_entries.extend(res["quotas"])
                project_summaries[pid] = {
                    "engines_count": len(res["engines"]),
                    "active_seats": sum(
                        lc["license_count"] for lc in res["license_configs"] if lc["state"] == "ACTIVE"
                    ),
                    "assigned_seats": sum(
                        lc["used_count"] for lc in res["license_configs"] if lc["state"] == "ACTIVE"
                    ),
                }
            except Exception as exc:
                logger.warning("Project scan worker failed: %s", exc)

    return {
        "quotas": quota_entries,
        "license_configs": license_configs,
        "user_licenses": user_licenses,
        "engines": engines,
        "project_summaries": project_summaries,
        "collected_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }


def sync_recent_ge_logs_to_bigquery(
    bq: bigquery.Client,
    host_project: str,
    dataset_id: str,
    headers: dict[str, str],
    projects: list[dict[str, str]],
    days: int = 30,
    max_pages: int = 8,
) -> dict[str, Any]:
    """Pull recent Gemini Enterprise Cloud Logging metadata across accessible projects and append deduplicated rows to BigQuery."""
    if not _SAFE_BQ_IDENT_RE.match(host_project) or not _SAFE_BQ_IDENT_RE.match(dataset_id):
        raise ValueError("Invalid BigQuery host_project or dataset_id identifier.")

    table_fqn = f"{host_project}.{dataset_id}.ge_historical_events"
    since_ts = (
        datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=days)
    ).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Fetch existing insert_ids in window to prevent duplicates
    existing_ids: set[str] = set()
    try:
        q = f"""
            SELECT insert_id
            FROM `{table_fqn}`
            WHERE event_ts >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
        """
        job = bq.query(
            q,
            job_config=bigquery.QueryJobConfig(
                query_parameters=[bigquery.ScalarQueryParameter("days", "INT64", days + 2)],
                maximum_bytes_billed=150 * 1024 * 1024,
                labels={"datacloud": "gemini_enterprise"},
            ),
        )
        for row in job.result():
            if row.insert_id:
                existing_ids.add(str(row.insert_id))
    except NotFound:
        logger.info("Historical table %s not found yet; skipping dedup lookup.", table_fqn)
    except Exception as exc:
        logger.warning("Aborting sync: could not fetch existing insert_ids from %s: %s", table_fqn, exc)
        return {
            "scanned_projects": 0,
            "new_rows_ingested": 0,
            "truncated": False,
            "error": "Failed to check existing events before sync.",
        }

    all_rows: list[dict[str, Any]] = []
    scanned_projects = 0
    truncated = False
    page_limit = max(1, int(max_pages or 8))

    for proj in projects:
        pid = proj["project_id"]
        user_evs: list[dict[str, Any]] = []
        inf_evs: list[dict[str, Any]] = []
        conn_evs: list[dict[str, Any]] = []

        for suffix, bucket, extractor in (
            ("gemini_enterprise_user_activity", user_evs, extract_user_activity_metadata),
            ("gen_ai.client.inference.operation.details", inf_evs, extract_inference_detail_metadata),
            ("connector_activity", conn_evs, extract_connector_metadata),
        ):
            page_token: str | None = None
            pages = 0
            while pages < page_limit:
                body: dict[str, Any] = {
                    "resourceNames": [f"projects/{pid}"],
                    "filter": f'logName="projects/{pid}/logs/discoveryengine.googleapis.com%2F{suffix}" AND timestamp>="{since_ts}"',
                    "orderBy": "timestamp desc",
                    "pageSize": 250,
                }
                if page_token:
                    body["pageToken"] = page_token
                try:
                    r = _http.post(
                        "https://logging.googleapis.com/v2/entries:list",
                        headers=headers,
                        json=body,
                        timeout=20,
                    )
                    if r.status_code != 200:
                        break
                    data = r.json()
                    entries = data.get("entries", [])
                    for entry in entries:
                        try:
                            bucket.append(extractor(entry, pid))
                        except Exception as parse_exc:
                            logger.debug("Skipped malformed %s entry in %s: %s", suffix, pid, parse_exc)
                    page_token = data.get("nextPageToken")
                    pages += 1
                    if not page_token or not entries:
                        break
                except Exception as exc:
                    logger.debug("Log fetch failed for %s (%s): %s", pid, suffix, exc)
                    break
            if page_token:
                truncated = True
                logger.warning(
                    "Log sync reached page cap (%d pages) for %s (%s); older events remain.",
                    page_limit,
                    pid,
                    suffix,
                )

        if user_evs or inf_evs or conn_evs:
            scanned_projects += 1
            merged = merge_trace_events(user_evs, inf_evs, conn_evs)
            for row in merged:
                iid = row.get("insert_id")
                if iid and iid not in existing_ids and row.get("event_ts"):
                    existing_ids.add(iid)
                    all_rows.append(row)

    inserted = 0
    if all_rows:
        # Use free BigQuery batch load (load_table_from_json) to avoid streaming insert fees and streaming-buffer delays.
        load_cfg = bigquery.LoadJobConfig(
            write_disposition=bigquery.WriteDisposition.WRITE_APPEND,
            source_format=bigquery.SourceFormat.NEWLINE_DELIMITED_JSON,
            ignore_unknown_values=True,
            labels={"datacloud": "gemini_enterprise"},
        )
        for i in range(0, len(all_rows), 2000):
            batch = all_rows[i : i + 2000]
            try:
                load_job = bq.load_table_from_json(batch, table_fqn, job_config=load_cfg)
                load_job.result(timeout=60)
                inserted += len(batch)
            except Exception as exc:
                logger.warning("BigQuery batch load failed for batch of %d rows: %s", len(batch), exc)

    return {
        "scanned_projects": scanned_projects,
        "new_rows_ingested": inserted,
        "truncated": truncated,
    }
