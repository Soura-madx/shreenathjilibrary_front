const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    receipt_no: { type: String, trim: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    seat_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Seat', required: true },
    seat_number: { type: Number, required: true },
    student_name: { type: String, required: true },
    phone: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0 },
    late_fee_included: { type: Number, default: 0, min: 0 },
    payment_mode: { type: String, enum: ['Cash', 'UPI', 'Bank'], default: 'Cash' },
    type: { type: String, enum: ['admission', 'renewal', 'shift_change', 'demo_convert'], required: true },
    receipt_sent: { type: Boolean, default: false },
    paid_on: { type: Date, default: Date.now },
    previous_expiry: { type: Date },
    new_expiry: { type: Date, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Payment', paymentSchema);
