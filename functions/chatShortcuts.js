/**
 * Zahlen-Kurzbefehle für Gustav im Chat.
 * 1–4 schalten um, 5 stoppt alles, 6 holt Wetter & Seetemperatur.
 */

const SHORTCUTS = {
  1: { kind: "toggle-light", label: "Lichterkette an/aus" },
  2: { kind: "toggle-zone", zoneId: "wh2-wintergarten", zoneHint: "beet", label: "Beete an/aus" },
  3: { kind: "toggle-zone", zoneId: "wh1-salat", zoneHint: "salat", label: "Salat an/aus" },
  4: { kind: "toggle-zone", zoneId: "wh1-rechts", zoneHint: "tomaten", label: "Tomaten an/aus" },
  5: { kind: "command", command: "bewässerung stopp", label: "Alles stoppen" },
  6: { kind: "command", command: "Wetter", label: "Wetter & Seetemperatur" },
};

function parse(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  if (/^(kurzbefehle|shortcuts|zahlen|nummerhilfe)\s*[?.!]*$/i.test(s)) {
    return { kind: "help" };
  }
  const m = s.match(/^([1-6])(?:[.)]|️⃣)?\s*[?.!]*$/);
  if (!m) return null;
  const n = Number(m[1]);
  return { n, ...SHORTCUTS[n] };
}

function helpText() {
  return (
    "🔢 *Kurzbefehle*\n\n" +
    "1 · Lichterkette an/aus\n" +
    "2 · Beete an/aus\n" +
    "3 · Salat an/aus\n" +
    "4 · Tomaten an/aus\n" +
    "5 · Alles stoppen (Pumpe und alle Ventile)\n" +
    "6 · Wetter & Seetemperatur\n\n" +
    "Einfach die Zahl schicken. 1–4 schalten um: an wenn aus, aus wenn an.\n\n" +
    "📱 Kurzbefehle fürs Handy einrichten (iPhone & Android): https://manu-manera.github.io/hausamsee/siri-kurzbefehle.html"
  );
}

function looksLike(raw) {
  return Boolean(parse(raw));
}

module.exports = { parse, helpText, looksLike, SHORTCUTS };
