module.exports = (err, req, res, next) => {
  if (err.code === 11000) {
    const keys = Object.keys(err.keyPattern || {});
    if (keys.includes('slot_keys')) {
      return res.status(409).json({
        message: 'Is seat aur time slot par pehle se booking ho chuki hai.',
      });
    }
    return res.status(409).json({ message: 'Duplicate entry found' });
  }
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map((e) => e.message).join(', ');
    return res.status(400).json({ message });
  }
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid ID' });

  console.error(err);
  res.status(err.status || 500).json({ message: err.message || 'Server error' });
};
