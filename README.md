# EventHub – Ticket & Event Management (Express + MongoDB)

## Run
1. `npm install`
2. Copy `.env.example` → `.env`, set `MONGO_URI` (Atlas free cluster recommended – transactions need a replica set).
3. `npm run seed`  (creates 10,000 bookings)
4. `npm start` → http://localhost:3000
Logins: admin@test.com / admin123 · user@test.com / user123

## Where each requirement lives
| # | Feature | Code | Demo |
|---|---|---|---|
| 1 | Validation | `db.js` `schemas` | Admin → ① Invalid insert |
| 2 | Indexes | `db.js` `setup()` (single, compound, unique) | show in Atlas/Compass |
| 3 | explain() | `server.js` `/api/admin/explain` | Admin → ③ Explain index |
| 4 | Aggregation | `server.js` `/api/admin/report` | Admin → report tables |
| 5 | Transaction | `server.js` `bookTicket()` | Events → “Book (fail→rollback)” (admin), seats don't change |
| 6 | Concurrency | `$inc` with `availableSeats:{$gte:qty}` | Admin → ⑥ Concurrency test |
| 7 | Access control | `auth()` middleware, roles admin/user | user gets 403 on admin pages |
| 8 | Large data | `seed.js` insertMany 10k, pagination + projection | Admin → All Bookings |
| Bonus | AI search | `/api/ai-search` | Events page → Ask AI (add ANTHROPIC_API_KEY) |
