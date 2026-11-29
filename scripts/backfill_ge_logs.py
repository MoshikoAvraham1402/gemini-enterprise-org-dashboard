#!/usr/bin/env python3
"""Backfills historical Gemini Enterprise telemetry from Cloud Logging into BigQuery."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import google.auth.transport.requests
from google.cloud import bigquery

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.ge_collector import discover_accessible_projects, sync_recent_ge_logs_to_bigquery  # noqa: E402
from backend.ge_utils import get_gcp_credentials  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill Gemini Enterprise logs into BigQuery.")
    parser.add_argument("--project", required=True)
    parser.add_argument("--dataset", default="gemini_enterprise_monitoring")
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--max-pages", type=int, default=40, help="Max Cloud Logging API pages per log type per project")
    parser.add_argument("--projects", default="", help="Optional comma-separated projects to scan")
    args = parser.parse_args()

    creds, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    if not creds.valid or not creds.token:
        creds.refresh(google.auth.transport.requests.Request())
    headers = {"Authorization": f"Bearer {creds.token}", "Content-Type": "application/json"}

    bq = bigquery.Client(project=args.project, credentials=creds)
    explicit = [p.strip() for p in args.projects.split(",") if p.strip()]
    projects = discover_accessible_projects(headers, explicit, args.project)
    print(f"==> Scanning {len(projects)} accessible GCP project(s) for last {args.days} days of Gemini Enterprise logs...")

    res = sync_recent_ge_logs_to_bigquery(
        bq=bq,
        host_project=args.project,
        dataset_id=args.dataset,
        headers=headers,
        projects=projects,
        days=args.days,
        max_pages=args.max_pages,
    )
    extra = " (pagination cap reached; re-run with higher --max-pages if needed)" if res.get("truncated") else ""
    print(
        f"    Backfill complete: scanned {res['scanned_projects']} active project(s), "
        f"ingested {res['new_rows_ingested']} new metadata event(s).{extra}"
    )


if __name__ == "__main__":
    main()
