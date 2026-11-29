#!/usr/bin/env python3
"""Bootstraps BigQuery datasets, partitioned historical events table, model pricing rates, and analytical views for Gemini Enterprise Dashboard."""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from google.api_core.exceptions import NotFound
from google.cloud import bigquery

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.ge_utils import DEFAULT_PRICING_RATES, get_gcp_credentials  # noqa: E402

_SAFE_BQ_IDENT_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


def _validate_ident(name: str, value: str) -> str:
    if not _SAFE_BQ_IDENT_RE.match(value):
        raise ValueError(f"Unsafe BigQuery {name} identifier: {value!r}")
    return value


def ensure_dataset(
    bq: bigquery.Client,
    project_id: str,
    dataset_id: str,
    location: str,
    description: str,
    default_table_expiration_days: int | None = None,
) -> None:
    fqn = f"{project_id}.{dataset_id}"
    try:
        bq.get_dataset(fqn)
        print(f"    Dataset {fqn} already exists.")
    except NotFound:
        ds = bigquery.Dataset(fqn)
        ds.location = location
        ds.description = description
        ds.labels = {"datacloud": "gemini_enterprise"}
        if default_table_expiration_days and default_table_expiration_days > 0:
            exp_ms = default_table_expiration_days * 86400 * 1000
            ds.default_partition_expiration_ms = exp_ms
        bq.create_dataset(ds, timeout=30)
        suffix = f", {default_table_expiration_days}d partition retention" if default_table_expiration_days else ""
        print(f"    Created dataset {fqn} ({location}{suffix}).")


def ensure_historical_table(bq: bigquery.Client, project_id: str, dataset_id: str) -> None:
    fqn = f"{project_id}.{dataset_id}.ge_historical_events"
    try:
        bq.get_table(fqn)
        print(f"    Table {fqn} already exists.")
        return
    except NotFound:
        pass

    schema = [
        bigquery.SchemaField("insert_id", "STRING"),
        bigquery.SchemaField("trace_id", "STRING"),
        bigquery.SchemaField("event_ts", "TIMESTAMP"),
        bigquery.SchemaField("project_id", "STRING"),
        bigquery.SchemaField("resource_container", "STRING"),
        bigquery.SchemaField("location", "STRING"),
        bigquery.SchemaField("engine_id", "STRING"),
        bigquery.SchemaField("user_email", "STRING"),
        bigquery.SchemaField("conversation_id", "STRING"),
        bigquery.SchemaField("model_id", "STRING"),
        bigquery.SchemaField("model_provider", "STRING"),
        bigquery.SchemaField("model_selection_mode", "STRING"),
        bigquery.SchemaField("agent_name", "STRING"),
        bigquery.SchemaField("method_name", "STRING"),
        bigquery.SchemaField("data_source_mode", "STRING"),
        bigquery.SchemaField("connector_type", "STRING"),
        bigquery.SchemaField("tool_name", "STRING"),
        bigquery.SchemaField("status_code", "INT64"),
        bigquery.SchemaField("is_error", "BOOL"),
        bigquery.SchemaField("input_tokens", "INT64"),
        bigquery.SchemaField("cached_tokens", "INT64"),
        bigquery.SchemaField("output_tokens", "INT64"),
        bigquery.SchemaField("thinking_tokens", "INT64"),
        bigquery.SchemaField("total_tokens", "INT64"),
        bigquery.SchemaField("event_source", "STRING"),
    ]
    table = bigquery.Table(fqn, schema=schema)
    table.time_partitioning = bigquery.TimePartitioning(
        type_=bigquery.TimePartitioningType.DAY,
        field="event_ts",
    )
    table.clustering_fields = ["project_id", "user_email", "model_id", "engine_id"]
    table.labels = {"datacloud": "gemini_enterprise"}
    bq.create_table(table)
    print(f"    Created partitioned & clustered table {fqn}.")


def ensure_snapshot_table(bq: bigquery.Client, project_id: str, dataset_id: str) -> None:
    fqn = f"{project_id}.{dataset_id}.ge_org_snapshot"
    try:
        bq.get_table(fqn)
        print(f"    Table {fqn} already exists.")
        return
    except NotFound:
        pass
    schema = [
        bigquery.SchemaField("updated_at", "TIMESTAMP"),
        bigquery.SchemaField("payload_json", "STRING"),
    ]
    table = bigquery.Table(fqn, schema=schema)
    table.time_partitioning = bigquery.TimePartitioning(
        type_=bigquery.TimePartitioningType.DAY,
        field="updated_at",
        expiration_ms=7 * 86400 * 1000,
    )
    table.labels = {"datacloud": "gemini_enterprise"}
    bq.create_table(table)
    print(f"    Created partitioned snapshot cache table {fqn} (7d retention).")


def seed_pricing_rates(bq: bigquery.Client, project_id: str, dataset_id: str) -> None:
    fqn = f"{project_id}.{dataset_id}.model_pricing_rates"
    schema = [
        bigquery.SchemaField("model_id", "STRING"),
        bigquery.SchemaField("display_name", "STRING"),
        bigquery.SchemaField("provider", "STRING"),
        bigquery.SchemaField("input_usd_per_1m", "FLOAT64"),
        bigquery.SchemaField("cached_input_usd_per_1m", "FLOAT64"),
        bigquery.SchemaField("output_usd_per_1m", "FLOAT64"),
        bigquery.SchemaField("thinking_usd_per_1m", "FLOAT64"),
    ]
    try:
        bq.get_table(fqn)
    except NotFound:
        t = bigquery.Table(fqn, schema=schema)
        t.labels = {"datacloud": "gemini_enterprise"}
        bq.create_table(t)
        print(f"    Created reference table {fqn}.")

    merge_sql = f"""
    MERGE `{fqn}` T
    USING (
      SELECT
        JSON_VALUE(item, '$.model_id') AS model_id,
        JSON_VALUE(item, '$.display_name') AS display_name,
        JSON_VALUE(item, '$.provider') AS provider,
        CAST(JSON_VALUE(item, '$.input_usd_per_1m') AS FLOAT64) AS input_usd_per_1m,
        CAST(JSON_VALUE(item, '$.cached_input_usd_per_1m') AS FLOAT64) AS cached_input_usd_per_1m,
        CAST(JSON_VALUE(item, '$.output_usd_per_1m') AS FLOAT64) AS output_usd_per_1m,
        CAST(JSON_VALUE(item, '$.thinking_usd_per_1m') AS FLOAT64) AS thinking_usd_per_1m
      FROM UNNEST(JSON_QUERY_ARRAY(PARSE_JSON(@rates_json))) AS item
    ) S
    ON T.model_id = S.model_id
    WHEN MATCHED THEN
      UPDATE SET
        display_name = S.display_name,
        provider = S.provider,
        input_usd_per_1m = S.input_usd_per_1m,
        cached_input_usd_per_1m = S.cached_input_usd_per_1m,
        output_usd_per_1m = S.output_usd_per_1m,
        thinking_usd_per_1m = S.thinking_usd_per_1m
    WHEN NOT MATCHED THEN
      INSERT (model_id, display_name, provider, input_usd_per_1m, cached_input_usd_per_1m, output_usd_per_1m, thinking_usd_per_1m)
      VALUES (S.model_id, S.display_name, S.provider, S.input_usd_per_1m, S.cached_input_usd_per_1m, S.output_usd_per_1m, S.thinking_usd_per_1m)
    """
    bq.query(
        merge_sql,
        job_config=bigquery.QueryJobConfig(
            query_parameters=[
                bigquery.ScalarQueryParameter("rates_json", "STRING", json.dumps(DEFAULT_PRICING_RATES)),
            ],
            labels={"datacloud": "gemini_enterprise"},
        ),
    ).result()
    print(f"    Seeded {len(DEFAULT_PRICING_RATES)} model pricing rates into {fqn}.")


def _schema_has_path(fields: list[bigquery.SchemaField], path: tuple[str, ...]) -> bool:
    cur = {f.name.lower(): f for f in fields}
    for i, part in enumerate(path):
        f = cur.get(part.lower())
        if f is None:
            return False
        if i < len(path) - 1:
            cur = {sf.name.lower(): sf for sf in (f.fields or [])}
    return True


def _resolve_field_expr(
    fields: list[bigquery.SchemaField],
    candidates: list[tuple[str, ...]],
    default_sql: str,
    cast_as: str | None = None,
) -> str:
    for path in candidates:
        if _schema_has_path(fields, path):
            expr = ".".join(path)
            if cast_as:
                return f"COALESCE(SAFE_CAST({expr} AS {cast_as}), {default_sql})"
            return f"COALESCE({expr}, {default_sql})"
    return default_sql


def deploy_analytical_views(bq: bigquery.Client, project_id: str, monitoring_ds: str, raw_ds: str) -> None:
    _validate_ident("project", project_id)
    _validate_ident("monitoring_dataset", monitoring_ds)
    _validate_ident("raw_dataset", raw_ds)

    view_fqn = f"{project_id}.{monitoring_ds}.v_ge_events"
    hist_fqn = f"{project_id}.{monitoring_ds}.ge_historical_events"
    pricing_fqn = f"{project_id}.{monitoring_ds}.model_pricing_rates"
    raw_act_fqn = f"{project_id}.{raw_ds}.discoveryengine_googleapis_com_gemini_enterprise_user_activity"
    raw_inf_fqn = f"{project_id}.{raw_ds}.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details"
    raw_conn_fqn = f"{project_id}.{raw_ds}.discoveryengine_googleapis_com_connector_activity"

    act_table = None
    inf_table = None
    conn_table = None
    for fqn, target in ((raw_act_fqn, "act"), (raw_inf_fqn, "inf"), (raw_conn_fqn, "conn")):
        try:
            tbl = bq.get_table(fqn)
            if target == "act":
                act_table = tbl
            elif target == "inf":
                inf_table = tbl
            else:
                conn_table = tbl
        except NotFound:
            pass

    unions = [
        f"""
        SELECT
          insert_id,
          trace_id,
          event_ts,
          project_id,
          resource_container,
          COALESCE(NULLIF(location, ''), 'global') AS location,
          COALESCE(NULLIF(engine_id, ''), 'default_engine') AS engine_id,
          LOWER(COALESCE(NULLIF(user_email, ''), 'unattributed')) AS user_email,
          COALESCE(conversation_id, '') AS conversation_id,
          COALESCE(NULLIF(model_id, ''), 'auto') AS model_id,
          COALESCE(NULLIF(model_provider, ''), 'Google') AS model_provider,
          COALESCE(model_selection_mode, '') AS model_selection_mode,
          COALESCE(NULLIF(agent_name, ''), 'core_assistant') AS agent_name,
          COALESCE(method_name, 'StreamAssist') AS method_name,
          COALESCE(data_source_mode, '') AS data_source_mode,
          COALESCE(connector_type, '') AS connector_type,
          COALESCE(tool_name, '') AS tool_name,
          COALESCE(status_code, 0) AS status_code,
          COALESCE(is_error, FALSE) AS is_error,
          GREATEST(0, COALESCE(input_tokens, 0)) AS input_tokens,
          LEAST(GREATEST(0, COALESCE(input_tokens, 0)), GREATEST(0, COALESCE(cached_tokens, 0))) AS cached_tokens,
          GREATEST(0, COALESCE(output_tokens, 0)) AS output_tokens,
          GREATEST(0, COALESCE(thinking_tokens, 0)) AS thinking_tokens,
          GREATEST(0, COALESCE(total_tokens, 0)) AS total_tokens,
          COALESCE(event_source, 'user_activity') AS event_source
        FROM `{hist_fqn}`
        """
    ]

    if act_table is not None:
        unions.append(
            f"""
            SELECT
              insertId AS insert_id,
              ARRAY_REVERSE(SPLIT(COALESCE(trace, ''), '/'))[SAFE_OFFSET(0)] AS trace_id,
              timestamp AS event_ts,
              COALESCE(resource.labels.project_id, '{project_id}') AS project_id,
              COALESCE(resource.labels.project_id, '{project_id}') AS resource_container,
              COALESCE(NULLIF(resource.labels.location, ''), 'global') AS location,
              COALESCE(
                REGEXP_EXTRACT(COALESCE(jsonPayload.logmetadata.name, jsonPayload.request.name, ''), r'/engines/([^/]+)'),
                'default_engine'
              ) AS engine_id,
              CASE
                WHEN LOWER(COALESCE(jsonPayload.useriamprincipal, '')) IN ('', '<elided>', 'elided', 'unknown') THEN 'unattributed'
                ELSE LOWER(jsonPayload.useriamprincipal)
              END AS user_email,
              '' AS conversation_id,
              COALESCE(NULLIF(jsonPayload.response.modelinfo.model, ''), 'auto') AS model_id,
              CASE WHEN LOWER(COALESCE(jsonPayload.response.modelinfo.model, '')) LIKE '%claude%' THEN 'Anthropic' ELSE 'Google' END AS model_provider,
              COALESCE(jsonPayload.response.modelinfo.modelselectionmode, '') AS model_selection_mode,
              COALESCE(NULLIF(jsonPayload.response.agentinfo.agent, ''), 'core_assistant') AS agent_name,
              COALESCE(jsonPayload.logmetadata.methodname, resource.labels.method, 'StreamAssist') AS method_name,
              COALESCE(jsonPayload.response.datasourceinfo.selectionmode, '') AS data_source_mode,
              '' AS connector_type,
              '' AS tool_name,
              CAST(COALESCE(jsonPayload.status.code, 0) AS INT64) AS status_code,
              (CAST(COALESCE(jsonPayload.status.code, 0) AS INT64) != 0 OR UPPER(COALESCE(severity, 'INFO')) IN ('ERROR', 'CRITICAL')) AS is_error,
              0 AS input_tokens,
              0 AS cached_tokens,
              0 AS output_tokens,
              0 AS thinking_tokens,
              0 AS total_tokens,
              'user_activity' AS event_source
            FROM `{raw_act_fqn}`
            """
        )

    if inf_table is not None:
        sf = list(inf_table.schema)
        inp_expr = _resolve_field_expr(
            sf,
            [("jsonPayload", "gen_ai_usage_input_tokens"), ("jsonPayload", "gen_ai", "usage", "input_tokens")],
            "0",
            "INT64",
        )
        cached_expr = _resolve_field_expr(
            sf,
            [
                ("jsonPayload", "gen_ai_usage_cache_read_input_tokens"),
                ("jsonPayload", "gen_ai", "usage", "cache_read", "input_tokens"),
            ],
            "0",
            "INT64",
        )
        out_expr = _resolve_field_expr(
            sf,
            [("jsonPayload", "gen_ai_usage_output_tokens"), ("jsonPayload", "gen_ai", "usage", "output_tokens")],
            "0",
            "INT64",
        )
        think_expr = _resolve_field_expr(
            sf,
            [
                ("jsonPayload", "gen_ai_usage_reasoning_output_tokens"),
                ("jsonPayload", "gen_ai", "usage", "reasoning", "output_tokens"),
            ],
            "0",
            "INT64",
        )
        conv_expr = _resolve_field_expr(
            sf,
            [("jsonPayload", "gen_ai_conversation_id"), ("jsonPayload", "gen_ai", "conversation", "id")],
            "''",
        )
        model_expr = _resolve_field_expr(
            sf,
            [
                ("jsonPayload", "gen_ai_response_model"),
                ("jsonPayload", "gen_ai", "response", "model"),
                ("jsonPayload", "gen_ai_request_model"),
                ("jsonPayload", "gen_ai", "request", "model"),
            ],
            "'auto'",
        )
        agent_expr = _resolve_field_expr(
            sf,
            [
                ("jsonPayload", "gen_ai_agent_name"),
                ("jsonPayload", "gen_ai", "agent", "name"),
                ("resource", "labels", "agent_id"),
            ],
            "'core_assistant'",
        )
        loc_expr = _resolve_field_expr(sf, [("resource", "labels", "location")], "'global'")
        eng_expr = _resolve_field_expr(sf, [("resource", "labels", "engine_id")], "'default_engine'")
        rc_expr = _resolve_field_expr(
            sf,
            [("resource", "labels", "resource_container"), ("resource", "labels", "project_id")],
            f"'{project_id}'",
        )
        proj_expr = _resolve_field_expr(sf, [("resource", "labels", "project_id")], f"'{project_id}'")
        unions.append(
            f"""
            SELECT
              insertId AS insert_id,
              ARRAY_REVERSE(SPLIT(COALESCE(trace, ''), '/'))[SAFE_OFFSET(0)] AS trace_id,
              timestamp AS event_ts,
              {proj_expr} AS project_id,
              {rc_expr} AS resource_container,
              COALESCE(NULLIF({loc_expr}, ''), 'global') AS location,
              COALESCE(NULLIF({eng_expr}, ''), 'default_engine') AS engine_id,
              'unattributed' AS user_email,
              {conv_expr} AS conversation_id,
              COALESCE(NULLIF({model_expr}, ''), 'auto') AS model_id,
              CASE WHEN LOWER(COALESCE({model_expr}, '')) LIKE '%claude%' THEN 'Anthropic' ELSE 'Google' END AS model_provider,
              '' AS model_selection_mode,
              COALESCE(NULLIF({agent_expr}, ''), 'core_assistant') AS agent_name,
              'InferenceOperation' AS method_name,
              '' AS data_source_mode,
              '' AS connector_type,
              '' AS tool_name,
              0 AS status_code,
              UPPER(COALESCE(severity, 'INFO')) IN ('ERROR', 'CRITICAL') AS is_error,
              GREATEST(0, {inp_expr}) AS input_tokens,
              LEAST(GREATEST(0, {inp_expr}), GREATEST(0, {cached_expr})) AS cached_tokens,
              GREATEST(0, {out_expr}) AS output_tokens,
              GREATEST(0, {think_expr}) AS thinking_tokens,
              GREATEST(0, {inp_expr}) + GREATEST(0, {out_expr}) + GREATEST(0, {think_expr}) AS total_tokens,
              'inference_detail' AS event_source
            FROM `{raw_inf_fqn}`
            """
        )

    if conn_table is not None:
        csf = list(conn_table.schema)
        c_proj = _resolve_field_expr(csf, [("resource", "labels", "project_id")], f"'{project_id}'")
        c_rc = _resolve_field_expr(
            csf, [("resource", "labels", "resource_container"), ("resource", "labels", "project_id")], f"'{project_id}'"
        )
        c_loc = _resolve_field_expr(csf, [("resource", "labels", "location")], "'global'")
        c_eng = _resolve_field_expr(csf, [("resource", "labels", "connector_id")], "'connector'")
        c_agent = _resolve_field_expr(csf, [("jsonPayload", "dataconnectorinfo", "agent")], "'root_agent'")
        c_method = _resolve_field_expr(csf, [("jsonPayload", "logmetadata", "methodname")], "'DataConnector'")
        c_type = _resolve_field_expr(
            csf,
            [("jsonPayload", "dataconnectorinfo", "connectortype"), ("resource", "labels", "data_source")],
            "'unknown'",
        )
        c_tool = _resolve_field_expr(csf, [("jsonPayload", "dataconnectorinfo", "tool")], "''")
        unions.append(
            f"""
            SELECT
              insertId AS insert_id,
              ARRAY_REVERSE(SPLIT(COALESCE(trace, ''), '/'))[SAFE_OFFSET(0)] AS trace_id,
              timestamp AS event_ts,
              {c_proj} AS project_id,
              {c_rc} AS resource_container,
              COALESCE(NULLIF({c_loc}, ''), 'global') AS location,
              COALESCE(NULLIF({c_eng}, ''), 'connector') AS engine_id,
              'unattributed' AS user_email,
              '' AS conversation_id,
              '' AS model_id,
              '' AS model_provider,
              '' AS model_selection_mode,
              {c_agent} AS agent_name,
              {c_method} AS method_name,
              '' AS data_source_mode,
              LOWER({c_type}) AS connector_type,
              {c_tool} AS tool_name,
              IF(UPPER(COALESCE(severity, 'INFO')) IN ('ERROR', 'CRITICAL'), 1, 0) AS status_code,
              UPPER(COALESCE(severity, 'INFO')) IN ('ERROR', 'CRITICAL') AS is_error,
              0 AS input_tokens,
              0 AS cached_tokens,
              0 AS output_tokens,
              0 AS thinking_tokens,
              0 AS total_tokens,
              'connector_activity' AS event_source
            FROM `{raw_conn_fqn}`
            """
        )

    union_sql = "\nUNION ALL\n".join(unions)
    view_sql = f"""
    CREATE OR REPLACE VIEW `{view_fqn}` AS
    WITH raw_combined AS (
      {union_sql}
    ),
    deduped_by_insert AS (
      SELECT * EXCEPT(rn)
      FROM (
        SELECT
          *,
          ROW_NUMBER() OVER (
            PARTITION BY insert_id
            ORDER BY total_tokens DESC, IF(user_email != 'unattributed', 1, 0) DESC, event_ts DESC
          ) AS rn
        FROM raw_combined
        WHERE insert_id IS NOT NULL AND insert_id != ''
      )
      WHERE rn = 1
    ),
    trace_attr AS (
      SELECT
        trace_id,
        ANY_VALUE(IF(user_email != 'unattributed', user_email, NULL)) AS attr_email,
        ANY_VALUE(IF(model_id NOT IN ('', 'auto'), model_id, NULL)) AS attr_model,
        ANY_VALUE(IF(engine_id NOT IN ('', 'default_engine', 'connector'), engine_id, NULL)) AS attr_engine,
        LOGICAL_OR(event_source = 'inference_detail') AS has_inference
      FROM deduped_by_insert
      WHERE trace_id IS NOT NULL AND trace_id != ''
      GROUP BY trace_id
    ),
    correlated AS (
      SELECT
        d.* REPLACE (
          IF(d.user_email = 'unattributed' AND ta.attr_email IS NOT NULL, ta.attr_email, d.user_email) AS user_email,
          IF(d.event_source = 'inference_detail' AND d.model_id IN ('', 'auto') AND ta.attr_model IS NOT NULL, ta.attr_model, d.model_id) AS model_id,
          IF(d.engine_id IN ('', 'default_engine', 'connector') AND ta.attr_engine IS NOT NULL, ta.attr_engine, d.engine_id) AS engine_id
        )
      FROM deduped_by_insert d
      LEFT JOIN trace_attr ta
        ON d.trace_id = ta.trace_id
      -- Drop redundant non-error user_activity rows when an inference_detail row exists for the same trace
      WHERE NOT (
        d.event_source = 'user_activity'
        AND NOT d.is_error
        AND COALESCE(ta.has_inference, FALSE)
      )
    ),
    enriched AS (
      SELECT
        d.*,
        COALESCE(p.display_name, d.model_id) AS model_display_name,
        CAST(ROUND(
          GREATEST(0, d.input_tokens - d.cached_tokens)
          + (d.cached_tokens * 0.1)
          + ((d.output_tokens + d.thinking_tokens) * 4.0)
        ) AS INT64) AS wtu_estimate,
        (
          (GREATEST(0, d.input_tokens - d.cached_tokens) / 1e6) * COALESCE(p.input_usd_per_1m, 0.50)
          + (d.cached_tokens / 1e6) * COALESCE(p.cached_input_usd_per_1m, 0.05)
          + (d.output_tokens / 1e6) * COALESCE(p.output_usd_per_1m, 3.00)
          + (d.thinking_tokens / 1e6) * COALESCE(p.thinking_usd_per_1m, 3.00)
        ) AS est_cost_usd,
        (
          (d.cached_tokens / 1e6) * GREATEST(0.0, COALESCE(p.input_usd_per_1m, 0.50) - COALESCE(p.cached_input_usd_per_1m, 0.05))
        ) AS cache_savings_usd
      FROM correlated d
      LEFT JOIN `{pricing_fqn}` p
        ON LOWER(d.model_id) = LOWER(p.model_id)
    )
    SELECT * FROM enriched
    """
    bq.query(
        view_sql,
        job_config=bigquery.QueryJobConfig(labels={"datacloud": "gemini_enterprise"}),
    ).result()
    live_tables = [n for n, t in (("user_activity", act_table), ("inference_detail", inf_table), ("connector_activity", conn_table)) if t is not None]
    mode = (
        f"historical + live sink ({', '.join(live_tables)})"
        if live_tables
        else "historical (re-run bootstrap_bigquery.py after live sink tables populate, or use /api/sync)"
    )
    print(f"    Deployed analytical view {view_fqn} ({mode}).")


def authorize_view_on_raw_dataset(
    bq: bigquery.Client,
    project_id: str,
    monitoring_ds: str,
    raw_ds: str,
    view_name: str = "v_ge_events",
) -> None:
    """Register v_ge_events as a BigQuery Authorized View on the raw sink dataset.

    Allows the runtime service account to query curated metadata via v_ge_events
    without holding direct READER access on raw Cloud Logging tables.
    """
    _validate_ident("project", project_id)
    _validate_ident("monitoring_dataset", monitoring_ds)
    _validate_ident("raw_dataset", raw_ds)
    _validate_ident("view_name", view_name)

    raw_fqn = f"{project_id}.{raw_ds}"
    view_ref = {
        "projectId": project_id,
        "datasetId": monitoring_ds,
        "tableId": view_name,
    }
    raw_ds_obj = bq.get_dataset(raw_fqn)
    entries = list(raw_ds_obj.access_entries)
    already = any(
        e.entity_type == "view" and e.entity_id == view_ref
        for e in entries
    )
    if not already:
        entries.append(bigquery.AccessEntry(role=None, entity_type="view", entity_id=view_ref))
        raw_ds_obj.access_entries = entries
        bq.update_dataset(raw_ds_obj, ["access_entries"])
        print(f"    Authorized view {project_id}.{monitoring_ds}.{view_name} on raw dataset {raw_fqn}.")
    else:
        print(f"    Authorized view {project_id}.{monitoring_ds}.{view_name} already registered on {raw_fqn}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap BigQuery foundation for Gemini Enterprise Dashboard.")
    parser.add_argument("--project", required=True)
    parser.add_argument("--location", default="US")
    parser.add_argument("--monitoring-dataset", default="gemini_enterprise_monitoring")
    parser.add_argument("--raw-dataset", default="gemini_enterprise_raw_logs")
    parser.add_argument(
        "--raw-retention-days",
        type=int,
        default=30,
        help="Default partition retention (days) for raw Cloud Logging sink dataset (0 = no expiration).",
    )
    args = parser.parse_args()

    _validate_ident("project", args.project)
    _validate_ident("monitoring_dataset", args.monitoring_dataset)
    _validate_ident("raw_dataset", args.raw_dataset)

    creds, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    bq = bigquery.Client(project=args.project, credentials=creds)

    print(f"==> Bootstrapping Gemini Enterprise BigQuery foundation in '{args.project}' ({args.location})...")
    ensure_dataset(
        bq,
        args.project,
        args.raw_dataset,
        args.location,
        "Cloud Logging sink destination for Gemini Enterprise Discovery Engine logs",
        default_table_expiration_days=args.raw_retention_days if args.raw_retention_days > 0 else None,
    )
    ensure_dataset(bq, args.project, args.monitoring_dataset, args.location, "Curated Gemini Enterprise telemetry, pricing, and analytical views")
    ensure_historical_table(bq, args.project, args.monitoring_dataset)
    ensure_snapshot_table(bq, args.project, args.monitoring_dataset)
    seed_pricing_rates(bq, args.project, args.monitoring_dataset)
    deploy_analytical_views(bq, args.project, args.monitoring_dataset, args.raw_dataset)
    authorize_view_on_raw_dataset(bq, args.project, args.monitoring_dataset, args.raw_dataset)
    print("BigQuery foundation ready.")


if __name__ == "__main__":
    main()
