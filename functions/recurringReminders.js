/**
 * Dauererinnerungen und Löschen für Gustav.
 * Einmal-Erinnerungen bleiben in index.js (parseErinnerungMessage).
 */

const WEEKDAYS = {
  so: 0, sonntag: 0, sunday: 0,
  mo: 1, montag: 1, monday: 1,
  di: 2, dienstag: 2, tuesday: 2,
  mi: 3, mittwoch: 3, wednesday: 3,
  do: 4, donnerstag: 4, thursday: 4,
  fr: 5, freitag: 5, friday: 5,
  sa: 6, samstag: 6, saturday: 6,
};

const WEEKDAY_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

function zurichParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(date);
  const p = (t) => parts.find((x) => x.type === t)?.value;
  const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: +p("year"),
    month: +p("month"),
    day: +p("day"),
    hour: +p("hour"),
    minute: +p("minute"),
    weekday: wdMap[p("weekday")] ?? 0,
  };
}

function zurichWallToUtcDate(y, m, d, h, min) {
  let guess = Date.UTC(y, m - 1, d, h, min, 0);
  for (let i = 0; i < 20; i++) {
    const parts = zurichParts(new Date(guess));
    if (parts.year === y && parts.month === m && parts.day === d && parts.hour === h && parts.minute === min) {
      return new Date(guess);
    }
    guess += (h * 60 + min - (parts.hour * 60 + parts.minute)) * 60 * 1000;
  }
  return new Date(guess);
}

function addZurichDays(parts, days) {
  const utc = Date.UTC(parts.year, parts.month - 1, parts.day + days, 12, 0, 0);
  return zurichParts(new Date(utc));
}

function extractTime(rest) {
  const colon = rest.match(/(?:\bum\s+)?\b(\d{1,2})[:.h](\d{2})\b/i);
  const uhr = rest.match(/(?:\bum\s+)?\b(\d{1,2})\s*(?:uhr|h)\b/i);
  const um = rest.match(/\bum\s+(\d{1,2})\b(?!\s*(?:uhr|:|\.|h))/i);
  let hh = null;
  let mi = 0;
  let raw = null;
  if (colon) {
    hh = +colon[1];
    mi = +colon[2];
    raw = colon[0];
  } else if (uhr) {
    hh = +uhr[1];
    raw = uhr[0];
  } else if (um) {
    hh = +um[1];
    raw = um[0];
  }
  if (hh === null || Number.isNaN(hh) || hh > 23) return { hh: null, mi: 0, cleaned: rest };
  if (Number.isNaN(mi) || mi > 59) mi = 0;
  return { hh, mi, cleaned: rest.replace(raw, " ") };
}

function extractWeekday(rest) {
  const m = String(rest).match(
    /\b(?:jeden\s+|jede[nr]?\s+|am\s+)?(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sunday|monday|tuesday|wednesday|thursday|friday|saturday|so|mo|di|mi|do|fr|sa)\b/i
  );
  if (!m) return { weekday: null, cleaned: rest };
  const key = m[1].toLowerCase();
  return { weekday: WEEKDAYS[key], cleaned: rest.replace(m[0], " ") };
}

function detectRepeat(text) {
  const s = String(text || "").toLowerCase();
  if (/\b(alle\s*2\s*wochen|alle\s+zwei\s+wochen|zweiwöchentlich|zweiwoechentlich|biweekly|every\s+two\s+weeks)\b/.test(s)) {
    return "biweekly";
  }
  if (/\b(werktags|jeden\s+werktag|wochentags|weekdays)\b/.test(s)) return "weekdays";
  if (/\b(täglich|taeglich|jeden\s+tag|jeden\s+morgen|jeden\s+abend|daily|every\s+day|chaque\s+jour)\b/.test(s)) {
    return "daily";
  }
  if (
    /\b(einmal\s+(die|pro)\s+woche|wöchentlich|woechentlich|jede\s+woche|jeden\s+\w+tag|weekly|every\s+week|chaque\s+semaine)\b/.test(s) ||
    /\bjeden\s+(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag)\b/.test(s)
  ) {
    return "weekly";
  }
  return null;
}

function looksLikeCreate(raw) {
  const s = String(raw || "").trim();
  if (!s) return false;
  if (!detectRepeat(s)) return false;
  return /erinner|remind|rappel/i.test(s) || /^(täglich|taeglich|wöchentlich|woechentlich|daily|weekly)\b/i.test(s);
}

function parseCreate(raw) {
  const original = String(raw || "").trim();
  if (!looksLikeCreate(original)) return null;

  let rest = original
    .replace(/^(bitte\s+)?/i, "")
    .replace(/^(erinner(?:e|ung)?\s*(?:mich|uns)?|remind(?:\s+me)?|rappelle(?:-moi)?)\s*/i, "")
    .trim();

  const repeat = detectRepeat(original);
  if (!repeat) return null;

  rest = rest
    .replace(/\b(alle\s*2\s*wochen|alle\s+zwei\s+wochen|zweiwöchentlich|zweiwoechentlich|biweekly|every\s+two\s+weeks)\b/gi, " ")
    .replace(/\b(werktags|jeden\s+werktag|wochentags|weekdays)\b/gi, " ")
    .replace(/\b(täglich|taeglich|jeden\s+tag|jeden\s+morgen|jeden\s+abend|daily|every\s+day|chaque\s+jour)\b/gi, " ")
    .replace(/\b(einmal\s+(die|pro)\s+woche|wöchentlich|woechentlich|jede\s+woche|weekly|every\s+week|chaque\s+semaine)\b/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  const time = extractTime(rest);
  rest = time.cleaned;
  const wd = extractWeekday(rest);
  rest = wd.cleaned;

  rest = rest
    .replace(/^(mich\s+)?(immer\s+)?(wieder\s+)?/i, "")
    .replace(/\b(an|für|fuer|zu|to|dass|das)\b\s*[:\-–]?\s*/i, " ")
    .replace(/^[:\-–]\s*/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!rest) return null;

  const hour = time.hh === null ? 9 : time.hh;
  const minute = time.hh === null ? 0 : time.mi;
  const nowParts = zurichParts(new Date());
  let weekday = wd.weekday;
  if (repeat === "weekly" || repeat === "biweekly") {
    if (weekday == null) weekday = nowParts.weekday;
  }

  const first = nextOccurrence({
    repeat,
    weekday,
    hour,
    minute,
    after: new Date(Date.now() - 1000),
  });

  return {
    text: rest.slice(0, 500),
    repeat,
    weekday: weekday == null ? null : weekday,
    hour,
    minute,
    date: first.toISOString(),
  };
}

function nextOccurrence({ repeat, weekday, hour, minute, after = new Date() }) {
  const start = zurichParts(after);
  for (let i = 0; i < 21; i++) {
    const day = addZurichDays(start, i);
    const candidate = zurichWallToUtcDate(day.year, day.month, day.day, hour, minute);
    if (candidate.getTime() <= after.getTime()) continue;
    const wd = zurichParts(candidate).weekday;
    if (repeat === "daily") return candidate;
    if (repeat === "weekdays" && wd >= 1 && wd <= 5) return candidate;
    if ((repeat === "weekly" || repeat === "biweekly") && (weekday == null || wd === weekday)) {
      return candidate;
    }
  }
  return zurichWallToUtcDate(start.year, start.month, start.day + 1, hour, minute);
}

function advanceAfterSend(doc, sentAt = new Date()) {
  const repeat = doc.repeat;
  if (!repeat) return null;
  const hour = Number.isInteger(doc.hour) ? doc.hour : zurichParts(new Date(doc.date)).hour;
  const minute = Number.isInteger(doc.minute) ? doc.minute : zurichParts(new Date(doc.date)).minute;
  let after = sentAt;
  if (repeat === "biweekly") {
    const prev = doc.date ? new Date(doc.date) : sentAt;
    const plus = new Date(prev.getTime() + 13 * 24 * 60 * 60 * 1000);
    after = plus > sentAt ? plus : sentAt;
  }
  return nextOccurrence({
    repeat,
    weekday: doc.weekday,
    hour,
    minute,
    after,
  });
}

function describeRepeat(entry) {
  const time = `${String(entry.hour ?? 9).padStart(2, "0")}:${String(entry.minute ?? 0).padStart(2, "0")}`;
  if (entry.repeat === "daily") return `täglich um ${time}`;
  if (entry.repeat === "weekdays") return `werktags um ${time}`;
  if (entry.repeat === "biweekly") {
    const day = entry.weekday == null ? "" : ` ${WEEKDAY_DE[entry.weekday]}`;
    return `alle 2 Wochen${day} um ${time}`;
  }
  if (entry.repeat === "weekly") {
    const day = entry.weekday == null ? "" : ` ${WEEKDAY_DE[entry.weekday]}`;
    return `jeden${day} um ${time}`.replace("jeden um", "wöchentlich um");
  }
  return time;
}

function isListCommand(raw) {
  return /^(meine\s+)?(dauer)?erinnerungen\s*[?.!]*$/i.test(String(raw || "").trim()) ||
    /^(erinnerungen\s+(zeigen|liste|anzeigen)|list reminders)\s*[?.!]*$/i.test(String(raw || "").trim());
}

function parseDelete(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^(alle\s+)?(dauer)?erinnerungen\s+(löschen|loeschen|entfernen|streichen|weg)\s*[?.!]*$/i.test(s) ||
      /^(lösche|loesche|entferne|storniere)\s+(alle\s+)?(meine\s+)?(dauer)?erinnerungen\s*[?.!]*$/i.test(s)) {
    return { all: true, query: "" };
  }

  const patterns = [
    /^(?:bitte\s+)?(?:lösche|loesche|entferne|storniere|kündige|kuendige)\s+(?:die\s+)?(?:dauer)?erinnerung(?:en)?\s*(?:für|fuer|an|zu|:)?\s*(.+)$/i,
    /^(?:dauer)?erinnerung(?:en)?\s*(?:für|fuer|an|zu|:)\s*(.+?)\s+(?:löschen|loeschen|entfernen|streichen|kündigen|kuendigen|weg)\s*[?.!]*$/i,
    /^(?:dauer)?erinnerung(?:en)?\s+(?:löschen|loeschen|entfernen|streichen)\s*[:\-]?\s*(.+)$/i,
    /^(?:dauer)?erinnerung(?:en)?\s+(.+?)\s+(?:löschen|loeschen|entfernen|streichen|kündigen|kuendigen)\s*[?.!]*$/i,
    /^(?:keine|nicht\s+mehr)\s+(?:dauer)?erinnerung(?:en)?\s+(?:mehr\s+)?(?:für|fuer|an|zu)\s+(.+)$/i,
    /^(?:dauer)?erinnerung(?:en)?\s+(?:für|fuer)\s+(.+?)\s+(?:nicht\s+mehr|aus)\s*[?.!]*$/i,
    /^(?:delete|remove|cancel)\s+reminder\s*[:\-]?\s*(.+)$/i,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m && m[1] && m[1].trim()) return { all: false, query: m[1].trim().slice(0, 200) };
  }
  return null;
}

function looksLike(raw) {
  return looksLikeCreate(raw) || Boolean(parseDelete(raw)) || isListCommand(raw);
}

function normalizeOwner(owner) {
  const s = String(owner || "");
  if (s.startsWith("tg:")) return s;
  return s.replace(/\D/g, "");
}

function ownerMatches(docOwner, owners) {
  const want = normalizeOwner(docOwner);
  if (!want) return false;
  return owners.map(normalizeOwner).filter(Boolean).includes(want);
}

function textMatches(text, query) {
  const a = String(text || "").toLowerCase();
  const b = String(query || "").toLowerCase().trim();
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

module.exports = {
  parseCreate,
  parseDelete,
  isListCommand,
  looksLike,
  looksLikeCreate,
  nextOccurrence,
  advanceAfterSend,
  describeRepeat,
  ownerMatches,
  textMatches,
  zurichParts,
};
