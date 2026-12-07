(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.LeetcodeSessionHistory = api;
})(globalThis, () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const maxProblems = 5_000;
  const maxActivity = 10_000;
  const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const count = (value) => Number.isSafeInteger(value) && value > 0 ? Math.min(value, 1_000_000) : 0;
  const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
  const timestamp = (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) return "";
    if (!calendarDay(value.slice(0, 10))) return "";
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
  };

  function calendarDay(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
    const ms = Date.parse(value);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? value : "";
  }

  function fromDetails(problem, events, { complete = false, capturedAt = new Date().toISOString() } = {}) {
    const days = new Map();
    const unique = new Set();
    const observed = [];
    for (const event of events) {
      const at = timestamp(event.at);
      const date = calendarDay(event.date) || at.slice(0, 10);
      if (!date || (event.id && unique.has(event.id))) continue;
      if (event.id) unique.add(event.id);
      const accepted = event.accepted === true;
      const amount = count(event.count) || 1;
      observed.push({ at, accepted, amount });
      const day = days.get(date) || { date, submissions: 0, accepted: false };
      day.submissions += amount;
      day.accepted ||= accepted;
      days.set(date, day);
    }
    const sessions = [];
    if (complete && observed.every((event) => event.at)) {
      observed.sort((a, b) => a.at.localeCompare(b.at));
      const now = Date.parse(capturedAt);
      for (const event of observed) {
        const previous = sessions.at(-1);
        if (!previous || Date.parse(event.at) - Date.parse(previous.endedAt) > dayMs) {
          sessions.push({ startedAt: event.at, endedAt: event.at, submissions: event.amount,
            outcome: event.accepted ? "accepted" : "no-acceptance" });
        } else {
          previous.endedAt = event.at;
          previous.submissions += event.amount;
          if (event.accepted) previous.outcome = "accepted";
        }
      }
      const last = sessions.at(-1);
      if (last?.outcome === "no-acceptance" && now - Date.parse(last.endedAt) <= dayMs) last.outcome = "unknown";
    }
    return normalizeEntry({
      ...problem, capturedAt, coverage: complete ? "complete" : days.size ? "partial" : "summary",
      activity: [...days.values()], sessions,
    });
  }

  function normalizeEntry(value) {
    const slug = text(value?.slug, 160).toLowerCase();
    const title = text(value?.title, 200);
    if (!slugPattern.test(slug) || !title || /[\u0000-\u001f\u007f]/.test(title)) return null;
    const coverage = ["complete", "partial", "summary"].includes(value.coverage) ? value.coverage : "summary";
    const activity = mergeDays([], value.activity);
    const sessions = [];
    if (coverage === "complete" && Array.isArray(value.sessions)) {
      for (const session of value.sessions.slice(0, maxActivity)) {
        const startedAt = timestamp(session?.startedAt);
        const endedAt = timestamp(session?.endedAt);
        const submissions = count(session?.submissions);
        const outcome = session?.outcome;
        if (startedAt && endedAt >= startedAt && submissions && ["accepted", "no-acceptance", "unknown"].includes(outcome)) {
          sessions.push({ startedAt, endedAt, submissions, outcome });
        }
      }
      sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    }
    return {
      slug, title, url: `https://leetcode.com/problems/${slug}/`,
      difficulty: ["Easy", "Medium", "Hard"].includes(value.difficulty) ? value.difficulty : "",
      lastSubmitted: calendarDay(value.lastSubmitted),
      lastAccepted: typeof value.lastAccepted === "boolean" ? value.lastAccepted : null,
      reportedSubmissions: count(value.reportedSubmissions),
      capturedAt: timestamp(value.capturedAt), coverage, activity, sessions,
    };
  }

  function mergeDays(first, second) {
    const days = new Map();
    for (const entries of [first, second]) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries.slice(0, maxActivity)) {
        const date = calendarDay(entry?.date);
        const submissions = count(entry?.submissions);
        if (!date || !submissions) continue;
        const old = days.get(date);
        days.set(date, { date, submissions: Math.max(submissions, old?.submissions || 0),
          accepted: entry.accepted === true || old?.accepted === true });
      }
    }
    return [...days.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, maxActivity);
  }

  function mergeEntries(current, incoming) {
    const bySlug = new Map();
    for (const records of [current, incoming]) {
      if (!Array.isArray(records)) continue;
      for (const record of records.slice(0, maxProblems)) {
        const entry = normalizeEntry(record);
        if (!entry) continue;
        const old = bySlug.get(entry.slug);
        if (!old) {
          if (bySlug.size < maxProblems) bySlug.set(entry.slug, entry);
          continue;
        }
        const newer = entry.capturedAt >= old.capturedAt ? entry : old;
        const older = newer === entry ? old : entry;
        const dated = newer.coverage === "complete" ? newer : older;
        const timed = newer.sessions.length ? newer.sessions : older.sessions;
        bySlug.set(entry.slug, {
          ...newer, coverage: dated.coverage === "complete" ? "complete" :
            old.activity.length || entry.activity.length ? "partial" : "summary",
          activity: mergeDays(older.activity, newer.activity), sessions: timed,
        });
      }
    }
    return [...bySlug.values()];
  }

  function fromLegacyRows(rows, capturedAt) {
    const grouped = new Map();
    for (const row of (Array.isArray(rows) ? rows.slice(0, 50_000) : [])) {
      const entry = normalizeEntry({ ...row, capturedAt });
      if (!entry) continue;
      const group = grouped.get(entry.slug) || { entry, events: [] };
      if (row.observation === "submission-day") {
        group.events.push({ date: row.date, accepted: /^accepted$/i.test(row.result), count: row.submissions });
      } else if (!group.entry.lastSubmitted || row.date >= group.entry.lastSubmitted) {
        group.entry.lastSubmitted = calendarDay(row.date);
        group.entry.lastAccepted = /^accepted$/i.test(row.result);
        group.entry.reportedSubmissions = count(row.submissions);
      }
      grouped.set(entry.slug, group);
    }
    return [...grouped.values()].slice(0, maxProblems)
      .map(({ entry, events }) => fromDetails(entry, events, { capturedAt }));
  }

  return { fromDetails, fromLegacyRows, mergeEntries, normalizeEntry, timestamp, maxProblems };
});
