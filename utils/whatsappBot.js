const {
  default: makeWASocket,
  DisconnectReason,
  initAuthCreds,
  BufferJSON,
  proto,
  fetchLatestBaileysVersion,
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const QRCode = require('qrcode');
const WaAuth = require('../models/WaAuth');

let sock = null;
let connectionState = 'disconnected'; // 'disconnected' | 'qr' | 'connecting' | 'connected'
let currentQrDataUrl = null;
let connectedPhone = '';
let lastError = '';
let isStarting = false;

// Custom MongoDB Auth State for Baileys so session survives Render/Server restarts
async function useMongoAuthState() {
  const writeData = async (data, key) => {
    const str = JSON.stringify(data, BufferJSON.replacer);
    await WaAuth.findOneAndUpdate({ key }, { value: str }, { upsert: true });
  };

  const readData = async (key) => {
    const doc = await WaAuth.findOne({ key }).lean();
    if (!doc) return null;
    return JSON.parse(doc.value, BufferJSON.reviver);
  };

  const removeData = async (key) => {
    await WaAuth.deleteOne({ key });
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value;
            })
          );
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const key = `${category}-${id}`;
              tasks.push(value ? writeData(value, key) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeData(creds, 'creds'),
  };
}

async function startWhatsAppBot(forceFresh = false) {
  if (isStarting) return;
  isStarting = true;
  lastError = '';

  try {
    if (forceFresh) {
      await WaAuth.deleteMany({});
      if (sock) {
        try { sock.end(); } catch {}
        sock = null;
      }
    }

    connectionState = 'connecting';
    const { state, saveCreds } = await useMongoAuthState();

    let waVersion = [2, 3000, 1023223821];
try {
  const latest = await fetchLatestBaileysVersion();
  if (latest?.version) waVersion = latest.version;
} catch {}

sock = makeWASocket({
  version: waVersion,
  auth: state,
  logger: pino({ level: 'silent' }),
  printQRInTerminal: true,
  browser: ['Ubuntu', 'Chrome', '20.0.04'],
  syncFullHistory: false,
});

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        connectionState = 'qr';
        currentQrDataUrl = await QRCode.toDataURL(qr);
        console.log('WA Update:', update)
      }

      if (connection === 'open') {
        connectionState = 'connected';
        currentQrDataUrl = null;
        const jid = sock?.user?.id || '';
        connectedPhone = jid.split(':')[0] || jid.split('@')[0] || '';
        console.log('WhatsApp Bot Connected:', connectedPhone);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        connectionState = 'disconnected';
        currentQrDataUrl = null;
        connectedPhone = '';

        if (loggedOut) {
          console.log('WhatsApp logged out. Clearing auth state.');
          await WaAuth.deleteMany({});
        } else {
          // Auto-reconnect after 5s on network drop
          setTimeout(() => startWhatsAppBot(false), 5000);
        }
      }
    });
  } catch (err) {
    lastError = err.message;
    connectionState = 'disconnected';
    console.error('WhatsApp Bot error:', err.message);
  } finally {
    isStarting = false;
  }
}

async function disconnectWhatsAppBot() {
  try {
    if (sock) {
      await sock.logout();
      sock.end();
    }
  } catch {}
  sock = null;
  await WaAuth.deleteMany({});
  connectionState = 'disconnected';
  currentQrDataUrl = null;
  connectedPhone = '';
}

function getWhatsAppStatus() {
  return {
    status: connectionState,
    qr: currentQrDataUrl,
    phone: connectedPhone,
    error: lastError,
  };
}

// Send message safely to 10-digit Indian number
async function sendWhatsAppMessage(phone10, text) {
  if (!sock || connectionState !== 'connected') {
    return { sent: false, reason: 'WhatsApp not connected' };
  }
  const clean = String(phone10 || '').replace(/\D/g, '').slice(-10);
  if (clean.length !== 10) {
    return { sent: false, reason: 'Invalid phone number' };
  }
  const jid = `91${clean}@s.whatsapp.net`;
  console.log(`[WA Send Attempt] to=${clean}, jid=${jid}`);
  try {
    const result = await sock.sendMessage(jid, { text });
    console.log(`[WA Send Result] id=${result?.key?.id || 'none'}`);
    return { sent: true };
  } catch (err) {
    console.error(`[WA Send Error] to=${clean}:`, err.message);
    return { sent: false, reason: err.message };
  }
}

// Auto-resume session on server boot if credentials exist in MongoDB
async function initWhatsAppOnBoot() {
  const hasCreds = await WaAuth.findOne({ key: 'creds' }).lean();
  if (hasCreds) {
    console.log('Found saved WhatsApp credentials in DB. Reconnecting...');
    startWhatsAppBot(false);
  }
}

module.exports = {
  startWhatsAppBot,
  disconnectWhatsAppBot,
  getWhatsAppStatus,
  sendWhatsAppMessage,
  initWhatsAppOnBoot,
};
