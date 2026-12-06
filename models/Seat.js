const mongoose = require('mongoose');

const seatSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    seat_number: { type: Number, required: true },
  },
  { timestamps: true }
);

seatSchema.index({ library_id: 1, seat_number: 1 }, { unique: true });

module.exports = mongoose.model('Seat', seatSchema);
