const assert = require("assert");
const shortcuts = require("./chatShortcuts");
const rem = require("./recurringReminders");

assert.strictEqual(shortcuts.parse("1").kind, "toggle-light");
assert.strictEqual(shortcuts.parse("2").kind, "toggle-zone");
assert.strictEqual(shortcuts.parse("2").zoneId, "wh2-wintergarten");
assert.strictEqual(shortcuts.parse("3.").zoneId, "wh1-salat");
assert.strictEqual(shortcuts.parse("4)").zoneId, "wh1-rechts");
assert.strictEqual(shortcuts.parse("5").command, "bewässerung stopp");
assert.strictEqual(shortcuts.parse("6").command, "Wetter");
assert.strictEqual(shortcuts.parse("6.").command, "Wetter");
assert.strictEqual(shortcuts.parse("7"), null);
assert.strictEqual(shortcuts.parse("Kurzbefehle").kind, "help");
assert.match(shortcuts.helpText(), /6 · Wetter & Seetemperatur/);
assert.strictEqual(shortcuts.parse("12"), null);
assert.strictEqual(shortcuts.parse("1 bitte"), null);

const weekly = rem.parseCreate("Erinnere mich einmal die Woche an Müll rausbringen");
assert.ok(weekly);
assert.strictEqual(weekly.repeat, "weekly");
assert.match(weekly.text, /Müll rausbringen/i);

const daily = rem.parseCreate("erinnere mich täglich um 8 an Medikamente");
assert.ok(daily);
assert.strictEqual(daily.repeat, "daily");
assert.strictEqual(daily.hour, 8);
assert.match(daily.text, /Medikamente/i);

const monday = rem.parseCreate("Erinner mich jeden Montag um 9 an: Rechnung");
assert.ok(monday);
assert.strictEqual(monday.repeat, "weekly");
assert.strictEqual(monday.weekday, 1);
assert.match(monday.text, /Rechnung/i);

assert.ok(rem.parseDelete("Erinnerung für Müll entfernen"));
assert.strictEqual(rem.parseDelete("Erinnerung für Müll entfernen").query.toLowerCase().includes("müll"), true);
assert.ok(rem.parseDelete("lösche Erinnerung Medikamente"));
assert.ok(rem.parseDelete("keine Erinnerung mehr für Rechnung"));
assert.ok(rem.parseDelete("Erinnerung Müll löschen"));
assert.strictEqual(rem.parseDelete("alle Erinnerungen löschen").all, true);
assert.strictEqual(rem.parseCreate("Erinner mich 30.4. um 8 Uhr an: Rechnung zahlen"), null);
assert.strictEqual(rem.isListCommand("Meine Erinnerungen"), true);

console.log("ok");
