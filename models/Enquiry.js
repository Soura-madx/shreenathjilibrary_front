const mongoose = require('mongoose');

const enquirySchema = new mongoose.Schema(
  {
    library_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Library', required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    preferred_shift: { type: String, trim: true, default: '12 Hours' },
    want_demo: { type: Boolean, default: true },
    exam_preparing: { type: String, trim: true, default: '' },
    message: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['new', 'contacted', 'joined', 'closed'], default: 'new' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Enquiry', enquirySchema);
