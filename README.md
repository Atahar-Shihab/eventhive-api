# 🎉 EventHive – Event & Ticket Booking Platform API

A modular, strict-TypeScript backend REST API for managing community events, ticket reservations with transactional seat inventory, and role-based event organization built with **Express 5**, **PostgreSQL (`pg.Pool`)**, **JWT**, **bcrypt**, and **Zod**.

---

## 🔗 Project Links

- **GitHub Repository:** `https://github.com/Atahar-Shihab/eventhive-api`
- **Live Deployment (Vercel):** `https://assignment-2-nu-six.vercel.app`
- **Technical Interview Video:** `<YOUR_GOOGLE_DRIVE_OR_YOUTUBE_LINK>`

---

## 🛠️ Tech Stack & Architecture

- **Runtime:** Node.js (v22+)
- **Language:** TypeScript (`strict: true`, `noImplicitAny: true`)
- **Framework:** Express 5 (`express@^5.3.0`)
- **Database:** PostgreSQL using native `pg` (`Pool`) with raw parameterized SQL (`$1, $2, ...`) — no ORM
- **Authentication & Security:** `bcrypt` password hashing + `jsonwebtoken` stateless JWT verification
- **Validation:** `zod` schema validation middleware
- **Build & Deployment:** `tsup` + Vercel (`@vercel/node`)

### Folder Structure

```text
├── .env.example
├── .gitignore
├── .vercelignore
├── package.json
├── tsconfig.json
├── tsup.config.ts
├── vercel.json
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── config/
│   │   ├── db.ts
│   │   ├── env.ts
│   │   └── schema.sql
│   ├── middleware/
│   │   ├── auth.middleware.ts
│   │   ├── error.middleware.ts
│   │   └── validate.middleware.ts
│   ├── types/
│   │   └── express.d.ts
│   ├── utils/
│   │   ├── AppError.ts
│   │   ├── parseId.ts
│   │   └── sendResponse.ts
│   └── modules/
│       ├── auth/
│       ├── event/
│       └── booking/
└── tests/
    ├── unit.test.ts
    └── e2e-live.ts
```

---

## ⚙️ Local Setup & Commands

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your PostgreSQL connection string (NeonDB, Supabase, Aiven, or local PostgreSQL) and JWT secret:

```env
PORT=5000
NODE_ENV=development
DATABASE_URL=postgresql://username:password@host:5432/eventhive?sslmode=require
JWT_SECRET=your_super_secret_jwt_key_change_this
JWT_EXPIRES_IN=7d
```

### 3. Run Development Server

```bash
npm run dev
```

Tables (`users`, `events`, `bookings`) and constraints are automatically initialized on startup via `ensureDbReady()` (and also documented in `src/config/schema.sql`).

### 4. Typecheck, Build & Start Production Bundle

```bash
npm run typecheck
npm run build
npm start
```

### 5. Run Tests

```bash
# Unit & HTTP contract tests (mocked DB)
npm test

# Full live PostgreSQL end-to-end verification (requires DATABASE_URL & JWT_SECRET in .env)
npm run test:e2e
```

---

## 🚀 Vercel Deployment

1. Build the bundle locally:
   ```bash
   npm run build
   ```
2. Log in to Vercel and link/deploy:
   ```bash
   vercel login
   vercel --prod
   ```
3. Configure environment variables (`DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`) in your Vercel project settings (or via `vercel env add`).
4. Redeploy with `npm run build && vercel --prod`.

---

## 🌐 API Endpoints Documentation (`/api/v1`)

Every protected endpoint reads the JWT from the `Authorization` header and accepts both:
- `Authorization: Bearer <JWT_TOKEN>`
- `Authorization: <JWT_TOKEN>`

### Authentication

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/signup` | Public | Register a new user (`attendee` default or `organizer`) |
| `POST` | `/api/v1/auth/login` | Public | Authenticate user and return `{ token, user }` |

#### `POST /api/v1/auth/signup`
Request body:
```json
{
  "name": "Sarah Connor",
  "email": "sarah@eventhive.com",
  "password": "securePassword123",
  "role": "organizer"
}
```
Success (`201 Created`): Returns user without `password`. Errors: `400`, `409`.

#### `POST /api/v1/auth/login`
Request body:
```json
{
  "email": "sarah@eventhive.com",
  "password": "securePassword123"
}
```
Success (`200 OK`): Returns `{ token, user: { id, name, email, role } }`. Errors: `400`, `401`.

---

### Events

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/events` | `organizer` | Create a new event (`available_seats = total_seats`) |
| `GET` | `/api/v1/events` | Public | List all events newest first, or filter via `?search=` |
| `GET` | `/api/v1/events/:id` | Public | Get event details with nested `organizer` object |
| `PATCH` | `/api/v1/events/:id` | Event owner (`organizer`) | Partial update with seat recalculation |
| `DELETE` | `/api/v1/events/:id` | Event owner (`organizer`) | Delete event if no confirmed bookings exist |

#### `POST /api/v1/events`
Request body:
```json
{
  "title": "TypeScript Advanced Architecture",
  "description": "Deep dive into enterprise TS patterns and modular design.",
  "category": "tech",
  "date": "2026-12-10T10:00:00.000Z",
  "location": "Dhaka Tech Hub",
  "total_seats": 50,
  "price": 1500.00
}
```
Success (`201 Created`): Returns created event with `available_seats = total_seats` and `price: "1500.00"`. Errors: `400`, `401`, `403`.

#### `GET /api/v1/events` & `GET /api/v1/events?search=TypeScript`
Success (`200 OK`): Returns all matching events ordered by `created_at` descending (`[]` when empty).

#### `GET /api/v1/events/:id`
Success (`200 OK`): Returns the event along with nested `organizer: { id, name, email }`. Errors: `400`, `404`.

#### `PATCH /api/v1/events/:id`
Request body (at least one updatable field required):
```json
{
  "title": "TypeScript Masterclass",
  "total_seats": 60
}
```
Success (`200 OK`): Updates only provided fields; recalculates `available_seats = new_total_seats - sold` when `total_seats` changes. Errors: `400`, `401`, `403`, `404`.

#### `DELETE /api/v1/events/:id`
Success (`200 OK`): Deletes event (and cascades cancelled bookings) if no confirmed bookings exist, returning `"data": null`. Errors: `400`, `401`, `403`, `404`.

---

### Bookings

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/bookings` | Authenticated (`attendee` or `organizer`, not own event) | Book tickets atomically and decrement seats |
| `GET` | `/api/v1/bookings` | Authenticated | View caller's own booking history, newest first |
| `PATCH` | `/api/v1/bookings/:id/cancel` | Booking owner | Cancel confirmed booking before event date and restore seats |

#### `POST /api/v1/bookings`
Request body:
```json
{
  "event_id": 1,
  "tickets_booked": 2
}
```
Success (`201 Created`): Decrements event `available_seats`, calculates `total_price`, and returns the confirmed booking. Errors: `400`, `401`, `403`, `404`.

#### `GET /api/v1/bookings`
Success (`200 OK`): Returns the authenticated user's bookings with nested `event: { id, title, date, location }`, newest first (`[]` when empty). Errors: `401`.

#### `PATCH /api/v1/bookings/:id/cancel`
Success (`200 OK`): Marks booking `cancelled` and restores `tickets_booked` back to `available_seats`. Errors: `400`, `401`, `403`, `404`, `409`.

---

## 🚨 Response Formats

**Success:**
```json
{
  "success": true,
  "message": "Operation description",
  "data": {}
}
```

**Error:**
```json
{
  "success": false,
  "message": "Validation Error",
  "errors": [{ "field": "tickets_booked", "message": "Must be at least 1" }]
}
```
