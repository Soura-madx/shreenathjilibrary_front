const mongoose = require('mongoose');

module.exports = async function connectDB() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI missing in .env');
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET missing in .env');
  await mongoose.connect(process.env.MONGO_URI);
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  console.log('MongoDB connected');
};
