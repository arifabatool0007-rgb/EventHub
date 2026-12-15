require('dotenv').config();
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { ObjectId } = require('mongodb');
const { connect, client, getDb } = require('./db');

const app = express();
app.use(express.json());
app.use(express.static('public'));
const SECRET = process.env.JWT_SECRET || 'dev_secret';
const db = () => getDb();
const h = fn => (req, res) => fn(req, res).catch(e => {
  const code = e.status || (e.code === 121 ? 400 : e.code === 11000 ? 409 : e.message === 'SOLD_OUT' ? 409 : 500);
  const msg = e.code === 11000 ? 'Email already registered' : e.message === 'SOLD_OUT' ? 'Not enough seats left' : e.code === 121 ? 'Validation failed: ' + e.message : e.message;
  res.status(code).json({ error: msg });
});
const oid = s => { try { return new ObjectId(s); } catch { throw Object.assign(new Error('Invalid id'), { status: 400 }); } };

// ---------- FEATURE 7: access control (roles: admin / user) ----------
const auth = roles => (req, res, next) => {
  try {
    const t = (req.headers.authorization || '').replace('Bearer ', '');
    req.user = jwt.verify(t, SECRET);
    if (roles && !roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden: ' + roles.join('/') + ' only' });
    next();
  } catch { res.status(401).json({ error: 'Please login' }); }
};

app.post('/api/register', h(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !/^[A-Za-z][A-Za-z .'-]{1,49}$/.test(name.trim()))
    return res.status(400).json({ error: 'Name must contain letters only (no numbers)' });
  if (!/^.+@.+\..+$/.test(email || ''))
    return res.status(400).json({ error: 'Invalid email' });
  if (!password || password.length < 4) return res.status(400).json({ error: 'Password too short' });
  await db().collection('users').insertOne({ name: name.trim(), email, password: bcrypt.hashSync(password, 8), role: 'user' });
  res.json({ ok: true });
}));
app.post('/api/login', h(async (req, res) => {
  const u = await db().collection('users').findOne({ email: req.body.email });
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password)) return res.status(401).json({ error: 'Wrong email or password' });
  const user = { id: u._id, name: u.name, role: u.role };
  res.json({ token: jwt.sign(user, SECRET, { expiresIn: '8h' }), user });
}));

// ---------- Events (FEATURE 8: pagination + projection) ----------
app.get('/api/events', h(async (req, res) => {
  const page = Math.max(1, +req.query.page || 1), limit = Math.min(50, +req.query.limit || 9);
  const q = {};
  if (req.query.category) q.category = req.query.category;
  if (req.query.q) q.title = { $regex: req.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const col = db().collection('events');
  const [data, total] = await Promise.all([
    col.find(q, { projection: { description: 0 } }).sort({ date: 1 }).skip((page - 1) * limit).limit(limit).toArray(),
    col.countDocuments(q)]);
  res.json({ data, total, page, pages: Math.ceil(total / limit) });
}));
app.post('/api/events', auth(['admin']), h(async (req, res) => {
  const b = req.body, seats = +b.totalSeats;
  const doc = { title: b.title, category: b.category, city: b.city, date: new Date(b.date), price: +b.price,
    totalSeats: seats, availableSeats: seats, description: b.description || '' };
  const r = await db().collection('events').insertOne(doc);
  res.json({ ok: true, id: r.insertedId });
}));
app.delete('/api/events/:id', auth(['admin']), h(async (req, res) => {
  await db().collection('events').deleteOne({ _id: oid(req.params.id) });
  res.json({ ok: true });
}));

// ---------- BONUS: AI natural-language search ----------
const CATS = ['Music', 'Tech', 'Sports', 'Theatre', 'Food', 'Education'], CITIES = ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Faisalabad'];
app.post('/api/ai-search', h(async (req, res) => {
  const query = String(req.body.query || '');
  let f = null, source = 'keyword-fallback';
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-sonnet-4-6', max_tokens: 300,
          system: `Convert the user's event search into JSON only (no markdown). Keys (all optional): category (one of ${CATS}), city (one of ${CITIES}), minPrice, maxPrice (numbers, PKR), after, before (ISO dates), text (title keyword). Today is ${new Date().toISOString().slice(0, 10)}.`,
          messages: [{ role: 'user', content: query }] })
      });
      const d = await r.json();
      f = JSON.parse(d.content[0].text.replace(/```json|```/g, '').trim());
      source = 'AI (Claude)';
    } catch (e) { f = null; }
  }
  if (!f) { // simple fallback so the demo never breaks
    f = {}; const lq = query.toLowerCase();
    f.category = CATS.find(c => lq.includes(c.toLowerCase()));
    f.city = CITIES.find(c => lq.includes(c.toLowerCase()));
    const m = lq.match(/(?:under|below|less than)\s*(\d+)/); if (m) f.maxPrice = +m[1];
    if (!f.category && !f.city && !m) f.text = query;
  }
  const q = {};
  if (CATS.includes(f.category)) q.category = f.category;
  if (CITIES.includes(f.city)) q.city = f.city;
  if (f.minPrice || f.maxPrice) q.price = { ...(f.minPrice && { $gte: +f.minPrice }), ...(f.maxPrice && { $lte: +f.maxPrice }) };
  if (f.after || f.before) q.date = { ...(f.after && { $gte: new Date(f.after) }), ...(f.before && { $lte: new Date(f.before) }) };
  if (f.text) q.title = { $regex: String(f.text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const data = await db().collection('events').find(q, { projection: { description: 0 } }).sort({ date: 1 }).limit(30).toArray();
  res.json({ source, filter: q, data, total: data.length, pages: 1, page: 1 });
}));

// ---------- FEATURES 5 + 6: transaction + atomic conditional update ----------
async function bookTicket(userId, eventId, qty, forceFail = false) {
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      // FEATURE 6: atomic update with a condition -> two users can never take the last seat
      const r = await db().collection('events').updateOne(
        { _id: eventId, availableSeats: { $gte: qty } }, { $inc: { availableSeats: -qty } }, { session });
      if (!r.modifiedCount) throw new Error('SOLD_OUT');
      const ev = await db().collection('events').findOne({ _id: eventId }, { session });
      const doc = { userId, eventId, quantity: qty, amount: ev.price * qty, status: 'confirmed', createdAt: new Date() };
      const ins = await db().collection('bookings').insertOne(doc, { session });
      if (forceFail) throw new Error('Simulated failure after insert -> transaction rolled back');
      result = { ...doc, _id: ins.insertedId };
    });
    return result;
  } finally { await session.endSession(); }
}
app.post('/api/book', auth(['user', 'admin']), h(async (req, res) => {
  const qty = +req.body.quantity || 1;
  const b = await bookTicket(oid(req.user.id), oid(req.body.eventId), qty, !!req.body.simulateFailure);
  res.json({ ok: true, booking: b });
}));
app.get('/api/my-bookings', auth(['user', 'admin']), h(async (req, res) => {
  const data = await db().collection('bookings').aggregate([
    { $match: { userId: oid(req.user.id) } }, { $sort: { createdAt: -1 } }, { $limit: 50 },
    { $lookup: { from: 'events', localField: 'eventId', foreignField: '_id', as: 'ev' } }, { $unwind: '$ev' },
    { $project: { quantity: 1, amount: 1, status: 1, createdAt: 1, title: '$ev.title', city: '$ev.city' } }]).toArray();
  res.json(data);
}));

// ---------- ADMIN ----------
// FEATURE 8: pagination (skip/limit OR range-based with ?after=<id>) + projection
app.get('/api/admin/bookings', auth(['admin']), h(async (req, res) => {
  const limit = Math.min(100, +req.query.limit || 15), page = Math.max(1, +req.query.page || 1);
  const q = req.query.after ? { _id: { $gt: oid(req.query.after) } } : {};
  const col = db().collection('bookings');
  const cur = col.find(q, { projection: { userId: 1, eventId: 1, quantity: 1, amount: 1, status: 1 } }).sort({ _id: 1 });
  if (!req.query.after) cur.skip((page - 1) * limit);
  const [data, total] = await Promise.all([cur.limit(limit).toArray(), col.estimatedDocumentCount()]);
  res.json({ data, total, page, pages: Math.ceil(total / limit) });
}));

// FEATURE 4: aggregation pipelines
app.get('/api/admin/report', auth(['admin']), h(async (req, res) => {
  const b = db().collection('bookings');
  const [topEvents, byCategory, byStatus] = await Promise.all([
    b.aggregate([
      { $match: { status: 'confirmed' } },
      { $group: { _id: '$eventId', bookings: { $sum: 1 }, tickets: { $sum: '$quantity' }, revenue: { $sum: '$amount' } } },
      { $sort: { revenue: -1 } }, { $limit: 10 },
      { $lookup: { from: 'events', localField: '_id', foreignField: '_id', as: 'ev' } }, { $unwind: '$ev' },
      { $project: { title: '$ev.title', category: '$ev.category', bookings: 1, tickets: 1, revenue: 1 } }]).toArray(),
    b.aggregate([
      { $match: { status: 'confirmed' } },
      { $lookup: { from: 'events', localField: 'eventId', foreignField: '_id', as: 'ev' } }, { $unwind: '$ev' },
      { $group: { _id: '$ev.category', tickets: { $sum: '$quantity' }, revenue: { $sum: '$amount' } } },
      { $sort: { revenue: -1 } }]).toArray(),
    b.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { count: -1 } }]).toArray()]);
  res.json({ topEvents, byCategory, byStatus });
}));

// FEATURE 3: explain before/after index
app.post('/api/admin/explain', auth(['admin']), h(async (req, res) => {
  const b = db().collection('bookings');
  const sample = await b.findOne({}, { projection: { userId: 1 } });
  const q = { userId: sample.userId };
  const run = async () => {
    const e = await b.find(q).explain('executionStats'), s = e.executionStats;
    return { plan: JSON.stringify(e.queryPlanner.winningPlan).includes('IXSCAN') ? 'IXSCAN (index)' : 'COLLSCAN (full scan)',
      totalDocsExamined: s.totalDocsExamined, nReturned: s.nReturned, executionTimeMillis: s.executionTimeMillis };
  };
  try { await b.dropIndex('userId_1'); } catch {}
  const before = await run();
  await b.createIndex({ userId: 1 });
  const after = await run();
  res.json({ query: 'bookings.find({ userId })', before, after });
}));

// FEATURE 1 demo: show an invalid insert being rejected
app.post('/api/admin/invalid-insert', auth(['admin']), h(async (req, res) => {
  try {
    await db().collection('events').insertOne({ title: 'x', category: 'Music', city: 'Lahore', date: 'not-a-date', price: -50, totalSeats: 0, availableSeats: 0 });
    res.json({ unexpected: 'inserted?!' });
  } catch (e) { res.json({ rejected: true, code: e.code, message: e.message, details: e.errInfo && e.errInfo.details }); }
}));

// FEATURE 6 demo: 20 parallel bookings for 5 seats
app.post('/api/admin/concurrency-test', auth(['admin']), h(async (req, res) => {
  const ev = await db().collection('events').insertOne({ title: 'Concurrency Test Event', category: 'Tech', city: 'Lahore',
    date: new Date(Date.now() + 864e5), price: 0, totalSeats: 5, availableSeats: 5 });
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => bookTicket(oid(req.user.id), ev.insertedId, 1)));
  const ok = results.filter(r => r.status === 'fulfilled').length;
  const left = (await db().collection('events').findOne({ _id: ev.insertedId })).availableSeats;
  await db().collection('bookings').deleteMany({ eventId: ev.insertedId });
  await db().collection('events').deleteOne({ _id: ev.insertedId });
  res.json({ seatsAvailable: 5, parallelRequests: 20, succeeded: ok, rejected: 20 - ok, seatsLeft: left, overbooked: left < 0 });
}));

connect().then(() => {
  app.listen(process.env.PORT || 3000, () => console.log('Running on http://localhost:' + (process.env.PORT || 3000)));
}).catch(e => { console.error('DB connection failed:', e.message); process.exit(1); });