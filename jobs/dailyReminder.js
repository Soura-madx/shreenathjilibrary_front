const cron = require('node-cron');
const Library = require('../models/Library');
const Student = require('../models/Student');
const { daysLeft, todayISTString } = require('../utils/dates');
const { sendWhatsAppMessage, getWhatsAppStatus } = require('../utils/whatsappBot');
const { formatReminderMessage } = require('../utils/messageTemplates');

const DEFAULT_REMINDER_TIME_IST = '13:28';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let isRunning = false;
let lastCronRunDate = '';

function currentISTTimeHHMM() {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
}

async function runDailyReminders({ force = false } = {}) {
  if (isRunning) {
    console.log('[AutoReminder] Already running, skipping duplicate trigger.');
    return { sentCount: 0, skipped: true, reason: 'Already running' };
  }

  isRunning = true;
  try {
    const wa = getWhatsAppStatus();
    if (wa.status !== 'connected') {
      console.log(`[AutoReminder] Skipped: WhatsApp status is "${wa.status}"`);
      return { sentCount: 0, skipped: true, reason: 'WhatsApp not connected' };
    }

    const library = await Library.findOne().lean();
    if (!library) {
      console.log('[AutoReminder] Skipped: No library found in DB');
      return { sentCount: 0, skipped: true, reason: 'No library found' };
    }

    // Supports both old (wa_auto_enabled) and new (features.whatsapp_automation) flags
    const isAutoOn = Boolean(library.wa_auto_enabled || library.features?.whatsapp_automation);
    if (!isAutoOn && !force) {
      console.log('[AutoReminder] Skipped: Auto reminder is disabled in DB');
      return { sentCount: 0, skipped: true, reason: 'Auto reminder disabled' };
    }

    const todayStr = todayISTString();
    const students = await Student.find({ library_id: library._id, status: 'active' });

    let sentCount = 0;
    let skippedAlreadySent = 0;

    for (const s of students) {
      if (!s.phone || !s.expiry_date) continue;
      if (!force && s.last_reminded_date === todayStr) {
        skippedAlreadySent++;
        continue;
      }

      const d = daysLeft(s.expiry_date);
      const grace = library.late_fee_grace_days ?? 5;

      // Demo: <= 1 day left | Regular: 3 days before, due today, or overdue up to grace+1
      const shouldRemind = force
        ? d <= 3
        : s.is_demo
        ? d <= 1
        : d <= 3 && d >= -(grace + 1);

      if (!shouldRemind) continue;

      const msg = formatReminderMessage({ library, student: s });
      const res = await sendWhatsAppMessage(s.phone, msg);
      if (res.sent) {
        s.last_reminded_date = todayStr;
        await s.save();
        sentCount++;
        console.log(`[AutoReminder] Sent to ${s.name} (${s.phone}) | daysLeft=${d}`);

        const delay = 8000 + Math.floor(Math.random() * 6000);
        await sleep(delay);
      } else {
        console.log(`[AutoReminder] Failed for ${s.name}: ${res.reason}`);
      }
    }

    console.log(
      `[AutoReminder] Done. Active=${students.length}, Sent=${sentCount}, AlreadyRemindedToday=${skippedAlreadySent}`
    );
    return { sentCount, skipped: false };
  } finally {
    isRunning = false;
  }
}

function scheduleReminderCron() {
  console.log('[AutoReminder] Cron scheduler initialized.');
  cron.schedule('* * * * *', async () => {
    try {
      const todayStr = todayISTString();
      if (lastCronRunDate === todayStr) return;

      const library = await Library.findOne().lean();
      if (!library) return;

      const isAutoOn = Boolean(library.wa_auto_enabled || library.features?.whatsapp_automation);
      if (!isAutoOn) return;

      const targetTime = library.reminder_time || DEFAULT_REMINDER_TIME_IST;
      const nowTime = currentISTTimeHHMM();

      // >= ensures a 1-minute Render wake-up delay doesn't miss the whole day
      if (nowTime >= targetTime) {
        const wa = getWhatsAppStatus();
        if (wa.status !== 'connected') {
          console.log(`[AutoReminder] Waiting for WhatsApp connection at ${nowTime} IST...`);
          return;
        }
        lastCronRunDate = todayStr;
        console.log(`[AutoReminder] Triggered at ${nowTime} IST (Target: ${targetTime} IST).`);
        await runDailyReminders({ force: false });
      }
    } catch (err) {
      console.error('[AutoReminder] Cron error:', err.message);
    }
  });
}

module.exports = { runDailyReminders, scheduleReminderCron };