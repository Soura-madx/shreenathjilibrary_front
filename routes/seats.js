const router = require('express').Router();
const mongoose = require('mongoose');
const Seat = require('../models/Seat');
const Student = require('../models/Student');
const Enquiry = require('../models/Enquiry');
const asyncHandler = require('../utils/asyncHandler');
const { authOwner } = require('../middleware/auth');
const { startOfDayIST, addDays } = require('../utils/dates');
const { buildSeatView, hasFreeTime } = require('../utils/seatLogic');

router.use(authOwner);

router.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const library_id = req.libraryId;
    const today = startOfDayIST();
    const soonEnd = addDays(today, 4);

    const [total_seats, active_students, demo_students, expiring_soon, expired, new_enquiries, seats, active] =
      await Promise.all([
        Seat.countDocuments({ library_id }),
        Student.countDocuments({ library_id, status: 'active', is_demo: { $ne: true } }),
        Student.countDocuments({ library_id, status: 'active', is_demo: true }),
        Student.countDocuments({ library_id, status: 'active', expiry_date: { $gte: today, $lt: soonEnd } }),
        Student.countDocuments({ library_id, status: 'active', expiry_date: { $lt: today } }),
        Enquiry.countDocuments({ library_id, status: 'new' }),
        Seat.find({ library_id }).select('_id').lean(),
        Student.find({ library_id, status: 'active' }).select('seat_id shift start_hour duration_hours').lean(),
      ]);

    const bySeat = new Map();
    active.forEach((s) => {
      const k = String(s.seat_id);
      if (!bySeat.has(k)) bySeat.set(k, []);
      bySeat.get(k).push(s);
    });
    const available_seats = seats.filter((s) => hasFreeTime(bySeat.get(String(s._id)) || [])).length;

    res.json({
      total_seats,
      active_students,
      demo_students,
      expiring_soon,
      expired,
      expiring_or_due: expiring_soon,
      available_seats,
      new_enquiries,
    });
  })
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const library_id = req.libraryId;
    const filter = req.query.filter || 'all';

    const [seats, students] = await Promise.all([
      Seat.find({ library_id }).sort({ seat_number: 1 }).lean(),
      Student.find({ library_id, status: 'active' }).lean(),
    ]);

    const bySeat = new Map();
    students.forEach((s) => {
      const k = String(s.seat_id);
      if (!bySeat.has(k)) bySeat.set(k, []);
      bySeat.get(k).push(s);
    });

    let views = seats.map((seat) => buildSeatView(seat, bySeat.get(String(seat._id)) || []));

    if (filter === 'available') views = views.filter((v) => v.free_hours > 0);
    else if (filter === 'expiring') views = views.filter((v) => v.has_expiring);
    else if (filter === 'expired') views = views.filter((v) => v.has_expired);
    else if (filter === 'demo') views = views.filter((v) => v.has_demo);

    res.json({ seats: views });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid id' });
    const seat = await Seat.findOne({ _id: req.params.id, library_id: req.libraryId }).lean();
    if (!seat) return res.status(404).json({ message: 'Seat not found' });
    const students = await Student.find({
      library_id: req.libraryId,
      seat_id: seat._id,
      status: 'active',
    }).lean();
    res.json({ seat: buildSeatView(seat, students) });
  })
);

module.exports = router;
