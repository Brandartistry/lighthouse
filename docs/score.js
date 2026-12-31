// Green / amber / red match score for a job, from the Recommendations panel.
//   green: the job is one of your crafts, the place works for you, and it
//          mentions at least one of your skills (or you listed no skills)
//   amber: it is one of your crafts, or it mentions your skills
//   red:   neither

const words = (text) => String(text || "").split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);

export function scoreJob(job, prefs = {}) {
  const crafts = words(prefs.crafts);
  const skills = words(prefs.skills);
  const city = String(prefs.city || "").trim().toLowerCase();
  const headline = `${job.title || ""} ${job.category || ""}`.toLowerCase();
  const body = `${headline} ${job.description || ""}`.toLowerCase();
  const place = String(job.location || "").toLowerCase();

  if (!crafts.length && !skills.length) {
    return { level: "amber", label: "Set up", points: 0, craft: false, skills: [], placeOk: true, unset: true };
  }

  const craft = crafts.some((c) => headline.includes(c));
  const skillHits = skills.filter((s) => body.includes(s));
  const remoteOk = prefs.remote !== false && (job.remote === true || /remote|worldwide|anywhere/.test(place));
  const cityOk = city ? place.includes(city) : true;
  const placeOk = remoteOk || cityOk;

  let level = "red";
  if (craft && placeOk && (skills.length === 0 || skillHits.length > 0)) level = "green";
  else if (craft || skillHits.length > 0) level = "amber";

  const points = (craft ? 10 : 0) + skillHits.length * 3 + (placeOk ? 2 : 0);
  const label = { green: "Strong", amber: "Maybe", red: "Weak" }[level];
  return { level, label, points, craft, skills: skillHits, placeOk, unset: false };
}

export function describeScore(score) {
  if (score.unset) return "Add your crafts and skills in Recommendations to score jobs.";
  const parts = [];
  parts.push(score.craft ? "matches your craft" : "not one of your crafts");
  if (score.skills.length) parts.push(`mentions ${score.skills.join(", ")}`);
  parts.push(score.placeOk ? "location works" : "location may not work");
  return parts.join(" · ");
}
