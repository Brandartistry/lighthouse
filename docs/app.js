// Lighthouse: a job-hunt app that keeps everything on this phone.
// Jobs come from the daily tracker feed (data/jobs.json in this repository).
// Letters are written by Claude with the user's own key, which never leaves
// this phone except to go to Anthropic.

import { scoreJob, describeScore } from "./score.js";

const FEED_URL = "https://raw.githubusercontent.com/Brandartistry/lighthouse/main/data/jobs.json";
const LETTER_MODEL = "claude-opus-5-5";
const STAGES = ["Saved", "Applied", "Interview", "Offer", "Closed"];
const SOURCE_LINKS = {
  remotive: ["Remotive", "https://remotive.com"],
  himalayas: ["Himalayas", "https://himalayas.app"],
};

// ---------- storage (this phone only) ----------
const KEYS = { settings: "lh.settings", board: "lh.board", hidden: "lh.hidden", feed: "lh.feed" };

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

const state = {
  settings: load(KEYS.settings, {
    apiKey: "", name: "", email: "", profile: "",
    prefs: { crafts: "", skills: "", city: "", remote: true, rate: "" },
  }),
  board: load(KEYS.board, {}),
  hidden: new Set(load(KEYS.hidden, [])),
  feed: load(KEYS.feed, { updated: null, jobs: [], fetchedAt: null }),
  scanFilter: "all",
  scanQuery: "",
  boardStage: "Saved",
};

function persist() {
  save(KEYS.settings, state.settings);
  save(KEYS.board, state.board);
  save(KEYS.hidden, [...state.hidden]);
}

// ---------- helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "#");

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
}

function timeAgo(iso) {
  if (!iso) return "never";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 0)} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} days ago`;
}

function sourceLabel(site) {
  const s = SOURCE_LINKS[site];
  const names = { indeed: "Indeed", linkedin: "LinkedIn", google: "Google Jobs", glassdoor: "Glassdoor", zip_recruiter: "ZipRecruiter" };
  return s ? `via <a href="${s[1]}" target="_blank" rel="noopener">${s[0]}</a>` : `via ${esc(names[site] || site)}`;
}

function scored(job) {
  return { ...job, score: scoreJob(job, state.settings.prefs) };
}

// ---------- feed ----------
async function refreshFeed({ quiet = false } = {}) {
  const btn = $("#refresh-btn");
  btn.setAttribute("aria-busy", "true");
  try {
    const res = await fetch(`${FEED_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.feed = { updated: data.updated, jobs: Array.isArray(data.jobs) ? data.jobs : [], fetchedAt: new Date().toISOString() };
    save(KEYS.feed, state.feed);
    if (!quiet) toast(`${state.feed.jobs.length} jobs from the tracker`);
  } catch (err) {
    if (!quiet) toast("Couldn't reach the tracker. Showing saved jobs.");
    console.warn("feed", err);
  } finally {
    btn.removeAttribute("aria-busy");
    render();
  }
}

function feedJobs() {
  return state.feed.jobs.filter((j) => j && j.url && !state.hidden.has(j.url) && !state.board[j.url]).map(scored);
}

// ---------- views ----------
function jobItem(job) {
  const meta = [job.company, job.location, job.remote ? "Remote" : ""].filter(Boolean).map(esc).join(" · ");
  return `<li><button class="job" type="button" data-job="${esc(job.url)}">
    <span class="job-title">${esc(job.title)}</span>
    <span class="badge ${job.score.level}">${esc(job.score.label)}</span>
    <span class="job-meta">${meta || "&nbsp;"}</span>
    <span class="job-source">${sourceLabel(job.site)}${job.posted ? ` · posted ${esc(String(job.posted).slice(0, 10))}` : ""}</span>
  </button></li>`;
}

function viewHome() {
  const jobs = feedJobs();
  const green = jobs.filter((j) => j.score.level === "green");
  const boardItems = Object.values(state.board);
  const applied = boardItems.filter((b) => b.stage !== "Saved").length;
  const top = [...jobs].sort((a, b) => b.score.points - a.score.points).slice(0, 5);
  const needsSetup = !state.settings.prefs.crafts && !state.settings.prefs.skills;
  return `
    <p class="eyebrow">TODAY</p>
    <h1>${state.settings.name ? `Hi, ${esc(state.settings.name.split(" ")[0])}` : "Your job hunt"}</h1>
    <div class="stats">
      <div class="stat"><b>${jobs.length}</b><span>new jobs</span></div>
      <div class="stat"><b>${green.length}</b><span>strong matches</span></div>
      <div class="stat"><b>${applied}</b><span>in progress</span></div>
    </div>
    ${needsSetup ? `<section class="card"><h2>Set what you're looking for</h2>
      <p class="muted">Add your crafts and skills so Lighthouse can mark jobs green, amber or red.</p>
      <a class="btn primary" href="#scan">Open Recommendations</a></section>` : ""}
    <section class="card">
      <h2>Best matches</h2>
      <p class="muted small">Tracker updated ${esc(timeAgo(state.feed.updated))}</p>
      ${top.length ? `<ul class="jobs">${top.map(jobItem).join("")}</ul>` : `<p class="empty">No jobs yet. Tap ↻ at the top to check the tracker.</p>`}
      ${jobs.length > 5 ? `<div class="row"><a class="btn" href="#scan">See all ${jobs.length} jobs</a></div>` : ""}
    </section>`;
}

function viewScan() {
  const p = state.settings.prefs;
  const q = state.scanQuery.trim().toLowerCase();
  let jobs = feedJobs();
  const counts = { all: jobs.length, green: 0, amber: 0, red: 0 };
  jobs.forEach((j) => counts[j.score.level]++);
  if (state.scanFilter !== "all") jobs = jobs.filter((j) => j.score.level === state.scanFilter);
  if (q) jobs = jobs.filter((j) => `${j.title} ${j.company} ${j.location} ${j.category}`.toLowerCase().includes(q));
  jobs.sort((a, b) => b.score.points - a.score.points);
  const shown = jobs.slice(0, 150);
  const chip = (key, label) => `<button class="chip" type="button" data-filter="${key}" aria-pressed="${state.scanFilter === key}">${label} (${counts[key]})</button>`;
  return `
    <p class="eyebrow">FROM THE TRACKER</p>
    <h1>Scan</h1>
    <details class="card" ${!p.crafts && !p.skills ? "open" : ""}>
      <summary><h2 style="display:inline">Recommendations</h2></summary>
      <form id="prefs-form">
        <label for="p-crafts">Crafts (job types, comma separated)</label>
        <input id="p-crafts" name="crafts" type="text" value="${esc(p.crafts)}" placeholder="designer, developer, video editor">
        <label for="p-skills">Skills</label>
        <input id="p-skills" name="skills" type="text" value="${esc(p.skills)}" placeholder="figma, react, branding">
        <label for="p-city">City or country</label>
        <input id="p-city" name="city" type="text" value="${esc(p.city)}" placeholder="Lagos">
        <label><input name="remote" type="checkbox" ${p.remote ? "checked" : ""}> Remote jobs count as a good location</label>
        <label for="p-rate">Your rate (used in letters)</label>
        <input id="p-rate" name="rate" type="text" value="${esc(p.rate)}" placeholder="$25/hour or ₦400k/month">
        <div class="row"><button class="btn primary" type="submit">Save</button></div>
      </form>
    </details>
    <label for="scan-q" class="visually-hidden">Search jobs</label>
    <input id="scan-q" type="search" placeholder="Search title, company, place" value="${esc(state.scanQuery)}">
    <div class="filters" role="group" aria-label="Match filter" style="margin-top:12px">
      ${chip("all", "All")}${chip("green", "Strong")}${chip("amber", "Maybe")}${chip("red", "Weak")}
    </div>
    ${shown.length ? `<ul class="jobs">${shown.map(jobItem).join("")}</ul>` : `<p class="empty">${state.feed.jobs.length ? "No jobs match this filter." : "No jobs yet. Tap ↻ at the top."}</p>`}
    ${jobs.length > shown.length ? `<p class="muted small">Showing the best ${shown.length} of ${jobs.length}. Search to narrow it down.</p>` : ""}`;
}

function viewBoard() {
  const items = Object.values(state.board);
  const counts = Object.fromEntries(STAGES.map((s) => [s, items.filter((i) => i.stage === s).length]));
  const list = items.filter((i) => i.stage === state.boardStage)
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).map(scored);
  return `
    <p class="eyebrow">YOUR APPLICATIONS</p>
    <h1>Board</h1>
    <div class="stages" role="group" aria-label="Stage">
      ${STAGES.map((s) => `<button class="chip" type="button" data-stage="${s}" aria-pressed="${state.boardStage === s}">${s}<span class="stage-count">${counts[s]}</span></button>`).join("")}
    </div>
    ${list.length ? `<ul class="jobs">${list.map(jobItem).join("")}</ul>`
      : `<p class="empty">Nothing in ${esc(state.boardStage)} yet.${state.boardStage === "Saved" ? " Save jobs from Scan." : ""}</p>`}`;
}

function viewSettings() {
  const s = state.settings;
  return `
    <p class="eyebrow">THIS PHONE</p>
    <h1>Settings</h1>
    <section class="card">
      ${s.apiKey ? `<div class="claude-ok"><div class="mark" aria-hidden="true">✦</div><div>
          <h2>Claude</h2><p class="muted">Connected. Letters are written by Claude from each job description.</p></div></div>
          <div class="row"><button class="btn" type="button" id="remove-key">Remove key</button></div>`
        : `<h2>Claude</h2>
          <form id="key-form">
            <label for="api-key">Claude API key</label>
            <input id="api-key" name="key" type="password" autocomplete="off" placeholder="sk-ant-…" required>
            <p class="hint">Create one at platform.claude.com → API keys. It's stored only on this phone and sent only to Anthropic.</p>
            <div class="row"><button class="btn primary" type="submit">Connect</button></div>
          </form>`}
      <p class="hint">Each letter is billed to your Anthropic account, usually a few cents.</p>
    </section>
    <section class="card">
      <h2>You</h2>
      <form id="me-form">
        <label for="me-name">Name on your applications</label>
        <input id="me-name" name="name" type="text" value="${esc(s.name)}" autocomplete="name">
        <label for="me-email">Your email</label>
        <input id="me-email" name="email" type="email" value="${esc(s.email)}" autocomplete="email">
        <label for="me-profile">About you (for letters)</label>
        <textarea id="me-profile" name="profile" placeholder="Paste a short CV: experience, best projects, tools, links to your portfolio.">${esc(s.profile)}</textarea>
        <div class="row"><button class="btn primary" type="submit">Save</button></div>
      </form>
      <p class="hint">Crafts, skills, city and rate for the green, amber and red recommendations are set in Recommendations on the Scan screen.</p>
    </section>
    <section class="card">
      <h2>Your data</h2>
      <p class="muted">Everything lives on this phone. Nothing is sent to a Lighthouse server, because there isn't one.</p>
      <div class="row">
        <button class="btn" type="button" id="backup">Back up to a file</button>
        <label class="btn" for="restore" style="margin:0">Restore from a file</label>
        <input id="restore" type="file" accept="application/json,.json" hidden>
      </div>
      <div class="row"><button class="btn danger" type="button" id="clear-board">Clear board</button></div>
    </section>`;
}

const VIEWS = { home: viewHome, scan: viewScan, board: viewBoard, settings: viewSettings };

function currentTab() {
  const t = location.hash.replace("#", "");
  return VIEWS[t] ? t : "home";
}

function render() {
  const tab = currentTab();
  $("#view").innerHTML = VIEWS[tab]();
  document.querySelectorAll(".tabbar a").forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
}

// ---------- job sheet ----------
function findJob(url) {
  return state.board[url] || state.feed.jobs.find((j) => j.url === url);
}

function openJob(url) {
  const job = findJob(url);
  if (!job) return;
  const j = scored(job);
  const onBoard = Boolean(state.board[url]);
  const sheet = $("#sheet");
  sheet.innerHTML = `
    <div class="sheet-head">
      <div>
        <h2 id="sheet-title">${esc(j.title)}</h2>
        <p class="muted small">${[j.company, j.location, j.remote ? "Remote" : ""].filter(Boolean).map(esc).join(" · ")}</p>
      </div>
      <button class="icon-btn" type="button" data-close aria-label="Close">✕</button>
    </div>
    <p><span class="badge ${j.score.level}">${esc(j.score.label)}</span> <span class="muted small">${esc(describeScore(j.score))}</span></p>
    <p class="small muted">${sourceLabel(j.site)}${j.posted ? ` · posted ${esc(String(j.posted).slice(0, 10))}` : ""}</p>
    <label for="job-desc">Job description</label>
    <textarea id="job-desc" placeholder="No description came with this job. Paste it here from the job page for a better letter.">${esc(job.description || "")}</textarea>
    <div class="row">
      <a class="btn primary" href="${esc(safeUrl(j.url))}" target="_blank" rel="noopener">Open job</a>
      ${onBoard
        ? `<label class="visually-hidden" for="stage-select">Stage</label>
           <select id="stage-select" style="width:auto">${STAGES.map((s) => `<option ${s === job.stage ? "selected" : ""}>${s}</option>`).join("")}</select>`
        : `<button class="btn" type="button" id="save-job">Save to board</button>
           <button class="btn" type="button" id="hide-job">Not for me</button>`}
    </div>
    <h2 style="margin-top:20px">Letter</h2>
    <div id="letter-box">${job.letter ? `<div class="letter">${esc(job.letter)}</div>` : `<p class="muted small">Claude writes a cover letter from this job and your details.</p>`}</div>
    <div class="row">
      <button class="btn primary" type="button" id="write-letter">${job.letter ? "Write again" : "Write letter with Claude"}</button>
      ${job.letter ? `<button class="btn" type="button" id="copy-letter">Copy</button>` : ""}
      ${onBoard ? `<button class="btn danger" type="button" id="remove-job">Remove</button>` : ""}
    </div>`;
  sheet.dataset.url = url;
  if (!sheet.open) sheet.showModal();
}

function addToBoard(url, stage = "Saved") {
  const job = findJob(url);
  if (!job) return;
  const desc = $("#job-desc")?.value ?? job.description;
  state.board[url] = { ...job, description: desc, stage, savedAt: job.savedAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
  persist();
}

// ---------- Claude letters ----------
let clientPromise = null;
async function claude() {
  if (!clientPromise) {
    clientPromise = import("./vendor/anthropic-sdk.mjs").then(({ default: Anthropic }) =>
      new Anthropic({ apiKey: state.settings.apiKey, dangerouslyAllowBrowser: true }));
  }
  return clientPromise;
}

async function writeLetter(url) {
  const s = state.settings;
  if (!s.apiKey) { toast("Add your Claude key in Settings first."); return; }
  const job = findJob(url);
  const description = $("#job-desc").value.trim();
  const btn = $("#write-letter");
  btn.disabled = true;
  btn.textContent = "Writing…";
  try {
    const client = await claude();
    const response = await client.beta.messages.create({
      model: LETTER_MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: "You write short, specific cover letters for job applications. Use only facts from the applicant's details; never invent experience, employers, numbers or links. Plain text, no placeholders in brackets, 180-260 words, ready to paste into an email or application form.",
      messages: [{
        role: "user",
        content: `Write a cover letter for this job.

JOB
Title: ${job.title}
Company: ${job.company || "unknown"}
Location: ${job.location || "unknown"}${job.remote ? " (remote)" : ""}
Description: ${description || "(none given; base the letter on the title and company)"}

APPLICANT
Name: ${s.name || "(not given)"}
Email: ${s.email || "(not given)"}
Crafts: ${s.prefs.crafts || "(not given)"}
Skills: ${s.prefs.skills || "(not given)"}
Based in: ${s.prefs.city || "(not given)"}
Rate: ${s.prefs.rate || "(not given; don't mention pay)"}
About: ${s.profile || "(not given)"}`,
      }],
    });
    if (response.stop_reason === "refusal") throw new Error("Claude declined to write this letter.");
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (!text) throw new Error("Claude returned no text.");
    if (!state.board[url]) addToBoard(url);
    state.board[url].letter = text;
    state.board[url].description = description;
    state.board[url].updatedAt = new Date().toISOString();
    persist();
    openJob(url);
    render();
    toast("Letter ready and job saved to your board");
  } catch (err) {
    const status = err?.status;
    const msg = status === 401 ? "Your Claude key was refused. Check it in Settings."
      : status === 429 ? "Too many requests. Try again in a minute."
      : status === 400 && /credit/i.test(err?.message || "") ? "Your Anthropic credit has run out."
      : err?.message || "Something went wrong.";
    toast(msg);
    btn.disabled = false;
    btn.textContent = "Write letter with Claude";
  }
}

// ---------- backup ----------
function backup() {
  const data = { app: "lighthouse", version: 1, exportedAt: new Date().toISOString(),
    settings: { ...state.settings, apiKey: "" }, board: state.board, hidden: [...state.hidden] };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `lighthouse-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("Backup saved (your Claude key is left out)");
}

async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "lighthouse" || typeof data.board !== "object") throw new Error("not a Lighthouse backup");
    const key = state.settings.apiKey;
    state.settings = { ...state.settings, ...data.settings, apiKey: key,
      prefs: { ...state.settings.prefs, ...(data.settings?.prefs || {}) } };
    state.board = data.board || {};
    state.hidden = new Set(data.hidden || []);
    persist();
    render();
    toast("Backup restored");
  } catch (err) {
    toast(`Couldn't restore: ${err.message}`);
  }
}

// ---------- events ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest("button, [data-close]");
  if (!t) return;
  if (t.dataset.job) return openJob(t.dataset.job);
  if (t.dataset.filter) { state.scanFilter = t.dataset.filter; return render(); }
  if (t.dataset.stage) { state.boardStage = t.dataset.stage; return render(); }
  if (t.hasAttribute("data-close")) return $("#sheet").close();
  const url = $("#sheet").dataset.url;
  switch (t.id) {
    case "refresh-btn": return refreshFeed();
    case "save-job": addToBoard(url); openJob(url); render(); return toast("Saved to your board");
    case "hide-job": state.hidden.add(url); persist(); $("#sheet").close(); render(); return toast("Hidden");
    case "remove-job":
      if (confirm("Remove this job and its letter from your board?")) { delete state.board[url]; persist(); $("#sheet").close(); render(); }
      return;
    case "write-letter": return writeLetter(url);
    case "copy-letter":
      return navigator.clipboard.writeText(state.board[url]?.letter || "").then(() => toast("Letter copied"), () => toast("Couldn't copy"));
    case "remove-key":
      if (confirm("Remove your Claude key from this phone?")) { state.settings.apiKey = ""; clientPromise = null; persist(); render(); }
      return;
    case "backup": return backup();
    case "clear-board":
      if (confirm("Delete every job and letter on your board? This can't be undone unless you have a backup.")) { state.board = {}; persist(); render(); toast("Board cleared"); }
      return;
  }
});

document.addEventListener("change", (e) => {
  if (e.target.id === "stage-select") {
    const url = $("#sheet").dataset.url;
    state.board[url].stage = e.target.value;
    state.board[url].updatedAt = new Date().toISOString();
    persist(); render(); toast(`Moved to ${e.target.value}`);
  }
  if (e.target.id === "restore" && e.target.files[0]) restore(e.target.files[0]);
});

document.addEventListener("input", (e) => {
  if (e.target.id === "scan-q") {
    state.scanQuery = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const q = $("#scan-q");
    q.focus();
    q.setSelectionRange(pos, pos);
  }
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (e.target.id === "key-form") {
    const key = String(f.get("key") || "").trim();
    if (!key.startsWith("sk-ant-")) return toast("That doesn't look like a Claude key (it starts with sk-ant-).");
    state.settings.apiKey = key; clientPromise = null; persist(); render(); return toast("Claude connected");
  }
  if (e.target.id === "me-form") {
    Object.assign(state.settings, { name: f.get("name").trim(), email: f.get("email").trim(), profile: f.get("profile").trim() });
    persist(); return toast("Saved");
  }
  if (e.target.id === "prefs-form") {
    state.settings.prefs = { crafts: f.get("crafts").trim(), skills: f.get("skills").trim(), city: f.get("city").trim(),
      remote: f.get("remote") === "on", rate: f.get("rate").trim() };
    persist(); render(); return toast("Recommendations updated");
  }
});

$("#sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); $("#view").focus({ preventScroll: true }); });

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

render();
const stale = !state.feed.fetchedAt || Date.now() - new Date(state.feed.fetchedAt).getTime() > 30 * 60000;
if (stale) refreshFeed({ quiet: state.feed.jobs.length > 0 });
