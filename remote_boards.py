"""Remote-job boards with free public APIs: Remotive and Himalayas.

Both are called from the server (GitHub Actions), never from the phone:
Himalayas sends no CORS headers, and both ask callers to cache and keep
requests low. Terms we follow:
- Remotive: at most ~4 calls a day (we make 1), link to the Remotive job URL
  and name Remotive as the source.
- Himalayas: use `applicationLink` for every Apply link, credit Himalayas,
  and stay inside the shared keyless rate limit (one page per search term).
"""

from __future__ import annotations

import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import pandas as pd

REMOTIVE_URL = "https://remotive.com/api/remote-jobs"
HIMALAYAS_URL = "https://himalayas.app/jobs/api/search"
USER_AGENT = "job-tracker/1.0 (personal daily job digest)"
COLUMNS = ["site", "title", "company", "location", "date_posted", "is_remote", "job_url", "search_term", "description"]


def http_get_json(url: str, params: dict | None = None, timeout: int = 60) -> dict:
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.load(resp)


def _cutoff(now: datetime, days: int) -> datetime:
    return now - timedelta(days=days)


def remotive_jobs(cfg: dict, now: datetime, get=http_get_json) -> pd.DataFrame:
    """One request for the whole feed, filtered here by category and date.

    Remotive delays jobs by 24 hours, so we look back a few days; jobs
    already emailed are dropped later by the seen-list.
    """
    rcfg = cfg.get("remotive") or {}
    if not rcfg.get("enabled", True):
        return pd.DataFrame(columns=COLUMNS)
    data = get(REMOTIVE_URL)
    words = [w.lower() for w in rcfg.get("categories", [])]
    since = _cutoff(now, int(rcfg.get("days_back", 3)))
    rows = []
    for j in data.get("jobs", []):
        category = str(j.get("category") or "")
        if words and not any(w in category.lower() for w in words):
            continue
        posted = _parse_remotive_date(j.get("publication_date"))
        if posted and posted < since:
            continue
        rows.append(dict(
            site="remotive",
            title=j.get("title"),
            company=j.get("company_name"),
            location=j.get("candidate_required_location") or "Remote",
            date_posted=posted.date().isoformat() if posted else None,
            is_remote=True,
            job_url=j.get("url"),
            search_term=category or "remote",
            description=j.get("description") or "",
        ))
    print(f"remotive: {len(rows)} matching jobs (of {len(data.get('jobs', []))})")
    return pd.DataFrame(rows, columns=COLUMNS)


def _parse_remotive_date(value) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def himalayas_jobs(cfg: dict, now: datetime, get=http_get_json, pause: float = 1.5) -> pd.DataFrame:
    """Newest page (up to 20 jobs) for each search term."""
    hcfg = cfg.get("himalayas") or {}
    if not hcfg.get("enabled", True):
        return pd.DataFrame(columns=COLUMNS)
    since = _cutoff(now, int(hcfg.get("days_back", 2))).timestamp()
    rows = []
    for term in cfg["search_terms"]:
        try:
            data = get(HIMALAYAS_URL, {"q": term, "sort": "recent", "page": 1})
        except Exception as exc:  # 429 or outage: skip this term, keep going
            print(f"himalayas '{term}': failed ({type(exc).__name__}: {exc})", file=sys.stderr)
            time.sleep(pause)
            continue
        count = 0
        for j in data.get("jobs", []):
            pub = j.get("pubDate")
            if isinstance(pub, (int, float)) and pub < since:
                continue
            places = j.get("locationRestrictions") or []
            rows.append(dict(
                site="himalayas",
                title=j.get("title"),
                company=j.get("companyName"),
                location=", ".join(places) if places else "Remote (worldwide)",
                date_posted=datetime.fromtimestamp(pub, timezone.utc).date().isoformat()
                if isinstance(pub, (int, float)) else None,
                is_remote=True,
                job_url=j.get("applicationLink") or j.get("guid"),
                search_term=term,
                description=j.get("description") or j.get("excerpt") or "",
            ))
            count += 1
        print(f"himalayas '{term}': {count} jobs")
        time.sleep(pause)
    return pd.DataFrame(rows, columns=COLUMNS)


def remote_board_jobs(cfg: dict, now: datetime, get=http_get_json, pause: float = 1.5) -> pd.DataFrame:
    frames = []
    for name, fn in (("remotive", remotive_jobs), ("himalayas", himalayas_jobs)):
        try:
            kwargs = {"pause": pause} if fn is himalayas_jobs else {}
            frames.append(fn(cfg, now, get=get, **kwargs))
        except Exception as exc:
            print(f"{name}: failed ({type(exc).__name__}: {exc})", file=sys.stderr)
    frames = [f for f in frames if len(f)]
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame(columns=COLUMNS)
