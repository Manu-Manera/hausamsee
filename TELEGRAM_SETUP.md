# Gustav auf Telegram – Setup

WhatsApp-Gustav ist derzeit bei Meta blockiert (`can_send_message: BLOCKED`). Telegram ist der private Ersatz.

## Sicherheit

- Bot nur im Privatchat, Gruppen werden abgelehnt
- Webhook prüft `X-Telegram-Bot-Api-Secret-Token`
- Zugang nur nach WG-Code + WG-Vorname
- Ein Vorname kann nur mit einem Telegram-Konto verbunden sein
- Token, Webhook-Secret und Einladungscode nur in `functions/.env`

## 1. Bot bei BotFather anlegen

1. Telegram öffnen, **@BotFather** suchen
2. `/newbot`
3. Name: `Gustav Haus am See`
4. Username: muss auf `bot` enden, z. B. `HausAmSeeGustavBot`
5. Token kopieren und in `functions/.env` als `TELEGRAM_BOT_TOKEN` eintragen
6. Bei BotFather: `/setjoingroups` → Disable
7. `/setprivacy` → Enable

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
  -d '{"url":"https://europe-west1-haus-am-see-d91ef.cloudfunctions.net/telegramWebhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>","allowed_updates":["message","callback_query"]}'
```

## 3. In der WG verbinden

1. Bot öffnen
2. `/start`
3. WG-Code schicken
4. Vornamen schicken
5. `Hilfe` oder z. B. `Wetter`, `giesse salat`, `Lichterkette`
