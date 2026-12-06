const mongoose = require('mongoose');

const planSchema = new mongoose.Schema(
  { hours: { type: Number, required: true, min: 1, max: 24 }, monthly_fee: { type: Number, default: 0, min: 0 } },
  { _id: false }
);

const offerSchema = new mongoose.Schema(
  {
    label: { type: String, trim: true, default: '' },
    type: { type: String, enum: ['percent', 'flat', 'fixed'], default: 'percent' },
    value: { type: Number, default: 0, min: 0 },
    hours: { type: Number, default: 0, min: 0, max: 24 },
    min_months: { type: Number, default: 1, min: 1 },
    new_only: { type: Boolean, default: false },
  },
  { _id: false }
);

const librarySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    tagline: { type: String, trim: true, default: 'Peaceful Air-Conditioned Self Study Zone' },
    owner_name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, unique: true, trim: true },
    email: { type: String, lowercase: true, trim: true, unique: true, sparse: true },
    password: { type: String, required: true, select: false },
    total_seats: { type: Number, required: true, min: 1, max: 1000 },
    upi_id: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    timings: { type: String, trim: true, default: '06:00 AM - 11:00 PM (Open All 7 Days)' },
    facilities: {
      type: [String],
      default: [
        'High-Speed 5G Wi-Fi',
        'Fully Air-Conditioned Hall',
        'Ergonomic Cushioned Chairs & Personal Desk Light',
        'RO Chilled Drinking Water',
        'CCTV Surveillance & Peaceful Pin-Drop Silence',
        'Daily Newspapers & Competitive Magazines',
      ],
    },
    // Late fee rules
    late_fee_grace_days: { type: Number, default: 5, min: 0, max: 30 },
    late_fee_amount: { type: Number, default: 100, min: 0 },
    // WhatsApp Automation settings
    wa_auto_enabled: { type: Boolean, default: true },
    wa_auto_receipt: { type: Boolean, default: true },
    wa_reminder_time: { type: String, default: '09:30' },
    slot_plans: {
      type: [planSchema],
      default: () => [
        { hours: 6, monthly_fee: 600 },
        { hours: 12, monthly_fee: 900 },
        { hours: 24, monthly_fee: 1400 },
      ],
    },
    offers: { type: [offerSchema], default: [] },
    registration_fee: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Library', librarySchema);
