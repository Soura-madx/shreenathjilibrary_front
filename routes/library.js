const router = require('express').Router();
const mongoose = require('mongoose');
const Seat = require('../models/Seat');
const Student = require('../models/Student');
const Selection = require('../models/Selection');
const Enquiry = require('../models/Enquiry');
const asyncHandler = require('../utils/asyncHandler');
const { authOwner } = require('../middleware/auth');
const {
  startWhatsAppBot,
  disconnectWhatsAppBot,
  getWhatsAppStatus,
} = require('../utils/whatsappBot');
const { runDailyReminders } = require('../jobs/dailyReminder');

router.use(authOwner);

const publicLibrary = (l) => ({
  _id: l._id,
  name: l.name,
  tagline: l.tagline || '',
  owner_name: l.owner_name,
  phone: l.phone,
  email: l.email,
  upi_id: l.upi_id,
  address: l.address || '',
  timings: l.timings || '',
  facilities: l.facilities || [],
  total_seats: l.total_seats,
  late_fee_grace_days: l.late_fee_grace_days ?? 5,
  late_fee_amount: l.late_fee_amount ?? 100,
  wa_auto_enabled: l.wa_auto_enabled !== false,
  wa_auto_receipt: l.wa_auto_receipt !== false,
  slot_plans: (l.slot_plans || []).map((p) => ({ hours: p.hours, monthly_fee: p.monthly_fee })),
  offers: (l.offers || []).map((o) => ({
    label: o.label,
    type: o.type || 'percent',
    value: o.value || 0,
    hours: o.hours || 0,
    min_months: o.min_months || 1,
    new_only: !!o.new_only,
  })),
  registration_fee: l.registration_fee || 0,
});

const bad = (res, message) => res.status(400).json({ message });

// GET /api/library
router.get('/', (req, res) => res.json({ library: publicLibrary(req.library) }));

// PUT /api/library -> Update Library + Website + Late Fee + WhatsApp Settings
router.put(
  '/',
  asyncHandler(async (req, res) => {
    const library = req.library;
    const {
      name,
      tagline,
      owner_name,
      upi_id,
      address,
      timings,
      facilities,
      total_seats,
      slot_plans,
      offers,
      registration_fee,
      late_fee_grace_days,
      late_fee_amount,
      wa_auto_enabled,
      wa_auto_receipt,
    } = req.body;

    if (name !== undefined && String(name).trim()) library.name = String(name).trim();
    if (tagline !== undefined) library.tagline = String(tagline).trim();
    if (owner_name !== undefined && String(owner_name).trim()) library.owner_name = String(owner_name).trim();
    if (upi_id !== undefined) library.upi_id = String(upi_id).trim();
    if (address !== undefined) library.address = String(address).trim();
    if (timings !== undefined) library.timings = String(timings).trim();
    if (Array.isArray(facilities)) {
      library.facilities = facilities.map((f) => String(f).trim()).filter(Boolean);
    }

    if (late_fee_grace_days !== undefined) {
      library.late_fee_grace_days = Math.max(0, Number(late_fee_grace_days) || 0);
    }
    if (late_fee_amount !== undefined) {
      library.late_fee_amount = Math.max(0, Number(late_fee_amount) || 0);
    }
    if (wa_auto_enabled !== undefined) library.wa_auto_enabled = !!wa_auto_enabled;
    if (wa_auto_receipt !== undefined) library.wa_auto_receipt = !!wa_auto_receipt;

    if (registration_fee !== undefined) {
      library.registration_fee = Math.max(0, Number(registration_fee) || 0);
    }

    if (slot_plans !== undefined) {
      if (!Array.isArray(slot_plans) || slot_plans.length === 0) {
        return bad(res, 'Kam se kam 1 slot plan zaroori hai');
      }
      const seen = new Set();
      const clean = [];
      for (const p of slot_plans) {
        const hours = Number(p.hours);
        const fee = Number(p.monthly_fee);
        if (!Number.isInteger(hours) || hours < 1 || hours > 24) return bad(res, 'Plan hours 1 se 24 hone chahiye');
        if (!Number.isFinite(fee) || fee < 0) return bad(res, 'Fee galat hai');
        if (seen.has(hours)) return bad(res, `${hours} hrs plan repeat hai`);
        seen.add(hours);
        clean.push({ hours, monthly_fee: fee });
      }
      library.slot_plans = clean.sort((a, b) => a.hours - b.hours);
    }

    if (offers !== undefined) {
      const clean = [];
      for (const o of offers) {
        const label = String(o.label || '').trim().slice(0, 40);
        if (!label) return bad(res, 'Har offer ka naam likho');
        clean.push({
          label,
          type: ['percent', 'flat', 'fixed'].includes(o.type) ? o.type : 'percent',
          value: Math.max(0, Number(o.value) || 0),
          hours: Math.max(0, Number(o.hours) || 0),
          min_months: Math.max(1, Number(o.min_months) || 1),
          new_only: !!o.new_only,
        });
      }
      library.offers = clean;
    }

    if (total_seats !== undefined) {
      const n = Number(total_seats);
      if (!Number.isInteger(n) || n < 1 || n > 1000) return bad(res, 'Seats 1 se 1000 ke beech honi chahiye');
      const last = await Seat.findOne({ library_id: library._id }).sort({ seat_number: -1 }).lean();
      const current = last ? last.seat_number : 0;

      if (n > current) {
        const docs = [];
        for (let i = current + 1; i <= n; i++) docs.push({ library_id: library._id, seat_number: i });
        await Seat.insertMany(docs);
      } else if (n < current) {
        const blockers = await Student.find({
          library_id: library._id,
          status: 'active',
          seat_number: { $gt: n },
        })
          .select('seat_number')
          .lean();
        if (blockers.length) {
          const nums = [...new Set(blockers.map((b) => b.seat_number))].sort((a, b) => a - b);
          return res.status(409).json({
            message: `Seat ${nums.join(', ')} par active students hain, pehle vacate karein.`,
          });
        }
        await Seat.deleteMany({ library_id: library._id, seat_number: { $gt: n } });
      }
      library.total_seats = n;
    }

    await library.save();
    res.json({ library: publicLibrary(library) });
  })
);

// ==========================================
// WEBSITE SELECTED STUDENTS (HALL OF FAME)
// ==========================================
router.get(
  '/selections',
  asyncHandler(async (req, res) => {
    const selections = await Selection.find({ library_id: req.libraryId }).sort({ createdAt: -1 }).lean();
    res.json({ selections });
  })
);

router.post(
  '/selections',
  asyncHandler(async (req, res) => {
    const { student_name, exam_name, rank_or_post, year, photo_url, testimonial } = req.body;
    if (!student_name || !exam_name) {
      return bad(res, 'Student name aur Exam name zaroori hai');
    }
    const sel = await Selection.create({
      library_id: req.libraryId,
      student_name: String(student_name).trim(),
      exam_name: String(exam_name).trim(),
      rank_or_post: String(rank_or_post || 'Selected').trim(),
      year: String(year || '2026').trim(),
      photo_url: String(photo_url || ''),
      testimonial: String(testimonial || '').trim(),
    });
    res.status(201).json({ selection: sel });
  })
);

router.delete(
  '/selections/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid id');
    await Selection.deleteOne({ _id: req.params.id, library_id: req.libraryId });
    res.json({ ok: true });
  })
);

// ==========================================
// WEBSITE STUDENT ENQUIRIES
// ==========================================
router.get(
  '/enquiries',
  asyncHandler(async (req, res) => {
    const enquiries = await Enquiry.find({ library_id: req.libraryId }).sort({ createdAt: -1 }).lean();
    res.json({ enquiries });
  })
);

router.patch(
  '/enquiries/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid id');
    const { status } = req.body;
    if (!['new', 'contacted', 'joined', 'closed'].includes(status)) return bad(res, 'Invalid status');
    const enquiry = await Enquiry.findOneAndUpdate(
      { _id: req.params.id, library_id: req.libraryId },
      { status },
      { returnDocument: 'after' }
    );
    res.json({ enquiry });
  })
);

router.delete(
  '/enquiries/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid id');
    await Enquiry.deleteOne({ _id: req.params.id, library_id: req.libraryId });
    res.json({ ok: true });
  })
);

// ==========================================
// WHATSAPP BOT QR & AUTOMATION CONTROLS
// ==========================================
router.get('/whatsapp/status', (req, res) => {
  res.json(getWhatsAppStatus());
});

router.post(
  '/whatsapp/connect',
  asyncHandler(async (req, res) => {
    await startWhatsAppBot(!!req.body.fresh);
    res.json(getWhatsAppStatus());
  })
);

router.post(
  '/whatsapp/disconnect',
  asyncHandler(async (req, res) => {
    await disconnectWhatsAppBot();
    res.json(getWhatsAppStatus());
  })
);

router.post(
  '/whatsapp/run-reminders',
  asyncHandler(async (req, res) => {
    const result = await runDailyReminders({ force: true });
    res.json(result);
  })
);

module.exports = router;
