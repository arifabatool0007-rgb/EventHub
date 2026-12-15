// FEATURE 8: seed 10,000 documents with insertMany
const bcrypt = require('bcryptjs');
const { connect, client, getDb } = require('./db');
const cats = ['Music', 'Tech', 'Sports', 'Theatre', 'Food', 'Education'];
const cities = ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'Faisalabad'];
const rnd = n => Math.floor(Math.random() * n);
const FIRST = ['Ali','Ahmed','Bilal','Hassan','Usman','Zain','Sara','Ayesha','Fatima','Hina','Maria','Noor','Omar','Hamza','Iqra','Sana'];
const LAST = ['Khan','Malik','Sheikh','Butt','Raza','Chaudhry','Siddiqui','Qureshi','Ansari','Mirza'];

(async () => {
  await connect();
  const db = getDb();
  for (const c of ['users', 'events', 'bookings']) await db.collection(c).deleteMany({});
  const pass = bcrypt.hashSync('user123', 8), adminPass = bcrypt.hashSync('admin123', 8);

  const users = [{ name: 'Admin', email: 'admin@test.com', password: adminPass, role: 'admin' },
                 { name: 'Test User', email: 'user@test.com', password: pass, role: 'user' }];
  for (let i = 0; i < 300; i++) users.push({ name: FIRST[i % FIRST.length] + ' ' + LAST[rnd(LAST.length)], email: `user${i}@mail.com`, password: pass, role: 'user' });
  const u = await db.collection('users').insertMany(users);
  const userIds = Object.values(u.insertedIds);

  const events = [];
  for (let i = 0; i < 40; i++) {
    const total = 1500 + rnd(1500);
    events.push({ title: `${cats[i % 6]} Fest ${i + 1}`, category: cats[i % 6], city: cities[rnd(5)],
      date: new Date(Date.now() + (rnd(120) - 10) * 864e5), price: 500 + rnd(95) * 50,
      totalSeats: total, availableSeats: total, description: 'Great event number ' + (i + 1) });
  }
  const e = await db.collection('events').insertMany(events);
  const evIds = Object.values(e.insertedIds);

  const used = {};
  const N = 10000, BATCH = 2000;
  for (let b = 0; b < N; b += BATCH) {
    const docs = [];
    for (let i = 0; i < BATCH; i++) {
      const ei = rnd(evIds.length), qty = 1 + rnd(4), status = Math.random() < 0.9 ? 'confirmed' : 'cancelled';
      if (status === 'confirmed') used[ei] = (used[ei] || 0) + qty;
      docs.push({ userId: userIds[rnd(userIds.length)], eventId: evIds[ei], quantity: qty,
        amount: qty * events[ei].price, status, createdAt: new Date(Date.now() - rnd(90) * 864e5) });
    }
    await db.collection('bookings').insertMany(docs);
    console.log(`Inserted ${b + BATCH} bookings`);
  }
  for (const [i, q] of Object.entries(used))
    await db.collection('events').updateOne({ _id: evIds[i] }, { $inc: { availableSeats: -q } });
  console.log('Seed done: 302 users, 40 events, 10000 bookings');
  await client.close();
})();