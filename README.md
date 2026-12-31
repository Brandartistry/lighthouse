# Job tracker

Every morning this searches **LinkedIn, Indeed and Google Jobs**, plus the remote-job
boards **Remotive** and **Himalayas**, for tech, software, design and creative jobs posted in the last 24 hours, worldwide, at all levels, and
emails you the **new** ones (jobs you've already been sent are skipped).

It runs free on GitHub Actions. Your phone doesn't need to be on.

## Setup (once, about 10 minutes, works from a phone browser)

### 1. Make a Gmail app password
The tracker sends the email from a Gmail account. Use a spare Gmail if you like.
1. Turn on 2-Step Verification: myaccount.google.com → Security.
2. Go to myaccount.google.com/apppasswords, name it `job tracker`, and tap Create.
3. Copy the 16-letter password. It's for this tracker only, not your normal password.

### 2. Add three secrets to the GitHub repository
Repository → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `SMTP_USER` | the Gmail address that sends the email |
| `SMTP_PASSWORD` | the 16-letter app password |
| `EMAIL_TO` | the address that receives the jobs (can be the same) |

### 3. Run it
Repository → **Actions → Daily job search → Run workflow**. After that it runs by
itself every day at 07:17 Lagos time. A full run takes roughly 20–40 minutes.

## Changing what it searches
Edit `config.yaml` on GitHub (open the file → pencil icon → Commit):
- `search_terms`: the job titles, one per line
- `indeed_countries`: countries Indeed searches
- `remote_only`: `true` for remote jobs only
- `exclude_title_words`: words that hide a job (e.g. `senior`, `unpaid`)

## Good to know
- Remotive and Himalayas are official free feeds, so they are the most reliable
  sources. Remotive shows jobs 24 hours late. Their terms ask that jobs link back
  to them and that they are credited, which the email does. Switch either off in
  `config.yaml` (`enabled: false`).
- Job sites sometimes block automated searches. When a site blocks one search,
  the tracker skips it and carries on, so some days one site may be missing.
- This uses public job listings only. It never logs in to your LinkedIn or any other account.
- `data/jobs.json` is the feed for Lighthouse: the last 7 days of new jobs.
  Lighthouse reads it from `https://raw.githubusercontent.com/<your-username>/lighthouse/main/data/jobs.json`,
  which only works if the repository is **public**. It contains public job ads only; your
  email password stays in GitHub's private secrets.
- `data/latest_jobs.csv` holds the latest list; `data/seen.json` remembers what was sent.

## The Lighthouse app (`docs/`)

A phone app for your job hunt, served free by GitHub Pages. It reads the jobs
this tracker saves to `data/jobs.json` every morning.

- **Home**: today's numbers and your best matches.
- **Scan**: every job from the tracker, marked **Strong / Maybe / Weak** from
  your Recommendations (crafts, skills, city, remote, rate).
- **Board**: jobs you saved, by stage: Saved, Applied, Interview, Offer, Closed.
- **Letters**: Claude writes a cover letter from the job and your details, with
  your own Claude API key.
- **Settings**: Claude key, your name, email and a short CV, backup and restore.

Everything stays on your phone (browser storage). The Claude key is sent only
to Anthropic, and backups leave it out. To install: open the app link in
Chrome, then **⋮ → Add to Home screen**.
