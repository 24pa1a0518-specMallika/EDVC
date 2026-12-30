const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-jwt';
process.env.NODE_ENV = 'test';
process.env.FRONTEND_ORIGIN = 'http://localhost:5500';
const { app, User } = require('../server');

let mongo;
let ownerAgent;
let residentAgent;
let propertyId;
let roomId;
let residentId;
let complaintId;

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  ownerAgent = request.agent(app);
  residentAgent = request.agent(app);
});
test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('health endpoint responds', async () => {
  const response = await request(app).get('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.ok, true);
});

test('owner registration hashes password and creates property', async () => {
  const response = await ownerAgent.post('/api/auth/register/owner').send({
    name: 'Owner Test', father: 'Father Test', phone: '9000000001',
    location: 'Test City', password: 'secure-password'
  });
  assert.equal(response.status, 201);
  assert.equal(response.body.role, 'owner');
  propertyId = response.body.property.id;
  const stored = await User.findOne({ phone: '9000000001' }).lean();
  assert.notEqual(stored.passwordHash, 'secure-password');
  assert.equal(await require('bcryptjs').compare('secure-password', stored.passwordHash), true);
});

test('owner can add room and public property/room APIs expose real data', async () => {
  const roomResponse = await ownerAgent.post('/api/owner/rooms').send({
    number: 'A-101', type: 'Double Sharing', capacity: 2, rent: 8500
  });
  assert.equal(roomResponse.status, 201);
  roomId = roomResponse.body.id;
  const properties = await request(app).get('/api/properties');
  assert.equal(properties.status, 200);
  assert.equal(properties.body.some(p => p.id === propertyId), true);
  const rooms = await request(app).get(`/api/rooms/available?propertyId=${propertyId}`);
  assert.equal(rooms.status, 200);
  assert.equal(rooms.body[0].number, 'A-101');
  assert.equal(rooms.body[0].type, 'Double Sharing');
  assert.equal(rooms.body[0].available, 2);
});

test('resident registration allocates room and stores hashed password', async () => {
  const response = await residentAgent.post('/api/auth/register/resident')
    .field('name', 'Resident Test')
    .field('father', 'Resident Father')
    .field('phone', '9876543210')
    .field('password', 'secure-password')
    .field('propertyId', propertyId)
    .field('roomType', 'Double Sharing');
  assert.equal(response.status, 201);
  residentId = response.body.user.id;
  const stored = await User.findById(residentId).lean();
  assert.equal(stored.roomId.toString(), roomId);
  assert.equal(stored.propertyId.toString(), propertyId);
  assert.equal(stored.roomType, 'Double Sharing');
  assert.equal(stored.rentAmount, 8500);
  assert.equal(await require('bcryptjs').compare('secure-password', stored.passwordHash), true);
});

test('resident login and role guard work', async () => {
  const login = await request(app).post('/api/auth/login').send({ phone: '9876543210', password: 'secure-password' });
  assert.equal(login.status, 200);
  assert.equal(login.body.role, 'resident');
  const denied = await residentAgent.get('/api/owner/dashboard');
  assert.equal(denied.status, 403);
});

test('resident complaint, attendance, rent and room APIs work', async () => {
  const complaint = await residentAgent.post('/api/resident/complaints').send({ category: 'Electrical', text: 'Light is not working' });
  assert.equal(complaint.status, 201);
  complaintId = complaint.body.id;
  const attendance = await residentAgent.post('/api/resident/attendance').send({});
  assert.equal(attendance.status, 200);
  assert.equal(attendance.body.status, 'present');
  const rent = await residentAgent.post('/api/resident/rent/pay').send({});
  assert.equal(rent.status, 200);
  assert.equal(rent.body.status, 'paid');
  const booking = await residentAgent.post('/api/resident/room/book').send({ roomId });
  assert.equal(booking.status, 409);
});

test('owner dashboard, complaint resolution, attendance, rent and visitor APIs work', async () => {
  const dashboard = await ownerAgent.get('/api/owner/dashboard');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.residents.length, 1);
  const resolve = await ownerAgent.patch(`/api/owner/complaints/${complaintId}/resolve`).send({});
  assert.equal(resolve.status, 200);
  assert.equal(resolve.body.status, 'resolved');
  const attendance = await ownerAgent.post('/api/owner/attendance').send({ residentId, date: '2026-12-30', status: 'absent' });
  assert.equal(attendance.status, 200);
  assert.equal(attendance.body.status, 'absent');
  const rent = await ownerAgent.patch(`/api/owner/residents/${residentId}/rent`).send({ status: 'pending' });
  assert.equal(rent.status, 200);
  assert.equal(rent.body.status, 'pending');
  const visitor = await ownerAgent.post('/api/owner/visitors').send({ name: 'Visitor Test', phone: '9123456789', toMeet: 'Resident Test', purpose: 'Family visit' });
  assert.equal(visitor.status, 201);
});

test('logout clears authentication cookie', async () => {
  const response = await ownerAgent.post('/api/auth/logout').send({});
  assert.equal(response.status, 200);
  assert.match(response.headers['set-cookie'][0], /nestease_auth=;/);
  const me = await ownerAgent.get('/api/me');
  assert.equal(me.status, 401);
});
