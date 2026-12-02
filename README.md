# EventHive API

A modular, strict-TypeScript backend REST API for managing community events, ticket reservations with transactional seat inventory, and role-based event organization built with **Express 5**, **PostgreSQL (`pg.Pool`)**, **JWT**, **bcrypt**, and **Zod**.

---

## Project Links

- **GitHub Repository:** https://github.com/Atahar-Shihab/eventhive-api
- **Live Deployment (Vercel):** https://assignment-2-nu-six.vercel.app
- **Technical Interview Video:** https://drive.google.com/file/d/1WXhhT-MKtcY7Rf86eOJXsuA1dsGcTXa4/view?usp=sharing

---

## Tech Stack and Architecture

- **Runtime:** Node.js (v22+)
- **Language:** TypeScript (`strict: true`, `noImplicitAny: true`)
- **Framework:** Express 5 (`express@^5.3.0`)
- **Architecture:** Feature-based modular layered design (`route -> controller -> service -> repository`)
- **Database:** PostgreSQL via native `pg` (`Pool`) with raw parameterized SQL (`$1, $2, ...`)
- **Authentication & Security:** `bcrypt` password hashing (10 salt rounds) and `jsonwebtoken` stateless JWT authentication
- **Validation & Error Handling:** Zod schema validation middleware and centralized 4-parameter Express error handler with custom `AppError`
- **Build & Deployment:** `tsup` bundle targeting Vercel (`@vercel/node`)

### Project Structure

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

## Local Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and populate your PostgreSQL connection string and JWT settings:

| Variable | Description | Example |
| :--- | :--- | :--- |
| `PORT` | Local HTTP server port | `5000` |
| `NODE_ENV` | Application environment | `development` |
| `DATABASE_URL` | PostgreSQL connection URI | `postgresql://username:password@host:5432/eventhive?sslmode=require` |
| `JWT_SECRET` | Secret key used to sign and verify JWTs | `your_super_secret_jwt_key` |
| `JWT_EXPIRES_IN` | Token expiration duration | `7d` |

```env
PORT=5000
NODE_ENV=development
DATABASE_URL=postgresql://username:password@host:5432/eventhive?sslmode=require
JWT_SECRET=your_super_secret_jwt_key_change_this
JWT_EXPIRES_IN=7d
```

### 3. Start Development Server

```bash
npm run dev
```

Database tables (`users`, `events`, `bookings`) and constraints are initialized idempotently via `ensureDbReady()` and documented in `src/config/schema.sql`.

### 4. Typecheck, Build, and Run Production Bundle

```bash
npm run typecheck
npm run build
npm start
```

### 5. Run Tests

```bash
# Unit and HTTP contract tests (mocked PostgreSQL pool)
npm test

# Live end-to-end verification against PostgreSQL (requires .env)
npm run test:e2e
```

---

## Deployment (Vercel)

1. Build the production bundle:
   ```bash
   npm run build
   ```
2. Log in and deploy using the Vercel CLI:
   ```bash
   vercel login
   vercel --prod
   ```
3. Configure `DATABASE_URL`, `JWT_SECRET`, and `JWT_EXPIRES_IN` in Vercel environment variables, then redeploy:
   ```bash
   npm run build && vercel --prod
   ```

---

## API Reference

**Base URL:** `/api/v1`

Protected routes accept the JWT in the `Authorization` header in either format:
- `Authorization: Bearer <JWT_TOKEN>`
- `Authorization: <JWT_TOKEN>`

### Authentication

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/signup` | Public | Register a new user (`attendee` default or `organizer`) |
| `POST` | `/api/v1/auth/login` | Public | Authenticate user and return `{ token, user }` |

#### `POST /api/v1/auth/signup`

Request body (`role` is optional and defaults to `attendee`):
```json
{
  "name": "Sarah Connor",
  "email": "sarah@eventhive.com",
  "password": "securePassword123",
  "role": "organizer"
}
```
Response (`201 Created`): Returns created user object without `password`. Errors: `400`, `409`.

#### `POST /api/v1/auth/login`

Request body:
```json
{
  "email": "sarah@eventhive.com",
  "password": "securePassword123"
}
```
Response (`200 OK`): Returns `{ token, user: { id, name, email, role } }`. Errors: `400`, `401`.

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
Response (`201 Created`): Returns created event with `available_seats = total_seats` and `price: "1500.00"`. Errors: `400`, `401`, `403`.

#### `GET /api/v1/events` and `GET /api/v1/events?search=TypeScript`

Response (`200 OK`): Returns matching events ordered by `created_at` descending (`[]` when empty).

#### `GET /api/v1/events/:id`

Response (`200 OK`): Returns event details with nested `organizer: { id, name, email }`. Errors: `400`, `404`.

#### `PATCH /api/v1/events/:id`

Request body (at least one updatable field required):
```json
{
  "title": "TypeScript Masterclass",
  "total_seats": 60
}
```
Response (`200 OK`): Updates only provided fields; recalculates `available_seats = new_total_seats - sold` when `total_seats` is updated. Errors: `400`, `401`, `403`, `404`.

#### `DELETE /api/v1/events/:id`

Response (`200 OK`): Deletes the event (cascading any cancelled bookings) if no confirmed bookings exist, returning `"data": null`. Errors: `400`, `401`, `403`, `404`.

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
Response (`201 Created`): Decrements `available_seats`, calculates `total_price`, and returns the confirmed booking. Errors: `400`, `401`, `403`, `404`.

#### `GET /api/v1/bookings`

Response (`200 OK`): Returns the authenticated user's bookings with nested `event: { id, title, date, location }`, newest first (`[]` when empty). Errors: `401`.

#### `PATCH /api/v1/bookings/:id/cancel`

Response (`200 OK`): Updates booking status to `cancelled` and restores `tickets_booked` to `available_seats`. Errors: `400`, `401`, `403`, `404`, `409`.

---

## Response Format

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
