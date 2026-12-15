require('dotenv').config();
const { MongoClient } = require('mongodb');
const client = new MongoClient(
    process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/?directConnection=true'
);
let db;

// FEATURE 1: $jsonSchema validators
const schemas = {
  users: {
    bsonType: 'object', required: ['name', 'email', 'password', 'role'],
    properties: {
      name: { bsonType: 'string', minLength: 2, pattern: "^[A-Za-z][A-Za-z .'-]+$" },
      email: { bsonType: 'string', pattern: '^.+@.+\\..+$' },
      password: { bsonType: 'string' },
      role: { enum: ['admin', 'user'] }
    }
  },
  events: {
    bsonType: 'object', required: ['title', 'category', 'city', 'date', 'price', 'totalSeats', 'availableSeats'],
    properties: {
      title: { bsonType: 'string', minLength: 3 },
      category: { bsonType: 'string' },
      city: { bsonType: 'string' },
      date: { bsonType: 'date' },
      price: { bsonType: 'number', minimum: 0, maximum: 1000000 },
      totalSeats: { bsonType: 'number', minimum: 1, maximum: 100000 },
      availableSeats: { bsonType: 'number', minimum: 0 }
    }
  },
  bookings: {
    bsonType: 'object', required: ['userId', 'eventId', 'quantity', 'amount', 'status', 'createdAt'],
    properties: {
      userId: { bsonType: 'objectId' },
      eventId: { bsonType: 'objectId' },
      quantity: { bsonType: 'number', minimum: 1, maximum: 10 },
      amount: { bsonType: 'number', minimum: 0 },
      status: { enum: ['confirmed', 'cancelled'] },
      createdAt: { bsonType: 'date' }
    }
  }
};

async function setup() {
  for (const [name, schema] of Object.entries(schemas)) {
    const opts = { validator: { $jsonSchema: schema }, validationLevel: 'strict', validationAction: 'error' };
    try { await db.createCollection(name, opts); }
    catch (e) { await db.command({ collMod: name, ...opts }); } // already exists -> update validator
  }
  // FEATURE 2: indexes
  await db.collection('users').createIndex({ email: 1 }, { unique: true });          // unique
  await db.collection('events').createIndex({ category: 1 });                         // single-field
  await db.collection('events').createIndex({ city: 1, date: 1 });                    // compound
  await db.collection('bookings').createIndex({ eventId: 1, createdAt: -1 });         // compound
  await db.collection('bookings').createIndex({ userId: 1 });                         // used in explain demo
}

async function connect() {
  await client.connect();
  db = client.db(process.env.DB_NAME || 'eventdb');
  await setup();
  return db;
}
module.exports = { connect, setup, client, getDb: () => db };