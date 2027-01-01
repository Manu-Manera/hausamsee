# Gustav auf Telegram – Setup

WhatsApp-Gustav ist derzeit bei Meta blockiert (`can_send_message: BLOCKED`). Telegram ist der private Ersatz.

## Sicherheit

- Privatchat und freigeschaltete WG-Gruppen
- In Gruppen nur nach Ansprache: `@Gustav`, Antwort auf Gustav, oder `/hilfe`
- Nur verbundene WG-Mitglieder können Befehle geben
- Gruppe wird nur von einem verbundenen Mitglied freigeschaltet (`/gruppe` oder Bot hinzufügen)
- Webhook prüft `X-Telegram-Bot-Api-Secret-Token`
- Zugang nur nach WG-Code + WG-Vorname, Pairing nur privat
- Ein Vorname kann nur mit einem Telegram-Konto verbunden sein
- Token, Webhook-Secret und Einladungscode nur in `functions/.env`

## 1. Bot bei BotFather anlegen

1. Telegram öffnen, **@BotFather** suchen
2. `/newbot`
3. Name: `Gustav Haus am See`
4. Username: `@HausAmSeeGustavBot`
5. Token kopieren und in `functions/.env` als `TELEGRAM_BOT_TOKEN` eintragen
6. Bei BotFather: `/setjoingroups` → Enable
7. `/setprivacy` → Enable (Gustav sieht in Gruppen nur Erwähnungen und Befehle)

## 2. Functions deployen

```bash
cd "/Users/manumanera/Haus am See"
npx firebase-tools deploy --only functions:telegramWebhook,firestore:rules --project haus-am-see-d91ef
```

Webhook setzen:

```bash
# URL nach dem Deploy, Secret aus .env
curl -s "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://europe-west1-haus-am-see-d91ef.cloudfunctions.net/telegramWebhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>","allowed_updates":["message","callback_query","my_chat_member"]}'
```

## 3. In der WG verbinden

1. Bot öffnen
2. `/start`
3. WG-Code schicken
4. Vornamen schicken
5. `Hilfe` oder z. B. `1` Lichterkette an/aus, `2` Beete an/aus, `5` alles stoppen, `6` Wetter & Seetemperatur

## 4. WG-Gruppe

1. Bot zur Telegram-Gruppe hinzufügen (nur als verbundenes Mitglied)
2. Falls nötig in der Gruppe `/gruppe` schreiben
3. In der Gruppe z. B. `@Gustav Wetter` oder `/hilfe`
4. Den WG-Code nie in die Gruppe schreiben
