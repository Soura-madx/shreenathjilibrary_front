const router = require('express').Router();
const mongoose = require('mongoose');
const Seat = require('../models/Seat');
const Student = require('../models/Student');
const Payment = require('../models/Payment');
const asyncHandler = require('../utils/asyncHandler');
const { authOwner } = require('../middleware/auth');
const { parseDateInput, startOfDayIST, addMonths, addDays, daysLeft } = require('../utils/dates');
const { LEGACY_SLOTS, findConflicts, buildSeatView, rangeLabel } = require('../utils/seatLogic');
const { sendWhatsAppMessage } = require('../utils/whatsappBot');
const { formatReceiptMessage } = require('../utils/messageTemplates');

router.use(authOwner);

const cleanPhone = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const bad = (res, message) => res.status(400).json({ message });

async function seatViewById(seatId, library_id) {
  const seat = await Seat.findOne({ _id: seatId, library_id }).lean();
  if (!seat) return null;
  const active = await Student.find({ library_id, seat_id: seat._id, status: 'active' }).lean();
  return buildSeatView(seat, active);
}

async function autoSendReceipt(library, student, payment) {
  if (!library.wa_auto_receipt) return false;
  if (payment.amount <= 0 && student.is_demo) return false;
  const text = formatReceiptMessage({ library, student, payment });
  const res = await sendWhatsAppMessage(student.phone, text);
  if (res.sent) {
    payment.receipt_sent = true;
    await payment.save();
  }
  return res.sent;
}

// GET /api/students
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = { library_id: req.libraryId };
    if (['active', 'vacated'].includes(req.query.status)) q.status = req.query.status;
    const students = await Student.find(q).sort({ seat_number: 1, createdAt: -1 }).lean();
    res.json({ students });
  })
);

// POST /api/students -> Assign Seat (Supports 2-Day Demo check + Auto Receipt)
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { seat_id, name, phone, fee_amount, join_date, expiry_date, is_demo, payment_mode } = req.body;

    if (!mongoose.isValidObjectId(seat_id)) return bad(res, 'Valid seat_id required');
    if (!name || !String(name).trim()) return bad(res, 'Student name required');
    const p = cleanPhone(phone);
    if (p.length !== 10) return bad(res, 'WhatsApp phone must be 10 digits');

    let start = req.body.start_hour;
    let duration = req.body.duration_hours;
    if ((duration === undefined || duration === null) && LEGACY_SLOTS[req.body.shift]) {
      start = LEGACY_SLOTS[req.body.shift].start;
      duration = LEGACY_SLOTS[req.body.shift].duration;
    }
    duration = Number(duration);
    if (!Number.isInteger(duration) || duration < 1 || duration > 24) return bad(res, 'duration_hours 1 se 24 ke beech hona chahiye');
    start = duration === 24 ? 0 : Number(start ?? 0);
    if (!Number.isInteger(start) || start < 0 || start > 23) return bad(res, 'start_hour 0 se 23 ke beech hona chahiye');

    const demoFlag = !!is_demo;
    const join = parseDateInput(join_date) || startOfDayIST();
    // If 2-day demo is checked, default expiry is join + 2 days
    const expiry = demoFlag
      ? parseDateInput(expiry_date) || addDays(join, 2)
      : parseDateInput(expiry_date);

    if (!expiry || expiry <= join) return bad(res, 'expiry_date join_date ke baad honi chahiye');

    const fee = demoFlag ? Number(fee_amount || 0) : Number(fee_amount);
    if (!Number.isFinite(fee) || fee < 0) return bad(res, 'Valid fee_amount required');

    const seat = await Seat.findOne({ _id: seat_id, library_id: req.libraryId });
    if (!seat) return res.status(404).json({ message: 'Seat not found' });

    const active = await Student.find({
      library_id: req.libraryId,
      seat_id: seat._id,
      status: 'active',
    }).lean();

    const conflicts = findConflicts(active, start, duration);
    if (conflicts.length) {
      const list = conflicts
        .map((c) => `${c.name} (${rangeLabel(c.start_hour, c.duration_hours)})`)
        .join(', ');
      return res.status(409).json({
        message: `Seat ${seat.seat_number} par ye time pehle se booked hai: ${list}`,
      });
    }

    const student = await Student.create({
      library_id: req.libraryId,
      seat_id: seat._id,
      seat_number: seat.seat_number,
      name: String(name).trim(),
      phone: p,
      is_demo: demoFlag,
      start_hour: start,
      duration_hours: duration,
      plan_months: demoFlag ? 1 : Number(req.body.plan_months || 1),
      discount_percent: Number(req.body.discount_percent || 0),
      discount_flat: Number(req.body.discount_flat || 0),
      offer_label: demoFlag ? '2-Day Demo' : String(req.body.offer_label || '').trim().slice(0, 40),
      fee_amount: fee,
      join_date: join,
      expiry_date: expiry,
    });

    let receiptSent = false;
    if (fee > 0) {
      const count = await Payment.countDocuments({ library_id: req.libraryId });
      const payment = await Payment.create({
        library_id: req.libraryId,
        receipt_no: `REC-${1001 + count}`,
        student_id: student._id,
        seat_id: seat._id,
        seat_number: seat.seat_number,
        student_name: student.name,
        phone: p,
        amount: fee,
        payment_mode: ['Cash', 'UPI', 'Bank'].includes(payment_mode) ? payment_mode : 'Cash',
        type: 'admission',
        paid_on: new Date(),
        new_expiry: expiry,
      });
      receiptSent = await autoSendReceipt(req.library, student, payment);
    }

    res.status(201).json({
      student,
      receipt_sent: receiptSent,
      seat: await seatViewById(seat._id, req.libraryId),
    });
  })
);

// POST /api/students/:id/renew -> Renew or Convert Demo to Regular + Late Fee + Auto WhatsApp Receipt
router.post(
  '/:id/renew',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid id');
    const student = await Student.findOne({
      _id: req.params.id,
      library_id: req.libraryId,
      status: 'active',
    });
    if (!student) return res.status(404).json({ message: 'Active student not found' });

    const months = Number(req.body.months || 1);
    if (!Number.isInteger(months) || months < 1 || months > 36) return bad(res, 'months 1 se 36 ke beech hone chahiye');

    const lateFine = Math.max(0, Number(req.body.late_fee || 0));
    const baseFee = Number(req.body.base_fee !== undefined ? req.body.base_fee : student.fee_amount);
    const totalAmount =
      req.body.amount !== undefined && req.body.amount !== ''
        ? Number(req.body.amount)
        : baseFee + lateFine;

    if (!Number.isFinite(totalAmount) || totalAmount < 0) return bad(res, 'Invalid amount');

    const wasDemo = student.is_demo;
    const today = startOfDayIST();
    const previous = student.expiry_date;
    const baseDate = startOfDayIST(previous) > today ? startOfDayIST(previous) : today;

    student.expiry_date = addMonths(baseDate, months);
    student.plan_months = months;
    student.is_demo = false;
    if (baseFee > 0) student.fee_amount = Math.round(baseFee / months);
    if (wasDemo) {
      student.shift = student.duration_hours >= 24 ? 'Full Day' : `${student.duration_hours} Hours`;
    }
    await student.save();

    const count = await Payment.countDocuments({ library_id: req.libraryId });
    const payment = await Payment.create({
      library_id: req.libraryId,
      receipt_no: `REC-${1001 + count}`,
      student_id: student._id,
      seat_id: student.seat_id,
      seat_number: student.seat_number,
      student_name: student.name,
      phone: student.phone,
      amount: totalAmount,
      late_fee_included: lateFine,
      payment_mode: ['Cash', 'UPI', 'Bank'].includes(req.body.payment_mode) ? req.body.payment_mode : 'Cash',
      type: wasDemo ? 'demo_convert' : 'renewal',
      paid_on: new Date(),
      previous_expiry: previous,
      new_expiry: student.expiry_date,
    });

    const receiptSent = await autoSendReceipt(req.library, student, payment);

    res.json({
      student,
      payment,
      receipt_sent: receiptSent,
      seat: await seatViewById(student.seat_id, req.libraryId),
    });
  })
);

// POST /api/students/:id/change-shift
router.post(
  '/:id/change-shift',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid id');
    const student = await Student.findOne({
      _id: req.params.id,
      library_id: req.libraryId,
      status: 'active',
    });
    if (!student) return res.status(404).json({ message: 'Active student not found' });

    const duration = Number(req.body.duration_hours);
    if (!Number.isInteger(duration) || duration < 1 || duration > 24) return bad(res, 'duration_hours 1 se 24 ke beech hona chahiye');
    const start = duration === 24 ? 0 : Number(req.body.start_hour ?? 0);
    if (!Number.isInteger(start) || start < 0 || start > 23) return bad(res, 'start_hour 0 se 23 ke beech hona chahiye');

    const others = await Student.find({
      library_id: req.libraryId,
      seat_id: student.seat_id,
      status: 'active',
      _id: { $ne: student._id },
    }).lean();
    const conflicts = findConflicts(others, start, duration);
    if (conflicts.length) {
      const list = conflicts.map((c) => `${c.name} (${rangeLabel(c.start_hour, c.duration_hours)})`).join(', ');
      return res.status(409).json({
        message: `Seat ${student.seat_number} par ye time pehle se booked hai: ${list}`,
      });
    }

    if (req.body.fee_amount !== undefined && req.body.fee_amount !== '') {
      const fee = Number(req.body.fee_amount);
      if (!Number.isFinite(fee) || fee < 0) return bad(res, 'Invalid fee_amount');
      student.fee_amount = fee;
    }
    let extra = 0;
    if (req.body.extra_amount !== undefined && req.body.extra_amount !== '') {
      extra = Number(req.body.extra_amount);
      if (!Number.isFinite(extra) || extra < 0) return bad(res, 'Invalid extra_amount');
    }

    student.start_hour = start;
    student.duration_hours = duration;
    student.shift = duration >= 24 ? 'Full Day' : `${duration} Hours`;
    await student.save();

    if (extra > 0) {
      const count = await Payment.countDocuments({ library_id: req.libraryId });
      const payment = await Payment.create({
        library_id: req.libraryId,
        receipt_no: `REC-${1001 + count}`,
        student_id: student._id,
        seat_id: student.seat_id,
        seat_number: student.seat_number,
        student_name: student.name,
        phone: student.phone,
        amount: extra,
        type: 'shift_change',
        paid_on: new Date(),
        previous_expiry: student.expiry_date,
        new_expiry: student.expiry_date,
      });
      await autoSendReceipt(req.library, student, payment);
    }

    res.json({ student, seat: await seatViewById(student.seat_id, req.libraryId) });
  })
);

// POST /api/students/:id/vacate
router.post(
  '/:id/vacate',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid id');
    const student = await Student.findOneAndUpdate(
      { _id: req.params.id, library_id: req.libraryId, status: 'active' },
      { status: 'vacated', vacated_at: new Date() },
      { returnDocument: 'after' }
    );
    if (!student) return res.status(404).json({ message: 'Active student not found' });
    res.json({ student, seat: await seatViewById(student.seat_id, req.libraryId) });
  })
);

module.exports = router;
