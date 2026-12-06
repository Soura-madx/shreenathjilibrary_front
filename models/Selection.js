const mongoose = require('mongoose');

const selectionSchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    student_name: { type: String, required: true, trim: true },
    exam_name: { type: String, required: true, trim: true }, // e.g. "MPPSC DSP", "SSC CGL", "NEET-UG"
    rank_or_post: { type: String, trim: true, default: '' }, // e.g. "AIR 42" or "Selected"
    year: { type: String, trim: true, default: '2026' },
    photo_url: { type: String, default: '' }, // Base64 Data URL or Image URL
    testimonial: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Selection', selectionSchema);
