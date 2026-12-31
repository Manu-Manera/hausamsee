/**
 * Zahlen-Kurzbefehle für Gustav im Chat.
 * 1 Lichterkette, 2 Beete, 3 Salat, 4 Tomaten, 5 Stopp.
 */

const SHORTCUTS = {
  1: { kind: "toggle-light", label: "Lichterkette an/aus" },
  2: { kind: "command", command: "giesse beet", label: "Beete giessen" },
  3: { kind: "command", command: "giesse salat", label: "Salat giessen" },
  4: { kind: "command", command: "giesse tomaten", label: "Tomaten giessen" },
  5: { kind: "command", command: "bewässerung stopp", label: "Alles stoppen" },
};

function parse(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^(kurzbefehle|shortcuts|zahlen|nummerhilfe)\s*[?.!]*$/i.test(s)) {
    return { kind: "help" };
  }
  const m = s.match(/^([1-5])(?:[.)]|️⃣)?\s*[?.!]*$/);
  if (!m) return null;
  const n = Number(m[1]);
  return { n, ...SHORTCUTS[n] };
}

function helpText() {
  return (
    "🔢 *Kurzbefehle*\n\n" +
    "1 · Lichterkette an/aus\n" +
    "2 · Beete giessen\n" +
    "3 · Salat giessen\n" +
    "4 · Tomaten giessen\n" +
    "5 · Alles stoppen (Pumpe und alle Ventile)\n\n" +
    "Einfach die Zahl schicken. 1 schaltet um: an wenn aus, aus wenn an."
  );
}

function looksLike(raw) {
  return Boolean(parse(raw));
}

module.exports = { parse, helpText, looksLike, SHORTCUTS };
