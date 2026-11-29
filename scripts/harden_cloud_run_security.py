#!/usr/bin/env python3
"""Applies strict least-privilege IAM (custom read-only Discovery Engine role, zero admin permissions),
dataset/table-scoped BigQuery IAM, and Cloud Run security hardening for Gemini Enterprise Dashboard.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import google.auth.transport.requests
import requests
from google.api_core.exceptions import NotFound
from google.cloud import bigquery

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.ge_collector import discover_accessible_projects  # noqa: E402
from backend.ge_utils import get_gcp_credentials  # noqa: E402

CUSTOM_ROLE_ID = "geDashboardReadOnly"
READ_ONLY_DE_PERMISSIONS = [
    "discoveryengine.engines.get",
    "discoveryengine.engines.list",
    "discoveryengine.licenseConfigs.get",
    "discoveryengine.licenseConfigs.list",
    "discoveryengine.userStores.get",
    "discoveryengine.userStores.listUserLicenses",
    "resourcemanager.projects.get",
]
REVOKED_OVERPRIVILEGED_ROLES = (
    "roles/discoveryengine.agentspaceAdmin",
    "roles/discoveryengine.admin",
    "roles/discoveryengine.editor",
)


def get_headers() -> dict[str, str]:
    creds, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    if not creds.valid or not creds.token:
        creds.refresh(google.auth.transport.requests.Request())
    return {"Authorization": f"Bearer {creds.token}", "Content-Type": "application/json"}


def ensure_custom_readonly_role(headers: dict[str, str], project_id: str, org_id: str) -> str:
    """Create or update a strictly read-only custom IAM role for Discovery Engine metadata & licenses."""
    parent = f"organizations/{org_id}" if org_id else f"projects/{project_id}"
    role_name = f"{parent}/roles/{CUSTOM_ROLE_ID}"
    url = f"https://iam.googleapis.com/v1/{role_name}"

    role_body = {
        "title": "Gemini Enterprise Dashboard Read-Only Viewer",
        "description": "Strictly read-only access to Discovery Engine apps, licenseConfigs, and userLicenses (zero write/delete permissions).",
        "includedPermissions": READ_ONLY_DE_PERMISSIONS,
        "stage": "GA",
    }

    r_get = requests.get(url, headers=headers, timeout=15)
    if r_get.status_code == 200:
        cur = r_get.json()
        if set(cur.get("includedPermissions", [])) != set(READ_ONLY_DE_PERMISSIONS) or cur.get("deleted"):
            if cur.get("deleted"):
                requests.post(f"{url}:undelete", headers=headers, json={}, timeout=15)
            r_patch = requests.patch(url, headers=headers, json=role_body, timeout=15)
            r_patch.raise_for_status()
            print(f"    Updated custom read-only IAM role {role_name}.")
        else:
            print(f"    Custom read-only IAM role {role_name} already configured.")
        return role_name

    r_create = requests.post(
        f"https://iam.googleapis.com/v1/{parent}/roles",
        headers=headers,
        json={"roleId": CUSTOM_ROLE_ID, "role": role_body},
        timeout=15,
    )
    if r_create.status_code == 200:
        print(f"    Created custom read-only IAM role {role_name} ({len(READ_ONLY_DE_PERMISSIONS)} read-only perms).")
        return role_name

    # Fallback to project-scoped custom role if org role creation is denied
    if org_id:
        print(f"    [Notice] Org-level custom role returned HTTP {r_create.status_code}; creating project-level role instead.")
        return ensure_custom_readonly_role(headers, project_id, "")

    raise RuntimeError(f"Failed to create custom read-only role {role_name}: {r_create.status_code} {r_create.text}")


def ensure_project_roles(
    headers: dict[str, str],
    project_id: str,
    sa_email: str,
    roles: tuple[str, ...],
    revoke_roles: tuple[str, ...] = REVOKED_OVERPRIVILEGED_ROLES,
) -> None:
    r_pol = requests.post(
        f"https://cloudresourcemanager.googleapis.com/v1/projects/{project_id}:getIamPolicy",
        headers=headers,
        json={"options": {"requestedPolicyVersion": 3}},
        timeout=15,
    )
    if r_pol.status_code in (403, 404, 429):
        print(f"    Skipping IAM binding on project {project_id} (HTTP {r_pol.status_code}).")
        return
    r_pol.raise_for_status()
    policy = r_pol.json()
    policy["version"] = max(int(policy.get("version") or 1), 3)
    bindings: list[dict[str, Any]] = policy.setdefault("bindings", [])
    member = f"serviceAccount:{sa_email}"

    changed = False
    revoked_any: list[str] = []
    # 1. Revoke any overly broad admin/editor roles from runtime SA
    for b in bindings:
        if b.get("role") in revoke_roles and member in b.get("members", []):
            b["members"].remove(member)
            revoked_any.append(b["role"])
            changed = True
    bindings[:] = [b for b in bindings if b.get("members")]

    # 2. Ensure strictly least-privilege roles are bound
    for role in roles:
        found = next((b for b in bindings if b.get("role") == role and not b.get("condition")), None)
        if found is None:
            bindings.append({"role": role, "members": [member]})
            changed = True
        elif member not in found.setdefault("members", []):
            found["members"].append(member)
            changed = True

    if changed:
        r_set = requests.post(
            f"https://cloudresourcemanager.googleapis.com/v1/projects/{project_id}:setIamPolicy",
            headers=headers,
            json={"policy": policy},
            timeout=15,
        )
        r_set.raise_for_status()
        extra = f" (revoked {', '.join(revoked_any)})" if revoked_any else ""
        print(f"    Applied least-privilege IAM on {project_id} for {sa_email}{extra}.")
    else:
        print(f"    Project IAM on {project_id} already least-privilege.")


def ensure_sa(headers: dict[str, str], project_id: str, sa_id: str, sa_email: str) -> None:
    print(f"==> [1/3] Ensuring dedicated least-privilege Service Account {sa_email}...")
    r = requests.get(f"https://iam.googleapis.com/v1/projects/{project_id}/serviceAccounts/{sa_email}", headers=headers, timeout=15)
    if r.status_code == 404:
        r_c = requests.post(
            f"https://iam.googleapis.com/v1/projects/{project_id}/serviceAccounts",
            headers=headers,
            json={
                "accountId": sa_id,
                "serviceAccount": {
                    "displayName": "Gemini Enterprise Dashboard Least-Privilege Runtime SA",
                    "description": "Strictly read-only Discovery Engine, Service Usage quota, Monitoring, Logging & BigQuery viewer + sync inserter.",
                },
            },
            timeout=15,
        )
        r_c.raise_for_status()
        print(f"    Created service account {sa_email}.")
        time.sleep(8)
    else:
        r.raise_for_status()
        print(f"    Service account {sa_email} already exists.")


def grant_bq_access(
    project_id: str,
    sa_email: str,
    raw_dataset: str,
    monitoring_dataset: str,
    billing_table: str,
    bq_client: bigquery.Client | None = None,
) -> None:
    print("==> [2/3] Applying Authorized View isolation & dataset/table-scoped BigQuery IAM...")
    if bq_client is None:
        creds, _ = get_gcp_credentials(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        bq = bigquery.Client(project=project_id, credentials=creds)
    else:
        bq = bq_client

    # 1. Raw sink dataset: register v_ge_events as an Authorized View and REVOKE direct SA access
    # so the Cloud Run service account can never query raw prompts/replies directly.
    raw_fqn = f"{project_id}.{raw_dataset}"
    view_ref = {
        "projectId": project_id,
        "datasetId": monitoring_dataset,
        "tableId": "v_ge_events",
    }
    try:
        raw_ds = bq.get_dataset(raw_fqn)
        entries = list(raw_ds.access_entries)
        changed = False
        if not any(e.entity_type == "view" and e.entity_id == view_ref for e in entries):
            entries.append(bigquery.AccessEntry(role=None, entity_type="view", entity_id=view_ref))
            changed = True
        sa_lower = sa_email.lower()
        filtered_entries = [
            e for e in entries
            if not (
                e.entity_type == "userByEmail"
                and isinstance(e.entity_id, str)
                and e.entity_id.lower() == sa_lower
            )
        ]
        revoked_raw = len(filtered_entries) != len(entries)
        if revoked_raw:
            entries = filtered_entries
            changed = True
        if changed:
            raw_ds.access_entries = entries
            bq.update_dataset(raw_ds, ["access_entries"])
        if revoked_raw:
            print(f"    Revoked direct SA access on {raw_fqn} and enforced Authorized View {monitoring_dataset}.v_ge_events.")
        else:
            print(f"    Verified Authorized View isolation on {raw_fqn} (zero direct SA access).")
    except NotFound:
        pass

    # 2. Curated monitoring dataset: grant READER to runtime SA
    mon_fqn = f"{project_id}.{monitoring_dataset}"
    try:
        ds = bq.get_dataset(mon_fqn)
        entries = list(ds.access_entries)
        reader = bigquery.AccessEntry("READER", "userByEmail", sa_email)
        if reader not in entries:
            entries.append(reader)
            ds.access_entries = entries
            bq.update_dataset(ds, ["access_entries"])
            print(f"    Granted READER on {mon_fqn}.")
    except NotFound:
        pass

    for tbl_name in ("ge_historical_events", "ge_org_snapshot"):
        tbl_fqn = f"{project_id}.{monitoring_dataset}.{tbl_name}"
        try:
            policy = bq.get_iam_policy(tbl_fqn, requested_policy_version=3)
            policy.version = max(int(getattr(policy, "version", 1) or 1), 3)
            member = f"serviceAccount:{sa_email}"
            already = any(
                b.get("role") == "roles/bigquery.dataEditor"
                and not b.get("condition")
                and member in b.get("members", set())
                for b in policy.bindings
            )
            if not already:
                policy.bindings.append({"role": "roles/bigquery.dataEditor", "members": {member}})
                bq.set_iam_policy(tbl_fqn, policy)
            print(f"    Verified table-scoped dataEditor on {tbl_fqn}.")
        except Exception as exc:
            print(f"    [Warning] Table IAM update skipped for {tbl_fqn}: {exc}")

    if billing_table and billing_table.count(".") == 2:
        b_proj, b_ds, _ = billing_table.split(".")
        try:
            ds = bq.get_dataset(f"{b_proj}.{b_ds}")
            entries = list(ds.access_entries)
            reader = bigquery.AccessEntry("READER", "userByEmail", sa_email)
            if reader not in entries:
                entries.append(reader)
                ds.access_entries = entries
                bq.update_dataset(ds, ["access_entries"])
                print(f"    Granted READER on billing dataset {b_proj}.{b_ds}.")
        except Exception as exc:
            print(f"    [Warning] Could not grant READER on billing dataset {b_proj}.{b_ds}: {exc}")


def ensure_iap_service_agent_invoker(
    headers: dict[str, str],
    project_id: str,
    region: str,
    service: str,
) -> None:
    """Provision the Google-managed IAP service agent and grant it roles/run.invoker on the Cloud Run service."""
    r_proj = requests.get(
        f"https://cloudresourcemanager.googleapis.com/v1/projects/{project_id}",
        headers=headers,
        timeout=15,
    )
    if r_proj.status_code != 200:
        print(f"    [Warning] Could not resolve projectNumber for IAP service agent (HTTP {r_proj.status_code}).")
        return
    project_number = str(r_proj.json().get("projectNumber") or "").strip()
    if not project_number:
        return

    # Ensure IAP service identity exists (idempotent)
    requests.post(
        f"https://serviceusage.googleapis.com/v1beta1/projects/{project_id}/services/iap.googleapis.com:generateServiceIdentity",
        headers=headers,
        json={},
        timeout=15,
    )

    iap_member = f"serviceAccount:service-{project_number}@gcp-sa-iap.iam.gserviceaccount.com"
    svc_base = f"https://run.googleapis.com/v2/projects/{project_id}/locations/{region}/services/{service}"
    r_pol = requests.get(
        f"{svc_base}:getIamPolicy",
        headers=headers,
        params={"options.requestedPolicyVersion": 3},
        timeout=15,
    )
    if r_pol.status_code != 200:
        print(f"    [Warning] Could not read Cloud Run IAM policy for IAP agent (HTTP {r_pol.status_code}).")
        return
    policy = r_pol.json()
    policy["version"] = max(int(policy.get("version") or 1), 3)
    bindings: list[dict[str, Any]] = policy.setdefault("bindings", [])
    found = next((b for b in bindings if b.get("role") == "roles/run.invoker" and not b.get("condition")), None)
    changed = False
    if found is None:
        bindings.append({"role": "roles/run.invoker", "members": [iap_member]})
        changed = True
    elif iap_member not in found.setdefault("members", []):
        found["members"].append(iap_member)
        changed = True
    if changed:
        r_set = requests.post(
            f"{svc_base}:setIamPolicy",
            headers=headers,
            json={"policy": policy},
            timeout=15,
        )
        r_set.raise_for_status()
        print(f"    Granted roles/run.invoker to IAP service agent {iap_member}.")
    else:
        print(f"    IAP service agent {iap_member} already has roles/run.invoker.")


def harden_cloud_run(
    headers: dict[str, str],
    project_id: str,
    region: str,
    service: str,
    sa_email: str,
    access_mode: str,
    min_instances: int = 0,
) -> None:
    print(f"==> [3/3] Updating Cloud Run service '{service}' (access={access_mode}, minInstances={min_instances}, maxInstances=5)...")
    svc_url = f"https://run.googleapis.com/v2/projects/{project_id}/locations/{region}/services/{service}"
    r = requests.get(svc_url, headers=headers, timeout=15)
    r.raise_for_status()
    svc = r.json()

    svc["scaling"] = {"minInstanceCount": min_instances, "maxInstanceCount": 5}
    svc["template"]["serviceAccount"] = sa_email
    svc["template"].setdefault("scaling", {})["minInstanceCount"] = min_instances
    svc["template"]["scaling"]["maxInstanceCount"] = 5
    svc["template"]["maxInstanceRequestConcurrency"] = 40
    svc["template"].pop("revision", None)
    if access_mode == "public":
        svc["invokerIamDisabled"] = True
        svc["iapEnabled"] = False
    else:
        svc["invokerIamDisabled"] = False
        svc["iapEnabled"] = True

    for ro_key in (
        "uid", "generation", "createTime", "updateTime", "deleteTime", "expireTime",
        "creator", "lastModifier", "observedGeneration", "terminalCondition",
        "conditions", "latestReadyRevision", "latestCreatedRevision",
        "trafficStatuses", "uri", "urls", "satisfiesPzs", "reconciling",
    ):
        svc.pop(ro_key, None)

    update_mask = "invokerIamDisabled,iapEnabled,scaling,template"
    r_patch = requests.patch(f"{svc_url}?updateMask={update_mask}", headers=headers, json=svc, timeout=30)
    r_patch.raise_for_status()
    op_name = r_patch.json().get("name")
    if op_name:
        op_done = False
        for _ in range(45):
            time.sleep(2)
            r_op = requests.get(f"https://run.googleapis.com/v2/{op_name}", headers=headers, timeout=15)
            if r_op.status_code == 200:
                op_data = r_op.json()
                if op_data.get("done"):
                    if op_data.get("error"):
                        raise RuntimeError(f"Cloud Run update operation failed: {op_data['error']}")
                    op_done = True
                    break
        if not op_done:
            raise RuntimeError(f"Timed out waiting for Cloud Run update operation {op_name}.")

    if access_mode == "iap":
        ensure_iap_service_agent_invoker(headers, project_id, region, service)

    final_resp = requests.get(svc_url, headers=headers, timeout=15)
    final_resp.raise_for_status()
    final = final_resp.json()
    print("[OK] Cloud Run Hardened Configuration Active:")
    print(
        json.dumps(
            {
                "uri": final.get("uri"),
                "invokerIamDisabled": bool(final.get("invokerIamDisabled", False)),
                "iapEnabled": bool(final.get("iapEnabled", False)),
                "serviceAccount": final.get("template", {}).get("serviceAccount"),
                "maxInstanceCount": final.get("scaling", {}).get("maxInstanceCount") or final.get("template", {}).get("scaling", {}).get("maxInstanceCount"),
                "maxInstanceRequestConcurrency": final.get("template", {}).get("maxInstanceRequestConcurrency"),
            },
            indent=2,
        )
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--project", required=True)
    parser.add_argument("--org", default="")
    parser.add_argument("--region", default="us-central1")
    parser.add_argument("--service", default="gemini-enterprise-dashboard")
    parser.add_argument("--access", choices=["iap", "public"], default="iap")
    parser.add_argument("--min-instances", type=int, default=0)
    parser.add_argument("--raw-dataset", default="gemini_enterprise_raw_logs")
    parser.add_argument("--monitoring-dataset", default="gemini_enterprise_monitoring")
    parser.add_argument("--billing-table", default="")
    parser.add_argument("--scan-projects", default="")
    parser.add_argument(
        "--iam-only",
        action="store_true",
        help="Provision runtime Service Account & least-privilege IAM only (before Cloud Run deploy).",
    )
    args = parser.parse_args()

    headers = get_headers()
    sa_id = "ge-dashboard-sa"
    sa_email = f"{sa_id}@{args.project}.iam.gserviceaccount.com"

    ensure_sa(headers, args.project, sa_id, sa_email)

    # Auto-detect org_id from project ancestors if not passed
    org_id = args.org.strip()
    if not org_id:
        r_anc = requests.post(
            f"https://cloudresourcemanager.googleapis.com/v1/projects/{args.project}:getAncestry",
            headers=headers,
            json={},
            timeout=10,
        )
        if r_anc.status_code == 200:
            for anc in r_anc.json().get("ancestor", []):
                rid = anc.get("resourceId", {})
                if rid.get("type") == "organization" and rid.get("id"):
                    org_id = str(rid["id"])
                    break

    readonly_de_role = ensure_custom_readonly_role(headers, args.project, org_id)

    host_roles = (
        "roles/bigquery.jobUser",
        "roles/logging.viewer",
        "roles/monitoring.viewer",
        readonly_de_role,
        "roles/serviceusage.serviceUsageConsumer",
        "roles/serviceusage.serviceUsageViewer",
    )
    ensure_project_roles(headers, args.project, sa_email, host_roles)

    explicit = [p.strip() for p in args.scan_projects.split(",") if p.strip()]
    org_projects = discover_accessible_projects(headers, explicit, args.project)
    cross_roles = (
        "roles/logging.viewer",
        "roles/monitoring.viewer",
        readonly_de_role,
        "roles/serviceusage.serviceUsageViewer",
    )
    for p in org_projects:
        pid = p["project_id"]
        if pid != args.project:
            ensure_project_roles(headers, pid, sa_email, cross_roles)

    grant_bq_access(args.project, sa_email, args.raw_dataset, args.monitoring_dataset, args.billing_table)
    if not args.iam_only:
        harden_cloud_run(headers, args.project, args.region, args.service, sa_email, args.access, args.min_instances)


if __name__ == "__main__":
    main()
