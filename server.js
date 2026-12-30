const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const MONGODB_URI = process.env.MONGODB_URI;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5500';
const ALLOWED_ORIGINS = new Set([
  'http://localhost:5500',
  'https://nextwave-iota.vercel.app',
  ...FRONTEND_ORIGIN.split(',').map(origin => origin.trim()).filter(Boolean)
]);
const IS_PROD = process.env.NODE_ENV === 'production';
const COOKIE_NAME = 'nestease_auth';

app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.has(origin)) return callback(null, true);
    return callback(new Error('Origin not allowed'));
  },
  credentials: true
}));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false }));

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.mimetype);
    cb(ok ? null : new Error('Only JPG, PNG, WEBP, or PDF files are allowed'), ok);
  }
});
app.use('/uploads', express.static(uploadDir, { maxAge: '1h', immutable: false }));

const userSchema = new mongoose.Schema({
  role: { type: String, enum: ['resident', 'owner'], required: true },
  name: { type: String, required: true, trim: true },
  father: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true, match: /^\d{10}$/ },
  passwordHash: { type: String, required: true },
  propertyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Property' },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room' },
  roomType: String,
  rentAmount: { type: Number, default: 0 },
  rentStatus: { type: String, enum: ['pending', 'paid'], default: 'pending' },
  aadhaarUrl: String,
  photoUrl: String
}, { timestamps: true });
const propertySchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  name: { type: String, required: true, trim: true },
  location: { type: String, required: true, trim: true }
}, { timestamps: true });
const roomSchema = new mongoose.Schema({
  propertyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
  number: { type: String, required: true, trim: true },
  type: { type: String, required: true, trim: true },
  capacity: { type: Number, required: true, min: 1 },
  rent: { type: Number, required: true, min: 0 },
  occupants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }]
}, { timestamps: true });
roomSchema.index({ propertyId: 1, number: 1 }, { unique: true });
const complaintSchema = new mongoose.Schema({
  propertyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
  residentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  residentName: { type: String, required: true },
  category: { type: String, required: true },
  text: { type: String, required: true },
  status: { type: String, enum: ['open', 'resolved'], default: 'open' },
  resolvedAt: Date
}, { timestamps: true });
const attendanceSchema = new mongoose.Schema({
  propertyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
  residentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  status: { type: String, enum: ['present', 'absent'], required: true }
}, { timestamps: true });
attendanceSchema.index({ residentId: 1, date: 1 }, { unique: true });
const visitorSchema = new mongoose.Schema({
  propertyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
  name: { type: String, required: true },
  phone: { type: String, required: true },
  toMeet: { type: String, required: true },
  purpose: { type: String, required: true },
  entryAt: { type: Date, default: Date.now },
  exitAt: Date
}, { timestamps: true });

const User = mongoose.model('User', userSchema);
const Property = mongoose.model('Property', propertySchema);
const Room = mongoose.model('Room', roomSchema);
const Complaint = mongoose.model('Complaint', complaintSchema);
const Attendance = mongoose.model('Attendance', attendanceSchema);
const Visitor = mongoose.model('Visitor', visitorSchema);

function apiError(res, status, message) { return res.status(status).json({ error: message }); }
function cleanPhone(value) { return String(value || '').replace(/\D/g, ''); }
function validatePassword(password) { return typeof password === 'string' && password.length >= 8; }
function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, JWT_SECRET, { expiresIn: '1h', issuer: 'nestease' });
}
function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: IS_PROD ? 'none' : 'lax',
    maxAge: 60 * 60 * 1000,
    path: '/'
  });
}
async function auth(req, res, next) {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return apiError(res, 401, 'Authentication required');
  try {
    const payload = jwt.verify(token, JWT_SECRET, { issuer: 'nestease' });
    const user = await User.findById(payload.sub).lean();
    if (!user || user.role !== payload.role) return apiError(res, 401, 'Authentication required');
    req.user = user;
    next();
  } catch {
    return apiError(res, 401, 'Authentication required');
  }
}
function requireRole(role) {
  return (req, res, next) => req.user.role === role ? next() : apiError(res, 403, 'Role access denied');
}
function requireOrigin(req, res, next) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin && !ALLOWED_ORIGINS.has(origin)) return apiError(res, 403, 'Origin denied');
  }
  next();
}
app.use(requireOrigin);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/properties', async (_req, res, next) => {
  try {
    const properties = await Property.find().populate('ownerId', 'name phone').lean();
    res.json(properties.map(p => ({ id: p._id, name: p.name, location: p.location, ownerName: p.ownerId?.name || '' })));
  } catch (error) { next(error); }
});
app.get('/api/rooms/available', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.query.propertyId)) return apiError(res, 400, 'Valid property is required');
    const rooms = await Room.find({ propertyId: req.query.propertyId }).lean();
    const available = rooms.filter(r => r.occupants.length < r.capacity).map(r => ({
      id: r._id, number: r.number, type: r.type, capacity: r.capacity, rent: r.rent,
      available: r.capacity - r.occupants.length
    }));
    res.json(available);
  } catch (error) { next(error); }
});

app.post('/api/auth/register/owner', async (req, res, next) => {
  try {
    const { name, father, phone, location, password } = req.body;
    const clean = cleanPhone(phone);
    if (!name?.trim() || !father?.trim() || !location?.trim() || !/^\d{10}$/.test(clean) || !validatePassword(password)) {
      return apiError(res, 400, 'Valid name, father, 10-digit phone, location, and 8+ character password are required');
    }
    if (await User.findOne({ phone: clean })) return apiError(res, 409, 'Phone number already registered');
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ role: 'owner', name: name.trim(), father: father.trim(), phone: clean, passwordHash });
    const property = await Property.create({ ownerId: user._id, name: `${name.trim()}'s PG`, location: location.trim() });
    const token = signToken(user);
    setAuthCookie(res, token);
    res.status(201).json({ role: 'owner', user: { id: user._id, name: user.name, phone: user.phone }, property: { id: property._id, location: property.location } });
  } catch (error) { next(error); }
});

app.post('/api/auth/register/resident', upload.fields([{ name: 'aadhaar', maxCount: 1 }, { name: 'photo', maxCount: 1 }]), async (req, res, next) => {
  try {
    const { name, father, phone, password, propertyId, roomType } = req.body;
    const clean = cleanPhone(phone);
    if (!name?.trim() || !father?.trim() || !/^\d{10}$/.test(clean) || !validatePassword(password) ||
        !mongoose.isValidObjectId(propertyId) || !roomType?.trim()) {
      return apiError(res, 400, 'Valid details, property, room type, and 8+ character password are required');
    }
    if (await User.findOne({ phone: clean })) return apiError(res, 409, 'Phone number already registered');
    const property = await Property.findById(propertyId);
    if (!property) return apiError(res, 404, 'Property not found');
    const room = await Room.findOne({ propertyId, type: roomType, $expr: { $lt: [{ $size: '$occupants' }, '$capacity'] } }).sort({ number: 1 });
    if (!room) return apiError(res, 409, 'No available room of this type at the selected property');
    const passwordHash = await bcrypt.hash(password, 12);
    const aadhaarUrl = req.files?.aadhaar?.[0] ? `/uploads/${req.files.aadhaar[0].filename}` : undefined;
    const photoUrl = req.files?.photo?.[0] ? `/uploads/${req.files.photo[0].filename}` : undefined;
    const user = await User.create({
      role: 'resident', name: name.trim(), father: father.trim(), phone: clean, passwordHash,
      propertyId, roomId: room._id, roomType, rentAmount: room.rent, aadhaarUrl, photoUrl
    });
    const allocatedRoom = await Room.findOneAndUpdate(
      {
        _id: room._id,
        propertyId,
        type: roomType,
        occupants: { $ne: user._id },
        $expr: { $lt: [{ $size: '$occupants' }, '$capacity'] }
      },
      { $push: { occupants: user._id } },
      { new: true }
    );
    if (!allocatedRoom) {
      await User.deleteOne({ _id: user._id });
      return apiError(res, 409, 'That room type just became unavailable. Please select another room type.');
    }
    const token = signToken(user);
    setAuthCookie(res, token);
    res.status(201).json({ role: 'resident', user: { id: user._id, name: user.name, phone: user.phone }, room: { id: room._id, number: room.number, type: room.type, rent: room.rent } });
  } catch (error) {
    if (error?.code === 11000) return apiError(res, 409, 'Phone number already registered');
    next(error);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const clean = cleanPhone(req.body.phone);
    const password = req.body.password;
    if (!/^\d{10}$/.test(clean) || typeof password !== 'string') return apiError(res, 400, 'Phone and password are required');
    const user = await User.findOne({ phone: clean });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) return apiError(res, 401, 'Invalid phone number or password');
    setAuthCookie(res, signToken(user));
    res.json({ role: user.role, user: { id: user._id, name: user.name, phone: user.phone } });
  } catch (error) { next(error); }
});
app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: IS_PROD, sameSite: IS_PROD ? 'none' : 'lax', path: '/' });
  res.json({ ok: true });
});
app.get('/api/me', auth, async (req, res) => {
  const user = req.user;
  const property = user.propertyId ? await Property.findById(user.propertyId).lean() : await Property.findOne({ ownerId: user._id }).lean();
  const room = user.roomId ? await Room.findById(user.roomId).lean() : null;
  res.json({
    role: user.role,
    user: { id: user._id, name: user.name, father: user.father, phone: user.phone, rentStatus: user.rentStatus, rentAmount: user.rentAmount },
    property: property ? { id: property._id, name: property.name, location: property.location } : null,
    room: room ? { id: room._id, number: room.number, type: room.type, rent: room.rent } : null
  });
});

app.get('/api/resident/dashboard', auth, requireRole('resident'), async (req, res, next) => {
  try {
    const room = await Room.findById(req.user.roomId).lean();
    const property = await Property.findById(req.user.propertyId).populate('ownerId', 'name father phone').lean();
    const attendance = await Attendance.find({ residentId: req.user._id }).sort({ date: -1 }).lean();
    const complaints = await Complaint.find({ residentId: req.user._id }).sort({ createdAt: -1 }).lean();
    res.json({
      room: room ? { id: room._id, number: room.number, type: room.type, rent: room.rent } : null,
      rent: { amount: req.user.rentAmount, status: req.user.rentStatus },
      owner: property?.ownerId ? { name: property.ownerId.name, father: property.ownerId.father, phone: property.ownerId.phone, location: property.location } : null,
      attendance: attendance.map(a => ({ date: a.date, status: a.status })),
      complaints: complaints.map(c => ({ id: c._id, category: c.category, text: c.text, status: c.status, createdAt: c.createdAt }))
    });
  } catch (error) { next(error); }
});
app.post('/api/resident/complaints', auth, requireRole('resident'), async (req, res, next) => {
  try {
    const { category, text } = req.body;
    if (!category?.trim() || !text?.trim()) return apiError(res, 400, 'Category and description are required');
    const complaint = await Complaint.create({ propertyId: req.user.propertyId, residentId: req.user._id, residentName: req.user.name, category: category.trim(), text: text.trim() });
    res.status(201).json({ id: complaint._id, category: complaint.category, text: complaint.text, status: complaint.status, createdAt: complaint.createdAt });
  } catch (error) { next(error); }
});
app.post('/api/resident/attendance', auth, requireRole('resident'), async (req, res, next) => {
  try {
    const date = req.body.date || new Date().toISOString().slice(0, 10);
    const record = await Attendance.findOneAndUpdate(
      { residentId: req.user._id, date },
      { propertyId: req.user.propertyId, residentId: req.user._id, date, status: 'present' },
      { upsert: true, new: true, runValidators: true }
    );
    res.json({ date: record.date, status: record.status });
  } catch (error) { next(error); }
});
app.post('/api/resident/room/book', auth, requireRole('resident'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.body.roomId)) return apiError(res, 400, 'Valid room is required');
    const room = await Room.findOne({ _id: req.body.roomId, propertyId: req.user.propertyId });
    if (!room) return apiError(res, 404, 'Room not found');
    if (room.occupants.length >= room.capacity) return apiError(res, 409, 'Room is full');
    if (req.user.roomId?.toString() === room._id.toString()) return apiError(res, 409, 'You already occupy this room');
    const oldRoom = await Room.findById(req.user.roomId);
    if (oldRoom) oldRoom.occupants = oldRoom.occupants.filter(id => id.toString() !== req.user._id.toString());
    room.occupants.push(req.user._id);
    await Promise.all([oldRoom?.save(), room.save()]);
    await User.findByIdAndUpdate(req.user._id, { roomId: room._id, roomType: room.type, rentAmount: room.rent });
    res.json({ room: { id: room._id, number: room.number, type: room.type, rent: room.rent } });
  } catch (error) { next(error); }
});
app.post('/api/resident/rent/pay', auth, requireRole('resident'), async (req, res, next) => {
  try {
    if (req.user.rentStatus === 'paid') return apiError(res, 409, 'Rent already paid');
    await User.findByIdAndUpdate(req.user._id, { rentStatus: 'paid' });
    res.json({ status: 'paid' });
  } catch (error) { next(error); }
});

app.get('/api/owner/dashboard', auth, requireRole('owner'), async (req, res, next) => {
  try {
    const property = await Property.findOne({ ownerId: req.user._id }).lean();
    if (!property) return apiError(res, 404, 'Property not found');
    const [residents, complaints, rooms, attendance, visitors] = await Promise.all([
      User.find({ role: 'resident', propertyId: property._id }).sort({ name: 1 }).lean(),
      Complaint.find({ propertyId: property._id }).sort({ createdAt: -1 }).lean(),
      Room.find({ propertyId: property._id }).sort({ number: 1 }).lean(),
      Attendance.find({ propertyId: property._id }).sort({ date: -1 }).lean(),
      Visitor.find({ propertyId: property._id }).sort({ entryAt: -1 }).lean()
    ]);
    res.json({
      property: { id: property._id, name: property.name, location: property.location },
      residents: residents.map(r => ({ id: r._id, name: r.name, father: r.father, phone: r.phone, roomId: r.roomId, roomType: r.roomType, rentAmount: r.rentAmount, rentStatus: r.rentStatus, aadhaarUrl: r.aadhaarUrl, photoUrl: r.photoUrl })),
      complaints: complaints.map(c => ({ id: c._id, residentId: c.residentId, residentName: c.residentName, category: c.category, text: c.text, status: c.status, createdAt: c.createdAt })),
      rooms: rooms.map(r => ({ id: r._id, number: r.number, type: r.type, capacity: r.capacity, rent: r.rent, occupied: r.occupants.length })),
      attendance: attendance.map(a => ({ residentId: a.residentId, date: a.date, status: a.status })),
      visitors: visitors.map(v => ({ id: v._id, name: v.name, phone: v.phone, toMeet: v.toMeet, purpose: v.purpose, entryAt: v.entryAt, exitAt: v.exitAt }))
    });
  } catch (error) { next(error); }
});
app.post('/api/owner/rooms', auth, requireRole('owner'), async (req, res, next) => {
  try {
    const { number, type, capacity, rent } = req.body;
    if (!number?.trim() || !type?.trim() || !Number.isInteger(Number(capacity)) || Number(capacity) < 1 || Number(rent) < 0) {
      return apiError(res, 400, 'Valid room number, type, capacity, and rent are required');
    }
    const property = await Property.findOne({ ownerId: req.user._id });
    if (!property) return apiError(res, 404, 'Property not found');
    const room = await Room.create({ propertyId: property._id, number: number.trim(), type: type.trim(), capacity: Number(capacity), rent: Number(rent) });
    res.status(201).json({ id: room._id, number: room.number, type: room.type, capacity: room.capacity, rent: room.rent, occupied: 0 });
  } catch (error) { if (error?.code === 11000) return apiError(res, 409, 'Room number already exists'); next(error); }
});
app.patch('/api/owner/residents/:id/rent', auth, requireRole('owner'), async (req, res, next) => {
  try {
    const property = await Property.findOne({ ownerId: req.user._id });
    const resident = await User.findOne({ _id: req.params.id, role: 'resident', propertyId: property._id });
    if (!resident) return apiError(res, 404, 'Resident not found');
    resident.rentStatus = req.body.status === 'paid' ? 'paid' : 'pending';
    await resident.save();
    res.json({ status: resident.rentStatus });
  } catch (error) { next(error); }
});
app.patch('/api/owner/complaints/:id/resolve', auth, requireRole('owner'), async (req, res, next) => {
  try {
    const property = await Property.findOne({ ownerId: req.user._id });
    const complaint = await Complaint.findOneAndUpdate(
      { _id: req.params.id, propertyId: property._id },
      { status: 'resolved', resolvedAt: new Date() },
      { new: true }
    );
    if (!complaint) return apiError(res, 404, 'Complaint not found');
    res.json({ status: complaint.status });
  } catch (error) { next(error); }
});
app.post('/api/owner/attendance', auth, requireRole('owner'), async (req, res, next) => {
  try {
    const { residentId, date, status } = req.body;
    if (!mongoose.isValidObjectId(residentId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !['present', 'absent'].includes(status)) {
      return apiError(res, 400, 'Valid resident, date, and attendance status are required');
    }
    const property = await Property.findOne({ ownerId: req.user._id });
    const resident = await User.findOne({ _id: residentId, role: 'resident', propertyId: property._id });
    if (!resident) return apiError(res, 404, 'Resident not found');
    const record = await Attendance.findOneAndUpdate(
      { residentId, date },
      { propertyId: property._id, residentId, date, status },
      { upsert: true, new: true, runValidators: true }
    );
    res.json({ residentId, date: record.date, status: record.status });
  } catch (error) { next(error); }
});
app.post('/api/owner/visitors', auth, requireRole('owner'), async (req, res, next) => {
  try {
    const { name, phone, toMeet, purpose } = req.body;
    const clean = cleanPhone(phone);
    if (!name?.trim() || !/^\d{10}$/.test(clean) || !toMeet?.trim() || !purpose?.trim()) return apiError(res, 400, 'Valid visitor details are required');
    const property = await Property.findOne({ ownerId: req.user._id });
    const visitor = await Visitor.create({ propertyId: property._id, name: name.trim(), phone: clean, toMeet: toMeet.trim(), purpose: purpose.trim() });
    res.status(201).json({ id: visitor._id, name: visitor.name, phone: visitor.phone, toMeet: visitor.toMeet, purpose: visitor.purpose, entryAt: visitor.entryAt });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error instanceof multer.MulterError || error.message?.includes('Only JPG')) return apiError(res, 400, error.message);
  if (error.message === 'Origin not allowed') return apiError(res, 403, 'Origin denied');
  return apiError(res, 500, 'Server error');
});

async function start() {
  if (!JWT_SECRET) throw new Error('JWT_SECRET is required');
  if (!MONGODB_URI) throw new Error('MONGODB_URI is required');
  await mongoose.connect(MONGODB_URI);
  return app.listen(PORT, () => console.log(`NestEase API listening on ${PORT}`));
}
if (require.main === module) start().catch(error => { console.error(error); process.exit(1); });
module.exports = { app, start, User, Property, Room, Complaint, Attendance, Visitor };
