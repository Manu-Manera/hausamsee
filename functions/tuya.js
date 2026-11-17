/**
 * Tuya Cloud API Wrapper (keine externe SDK-Abhängigkeit).
 *
 * Unterstützt Smart Life / Maxcio / TuyaSmart / einfach alles was in der
 * Tuya-Cloud registriert ist. Benutzt die offizielle Tuya Open API v1.0
 * mit HMAC-SHA256-Signatur.
 *
 * Env-Variablen:
 *   TUYA_ACCESS_ID       Aus iot.tuya.com → Cloud → Project → Overview
 *   TUYA_ACCESS_SECRET   dito
 *   TUYA_UID             "Linked Devices" → User-ID des verknüpften Accounts
 *   TUYA_REGION          "eu" | "us" | "cn" | "in" (Default: "eu")
 */

const crypto = require("crypto");

const REGIONS = {
  eu: "https://openapi.tuyaeu.com",
  us: "https://openapi.tuyaus.com",
  cn: "https://openapi.tuyacn.com",
  in: "https://openapi.tuyain.com",
};

/** 2-Kanal-Ventile (Kategorie ggq, z. B. Wasserhahn 1 Manu): Countdown max. 24 Min (Tuya 2008 darüber). */
const GGQ_DUAL_MAX_COUNTDOWN_MINUTES = 24;

function cfg() {
  const region = (process.env.TUYA_REGION || "eu").toLowerCase();
  return {
    accessId: process.env.TUYA_ACCESS_ID || "",
    accessSecret: process.env.TUYA_ACCESS_SECRET || "",
    uid: process.env.TUYA_UID || "",
    baseUrl: REGIONS[region] || REGIONS.eu,
  };
}

function isConfigured() {
  const c = cfg();
  return !!(c.accessId && c.accessSecret && c.uid);
}

/* ---------------- Signing ---------------- */

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data || "", "utf8").digest("hex");
}

function hmacSha256UpperHex(message, key) {
  return crypto.createHmac("sha256", key).update(message, "utf8").digest("hex").toUpperCase();
}

/**
 * Baut den "stringToSign" für die Tuya-Signatur:
 *   HTTPMethod \n Content-SHA256 \n OptionalSignatureHeaders \n URL(+query)
 */
function buildStringToSign(method, url, body) {
  const contentHash = sha256Hex(body || "");
  return `${method.toUpperCase()}\n${contentHash}\n\n${url}`;
}

function sortQuery(query) {
  const keys = Object.keys(query).sort();
  return keys.map((k) => `${k}=${query[k]}`).join("&");
}

/**
 * Signatur-Berechnung gem. Tuya "Signature Algorithm" (business/simple mode).
 * Für den Token-Endpoint wird kein access_token genutzt.
 */
function signRequest({ method, path, query, body, t, nonce, accessToken = "" }) {
  const c = cfg();
  const queryStr = query && Object.keys(query).length ? `?${sortQuery(query)}` : "";
  const fullPath = `${path}${queryStr}`;
  const stringToSign = buildStringToSign(method, fullPath, body);
  const str = `${c.accessId}${accessToken}${t}${nonce}${stringToSign}`;
  return {
    sign: hmacSha256UpperHex(str, c.accessSecret),
    fullPath,
  };
}

/* ---------------- Token-Caching ---------------- */

let cachedToken = null; // { access_token, expires_at }

async function getAccessToken() {
  if (cachedToken && cachedToken.expires_at > Date.now() + 30_000) {
    return cachedToken.access_token;
  }
  const c = cfg();
  const t = Date.now().toString();
  const nonce = crypto.randomBytes(8).toString("hex");
  const { sign, fullPath } = signRequest({
    method: "GET",
    path: "/v1.0/token",
    query: { grant_type: "1" },
    body: "",
    t,
    nonce,
  });

  const res = await fetch(`${c.baseUrl}${fullPath}`, {
    method: "GET",
    headers: {
      client_id: c.accessId,
      sign_method: "HMAC-SHA256",
      t,
      nonce,
      sign,
      "Content-Type": "application/json",
    },
  });
  const json = await res.json();
  if (!json.success) {
    throw new Error(`Tuya Token-Fehler: ${json.msg || json.code || "unbekannt"}`);
  }
  cachedToken = {
    access_token: json.result.access_token,
    expires_at: Date.now() + (json.result.expire_time || 7200) * 1000,
  };
  return cachedToken.access_token;
}

/* ---------------- API-Aufrufe ---------------- */

async function apiCall({ method, path, query = {}, body = null }) {
  const c = cfg();
  const accessToken = await getAccessToken();
  const bodyStr = body ? JSON.stringify(body) : "";
  const t = Date.now().toString();
  const nonce = crypto.randomBytes(8).toString("hex");
  const { sign, fullPath } = signRequest({
    method,
    path,
    query,
    body: bodyStr,
    t,
    nonce,
    accessToken,
  });

  const res = await fetch(`${c.baseUrl}${fullPath}`, {
    method,
    headers: {
      client_id: c.accessId,
      access_token: accessToken,
      sign_method: "HMAC-SHA256",
      t,
      nonce,
      sign,
      "Content-Type": "application/json",
    },
    body: bodyStr || undefined,
  });
  const json = await res.json();
  if (!json.success) {
    // Token kaputt? Ein Retry mit frischem Token.
    if (["1010", "1011", "1012"].includes(String(json.code))) {
      cachedToken = null;
      return apiCall({ method, path, query, body });
    }
    throw new Error(`Tuya API-Fehler (${json.code}): ${json.msg || "unbekannt"}`);
  }
  return json.result;
}

/* ---------------- Device-Operationen ---------------- */

function normalizeName(s) {
  return String(s || "").toLowerCase().trim().replace(/\s+/g, " ");
}

function findDevice(devices, wantedName) {
  const needle = normalizeName(wantedName);
  if (!needle) return null;
  let best = null;
  let bestScore = -1;
  for (const d of devices) {
    const name = normalizeName(d.name);
    if (!name) continue;
    let score = 0;
    if (name === needle) score = 100;
    else if (name.startsWith(needle) || needle.startsWith(name)) score = 70;
    else if (name.includes(needle) || needle.includes(name)) score = 40;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return bestScore > 0 ? best : null;
}

/**
 * Findet den "Switch"-Datapoint-Code des Geräts.
 * Tuya-Plugs benutzen meist "switch_1", manche Multi-Outlet "switch_2" etc.,
 * ältere einfach "switch". Bewässerungsventile können andere Codes haben.
 */
function findSwitchCode(status) {
  if (!Array.isArray(status)) return "switch_1";
  // Erweiterte Liste für verschiedene Gerätetypen (Steckdosen, Ventile, etc.)
  const preferred = ["switch_1", "switch", "switch_valve", "valve_state", "state", "Power"];
  for (const p of preferred) {
    if (status.find((s) => s.code === p || s.code?.toLowerCase() === p.toLowerCase())) return p;
  }
  // Fallback: irgendein switch-artiger Code
  const any = status.find((s) => /^(switch|valve|state|power)/i.test(s.code));
  return any ? any.code : "switch_1";
}

async function listDevices() {
  const c = cfg();
  const result = await apiCall({
    method: "GET",
    path: `/v1.0/users/${c.uid}/devices`,
  });
  // result ist ein Array von Devices
  return (result || []).map((d) => ({
    id: d.id,
    name: d.name || d.product_name || "(ohne Name)",
    online: !!d.online,
    category: d.category,
    product_name: d.product_name,
    status: d.status || [],
  }));
}

async function getDeviceStatus(deviceId) {
  return apiCall({
    method: "GET",
    path: `/v1.0/devices/${deviceId}/status`,
  });
}

/** Offline-Fehler mit gerätespezifischem Hinweis (Lichterkette: Stecker/Strom statt Router). */
function offlineError(device) {
  const n = String(device.name || "").trim();
  if (n.toLowerCase().includes("lichterkette")) {
    return new Error(
      "💡 Lichterkette reagiert nicht – vermutlich nicht eingesteckt oder Strom aus " +
      "(Steckdose prüfen oder Schalter in Corinas Zimmer)."
    );
  }
  return new Error(`Gerät "${n}" ist offline. (Router an? Plug im WLAN?)`);
}

async function setPower(nameOrId, on) {
  let devices = await listDevices();
  // Versuche erst exakte ID
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) {
    const names = devices.map((d) => d.name).filter(Boolean);
    const hint = names.length ? ` Bekannte Geräte: ${names.join(", ")}` : "";
    throw new Error(`Gerät "${nameOrId}" nicht gefunden.${hint}`);
  }
  if (!device.online) {
    throw offlineError(device);
  }
  const code = findSwitchCode(device.status);
  await apiCall({
    method: "POST",
    path: `/v1.0/devices/${device.id}/commands`,
    body: { commands: [{ code, value: !!on }] },
  });
  return { id: device.id, name: device.name, on: !!on, code };
}

/**
 * Startet Bewässerung bei einem Bewässerungscomputer.
 * Basierend auf den tatsächlichen Codes: switch, countdown, work_state
 * @param {string} nameOrId - Gerätename oder ID
 * @param {number} minutes - Bewässerungsdauer in Minuten
 */
async function startIrrigation(nameOrId, minutes) {
  let devices = await listDevices();
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) {
    throw new Error(`Gerät "${nameOrId}" nicht gefunden.`);
  }
  if (!device.online) {
    throw offlineError(device);
  }
  
  const statusCodes = (device.status || []).map(s => s.code);
  let commands = [];
  
  // Bewässerungscomputer: Kategorie "sfkzq"
  // Basierend auf Debug-Output: switch=true, countdown=600 (SEKUNDEN!), work_state="manual"
  
  // 1) work_state auf "manual"
  if (statusCodes.includes("work_state")) {
    commands.push({ code: "work_state", value: "manual" });
  }
  
  // 2) countdown in SEKUNDEN (nicht Minuten!)
  if (statusCodes.includes("countdown")) {
    commands.push({ code: "countdown", value: minutes * 60 }); // SEKUNDEN!
  } else if (statusCodes.includes("countdown_1")) {
    commands.push({ code: "countdown_1", value: minutes * 60 });
  }
  
  // 3) switch einschalten - MUSS dabei sein!
  if (statusCodes.includes("switch")) {
    commands.push({ code: "switch", value: true });
  } else if (statusCodes.includes("switch_1")) {
    commands.push({ code: "switch_1", value: true });
  }
  
  // Fallback für einfache Geräte ohne spezielle Codes
  if (commands.length === 0) {
    commands.push({ code: "switch", value: true });
  }
  
  await apiCall({
    method: "POST",
    path: `/v1.0/devices/${device.id}/commands`,
    body: { commands },
  });
  
  return { id: device.id, name: device.name, minutes, commands: commands.map(c => `${c.code}=${JSON.stringify(c.value)}`) };
}

/**
 * Startet einen Kanal am 2-Kanal-Ventil (ggq: switch_1/2 + countdown_1/2).
 * @param {string} nameOrId
 * @param {number} minutes
 * @param {1|2} channel
 */
async function startIrrigationChannel(nameOrId, minutes, channel) {
  if (channel !== 1 && channel !== 2) {
    throw new Error(`Ungültiger Kanal: ${channel} (erwartet 1 oder 2)`);
  }
  let devices = await listDevices();
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) throw new Error(`Gerät "${nameOrId}" nicht gefunden.`);
  if (!device.online) throw offlineError(device);

  const switchCode = `switch_${channel}`;
  const countdownCode = `countdown_${channel}`;
  const statusCodes = (device.status || []).map((s) => s.code);
  if (!statusCodes.includes(switchCode)) {
    throw new Error(`Gerät "${device.name}" hat keinen Kanal ${channel} (${switchCode}).`);
  }

  const safeMinutes = Math.max(1, Math.min(GGQ_DUAL_MAX_COUNTDOWN_MINUTES, Math.round(minutes)));
  const useHardwareTimer = minutes <= GGQ_DUAL_MAX_COUNTDOWN_MINUTES && statusCodes.includes(countdownCode);

  const commands = [];
  if (useHardwareTimer) {
    commands.push({ code: countdownCode, value: safeMinutes * 60 });
  }
  commands.push({ code: switchCode, value: true });

  await apiCall({
    method: "POST",
    path: `/v1.0/devices/${device.id}/commands`,
    body: { commands },
  });
  return {
    id: device.id,
    name: device.name,
    channel,
    minutes,
    hardwareTimer: useHardwareTimer,
    commands: commands.map((c) => `${c.code}=${c.value}`),
  };
}

/**
 * Stoppt einen Kanal am 2-Kanal-Ventil.
 */
async function stopIrrigationChannel(nameOrId, channel) {
  if (channel !== 1 && channel !== 2) {
    throw new Error(`Ungültiger Kanal: ${channel} (erwartet 1 oder 2)`);
  }
  let devices = await listDevices();
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) throw new Error(`Gerät "${nameOrId}" nicht gefunden.`);

  const switchCode = `switch_${channel}`;
  const countdownCode = `countdown_${channel}`;
  const commands = [
    { code: countdownCode, value: 0 },
    { code: switchCode, value: false },
  ];
  await apiCall({
    method: "POST",
    path: `/v1.0/devices/${device.id}/commands`,
    body: { commands },
  });
  return { id: device.id, name: device.name, channel, stopped: true };
}

/**
 * Stoppt Bewässerung bei einem Bewässerungscomputer.
 */
async function stopIrrigation(nameOrId) {
  let devices = await listDevices();
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) {
    throw new Error(`Gerät "${nameOrId}" nicht gefunden.`);
  }
  if (!device.online) {
    throw offlineError(device);
  }
  
  const statusCodes = (device.status || []).map(s => s.code);
  let commands = [];
  
  // Timer auf 0 setzen
  if (statusCodes.includes("countdown")) {
    commands.push({ code: "countdown", value: 0 });
  } else if (statusCodes.includes("countdown_1")) {
    commands.push({ code: "countdown_1", value: 0 });
  }
  
  // Switch aus
  if (statusCodes.includes("switch")) {
    commands.push({ code: "switch", value: false });
  } else if (statusCodes.includes("switch_1")) {
    commands.push({ code: "switch_1", value: false });
  }
  
  // work_state zurück auf auto
  if (statusCodes.includes("work_state")) {
    commands.push({ code: "work_state", value: "auto" });
  }
  
  if (commands.length === 0) {
    commands.push({ code: "switch", value: false });
  }
  
  await apiCall({
    method: "POST",
    path: `/v1.0/devices/${device.id}/commands`,
    body: { commands },
  });
  
  return { id: device.id, name: device.name, stopped: true };
}

async function getAllStatus() {
  const devices = await listDevices();
  return devices.map((d) => {
    const code = findSwitchCode(d.status);
    const entry = (d.status || []).find((s) => s.code === code);
    const on = entry ? !!entry.value : null;
    return { id: d.id, name: d.name, online: !!d.online, on };
  });
}

/**
 * Debug: Zeigt alle Geräte mit ihren vollen Status-Codes
 */
async function getAllStatusDebug() {
  const devices = await listDevices();
  return devices.map((d) => ({
    id: d.id,
    name: d.name,
    online: !!d.online,
    category: d.category,
    statusCodes: (d.status || []).map((s) => `${s.code}=${JSON.stringify(s.value)}`),
  }));
}

/**
 * Prüft ob ein spezifisches Gerät eingeschaltet ist.
 * @param {string} nameOrId - Gerätename oder ID
 * @returns {Promise<{online: boolean, on: boolean|null, name: string, statusCodes: string[]}>}
 */
async function isDeviceOn(nameOrId) {
  const devices = await listDevices();
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) {
    return { online: false, on: null, name: nameOrId, found: false, statusCodes: [] };
  }
  if (!device.online) {
    return { online: false, on: null, name: device.name, found: true, statusCodes: [] };
  }
  
  // Alle Status-Codes für Debugging
  const statusCodes = (device.status || []).map((s) => `${s.code}=${s.value}`);
  
  const code = findSwitchCode(device.status);
  const entry = (device.status || []).find((s) => s.code === code || s.code?.toLowerCase() === code?.toLowerCase());
  
  // Wenn kein passender Code gefunden, versuche jeden boolean-artigen Wert
  let on = null;
  if (entry) {
    on = !!entry.value;
  } else {
    // Fallback: Suche nach irgendeinem "true"-Wert
    const anyOn = (device.status || []).find((s) => s.value === true || s.value === "true" || s.value === "on" || s.value === "open");
    if (anyOn) on = true;
  }
  
  return { online: true, on, name: device.name, found: true, statusCodes };
}

/**
 * Prüft ob ein Bewässerungsventil (ein Kanal oder klassisch) eingeschaltet ist.
 * @param {string} nameOrId
 * @param {1|2|null} channel
 */
async function isIrrigationChannelOn(nameOrId, channel = null) {
  const devices = await listDevices();
  let device = devices.find((d) => d.id === nameOrId);
  if (!device) device = findDevice(devices, nameOrId);
  if (!device) {
    return { online: false, on: null, name: nameOrId, found: false, statusCodes: [], channel };
  }
  if (!device.online) {
    return { online: false, on: null, name: device.name, found: true, statusCodes: [], channel };
  }

  const statusCodes = (device.status || []).map((s) => `${s.code}=${s.value}`);
  if (channel === 1 || channel === 2) {
    const entry = (device.status || []).find((s) => s.code === `switch_${channel}`);
    return {
      online: true,
      on: entry ? !!entry.value : null,
      name: device.name,
      found: true,
      statusCodes,
      channel,
    };
  }
  const base = await isDeviceOn(nameOrId);
  return { ...base, channel: null };
}

module.exports = {
  isConfigured,
  listDevices,
  setPower,
  startIrrigation,
  startIrrigationChannel,
  stopIrrigationChannel,
  stopIrrigation,
  getAllStatus,
  getAllStatusDebug,
  isDeviceOn,
  isIrrigationChannelOn,
};
