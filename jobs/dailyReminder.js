const cron = require('node-cron');
const Library = require('../models/Library');
const Student = require('../models/Student');
const { daysLeft, todayISTString } = require('../utils/dates');
const { sendWhatsAppMessage, getWhatsAppStatus } = require('../utils/whatsappBot');
const { formatReminderMessage } = require('../utils/messageTemplates');

const LOCKED_REMINDER_TIME_IST = '09:30';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function currentISTTimeHHMM() {
  return new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
}

async function runDailyReminders({ force = false } = {}) {
  const wa = getWhatsAppStatus();
  if (wa.status !== 'connected') {
    console.log('[AutoReminder] Skipped: WhatsApp not connected');
    return { sentCount: 0, skipped: true, reason: 'WhatsApp not connected' };
  }

  const library = await Library.findOne().lean();
  if (!library || (!library.wa_auto_enabled && !force)) {
    return { sentCount: 0, skipped: true, reason: 'Auto reminder disabled' };
  }

  const todayStr = todayISTString();
  const students = await Student.find({ library_id: library._id, status: 'active' });

  let sentCount = 0;
  for (const s of students) {
    if (!force && s.last_reminded_date === todayStr) continue;

    const d = daysLeft(s.expiry_date);
    const grace = library.late_fee_grace_days ?? 5;

    // Safe intervals:
    // - Demo: 1 day before (d === 1) or on/after expiry (d <= 0)
    // - Regular: 3 days before (d === 3), due today (d === 0), 2 days overdue (d === -2), or right after grace period (d === -(grace + 1))
    const shouldRemind = force
      ? d <= 3
      : s.is_demo
      ? d <= 1
      : d === 3 || d === 0 || d === -2 || d === -(grace + 1);

    if (!shouldRemind) continue;

    const msg = formatReminderMessage({ library, student: s });
    const res = await sendWhatsAppMessage(s.phone, msg);
    if (res.sent) {
      s.last_reminded_date = todayStr;
      await s.save();
      sentCount++;

      const delay = 8000 + Math.floor(Math.random() * 6000);
      await sleep(delay);
    }
  }

  console.log(`[AutoReminder] Completed. Sent ${sentCount} WhatsApp reminders.`);
  return { sentCount, skipped: false };
}

function scheduleReminderCron() {
  cron.schedule('* * * * *', async () => {
    try {
      const library = await Library.findOne().lean();
      if (!library || !library.wa_auto_enabled) return;

      if (currentISTTimeHHMM() === LOCKED_REMINDER_TIME_IST) {
        console.log(`[AutoReminder] Triggered at ${LOCKED_REMINDER_TIME_IST} IST.`);
        await runDailyReminders({ force: false });
      }
    } catch (err) {
      console.error('[AutoReminder] Cron error:', err.message);
    }
  });
}

module.exports = { runDailyReminders, scheduleReminderCron };