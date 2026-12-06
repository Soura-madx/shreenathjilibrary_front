require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const { initWhatsAppOnBoot } = require('./utils/whatsappBot');
const { scheduleReminderCron } = require('./jobs/dailyReminder');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1);





const allowed = (process.env.CLIENT_URL || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: allowed.length ? allowed : '*' }));

app.set('trust proxy', 1); // Render proxy ke liye zaroori
app.use(helmet());
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }));
app.use('/api/public/enquiry', rateLimit({ windowMs: 15 * 60 * 1000, max: 15 }));


app.use(express.json({ limit: '5mb' })); // Allows base64 student selection photos

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/public', require('./routes/public'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/seats', require('./routes/seats'));
app.use('/api/students', require('./routes/students'));
app.use('/api/library', require('./routes/library'));
app.use('/api/payments', require('./routes/payments'));

app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB()
  .then(async () => {
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
    scheduleReminderCron();
    await initWhatsAppOnBoot();
  })
  .catch((err) => {
    console.error('DB connection failed:', err.message);
    process.exit(1);
  });
