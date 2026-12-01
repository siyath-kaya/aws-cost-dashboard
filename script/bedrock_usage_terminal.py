#!/usr/bin/env python3
"""
bedrock_usage_terminal.py  --  Fetch Bedrock usage data for a date or date range
and print it as JSON.

Extracted from bedrock_with_api.py: config, AWS clients, date resolution,
CloudWatch/S3 fetching, identity annotation, Cost Explorer calibration,
and terminal output.

Cost is calibrated against AWS Cost Explorer actuals (per model family, per
day) so it matches billed cost rather than raw list-price estimates.
"""

import argparse
import sys
import time
import gzip
import json
import os
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta, datetime, timezone
from collections import defaultdict

import boto3
from botocore.exceptions import ClientError

# ── Config ─────────────────────────────────────────────────────────────────────
REGION    = "us-east-1"
LOG_GROUP = "bedrock_logs"
S3_EXPORT_BUCKET = "kaya-billing-exports"
S3_EXPORT_PREFIX = "bedrock_usage_tracking"
OUT_DIR = os.path.dirname(os.path.abspath(__file__))

# Bedrock is billed under several Cost Explorer SERVICE names (one per Claude model, e.g.
# "Claude Sonnet 4 (Amazon Bedrock Edition)", plus "Amazon Bedrock" for Nova/DeepSeek/etc.).
# They are discovered from AWS at runtime (see discover_bedrock_services); this is only the
# fallback if that lookup fails.
FALLBACK_BEDROCK_SERVICES = ["Amazon Bedrock"]

API_KEY_USER_PREFIX = "BedrockAPIKey"
API_KEY_OWNER_MAP: dict[str, str] = {}
API_KEY_OWNER_TAGS = {"owner", "user", "username", "team-member", "createdby"}

ACCESS_IAM_USER = "IAM User"
ACCESS_ROLE     = "Assumed Role / SSO"
ACCESS_API_KEY  = "Bedrock API Key"

# ── AWS clients ────────────────────────────────────────────────────────────────
session = boto3.Session(region_name=REGION)
cw  = session.client("logs")
ce  = boto3.client("ce", region_name="us-east-1")
s3  = session.client("s3")
sts = session.client("sts")
iam = session.client("iam")

# ── Model helpers ──────────────────────────────────────────────────────────────

def model_family(model_id: str) -> str:
    m = model_id.lower()
    if "opus-4-8" in m or "opus_4_8" in m:              return "opus48"
    if "opus-5"   in m or "opus_5"   in m:              return "opus5"
    if "opus-4-5" in m or "opus_4_5" in m:              return "opus45"
    if "opus-4-1" in m or "opus_4_1" in m:              return "opus41"
    if "opus"     in m:                                   return "opus46"
    if "sonnet-5-5" in m or "sonnet_5_5" in m or "sonnet-5.5" in m or "sonnet_5.5" in m:  return "sonnet55"
    if "sonnet"   in m and ("5" in m and not "4" in m):  return "sonnet5"
    if "sonnet"   in m and ("4-6" in m or "4.6" in m):  return "sonnet46"
    if "sonnet"   in m and ("4-5" in m or "4.5" in m):  return "sonnet45"
    if "sonnet"   in m:                                   return "sonnet46"
    if "haiku"    in m:                                   return "haiku"
    return "other"

def ce_service_to_family(svc: str) -> str:
    s = svc.lower()
    if "opus" in s and ("4.8" in s or "4-8" in s):      return "opus48"
    if "opus" in s and ("5" in s and not "4" in s):     return "opus5"
    if "opus" in s and ("4.5" in s or "4-5" in s):      return "opus45"
    if "opus" in s and ("4.1" in s or "4-1" in s):      return "opus41"
    if "opus"   in s:                                     return "opus46"
    if "sonnet" in s and ("5.5" in s or "5-5" in s):    return "sonnet55"
    if "sonnet" in s and ("5" in s and not "4" in s):    return "sonnet5"
    if "sonnet" in s and ("4.6" in s or "4-6" in s):    return "sonnet46"
    if "sonnet" in s and ("4.5" in s or "4-5" in s):    return "sonnet45"
    if "sonnet" in s:                                     return "sonnet46"
    if "haiku"  in s:                                     return "haiku"
    return "other"

def get_pricing(model_id: str) -> dict:
    m = model_id.lower()
    if "opus-5"   in m or "opus_5"   in m: return {"inp": 15.0, "cw": 18.75, "cr": 1.50, "out": 75.0}
    if "opus-4-5" in m or "opus_4_5" in m: return {"inp": 15.0, "cw": 18.75, "cr": 1.50, "out": 75.0}
    if "opus-4-1" in m or "opus_4_1" in m: return {"inp": 15.0, "cw": 18.75, "cr": 1.50, "out": 75.0}
    if "opus"     in m:                     return {"inp": 15.0, "cw": 18.75, "cr": 1.50, "out": 75.0}
    if "sonnet-5-5" in m or "sonnet_5_5" in m or "sonnet-5.5" in m or "sonnet_5.5" in m: return {"inp":  3.0, "cw":  3.75, "cr": 0.30, "out": 15.0}
    if "sonnet"   in m:                     return {"inp":  3.0, "cw":  3.75, "cr": 0.30, "out": 15.0}
    if "haiku"    in m:                     return {"inp":  0.8, "cw":  1.0,  "cr": 0.08, "out":  4.0}
    return                                  {"inp":  1.0, "cw":  1.0,  "cr": 0.10, "out":  4.0}

def raw_cost(r: dict) -> float:
    mod = r.get("modelId", "")
    p   = get_pricing(mod)
    inp = int(r.get("totalInputTokens",      0) or 0)
    cw  = int(r.get("totalCacheWriteTokens", 0) or 0)
    cr  = int(r.get("totalCacheReadTokens",  0) or 0)
    out = int(r.get("totalOutputTokens",     0) or 0)
    return (inp * p["inp"] + cw * p["cw"] + cr * p["cr"] + out * p["out"]) / 1_000_000

# ── Identity / API helpers ─────────────────────────────────────────────────────

_OWNER_CACHE: dict[str, str] = {}

def classify_access(arn: str) -> str:
    name = arn.split("/")[-1]
    if name.startswith(API_KEY_USER_PREFIX):
        return ACCESS_API_KEY
    if ":assumed-role/" in arn:
        return ACCESS_ROLE
    return ACCESS_IAM_USER

def resolve_api_key_owner(identity: str) -> str:
    if identity in _OWNER_CACHE:
        return _OWNER_CACHE[identity]
    owner = API_KEY_OWNER_MAP.get(identity)
    if not owner:
        try:
            tags = iam.list_user_tags(UserName=identity).get("Tags", [])
            for t in tags:
                if t["Key"].strip().lower() in API_KEY_OWNER_TAGS and t["Value"].strip():
                    owner = t["Value"].strip()
                    break
        except ClientError:
            pass
    _OWNER_CACHE[identity] = owner or identity
    return _OWNER_CACHE[identity]

def annotate_rows(day_rows: dict[str, list[dict]]) -> None:
    for rows in day_rows.values():
        for r in rows:
            arn      = r.get("identity.arn", "unknown")
            identity = arn.split("/")[-1]
            access   = classify_access(arn)
            r["identity"] = identity
            r["access"]   = access
            r["user"]     = resolve_api_key_owner(identity) if access == ACCESS_API_KEY else identity
            r["op"]       = r.get("operation") or "Unknown"

# ── Date range ─────────────────────────────────────────────────────────────────

def parse_args():
    p = argparse.ArgumentParser(description="Fetch Bedrock usage for a date or date range and print JSON")
    p.add_argument("month", nargs="?", metavar="MONTH",
                   help="Optional month shorthand: YYYY-MM or Mon-YYYY (e.g., 2026-06 or Jun-2026)")
    p.add_argument("--date", dest="date", metavar="YYYY-MM-DD", help="A single specific day")
    p.add_argument("--week", action="store_true", help="Last 7 completed days")
    p.add_argument("--from", dest="start", metavar="YYYY-MM-DD", help="Start date (inclusive)")
    p.add_argument("--to", dest="end", metavar="YYYY-MM-DD", help="End date (inclusive)")
    p.add_argument("--log-source", choices=["auto", "s3", "cw"], default="auto",
                   help="Raw usage source: auto (CW recent + S3 older), s3 only, or cw only")
    p.add_argument("--cw-retention-days", dest="cw_retention_days", type=int, default=30,
                   help="CloudWatch retention window in days for auto mode (default: 30)")
    p.add_argument("--s3-bucket", dest="s3_bucket", default=S3_EXPORT_BUCKET)
    p.add_argument("--s3-prefix", dest="s3_prefix", default=S3_EXPORT_PREFIX)
    p.add_argument("--workers", dest="workers", type=int, default=8,
                   help="Parallel worker threads for day-level fetching (default: 8)")
    p.add_argument("--api-only", dest="api_only", action="store_true",
                   help="Only include Bedrock API-key traffic")
    p.add_argument("--user", dest="user", metavar="IAM_USERNAME",
                   help="Filter to a single user (API-key calls match resolved owner)")
    p.add_argument("--no-ce", dest="no_ce", action="store_true",
                   help="Skip Cost Explorer calibration (use raw list-price cost)")
    return p.parse_args()

def parse_month_input(month_raw: str) -> tuple[int, int]:
    m = month_raw.strip()
    for fmt in ("%Y-%m", "%b-%Y"):
        try:
            dt = datetime.strptime(m, fmt)
            return dt.year, dt.month
        except ValueError:
            pass
    sys.exit(f"Error: invalid month '{month_raw}'. Use YYYY-MM or Mon-YYYY (e.g., 2026-06 or Jun-2026).")

def _parse_iso(value: str, flag: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError:
        sys.exit(f"Error: invalid {flag} '{value}'. Use YYYY-MM-DD.")

def resolve_dates(args) -> list[date]:
    """No args = yesterday. Otherwise --date, --week, MONTH, or --from/--to."""
    if args.month and (args.date or args.week or args.start or args.end):
        sys.exit("Error: MONTH positional arg cannot be combined with --date/--week/--from/--to.")

    today = date.today()
    if args.date:
        start = end = _parse_iso(args.date, "--date")
    elif args.week:
        start = today - timedelta(days=7)
        end   = today - timedelta(days=1)
    elif args.month:
        y, m = parse_month_input(args.month)
        start = date(y, m, 1)
        end = (date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1)) - timedelta(days=1)
    elif args.start or args.end:
        if not (args.start and args.end):
            sys.exit("Error: --from and --to must both be provided.")
        start = _parse_iso(args.start, "--from")
        end   = _parse_iso(args.end, "--to")
    else:
        start = end = today - timedelta(days=1)

    if start > end:
        sys.exit("Error: --from date must be <= --to date.")
    return [start + timedelta(days=i) for i in range((end - start).days + 1)]

def _day_label(d: date) -> str:
    return d.strftime("%-d-%b").lstrip("0") if sys.platform != "win32" \
        else d.strftime("%#d-%b")

# ── CloudWatch Insights ────────────────────────────────────────────────────────

CW_QUERY = """stats
    count(*) as totalCalls,
    sum(input.inputTokenCount)           as totalInputTokens,
    sum(input.cacheWriteInputTokenCount) as totalCacheWriteTokens,
    sum(input.cacheReadInputTokenCount)  as totalCacheReadTokens,
    sum(output.outputTokenCount)         as totalOutputTokens
by identity.arn, modelId, operation"""

def fetch_cw_day(d: date) -> list[dict] | None:
    start_ms = int(datetime(d.year, d.month, d.day, 0,  0,  0, tzinfo=timezone.utc).timestamp() * 1000)
    end_ms   = int(datetime(d.year, d.month, d.day, 23, 59, 59, tzinfo=timezone.utc).timestamp() * 1000)
    try:
        resp = cw.start_query(
            logGroupName=LOG_GROUP,
            startTime=start_ms,
            endTime=end_ms,
            queryString=CW_QUERY,
            limit=10000,
        )
    except ClientError as e:
        err = e.response.get("Error", {})
        code = err.get("Code", "")
        msg = err.get("Message", "")
        if code == "MalformedQueryException" and (
            "retention" in msg.lower() or "creation time" in msg.lower()
        ):
            return None
        raise
    qid = resp["queryId"]
    while True:
        r = cw.get_query_results(queryId=qid)
        if r["status"] == "Complete":
            rows = [{item["field"]: item["value"] for item in row} for row in r.get("results", [])]
            return rows
        if r["status"] in ("Failed", "Cancelled"):
            raise RuntimeError(f"CW query {qid} ended with status {r['status']}")
        time.sleep(4)

_ACCOUNT_ID_CACHE = None

def get_account_id() -> str:
    global _ACCOUNT_ID_CACHE
    if _ACCOUNT_ID_CACHE:
        return _ACCOUNT_ID_CACHE
    _ACCOUNT_ID_CACHE = sts.get_caller_identity()["Account"]
    return _ACCOUNT_ID_CACHE

def fetch_s3_day(d: date, bucket: str, export_prefix: str) -> list[dict]:
    account_id = get_account_id()
    root = export_prefix.strip("/")
    day_prefix = f"{root}/AWSLogs/{account_id}/BedrockModelInvocationLogs/{REGION}/{d:%Y/%m/%d}/"
    agg: dict[tuple[str, str, str], dict[str, int]] = {}
    paginator = s3.get_paginator("list_objects_v2")
    try:
        for page in paginator.paginate(Bucket=bucket, Prefix=day_prefix):
            for obj in page.get("Contents", []):
                key = obj["Key"]
                if "/data/" in key or not key.endswith(".json.gz"):
                    continue
                body = s3.get_object(Bucket=bucket, Key=key)["Body"].read()
                try:
                    rec = json.loads(gzip.decompress(body).decode("utf-8"))
                except Exception:
                    continue
                arn = rec.get("identity", {}).get("arn", "unknown")
                model = rec.get("modelId", "")
                op = rec.get("operation", "") or ""
                inp = int(rec.get("input", {}).get("inputTokenCount", 0) or 0)
                cwr = int(rec.get("input", {}).get("cacheReadInputTokenCount", 0) or 0)
                cww = int(rec.get("input", {}).get("cacheWriteInputTokenCount", 0) or 0)
                out = int(rec.get("output", {}).get("outputTokenCount", 0) or 0)
                k = (arn, model, op)
                if k not in agg:
                    agg[k] = {
                        "totalCalls": 0, "totalInputTokens": 0,
                        "totalCacheReadTokens": 0, "totalCacheWriteTokens": 0,
                        "totalOutputTokens": 0,
                    }
                agg[k]["totalCalls"] += 1
                agg[k]["totalInputTokens"] += inp
                agg[k]["totalCacheReadTokens"] += cwr
                agg[k]["totalCacheWriteTokens"] += cww
                agg[k]["totalOutputTokens"] += out
    except ClientError:
        return []
    rows = []
    for (arn, model, op), v in agg.items():
        rows.append({
            "identity.arn": arn, "modelId": model, "operation": op,
            "totalCalls": str(v["totalCalls"]),
            "totalInputTokens": str(v["totalInputTokens"]),
            "totalCacheReadTokens": str(v["totalCacheReadTokens"]),
            "totalCacheWriteTokens": str(v["totalCacheWriteTokens"]),
            "totalOutputTokens": str(v["totalOutputTokens"]),
        })
    return rows

def fetch_day_rows(d: date, args, cw_cutoff: date) -> tuple[list[dict], str]:
    source = args.log_source
    if source == "s3":
        return fetch_s3_day(d, args.s3_bucket, args.s3_prefix), "s3"
    if source == "cw":
        rows = fetch_cw_day(d)
        return (rows or []), "cw"
    if d >= cw_cutoff:
        try:
            rows = fetch_cw_day(d)
        except Exception:
            rows = None
        if rows is not None:
            return rows, "cw"
    return fetch_s3_day(d, args.s3_bucket, args.s3_prefix), "s3"

# ── Cost Explorer ──────────────────────────────────────────────────────────────

def discover_bedrock_services(start_str: str, end_str: str) -> list[str]:
    """All Cost Explorer SERVICE names containing 'bedrock' that have cost in the period."""
    names: set[str] = set()
    kwargs = {
        "TimePeriod": {"Start": start_str, "End": end_str},
        "Dimension": "SERVICE",
        "SearchString": "Bedrock",
    }
    try:
        while True:
            resp = ce.get_dimension_values(**kwargs)
            for v in resp.get("DimensionValues", []):
                if "bedrock" in v["Value"].lower():
                    names.add(v["Value"])
            token = resp.get("NextPageToken")
            if not token:
                break
            kwargs["NextPageToken"] = token
    except ClientError as e:
        print(f"  Warning: could not list Bedrock services ({e}); using fallback list.", file=sys.stderr)
        return FALLBACK_BEDROCK_SERVICES
    return sorted(names)

def fetch_ce(days=list[date]) -> dict[str, dict[str, float]]:
    """Returns {day_label -> {family -> cost}} from Cost Explorer."""
    if not days:
        return {}
    start_str = days[0].isoformat()
    end_str   = (days[-1] + timedelta(days=1)).isoformat()   # CE end is exclusive
    services = discover_bedrock_services(start_str, end_str)
    if not services:       # no Bedrock cost in this period
        return {}
    try:
        resp = ce.get_cost_and_usage(
            TimePeriod={"Start": start_str, "End": end_str},
            Granularity="DAILY",
            Filter={"Dimensions": {"Key": "SERVICE", "Values": services}},
            GroupBy=[{"Type": "DIMENSION", "Key": "SERVICE"}],
            Metrics=["UnblendedCost"],
        )
    except ClientError as e:
        print(f"  Warning: Cost Explorer query failed ({e}); using raw cost.", file=sys.stderr)
        return {}
    result: dict[str, dict[str, float]] = {}
    for r in resp.get("ResultsByTime", []):
        day_str   = r["TimePeriod"]["Start"]
        label     = _day_label(date.fromisoformat(day_str))
        fam_costs: dict[str, float] = defaultdict(float)
        for g in r.get("Groups", []):
            svc  = g["Keys"][0]
            cost = float(g["Metrics"]["UnblendedCost"]["Amount"])
            fam_costs[ce_service_to_family(svc)] += cost
        result[label] = {k: round(v, 4) for k, v in fam_costs.items()}
    return result

def compute_calibration(rows: list[dict], ce_day: dict[str, float]) -> dict[str, float]:
    """Per-family calibration factor = CE cost / sum of raw cost."""
    fam_raw: dict[str, float] = defaultdict(float)
    for r in rows:
        fam_raw[model_family(r.get("modelId", ""))] += raw_cost(r)
    return {fam: (ce_day.get(fam, 0.0) / v if v else 0.0) for fam, v in fam_raw.items()}

# ── Output helpers ─────────────────────────────────────────────────────────────

def fmt_money(v): return f"${float(v):,.2f}"

def log(msg: str = "") -> None:
    """Status/diagnostic messages go to stderr so stdout stays pure JSON."""
    print(msg, file=sys.stderr)

def _metrics(m: dict) -> dict:
    return {"calls": m["calls"], "input_tokens": m["inp"], "output_tokens": m["out"],
            "cache_write_tokens": m["cw"], "cache_read_tokens": m["cr"],
            "cost": round(m["cost"], 4)}

def build_usage(rows: list[dict]) -> dict:
    """Aggregate rows. Each row's cost = raw_cost * row['_factor'] (per-day CE calibration)."""
    empty = lambda: {"calls": 0, "inp": 0, "out": 0, "cr": 0, "cw": 0, "cost": 0.0}
    totals = empty()
    by_user: dict[str, dict] = defaultdict(empty)
    by_access: dict[str, dict] = defaultdict(empty)
    by_op: dict[str, dict] = defaultdict(empty)
    user_access: dict[str, str] = {}

    for r in rows:
        calls = int(r.get("totalCalls", 0) or 0)
        inp   = int(r.get("totalInputTokens", 0) or 0)
        cw_t  = int(r.get("totalCacheWriteTokens", 0) or 0)
        cr_t  = int(r.get("totalCacheReadTokens", 0) or 0)
        out   = int(r.get("totalOutputTokens", 0) or 0)
        cost  = raw_cost(r) * r.get("_factor", 1.0)
        user  = r.get("user", "unknown")
        access = r.get("access", "unknown")
        op     = r.get("op", r.get("operation", "Unknown"))
        user_access.setdefault(user, access)

        for bucket_ in (totals, by_user[user], by_access[access], by_op[op]):
            bucket_["calls"] += calls
            bucket_["inp"]   += inp
            bucket_["cw"]    += cw_t
            bucket_["cr"]    += cr_t
            bucket_["out"]   += out
            bucket_["cost"]  += cost

    def ranked(d):
        return sorted(d, key=lambda k: d[k]["cost"], reverse=True)

    api_keys = sorted({(r.get("identity"), r.get("user")) for r in rows
                       if r.get("access") == ACCESS_API_KEY})
    return {
        "usage_rows": len(rows),
        "totals": _metrics(totals),
        "by_user": [{"user": u, "access": user_access[u], **_metrics(by_user[u])} for u in ranked(by_user)],
        "by_access_type": [{"access": a, **_metrics(by_access[a])} for a in ranked(by_access)],
        "by_operation": [{"operation": o, **_metrics(by_op[o])} for o in ranked(by_op)],
        "api_keys": [{"identity": i, "owner": o} for i, o in api_keys],
    }

def main():
    args = parse_args()
    days = resolve_dates(args)

    workers = max(1, min(args.workers, len(days)))
    cw_cutoff = date.today() - timedelta(days=max(1, args.cw_retention_days) - 1)

    # 1. Fetch raw usage per day (parallel)
    fetched: dict[str, tuple[list[dict], str]] = {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        fut_to_day = {ex.submit(fetch_day_rows, d, args, cw_cutoff): d for d in days}
        for fut in as_completed(fut_to_day):
            lbl = _day_label(fut_to_day[fut])
            try:
                fetched[lbl] = fut.result()
            except Exception as e:
                log(f"Warning: fetching {lbl} failed ({e})")
                fetched[lbl] = ([], "error")

    # Chronological order; labels like "15-Nov" repeat only in ranges > 1 year, so key by date.
    day_rows: dict[date, list[dict]] = {d: fetched[_day_label(d)][0] for d in days}
    annotate_rows({str(d): rows for d, rows in day_rows.items()})

    # 2. Filters
    for d in days:
        rows = day_rows[d]
        if args.api_only:
            rows = [r for r in rows if r["access"] == ACCESS_API_KEY]
        if args.user:
            name = args.user.lower()
            rows = [r for r in rows if r["user"].lower() == name or r["identity"].lower() == name]
        day_rows[d] = rows

    # 3. Cost Explorer calibration (one call for the whole range)
    ce_actual = {} if args.no_ce else fetch_ce(days)

    day_results = []
    all_rows: list[dict] = []
    ce_total = 0.0
    calibrated_days = 0
    for d in days:
        lbl = _day_label(d)
        rows = day_rows[d]
        ce_day = ce_actual.get(lbl, {})
        cal = compute_calibration(rows, ce_day) if ce_day else {}
        for r in rows:
            r["_factor"] = cal.get(model_family(r.get("modelId", "")), 1.0) if cal else 1.0
        if ce_day:
            calibrated_days += 1
            ce_total += sum(ce_day.values())
        day_results.append({
            "date": d.isoformat(),
            "log_source": fetched[lbl][1],
            "cost_mode": "ce_calibrated" if cal else "raw_list_price",
            "ce_actual_total": round(sum(ce_day.values()), 4) if ce_day else None,
            **build_usage(rows),
        })
        all_rows.extend(rows)

    if calibrated_days == len(days):
        cost_mode = "ce_calibrated"
    elif calibrated_days:
        cost_mode = "mixed"
    else:
        cost_mode = "raw_list_price"

    result = {
        "start_date": days[0].isoformat(),
        "end_date": days[-1].isoformat(),
        "num_days": len(days),
        "filters": {"api_only": args.api_only, "user": args.user},
        "cost_mode": cost_mode,
        "ce_actual_total": round(ce_total, 4) if calibrated_days else None,
        "summary": build_usage(all_rows),
        "days": day_results,
    }
    print(json.dumps(result, indent=2))

if __name__ == "__main__":
    main()
