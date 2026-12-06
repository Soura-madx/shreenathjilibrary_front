const jwt = require('jsonwebtoken');
const Library = require('../models/Library');

exports.authOwner = async (req, res, next) => {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'Unauthorized' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const library = await Library.findById(payload.id);
    if (!library) return res.status(401).json({ message: 'Unauthorized' });

    req.library = library;
    req.libraryId = library._id;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Session expired. Login again.' });
  }
};

exports.signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '15d',
  });
