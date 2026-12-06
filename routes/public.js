const router = require('express').Router();
const Library = require('../models/Library');
const Seat = require('../models/Seat');
const Student = require('../models/Student');
const Selection = require('../models/Selection');
const Enquiry = require('../models/Enquiry');
const asyncHandler = require('../utils/asyncHandler');
const { hasFreeTime } = require('../utils/seatLogic');

const cleanPhone = (p) => String(p || '').replace(/\D/g, '').slice(-10);

// GET /api/public/site -> All data for the public Self-Study Library website
router.get(
  '/site',
  asyncHandler(async (req, res) => {
    const library = await Library.findOne().lean();
    if (!library) {
      return res.status(404).json({ message: 'Library setup not completed yet' });
    }

    const [seats, activeStudents, selections] = await Promise.all([
      Seat.find({ library_id: library._id }).select('_id').lean(),
      Student.find({ library_id: library._id, status: 'active' }).select('seat_id shift start_hour duration_hours').lean(),
      Selection.find({ library_id: library._id }).sort({ createdAt: -1 }).lean(),
    ]);

    const bySeat = new Map();
    activeStudents.forEach((s) => {
      const k = String(s.seat_id);
      if (!bySeat.has(k)) bySeat.set(k, []);
      bySeat.get(k).push(s);
    });
    const available_seats = seats.filter((s) => hasFreeTime(bySeat.get(String(s._id)) || [])).length;

    res.json({
      library: {
        name: library.name,
        tagline: library.tagline,
        owner_name: library.owner_name,
        phone: library.phone,
        email: library.email,
        address: library.address,
        timings: library.timings,
        facilities: library.facilities,
        total_seats: library.total_seats,
        available_seats,
        slot_plans: library.slot_plans || [],
        offers: library.offers || [],
        registration_fee: library.registration_fee || 0,
        late_fee_grace_days: library.late_fee_grace_days ?? 5,
        late_fee_amount: library.late_fee_amount ?? 100,
      },
      selections,
    });
  })
);

// POST /api/public/enquiry -> New Student Website Enquiry / 2-Day Free Demo Booking
router.post(
  '/enquiry',
  asyncHandler(async (req, res) => {
    const library = await Library.findOne().lean();
    if (!library) return res.status(404).json({ message: 'Library not found' });

    const { name, phone, preferred_shift, want_demo, exam_preparing, message } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Apna naam likhein' });
    }
    const p = cleanPhone(phone);
    if (p.length !== 10) {
      return res.status(400).json({ message: '10-digit WhatsApp mobile number likhein' });
    }

    const enquiry = await Enquiry.create({
      library_id: library._id,
      name: String(name).trim(),
      phone: p,
      preferred_shift: String(preferred_shift || '12 Hours').trim(),
      want_demo: want_demo !== undefined ? !!want_demo : true,
      exam_preparing: String(exam_preparing || '').trim(),
      message: String(message || '').trim(),
    });

    res.status(201).json({
      message: 'Aapki enquiry submit ho gayi hai! Hum jald hi aapse WhatsApp/Call par sampark karenge.',
      enquiry,
    });
  })
);

module.exports = router;
