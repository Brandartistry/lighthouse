"""Daily job tracker: searches job sites with JobSpy, plus the Remotive and
Himalayas remote-job APIs, and emails the new posts.

Settings live in config.yaml. Email settings come from environment variables
(GitHub Actions secrets): SMTP_USER, SMTP_PASSWORD, EMAIL_TO, and optionally
SMTP_HOST (default smtp.gmail.com) and SMTP_PORT (default 465).
"""

from __future__ import annotations

import html
import re
import json
import os
import smtplib
import sys
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

import pandas as pd
import yaml
from jobspy import scrape_jobs

from remote_boards import remote_board_jobs

ROOT = Path(__file__).parent
SEEN_FILE = ROOT / "data" / "seen.json"
OUT_CSV = ROOT / "data" / "latest_jobs.csv"
FEED_FILE = ROOT / "data" / "jobs.json"   # what Lighthouse imports
FEED_DAYS = 7
KEEP_SEEN_DAYS = 30
COLUMNS = ["site", "title", "company", "location", "date_posted", "is_remote", "job_url"]


def load_config() -> dict:
    return yaml.safe_load((ROOT / "config.yaml").read_text())


def search(cfg: dict, scraper=scrape_jobs) -> pd.DataFrame:
    """Run every search term on every site; one failure never stops the rest."""
    frames = []
    sites = cfg.get("sites", ["linkedin", "indeed", "google"])
    common = dict(
        hours_old=cfg.get("hours_old", 24),
        results_wanted=cfg.get("results_per_search", 25),
        is_remote=bool(cfg.get("remote_only", False)),
        verbose=0,
    )
    jobs_to_run = []
    for term in cfg["search_terms"]:
        for site in sites:
            if site == "indeed":
                for country in cfg.get("indeed_countries", ["usa"]):
                    jobs_to_run.append((term, site, dict(country_indeed=country)))
            elif site == "google":
                jobs_to_run.append((term, site, dict(google_search_term=f"{term} jobs since yesterday")))
            else:
                jobs_to_run.append((term, site, {}))

    for i, (term, site, extra) in enumerate(jobs_to_run, 1):
        label = f"[{i}/{len(jobs_to_run)}] {site} '{term}' {extra.get('country_indeed', '')}".strip()
        try:
            df = scraper(site_name=[site], search_term=term, **common, **extra)
            print(f"{label}: {len(df)} jobs")
            if len(df):
                df = df.assign(search_term=term)
                frames.append(df)
        except Exception as exc:  # sites block or change; keep going
            print(f"{label}: failed ({type(exc).__name__}: {exc})", file=sys.stderr)
        time.sleep(2)  # be gentle with the sites

    if not frames:
        return pd.DataFrame(columns=COLUMNS + ["search_term"])
    jobs = pd.concat(frames, ignore_index=True)
    for col in COLUMNS:
        if col not in jobs:
            jobs[col] = None
    return jobs


def clean(jobs: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    jobs = jobs.dropna(subset=["job_url", "title"])
    jobs = jobs.drop_duplicates(subset=["job_url"])
    # Same job reposted on several sites or countries: keep one.
    key = jobs["title"].str.lower().str.strip() + "|" + jobs["company"].fillna("").str.lower().str.strip()
    jobs = jobs.loc[~key.duplicated()]
    words = [w.lower() for w in cfg.get("exclude_title_words", []) if w]
    if words:
        mask = jobs["title"].str.lower().apply(lambda t: any(w in t for w in words))
        jobs = jobs.loc[~mask]
    return jobs


def only_new(jobs: pd.DataFrame, seen: dict) -> pd.DataFrame:
    return jobs.loc[~jobs["job_url"].isin(seen)]


def update_seen(seen: dict, jobs: pd.DataFrame, now: datetime) -> dict:
    today = now.date().isoformat()
    seen = dict(seen)
    for url in jobs["job_url"]:
        seen[url] = today
    cutoff = (now - timedelta(days=KEEP_SEEN_DAYS)).date().isoformat()
    return {u: d for u, d in seen.items() if d >= cutoff}


def build_email_html(jobs: pd.DataFrame, now: datetime) -> str:
    if jobs.empty:
        return f"<p>No new jobs found on {now:%A %d %B %Y}.</p>"
    parts = [f"<h2>{len(jobs)} new jobs – {now:%A %d %B %Y}</h2>"]
    for term, group in jobs.groupby("search_term", sort=True):
        parts.append(f"<h3>{html.escape(str(term).title())} ({len(group)})</h3><ul>")
        for _, j in group.iterrows():
            title = html.escape(str(j["title"]))
            url = html.escape(str(j["job_url"]), quote=True)
            bits = [str(x) for x in (j.get("company"), j.get("location")) if isinstance(x, str) and x]
            if j.get("is_remote") is True:
                bits.append("Remote")
            bits.append(str(j["site"]))
            meta = html.escape(" · ".join(bits))
            parts.append(f'<li><a href="{url}">{title}</a><br><small>{meta}</small></li>')
        parts.append("</ul>")
    parts.append("<p><small>Full list attached as a spreadsheet (CSV).</small></p>")
    credits = [name for site, name in (("remotive", '<a href="https://remotive.com">Remotive</a>'),
                                       ("himalayas", '<a href="https://himalayas.app">Himalayas</a>'))
               if (jobs["site"] == site).any()]
    if credits:
        parts.append(f"<p><small>Remote jobs from {' and '.join(credits)}.</small></p>")
    return "\n".join(parts)


def send_email(subject: str, body_html: str, attachment: Path | None) -> None:
    user = os.environ.get("SMTP_USER")
    password = os.environ.get("SMTP_PASSWORD")
    to = os.environ.get("EMAIL_TO") or user
    if not (user and password and to):
        print("Email not configured (SMTP_USER / SMTP_PASSWORD / EMAIL_TO); skipping send.")
        return
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = user
    msg["To"] = to
    msg.set_content("Your email app does not show HTML. Open the attached CSV for the list.")
    msg.add_alternative(body_html, subtype="html")
    if attachment and attachment.exists():
        msg.add_attachment(attachment.read_bytes(), maintype="text", subtype="csv", filename=attachment.name)
    host = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    port = int(os.environ.get("SMTP_PORT", "465"))
    with smtplib.SMTP_SSL(host, port, timeout=60) as smtp:
        smtp.login(user, password)
        smtp.send_message(msg)
    print(f"Email sent to {to}.")


FEED_DESCRIPTION_CHARS = 1500


def short_text(value) -> str:
    """Plain-text start of a job description, for the Lighthouse feed."""
    if not isinstance(value, str) or not value:
        return ""
    text = re.sub(r"<[^>]+>", " ", value)          # HTML from Remotive/Himalayas
    text = html.unescape(text)
    text = re.sub(r"[*_#`>]+", "", text)            # markdown from JobSpy
    text = re.sub(r"\s+", " ", text).strip()
    return text[:FEED_DESCRIPTION_CHARS]


def update_feed(feed: list, new: pd.DataFrame, now: datetime) -> list:
    """Rolling list of the last FEED_DAYS days of new jobs, newest first."""
    today = now.date().isoformat()
    known = {j["url"] for j in feed}
    added = []
    for _, j in new.iterrows():
        if j["job_url"] in known:
            continue
        added.append({
            "id": str(j["job_url"]),
            "title": str(j["title"]),
            "company": j["company"] if isinstance(j.get("company"), str) else "",
            "location": j["location"] if isinstance(j.get("location"), str) else "",
            "remote": j.get("is_remote") is True,
            "site": str(j["site"]),
            "url": str(j["job_url"]),
            "posted": "" if pd.isna(j.get("date_posted")) else str(j["date_posted"]),
            "category": str(j.get("search_term", "")),
            "description": short_text(j.get("description")),
            "found": today,
        })
    cutoff = (now - timedelta(days=FEED_DAYS)).date().isoformat()
    return added + [j for j in feed if j.get("found", "") >= cutoff]


def main() -> None:
    now = datetime.now(timezone.utc)
    cfg = load_config()
    seen = json.loads(SEEN_FILE.read_text()) if SEEN_FILE.exists() else {}

    found = [search(cfg), remote_board_jobs(cfg, now)]
    jobs = clean(pd.concat([f for f in found if len(f)] or found, ignore_index=True), cfg)
    new = only_new(jobs, seen)
    print(f"Found {len(jobs)} jobs, {len(new)} new.")

    new[COLUMNS + ["search_term"]].to_csv(OUT_CSV, index=False)
    send_email(f"Job tracker: {len(new)} new jobs ({now:%d %b})", build_email_html(new, now), OUT_CSV)

    SEEN_FILE.write_text(json.dumps(update_seen(seen, new, now), indent=0, sort_keys=True))

    old = json.loads(FEED_FILE.read_text()).get("jobs", []) if FEED_FILE.exists() else []
    feed = update_feed(old, new, now)
    FEED_FILE.write_text(json.dumps(
        {"source": "job-tracker", "updated": now.isoformat(timespec="seconds"), "jobs": feed},
        ensure_ascii=False, indent=1))
    print(f"Feed: {len(feed)} jobs in {FEED_FILE.name}.")


if __name__ == "__main__":
    main()
