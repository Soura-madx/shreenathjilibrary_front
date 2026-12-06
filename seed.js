require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Library = require('./models/Library');
const Seat = require('./models/Seat');
const Student = require('./models/Student');
const Payment = require('./models/Payment');
const Selection = require('./models/Selection');
const Enquiry = require('./models/Enquiry');
const { startOfDayIST, addDays } = require('./utils/dates');

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('MongoDB connected...');

  await Promise.all([
    Library.deleteMany({}),
    Seat.deleteMany({}),
    Student.deleteMany({}),
    Payment.deleteMany({}),
    Selection.deleteMany({}),
    Enquiry.deleteMany({}),
  ]);

  const library = await Library.create({
    name: 'Sankalp Self Study Library',
    tagline: 'Pin-Drop Silence • Fully AC • High-Speed Wi-Fi Study Zone',
    owner_name: 'Vikram Patel',
    phone: '9000000001',
    email: 'admin@library.com',
    password: await bcrypt.hash('admin123', 10),
    total_seats: 30,
    upi_id: 'sankalplibrary@okicici',
    address: '2nd Floor, Shanti Plaza, Near Bus Stand, Narmadapuram (M.P.)',
    timings: '06:00 AM - 11:00 PM (Open All 7 Days)',
    late_fee_grace_days: 5,
    late_fee_amount: 100,
    slot_plans: [
      { hours: 6, monthly_fee: 600 },
      { hours: 12, monthly_fee: 900 },
      { hours: 24, monthly_fee: 1400 },
    ],
    offers: [
      { label: 'New Admission Offer', type: 'flat', value: 100, hours: 0, min_months: 1, new_only: true },
      { label: 'Quarterly Saver (3 Months)', type: 'percent', value: 15, hours: 12, min_months: 3, new_only: false },
    ],
    registration_fee: 100,
  });

  await Seat.insertMany(
    Array.from({ length: 30 }, (_, i) => ({ library_id: library._id, seat_number: i + 1 }))
  );
  const seats = await Seat.find({ library_id: library._id }).lean();
  const seatMap = new Map(seats.map((s) => [s.seat_number, s]));
  const today = startOfDayIST();

  // Sample Active, Expiring, Overdue (>5 days for late fee demo), and 2-Day Demo students
  const sampleStudents = [
    { seat: 1, name: 'Aarav Sharma', phone: '9826011101', start: 0, dur: 24, dLeft: 22, fee: 1400, demo: false },
    { seat: 2, name: 'Priya Verma', phone: '9826011102', start: 0, dur: 24, dLeft: 2, fee: 1400, demo: false },
    { seat: 3, name: 'Rohan Tiwari', phone: '9826011103', start: 0, dur: 24, dLeft: -7, fee: 1400, demo: false }, // >5 days overdue (late fee!)
    { seat: 4, name: 'Sneha Joshi (Demo)', phone: '9826011104', start: 6, dur: 12, dLeft: 1, fee: 0, demo: true }, // 2-Day Demo
    { seat: 5, name: 'Karan Patel', phone: '9826011105', start: 6, dur: 12, dLeft: 15, fee: 900, demo: false },
    { seat: 5, name: 'Anjali Sahu', phone: '9826011106', start: 18, dur: 6, dLeft: 18, fee: 600, demo: false },
    { seat: 6, name: 'Deepak Yadav', phone: '9826011107', start: 6, dur: 12, dLeft: -2, fee: 900, demo: false },
  ];

  let recCount = 1001;
  for (const item of sampleStudents) {
    const sObj = seatMap.get(item.seat);
    const expiry = addDays(today, item.dLeft);
    const join = item.demo ? addDays(expiry, -2) : addDays(expiry, -30);

    const st = await Student.create({
      library_id: library._id,
      seat_id: sObj._id,
      seat_number: item.seat,
      name: item.name,
      phone: item.phone,
      is_demo: item.demo,
      start_hour: item.start,
      duration_hours: item.dur,
      fee_amount: item.fee,
      join_date: join,
      expiry_date: expiry,
    });

    if (item.fee > 0) {
      await Payment.create({
        library_id: library._id,
        receipt_no: `REC-${recCount++}`,
        student_id: st._id,
        seat_id: sObj._id,
        seat_number: item.seat,
        student_name: item.name,
        phone: item.phone,
        amount: item.fee,
        payment_mode: 'UPI',
        type: 'admission',
        paid_on: join,
        new_expiry: expiry,
      });
    }
  }

  // Sample Selected Students (Wall of Fame on Website)
  await Selection.insertMany([
    {
      library_id: library._id,
      student_name: 'Abhishek Dubey',
      exam_name: 'MPPSC State Service',
      rank_or_post: 'Selected — Naib Tehsildar',
      year: '2026',
      photo_url: '',
      testimonial: 'Yahan ke peaceful environment aur 14-hour daily sitting ne meri preparation ko next level par pahunchaya.',
    },
    {
      library_id: library._id,
      student_name: 'Nandini Chouhan',
      exam_name: 'SSC CGL',
      rank_or_post: 'Selected — Income Tax Inspector',
      year: '2026',
      photo_url: '',
      testimonial: 'Pin-drop silence, fast Wi-Fi aur comfortable seats — best self-study library in town!',
    },
    {
      library_id: library._id,
      student_name: 'Harshit Malviya',
      exam_name: 'IBPS PO',
      rank_or_post: 'Selected — Probationary Officer',
      year: '2025',
      photo_url: '',
      testimonial: 'Mock tests ke liye high-speed internet aur zero disturbance ne selection dilaya.',
    },
  ]);

  // Sample Website Enquiries
  await Enquiry.insertMany([
    {
      library_id: library._id,
      name: 'Manish Raghuwanshi',
      phone: '9826099001',
      preferred_shift: '12 Hours',
      want_demo: true,
      exam_preparing: 'MPPSC / Vyapam',
      message: 'Kal subah 8 baje se 2 din ka demo chahiye.',
      status: 'new',
    },
    {
      library_id: library._id,
      name: 'Kavita Sharma',
      phone: '9826099002',
      preferred_shift: '24 Hours (Full Day)',
      want_demo: true,
      exam_preparing: 'NEET Dropper',
      message: 'Girls corner seat available hai kya?',
      status: 'new',
    },
  ]);

  console.log('\nSeeded Self-Study Library Website + Admin Panel!');
  console.log('Owner Login: 9000000001 (or admin@library.com) / admin123');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
