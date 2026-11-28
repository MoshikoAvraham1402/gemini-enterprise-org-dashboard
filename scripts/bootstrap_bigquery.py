#!/usr/bin/env python3
"""Bootstraps BigQuery datasets, partitioned historical events table, model pricing rates, and analytical views for Gemini Enterprise Dashboard."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from google.api_core.exceptions import NotFound
from google.cloud import bigquery

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.ge_utils import DEFAULT_PRICING_RATES, get_gcp_credentials  # noqa: E402


def ensure_dataset(bq: bigquery.Client, project_id: str, dataset_id: str, location: str, description: str) -> None:
    fqn = f"{project_id}.{dataset_id}"
    try:
        bq.get_dataset(fqn)
        print(f"    Dataset {fqn} already exists.")
    except NotFound:
        ds = bigquery.Dataset(fqn)
        ds.location = location
        ds.description = description
        ds.labels = {"datacloud": "gemini_enterprise"}
        bq.create_dataset(ds, timeout=30)
        print(f"    Created dataset {fqn} ({location}).")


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
    table.labels = {"datacloud": "gemini_enterprise"}
    bq.create_table(table)
    print(f"    Created snapshot cache table {fqn}.")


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

    values_sql = ",\n      ".join(
        f"('{r['model_id']}', '{r['display_name']}', '{r['provider']}', "
        f"{r['input_usd_per_1m']}, {r['cached_input_usd_per_1m']}, "
        f"{r['output_usd_per_1m']}, {r['thinking_usd_per_1m']})"
        for r in DEFAULT_PRICING_RATES
    )
    merge_sql = f"""
    MERGE `{fqn}` T
    USING (
      SELECT * FROM UNNEST([
        STRUCT<
          model_id STRING, display_name STRING, provider STRING,
          input_usd_per_1m FLOAT64, cached_input_usd_per_1m FLOAT64,
          output_usd_per_1m FLOAT64, thinking_usd_per_1m FLOAT64
        >
        {values_sql}
      ])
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
        job_config=bigquery.QueryJobConfig(labels={"datacloud": "gemini_enterprise"}),
    ).result()
    print(f"    Seeded {len(DEFAULT_PRICING_RATES)} model pricing rates into {fqn}.")


def deploy_analytical_views(bq: bigquery.Client, project_id: str, monitoring_ds: str, raw_ds: str) -> None:
    view_fqn = f"{project_id}.{monitoring_ds}.v_ge_events"
    hist_fqn = f"{project_id}.{monitoring_ds}.ge_historical_events"
    pricing_fqn = f"{project_id}.{monitoring_ds}.model_pricing_rates"
    raw_act_fqn = f"{project_id}.{raw_ds}.discoveryengine_googleapis_com_gemini_enterprise_user_activity"
    raw_inf_fqn = f"{project_id}.{raw_ds}.discoveryengine_googleapis_com_gen_ai_client_inference_operation_details"

    has_live_act = False
    has_live_inf = False
    try:
        bq.get_table(raw_act_fqn)
        has_live_act = True
    except NotFound:
        pass
    try:
        bq.get_table(raw_inf_fqn)
        has_live_inf = True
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

    if has_live_act:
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

    union_sql = "\nUNION ALL\n".join(unions)
    view_sql = f"""
    CREATE OR REPLACE VIEW `{view_fqn}` AS
    WITH raw_combined AS (
      {union_sql}
    ),
    deduped AS (
      SELECT * EXCEPT(rn)
      FROM (
        SELECT
          *,
          ROW_NUMBER() OVER (
            PARTITION BY insert_id
            ORDER BY total_tokens DESC, event_ts DESC
          ) AS rn
        FROM raw_combined
        WHERE insert_id IS NOT NULL AND insert_id != ''
      )
      WHERE rn = 1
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
      FROM deduped d
      LEFT JOIN `{pricing_fqn}` p
        ON LOWER(d.model_id) = LOWER(p.model_id)
    )
    SELECT * FROM enriched
    """
    bq.query(
        view_sql,
        job_config=bigquery.QueryJobConfig(labels={"datacloud": "gemini_enterprise"}),
    ).result()
    mode = "historical + live org sink" if (has_live_act or has_live_inf) else "historical (auto-upgrades when live sink receives rows)"
    print(f"    Deployed analytical view {view_fqn} ({mode}).")


def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap BigQuery foundation for Gemini Enterprise Dashboard.")
    parser.add_argument("--project", required=True)
    parser.add_argument("--location", default="US")
    parser.add_argument("--monitoring-dataset", default="gemini_enterprise_monitoring")
    parser.add_argument("--raw-dataset", default="gemini_enterprise_raw_logs")
    args = parser.parse_args()

    creds, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    bq = bigquery.Client(project=args.project, credentials=creds)

    print(f"==> Bootstrapping Gemini Enterprise BigQuery foundation in '{args.project}' ({args.location})...")
    ensure_dataset(bq, args.project, args.raw_dataset, args.location, "Cloud Logging sink destination for Gemini Enterprise Discovery Engine logs")
    ensure_dataset(bq, args.project, args.monitoring_dataset, args.location, "Curated Gemini Enterprise telemetry, pricing, and analytical views")
    ensure_historical_table(bq, args.project, args.monitoring_dataset)
    ensure_snapshot_table(bq, args.project, args.monitoring_dataset)
    seed_pricing_rates(bq, args.project, args.monitoring_dataset)
    deploy_analytical_views(bq, args.project, args.monitoring_dataset, args.raw_dataset)
    print("BigQuery foundation ready.")


if __name__ == "__main__":
    main()
