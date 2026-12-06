const router = require('express').Router();
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const Library = require('../models/Library');
const asyncHandler = require('../utils/asyncHandler');
const { authOwner, signToken } = require('../middleware/auth');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { message: 'Too many login attempts. Try again later.' },
});

// POST /api/auth/login
router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { identifier, password } = req.body;
    if (!identifier || !password) {
      return res.status(400).json({ message: 'Phone/Email aur password zaroori hai' });
    }
    const id = String(identifier).trim();
    const query = id.includes('@')
      ? { email: id.toLowerCase() }
      : { phone: id.replace(/\D/g, '').slice(-10) };

    const library = await Library.findOne(query).select('+password');
    if (!library || !(await bcrypt.compare(password, library.password))) {
      return res.status(401).json({ message: 'Invalid phone/email or password' });
    }

    res.json({
      token: signToken(library._id),
      library: {
        _id: library._id,
        name: library.name,
        owner_name: library.owner_name,
        phone: library.phone,
        email: library.email,
      },
    });
  })
);

// POST /api/auth/change-password (Using old password)
router.post(
  '/change-password',
  authOwner,
  asyncHandler(async (req, res) => {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) {
      return res.status(400).json({ message: 'Purana aur naya password dono likhein' });
    }
    if (String(new_password).length < 6) {
      return res.status(400).json({ message: 'Naya password kam se kam 6 characters ka hona chahiye' });
    }

    const library = await Library.findById(req.libraryId).select('+password');
    const isMatch = await bcrypt.compare(String(old_password), library.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Purana password galat hai' });
    }

    library.password = await bcrypt.hash(String(new_password), 10);
    await library.save();

    res.json({ message: 'Password successfully change ho gaya!' });
  })
);

module.exports = router;
