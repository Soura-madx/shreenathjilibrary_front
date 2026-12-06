const router = require('express').Router();
const Payment = require('../models/Payment');
const Student = require('../models/Student');
const asyncHandler = require('../utils/asyncHandler');
const { authOwner } = require('../middleware/auth');
const { sendWhatsAppMessage } = require('../utils/whatsappBot');
const { formatReceiptMessage } = require('../utils/messageTemplates');

router.use(authOwner);

router.get(
  '/report',
  asyncHandler(async (req, res) => {
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ message: 'month must be YYYY-MM' });
    }
    const [y, m] = month.split('-').map(Number);
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    const start = new Date(`${month}-01T00:00:00+05:30`);
    const end = new Date(`${ny}-${String(nm).padStart(2, '0')}-01T00:00:00+05:30`);

    const payments = await Payment.find({
      library_id: req.libraryId,
      paid_on: { $gte: start, $lt: end },
    })
      .sort({ paid_on: -1 })
      .lean();

    let total = 0;
    let admission_total = 0;
    let renewal_total = 0;
    let late_fee_total = 0;

    payments.forEach((p) => {
      total += p.amount;
      late_fee_total += p.late_fee_included || 0;
      if (p.type === 'admission' || p.type === 'demo_convert') admission_total += p.amount;
      else renewal_total += p.amount;
    });

    res.json({
      month,
      total,
      count: payments.length,
      admission_total,
      renewal_total,
      late_fee_total,
      payments,
    });
  })
);

// POST /api/payments/:id/resend-receipt -> Resend receipt on WhatsApp manually
router.post(
  '/:id/resend-receipt',
  asyncHandler(async (req, res) => {
    const payment = await Payment.findOne({ _id: req.params.id, library_id: req.libraryId });
    if (!payment) return res.status(404).json({ message: 'Payment not found' });
    const student = await Student.findById(payment.student_id).lean();
    if (!student) return res.status(404).json({ message: 'Student not found' });

    const text = formatReceiptMessage({ library: req.library, student, payment });
    const sentRes = await sendWhatsAppMessage(student.phone, text);
    if (!sentRes.sent) {
      return res.status(400).json({ message: sentRes.reason || 'WhatsApp send failed' });
    }
    payment.receipt_sent = true;
    await payment.save();
    res.json({ ok: true, message: 'Receipt WhatsApp par bhej di gayi!' });
  })
);

module.exports = router;
