/**
 * Telegram-Transport für Gustav.
 * Token und Secrets nur aus functions/.env – nie committen.
 */

const crypto = require("crypto");
const { FieldValue } = require("firebase-admin/firestore");

const USERS_DOC = "telegramUsers";
const PAIR_DOC = "telegramPairing";
const GROUPS_DOC = "telegramGroups";
const RATE_COL = "telegramRate";
const MAX_TEXT = 4000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 25;

function botToken() {
  return String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

function webhookSecret() {
  return String(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
}

function inviteCode() {
  return String(process.env.TELEGRAM_INVITE_CODE || "").trim();
}

function isConfigured() {
  return Boolean(botToken() && webhookSecret() && inviteCode());
}

function isTelegramAddress(to) {
  return String(to || "").startsWith("tg:");
}

function chatIdFromAddress(to) {
  const s = String(to || "");
  if (s.startsWith("tg:")) return s.slice(3);
  return "";
}

function addressFromChatId(chatId) {
  return `tg:${String(chatId || "").trim()}`;
}

function chatKey(from) {
  const s = String(from || "");
  if (s.startsWith("tg:")) return s;
  return s.replace(/\D/g, "");
}

function timingSafeEqualStr(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (!left.length || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function verifyWebhookSecret(headerValue) {
  const expected = webhookSecret();
  if (!expected) return false;
  return timingSafeEqualStr(headerValue, expected);
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** WhatsApp-Markdown grob nach Telegram-HTML übersetzen. */
function toTelegramHtml(text) {
  let s = escapeHtml(text);
  s = s.replace(/```([\s\S]*?)```/g, "<pre>$1</pre>");
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*([^*\n]+)\*/g, "<b>$1</b>");
  s = s.replace(/_([^_\n]+)_/g, "<i>$1</i>");
  return s;
}

async function telegramApi(method, payload, isForm = false) {
  const token = botToken();
  if (!token) return { ok: false, error: "no_token" };
  const url = `https://api.telegram.org/bot${token}/${method}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      body: isForm ? payload : JSON.stringify(payload || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      return { ok: false, status: res.status, error: data.description || "telegram_error", data };
    }
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

async function sendText(chatId, text, extra = {}) {
  const body = String(text || "").slice(0, MAX_TEXT);
  if (!chatId || !body) return false;
  const r = await telegramApi("sendMessage", {
    chat_id: chatId,
    text: toTelegramHtml(body),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  });
  if (!r.ok) {
    // Fallback ohne HTML, falls Markup kaputt ist
    const plain = await telegramApi("sendMessage", {
      chat_id: chatId,
      text: body,
      disable_web_page_preview: true,
      ...extra,
    });
    return plain.ok;
  }
  return true;
}

async function sendPhoto(chatId, imageBuffer, caption) {
  if (!chatId || !imageBuffer?.length) return false;
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("photo", new Blob([imageBuffer], { type: "image/png" }), "gustav.png");
  if (caption) {
    form.append("caption", toTelegramHtml(String(caption).slice(0, 1000)));
    form.append("parse_mode", "HTML");
  }
  const r = await telegramApi("sendPhoto", form, true);
  return r.ok;
}

async function sendButtons(chatId, { body, footer, buttons }) {
  const rows = (buttons || []).slice(0, 8).map((b) => ([{
    text: String(b.title || "OK").slice(0, 64),
    callback_data: String(b.id || "").slice(0, 64),
  }]));
  const text = [body, footer].filter(Boolean).join("\n\n");
  return sendText(chatId, text, {
    reply_markup: { inline_keyboard: rows },
  });
}

async function sendCta(chatId, { body, displayText, url, footer }) {
  const text = [body, footer, url].filter(Boolean).join("\n\n");
  return sendText(chatId, text, {
    reply_markup: {
      inline_keyboard: [[{ text: String(displayText || "Öffnen").slice(0, 64), url: String(url) }]],
    },
  });
}

async function downloadFile(fileId) {
  const token = botToken();
  if (!token || !fileId) return null;
  const meta = await telegramApi("getFile", { file_id: fileId });
  const path = meta?.data?.result?.file_path;
  if (!meta.ok || !path) return null;
  try {
    const res = await fetch(`https://api.telegram.org/file/bot${token}/${path}`);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 3_500_000) return null;
    const lower = String(path).toLowerCase();
    const mime = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

async function loadUsers(db) {
  try {
    const snap = await db.collection("config").doc(USERS_DOC).get();
    return snap.exists ? snap.data() || {} : {};
  } catch {
    return {};
  }
}

async function getPairedUser(db, userId) {
  const users = await loadUsers(db);
  const row = users[String(userId)];
  if (!row || !row.name) return null;
  return row;
}

async function getResidentForAddress(db, from) {
  if (!isTelegramAddress(from)) return null;
  const chatId = chatIdFromAddress(from);
  const row = await getPairedUser(db, chatId);
  return row?.name || null;
}

async function chatIdForResident(db, name) {
  if (!name) return null;
  const users = await loadUsers(db);
  for (const [id, row] of Object.entries(users)) {
    if (row && row.name === name && id !== "byName") return String(row.chatId || id);
  }
  return null;
}

async function chatIdForWhatsAppTarget(db, to, resolveResidentFromPhone) {
  if (isTelegramAddress(to)) return chatIdFromAddress(to);
  if (typeof resolveResidentFromPhone !== "function") return null;
  const name = await resolveResidentFromPhone(to, "");
  if (!name) return null;
  return chatIdForResident(db, name);
}

async function savePairing(db, userId, data) {
  const id = String(userId);
  await db.collection("config").doc(USERS_DOC).set(
    {
      [id]: {
        ...data,
        chatId: id,
        pairedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function loadPairState(db, userId) {
  try {
    const snap = await db.collection("config").doc(PAIR_DOC).get();
    const data = snap.exists ? snap.data() || {} : {};
    return data[String(userId)] || { step: "await_code" };
  } catch {
    return { step: "await_code" };
  }
}

async function savePairState(db, userId, state) {
  await db.collection("config").doc(PAIR_DOC).set(
    { [String(userId)]: { ...state, updatedAt: FieldValue.serverTimestamp() } },
    { merge: true }
  );
}

async function clearPairState(db, userId) {
  await db.collection("config").doc(PAIR_DOC).set(
    { [String(userId)]: FieldValue.delete() },
    { merge: true }
  );
}

async function loadGroups(db) {
  try {
    const snap = await db.collection("config").doc(GROUPS_DOC).get();
    return snap.exists ? snap.data() || {} : {};
  } catch {
    return {};
  }
}

async function listGroups(db) {
  const groups = await loadGroups(db);
  return Object.entries(groups)
    .filter(([id, row]) => id !== "updatedAt" && row && row.active !== false)
    .map(([id]) => String(id));
}

async function isAllowedGroup(db, chatId) {
  const groups = await loadGroups(db);
  const row = groups[String(chatId)];
  return Boolean(row && row.active !== false);
}

async function saveGroup(db, chatId, data) {
  await db.collection("config").doc(GROUPS_DOC).set(
    {
      [String(chatId)]: {
        ...data,
        active: true,
        updatedAt: FieldValue.serverTimestamp(),
      },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function removeGroup(db, chatId) {
  await db.collection("config").doc(GROUPS_DOC).set(
    {
      [String(chatId)]: { active: false, removedAt: FieldValue.serverTimestamp() },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function leaveChat(chatId) {
  return telegramApi("leaveChat", { chat_id: chatId });
}

function stripTelegramAddressing(text, botUsername) {
  let s = String(text || "").trim();
  if (botUsername) {
    const re = new RegExp(`@${botUsername}\\b`, "ig");
    s = s.replace(re, " ").replace(/\s{2,}/g, " ").trim();
  }
  s = s.replace(/^\/(\w+)(?:@\w+)?\s*/i, (_, cmd) => {
    const c = String(cmd || "").toLowerCase();
    if (c === "hilfe" || c === "help") return "Hilfe ";
    if (c === "kurzbefehle" || c === "shortcuts") return "Kurzbefehle ";
    if (c === "status") return "garten status ";
    if (c === "wetter" || c === "weather") return "Wetter ";
    if (c === "start") return "";
    return `${cmd} `;
  }).trim();
  return s;
}

function isGroupAddressed(message, botUsername) {
  const text = String(message?.text || message?.caption || "");
  if (/^\/\w+/.test(text.trim())) return true;
  if (message?.reply_to_message?.from?.is_bot) return true;
  const entities = [...(message?.entities || []), ...(message?.caption_entities || [])];
  if (entities.some((e) => e && (e.type === "mention" || e.type === "text_mention" || e.type === "bot_command"))) {
    return true;
  }
  if (botUsername && new RegExp(`@${botUsername}\\b`, "i").test(text)) return true;
  if (/^(gustav|@gustav|bot|@bot)\b/i.test(text.trim())) return true;
  return false;
}

async function checkRateLimit(db, userId) {
  const ref = db.collection(RATE_COL).doc(String(userId));
  const now = Date.now();
  try {
    const snap = await ref.get();
    const prev = snap.exists ? snap.data() || {} : {};
    const windowStart = Number(prev.windowStart || 0);
    let count = Number(prev.count || 0);
    if (!windowStart || now - windowStart > RATE_WINDOW_MS) {
      await ref.set({ windowStart: now, count: 1 });
      return true;
    }
    count += 1;
    await ref.set({ windowStart, count }, { merge: true });
    return count <= RATE_MAX;
  } catch {
    return true;
  }
}

async function setWebhook(url) {
  return telegramApi("setWebhook", {
    url,
    secret_token: webhookSecret(),
    allowed_updates: ["message", "callback_query", "my_chat_member"],
    drop_pending_updates: true,
    max_connections: 20,
  });
}

async function answerCallback(callbackId) {
  if (!callbackId) return false;
  const r = await telegramApi("answerCallbackQuery", { callback_query_id: callbackId });
  return r.ok;
}

let cachedUsername = "";
let cachedUsernameAt = 0;

async function getMe() {
  return telegramApi("getMe", {});
}

async function botUsername() {
  if (cachedUsername && Date.now() - cachedUsernameAt < 10 * 60 * 1000) return cachedUsername;
  const me = await getMe();
  const name = me?.data?.result?.username || "";
  if (name) {
    cachedUsername = name;
    cachedUsernameAt = Date.now();
  }
  return name;
}

async function setMyCommands() {
  return telegramApi("setMyCommands", {
    commands: [
      { command: "start", description: "Gustav starten / verbinden" },
      { command: "hilfe", description: "Befehlsliste" },
      { command: "wetter", description: "Wetter & Seetemperatur" },
      { command: "status", description: "Garten- und Lichtstatus" },
      { command: "kurzbefehle", description: "1–4 an/aus, 5 Stopp, 6 Wetter" },
    ],
  });
}

module.exports = {
  isConfigured,
  isTelegramAddress,
  chatIdFromAddress,
  addressFromChatId,
  chatKey,
  verifyWebhookSecret,
  sendText,
  sendPhoto,
  sendButtons,
  sendCta,
  downloadFile,
  getPairedUser,
  getResidentForAddress,
  chatIdForResident,
  chatIdForWhatsAppTarget,
  savePairing,
  loadPairState,
  savePairState,
  clearPairState,
  checkRateLimit,
  inviteCode,
  setWebhook,
  getMe,
  botUsername,
  setMyCommands,
  answerCallback,
  timingSafeEqualStr,
  listGroups,
  isAllowedGroup,
  saveGroup,
  removeGroup,
  leaveChat,
  stripTelegramAddressing,
  isGroupAddressed,
};
