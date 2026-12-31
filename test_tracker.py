"""Offline tests: no network, fake search results."""
import json
from datetime import datetime, timezone

import pandas as pd

import tracker

NOW = datetime(2026, 12, 22, tzinfo=timezone.utc)


def fake_scraper(site_name, search_term, **kw):
    site = site_name[0]
    if site == "google":
        raise RuntimeError("blocked")
    return pd.DataFrame([
        dict(site=site, title=f"{search_term.title()}", company="Acme", location="Lagos, NG",
             date_posted="2026-12-21", is_remote=True, job_url=f"https://x/{search_term}/1"),
        dict(site=site, title="Unpaid intern", company="B", location=None,
             date_posted=None, is_remote=False, job_url=f"https://x/{search_term}/{site}/2"),
    ])


def test_pipeline():
    cfg = dict(search_terms=["data analyst", "graphic designer"], sites=["linkedin", "indeed", "google"],
               indeed_countries=["usa", "nigeria"], exclude_title_words=["unpaid"])
    raw = tracker.search(cfg, scraper=fake_scraper)
    jobs = tracker.clean(raw, cfg)
    assert sorted(jobs["title"]) == ["Data Analyst", "Graphic Designer"]  # deduped, unpaid removed
    seen = {"https://x/data analyst/1": "2026-12-20", "https://old": "2026-10-01"}
    new = tracker.only_new(jobs, seen)
    assert list(new["title"]) == ["Graphic Designer"]
    html = tracker.build_email_html(new, NOW)
    assert "1 new jobs" in html and "Graphic Designer" in html and "Remote" in html
    seen2 = tracker.update_seen(seen, new, NOW)
    assert "https://old" not in seen2 and "https://x/graphic designer/1" in seen2


def test_empty_and_no_email(monkeypatch, capsys):
    empty = tracker.clean(tracker.search(dict(search_terms=["x"], sites=["google"]),
                                         scraper=fake_scraper), {})
    assert empty.empty
    assert "No new jobs" in tracker.build_email_html(empty, NOW)
    for k in ("SMTP_USER", "SMTP_PASSWORD", "EMAIL_TO"):
        monkeypatch.delenv(k, raising=False)
    tracker.send_email("s", "<p>b</p>", None)
    assert "skipping send" in capsys.readouterr().out


def test_config_loads():
    cfg = tracker.load_config()
    assert len(cfg["search_terms"]) > 10 and "linkedin" in cfg["sites"]


def test_feed_rolls_and_dedupes():
    new = pd.DataFrame([dict(site="linkedin", title="Designer", company="Acme", location=None,
                             date_posted=None, is_remote=True, job_url="https://x/1", search_term="graphic designer")])
    old = [{"url": "https://old", "found": "2026-12-01"}, {"url": "https://x/1", "found": "2026-12-21"}]
    feed = tracker.update_feed(old, new, NOW)
    assert [j["url"] for j in feed] == ["https://x/1"]  # old expired, no duplicate
    feed = tracker.update_feed([], new, NOW)
    assert feed[0]["remote"] is True and feed[0]["posted"] == "" and feed[0]["category"] == "graphic designer"


# ---- Remotive and Himalayas (fake API responses, no network) ----
import remote_boards


def fake_get(url, params=None, timeout=60):
    if url == remote_boards.REMOTIVE_URL:
        return {"0-legal-notice": "x", "job-count": 3, "jobs": [
            dict(id=1, url="https://remotive.com/remote-jobs/software-dev/a-1", title="Backend Engineer",
                 company_name="Acme", category="Software Development", publication_date="2026-12-21T10:00:00",
                 candidate_required_location="Worldwide"),
            dict(id=2, url="https://remotive.com/remote-jobs/sales/b-2", title="Sales Rep", company_name="B",
                 category="Sales / Business", publication_date="2026-12-21T10:00:00"),
            dict(id=3, url="https://remotive.com/remote-jobs/design/c-3", title="Old Designer", company_name="C",
                 category="Design", publication_date="2026-11-01T10:00:00"),
        ]}
    if url == remote_boards.HIMALAYAS_URL:
        if params["q"] == "boom":
            raise OSError("429")
        return {"jobs": [
            dict(title=f"{params['q'].title()} (Himalayas)", companyName="H Co", locationRestrictions=[],
                 pubDate=int(NOW.timestamp()) - 3600,
                 applicationLink=f"https://himalayas.app/companies/h/jobs/{params['q']}?utm_source=api",
                 guid="g"),
            dict(title="Too old", companyName="H", locationRestrictions=["Brazil"], pubDate=1,
                 applicationLink="https://himalayas.app/x", guid="g2"),
        ]}
    raise AssertionError(url)


def test_remote_boards():
    cfg = dict(search_terms=["data analyst", "boom"],
               remotive=dict(categories=["software", "design"], days_back=3), himalayas=dict(days_back=2))
    df = remote_boards.remote_board_jobs(cfg, NOW, get=fake_get, pause=0)
    rem = df[df.site == "remotive"]
    assert list(rem.title) == ["Backend Engineer"]           # sales + old design filtered out
    assert rem.iloc[0].job_url.startswith("https://remotive.com/")  # links back to Remotive
    him = df[df.site == "himalayas"]
    assert list(him.title) == ["Data Analyst (Himalayas)"]   # old job dropped, failed term skipped
    assert him.iloc[0].job_url.startswith("https://himalayas.app/")  # applicationLink used
    assert him.iloc[0].location == "Remote (worldwide)" and bool(him.iloc[0].is_remote)
    html = tracker.build_email_html(tracker.clean(df, {}), NOW)
    assert "Remotive</a> and <a href=\"https://himalayas.app\">Himalayas" in html


def test_remote_board_down_does_not_crash():
    def broken(url, params=None, timeout=60):
        raise OSError("down")
    cfg = dict(search_terms=["x"])
    assert remote_boards.remote_board_jobs(cfg, NOW, get=broken, pause=0).empty


def test_disabled():
    cfg = dict(search_terms=["x"], remotive=dict(enabled=False), himalayas=dict(enabled=False))
    assert remote_boards.remote_board_jobs(cfg, NOW, get=fake_get, pause=0).empty


def test_feed_has_plain_short_description():
    assert tracker.short_text("<p>Build <b>APIs</b> &amp; **ship**</p>\n\n fast") == "Build APIs & ship fast"
    assert tracker.short_text(None) == "" and len(tracker.short_text("x" * 5000)) == 1500
    new = pd.DataFrame([dict(site="himalayas", title="Dev", company="A", location="Remote", date_posted=None,
                             is_remote=True, job_url="https://h/1", search_term="dev", description="<p>Hi</p>")])
    assert tracker.update_feed([], new, NOW)[0]["description"] == "Hi"
