const { fmtDateIST, daysLeft } = require('./dates');

function formatReceiptMessage({ library, student, payment }) {
  const slotStr = student.is_demo
    ? '2-Day Free Demo'
    : student.duration_hours >= 24
    ? '24 Hours (Full Day)'
    : `${student.duration_hours} Hours`;

  const lines = [
    `🧾 *FEE RECEIPT — ${library.name.toUpperCase()}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `Receipt No: *${payment.receipt_no || 'REC-' + String(payment._id).slice(-5).toUpperCase()}*`,
    `Date: ${fmtDateIST(payment.paid_on)}`,
    ``,
    `👤 *Student:* ${student.name}`,
    `💺 *Seat No:* ${student.seat_number} (${slotStr})`,
    `💰 *Amount Paid:* ₹${payment.amount} (${payment.payment_mode || 'Cash'})`,
  ];

  if (payment.late_fee_included > 0) {
    lines.push(`⚠️ *Late Fine Included:* ₹${payment.late_fee_included}`);
  }

  lines.push(
    `📅 *Valid Till (Expiry):* *${fmtDateIST(payment.new_expiry)}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `Thank you for studying at *${library.name}*! 📚`,
    `Owner: ${library.owner_name} (${library.phone})`
  );

  return lines.join('\n');
}

function formatReminderMessage({ library, student }) {
  const dLeft = daysLeft(student.expiry_date);
  const graceDays = library.late_fee_grace_days ?? 5;
  const extraCharge = library.late_fee_amount ?? 100;

  if (student.is_demo) {
    return [
      `Namaste *${student.name}* ji, 👋`,
      ``,
      `Aapka *${library.name}* (Seat No. ${student.seat_number}) ka *2-Day Demo* ${
        dLeft < 0 ? 'complete ho chuka hai' : dLeft === 0 ? 'aaj complete ho raha hai' : 'kal complete hoga'
      }.`,
      ``,
      `Apni seat permanent book rakhne ke liye kripya regular monthly plan select karein.`,
      library.upi_id ? `UPI ID: *${library.upi_id}*` : '',
      ``,
      `Dhanyavaad,
*${library.owner_name}*
${library.name}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  const overdueDays = dLeft < 0 ? Math.abs(dLeft) : 0;
  const fineApplied = overdueDays > graceDays && extraCharge > 0;
  const totalPayable = student.fee_amount + (fineApplied ? extraCharge : 0);

  const statusLine =
    dLeft < 0
      ? `Aapki Seat No. *${student.seat_number}* ki fee *${overdueDays} din pehle* (${fmtDateIST(student.expiry_date)}) expire ho chuki hai.`
      : dLeft === 0
      ? `Aapki Seat No. *${student.seat_number}* ki fee ki expiry *AAJ* (${fmtDateIST(student.expiry_date)}) hai.`
      : `Aapki Seat No. *${student.seat_number}* ki fee agle *${dLeft} din* mein (${fmtDateIST(student.expiry_date)}) expire hone wali hai.`;

  const lines = [
    `Namaste *${student.name}* ji, 🙏`,
    ``,
    `*${library.name}* ki taraf se fee reminder:`,
    statusLine,
    ``,
    `💵 *Monthly Fee:* ₹${student.fee_amount}`,
  ];

  if (extraCharge > 0) {
    if (fineApplied) {
      lines.push(
        `🚨 *Late Fine Applied:* ₹${extraCharge} (${graceDays} din grace period cross hone par)`,
        `💰 *Total Payable Now:* *₹${totalPayable}*`
      );
    } else {
      lines.push(
        `⚠️ *Note:* Expiry ke *${graceDays} din* ke andar fee jama nahi karne par *₹${extraCharge} extra late charge* lagega.`
      );
    }
  }

  if (library.upi_id) {
    lines.push(``, `📲 *UPI ID:* ${library.upi_id}`);
  }

  lines.push(``, `Kripya samay par fee jama karke apni seat confirm rakhein.`, ``, `Dhanyavaad,`, `*${library.owner_name}*`, library.name);

  return lines.join('\n');
}

module.exports = { formatReceiptMessage, formatReminderMessage };
