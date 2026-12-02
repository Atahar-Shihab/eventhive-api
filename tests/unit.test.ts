import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, it, mock } from "node:test";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/eventhive_test";
process.env.JWT_SECRET ??= "unit_test_secret_key";
process.env.JWT_EXPIRES_IN ??= "7d";

const { default: app } = await import("../src/app.js");
const { pool } = await import("../src/config/db.js");
const { extractAuthToken } = await import("../src/middleware/auth.middleware.js");
const { parsePositiveIntId } = await import("../src/utils/parseId.js");

let server: http.Server;
let baseUrl: string;

before(async () => {
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  await pool.end().catch(() => undefined);
});

async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    rawAuth?: string;
    body?: unknown;
    rawBody?: string;
  } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  } else if (options.rawAuth !== undefined) {
    headers.Authorization = options.rawAuth;
  }
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body:
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
  });

  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

function makeToken(id: number, role: "attendee" | "organizer"): string {
  return jwt.sign({ id, role }, process.env.JWT_SECRET!, { expiresIn: "1h" });
}

describe("Utility helpers", () => {
  it("extracts Bearer and raw tokens accurately", () => {
    assert.equal(extractAuthToken("Bearer abc.def.ghi"), "abc.def.ghi");
    assert.equal(extractAuthToken("bearer abc.def.ghi"), "abc.def.ghi");
    assert.equal(extractAuthToken("abc.def.ghi"), "abc.def.ghi");
    assert.equal(extractAuthToken("Bearer "), null);
    assert.equal(extractAuthToken("Basic xyz"), null);
    assert.equal(extractAuthToken(undefined), null);
  });

  it("validates positive 32-bit integer route IDs", () => {
    assert.equal(parsePositiveIntId("42"), 42);
    assert.throws(() => parsePositiveIntId("0"), { statusCode: 400 });
    assert.throws(() => parsePositiveIntId("-5"), { statusCode: 400 });
    assert.throws(() => parsePositiveIntId("abc"), { statusCode: 400 });
    assert.throws(() => parsePositiveIntId("99999999999"), { statusCode: 400 });
  });
});

describe("EventHive API contract & error handling", () => {
  beforeEach(() => {
    mock.restoreAll();
  });

  it("returns 200 on health check and 404 on unknown routes", async () => {
    const root = await api("/");
    assert.equal(root.status, 200);
    assert.equal(root.json.success, true);

    const missing = await api("/api/v1/does-not-exist");
    assert.equal(missing.status, 404);
    assert.equal(missing.json.success, false);
  });

  it("returns 400 on malformed JSON body", async () => {
    mock.method(pool, "query", async (sql: string) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      return { rows: [] };
    });

    const res = await api("/api/v1/auth/login", {
      method: "POST",
      rawBody: "{bad json",
    });
    assert.equal(res.status, 400);
    assert.equal(res.json.success, false);
  });

  it("handles signup default role, duplicate email 409, and never returns password", async () => {
    const now = new Date("2026-12-01T10:00:00.000Z");
    let insertedRole = "";

    mock.method(pool, "query", async (sql: string, params?: unknown[]) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      if (sql.includes("FROM users")) {
        const email = String(params?.[0] ?? "");
        if (email === "taken@eventhive.com") {
          return { rows: [{ id: 1, email }] };
        }
        return { rows: [] };
      }
      if (sql.includes("INSERT INTO users")) {
        insertedRole = String(params?.[3]);
        return {
          rows: [
            {
              id: 2,
              name: params?.[0],
              email: params?.[1],
              role: params?.[3],
              created_at: now,
              updated_at: now,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const created = await api("/api/v1/auth/signup", {
      method: "POST",
      body: {
        name: "Alice",
        email: "alice@eventhive.com",
        password: "password123",
      },
    });
    assert.equal(created.status, 201);
    assert.equal(insertedRole, "attendee");
    assert.equal((created.json.data as Record<string, unknown>).password, undefined);

    const dup = await api("/api/v1/auth/signup", {
      method: "POST",
      body: {
        name: "Taken",
        email: "taken@eventhive.com",
        password: "password123",
      },
    });
    assert.equal(dup.status, 409);

    const invalid = await api("/api/v1/auth/signup", {
      method: "POST",
      body: { name: "", email: "not-an-email", password: "123", role: "admin" },
    });
    assert.equal(invalid.status, 400);
    assert.ok(Array.isArray(invalid.json.errors));
  });

  it("returns identical 401 message on bad email/password and issues JWT on login", async () => {
    const hash = await bcrypt.hash("secret123", 8);

    mock.method(pool, "query", async (sql: string, params?: unknown[]) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      if (sql.includes("FROM users") && params?.[0] === "sarah@eventhive.com") {
        return {
          rows: [
            {
              id: 1,
              name: "Sarah Connor",
              email: "sarah@eventhive.com",
              password: hash,
              role: "organizer",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const badEmail = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "nobody@eventhive.com", password: "secret123" },
    });
    const badPass = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "sarah@eventhive.com", password: "wrong" },
    });
    assert.equal(badEmail.status, 401);
    assert.equal(badPass.status, 401);
    assert.equal(badEmail.json.message, badPass.json.message);

    const ok = await api("/api/v1/auth/login", {
      method: "POST",
      body: { email: "sarah@eventhive.com", password: "secret123" },
    });
    assert.equal(ok.status, 200);
    const data = ok.json.data as { token: string; user: Record<string, unknown> };
    assert.equal(typeof data.token, "string");
    assert.deepEqual(data.user, {
      id: 1,
      name: "Sarah Connor",
      email: "sarah@eventhive.com",
      role: "organizer",
    });
  });

  it("enforces auth headers (Bearer and raw token) and organizer role on event routes", async () => {
    const now = new Date("2026-12-01T10:00:00.000Z");
    mock.method(pool, "query", async (sql: string) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      if (sql.includes("INSERT INTO events")) {
        return {
          rows: [
            {
              id: 1,
              title: "TS Conf",
              description: "Deep dive",
              category: "tech",
              date: new Date("2026-12-20T10:00:00.000Z"),
              location: "Dhaka",
              total_seats: 50,
              available_seats: 50,
              price: "1500.00",
              organizer_id: 1,
              created_at: now,
              updated_at: now,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const payload = {
      title: "TS Conf",
      description: "Deep dive",
      category: "tech",
      date: "2026-12-20T10:00:00.000Z",
      location: "Dhaka",
      total_seats: 50,
      price: 1500,
    };

    const unauth = await api("/api/v1/events", { method: "POST", body: payload });
    assert.equal(unauth.status, 401);

    const attendeeRes = await api("/api/v1/events", {
      method: "POST",
      token: makeToken(2, "attendee"),
      body: payload,
    });
    assert.equal(attendeeRes.status, 403);

    const rawHeaderRes = await api("/api/v1/events", {
      method: "POST",
      rawAuth: makeToken(1, "organizer"),
      body: payload,
    });
    assert.equal(rawHeaderRes.status, 201);
    assert.equal((rawHeaderRes.json.data as Record<string, unknown>).price, "1500.00");
  });

  it("handles event update seat recalculation, owner check, and delete booking guard", async () => {
    const futureDate = new Date(Date.now() + 86_400_000 * 5);
    const now = new Date();

    mock.method(pool, "query", async (sql: string) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      return { rows: [] };
    });

    const fakeClient = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
          return { rows: [] };
        }
        if (sql.includes("FROM events") && sql.includes("FOR UPDATE")) {
          const id = params?.[0];
          if (id === 999) return { rows: [] };
          return {
            rows: [
              {
                id: 1,
                title: "Event",
                description: "Desc",
                category: "tech",
                date: futureDate,
                location: "Dhaka",
                total_seats: 50,
                available_seats: 40,
                price: "100.00",
                organizer_id: 1,
                created_at: now,
                updated_at: now,
              },
            ],
          };
        }
        if (sql.includes("SUM(tickets_booked)")) {
          return { rows: [{ sold: 10 }] };
        }
        if (sql.includes("EXISTS(")) {
          return { rows: [{ has_confirmed: true }] };
        }
        if (sql.includes("UPDATE events")) {
          return {
            rows: [
              {
                id: 1,
                title: "Event",
                description: "Desc",
                category: "tech",
                date: futureDate,
                location: "Dhaka",
                total_seats: 60,
                available_seats: 50,
                price: "100.00",
                organizer_id: 1,
                created_at: now,
                updated_at: now,
              },
            ],
          };
        }
        return { rows: [] };
      },
      release: () => undefined,
    };

    mock.method(pool, "connect", async () => fakeClient as never);

    const orgToken = makeToken(1, "organizer");
    const otherOrgToken = makeToken(99, "organizer");

    const notFound = await api("/api/v1/events/999", {
      method: "PATCH",
      token: orgToken,
      body: { title: "Updated" },
    });
    assert.equal(notFound.status, 404);

    const wrongOwner = await api("/api/v1/events/1", {
      method: "PATCH",
      token: otherOrgToken,
      body: { title: "Updated" },
    });
    assert.equal(wrongOwner.status, 403);

    const belowSold = await api("/api/v1/events/1", {
      method: "PATCH",
      token: orgToken,
      body: { total_seats: 5 },
    });
    assert.equal(belowSold.status, 400);

    const validUpdate = await api("/api/v1/events/1", {
      method: "PATCH",
      token: orgToken,
      body: { total_seats: 60 },
    });
    assert.equal(validUpdate.status, 200);
    assert.equal((validUpdate.json.data as Record<string, unknown>).available_seats, 50);

    const blockedDelete = await api("/api/v1/events/1", {
      method: "DELETE",
      token: orgToken,
    });
    assert.equal(blockedDelete.status, 400);
  });

  it("enforces booking business rules and cancellation rules", async () => {
    const futureDate = new Date(Date.now() + 86_400_000 * 5);
    const pastDate = new Date(Date.now() - 86_400_000);
    const now = new Date();

    mock.method(pool, "query", async (sql: string) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      return { rows: [] };
    });

    const fakeClient = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
          return { rows: [] };
        }
        if (sql.includes("FROM events") && sql.includes("FOR UPDATE")) {
          const id = params?.[0];
          if (id === 999) return { rows: [] };
          if (id === 2) {
            return {
              rows: [
                {
                  id: 2,
                  organizer_id: 1,
                  date: pastDate,
                  available_seats: 10,
                  price: "500.00",
                },
              ],
            };
          }
          return {
            rows: [
              {
                id: 1,
                organizer_id: 1,
                date: futureDate,
                available_seats: 3,
                price: "1500.00",
              },
            ],
          };
        }
        if (sql.includes("INSERT INTO bookings")) {
          return {
            rows: [
              {
                id: 1,
                event_id: params?.[0],
                attendee_id: params?.[1],
                tickets_booked: params?.[2],
                total_price: params?.[3],
                status: "confirmed",
                created_at: now,
                updated_at: now,
              },
            ],
          };
        }
        if (sql.includes("FROM bookings b") && sql.includes("FOR UPDATE")) {
          const id = params?.[0];
          if (id === 999) return { rows: [] };
          if (id === 2) {
            return {
              rows: [
                {
                  id: 2,
                  event_id: 1,
                  attendee_id: 2,
                  tickets_booked: 2,
                  total_price: "3000.00",
                  status: "cancelled",
                  event_date: futureDate,
                },
              ],
            };
          }
          if (id === 3) {
            return {
              rows: [
                {
                  id: 3,
                  event_id: 2,
                  attendee_id: 2,
                  tickets_booked: 1,
                  total_price: "500.00",
                  status: "confirmed",
                  event_date: pastDate,
                },
              ],
            };
          }
          return {
            rows: [
              {
                id: 1,
                event_id: 1,
                attendee_id: 2,
                tickets_booked: 2,
                total_price: "3000.00",
                status: "confirmed",
                event_date: futureDate,
              },
            ],
          };
        }
        if (sql.includes("UPDATE bookings")) {
          return {
            rows: [
              {
                id: 1,
                event_id: 1,
                attendee_id: 2,
                tickets_booked: 2,
                total_price: "3000.00",
                status: "cancelled",
                created_at: now,
                updated_at: now,
              },
            ],
          };
        }
        return { rows: [] };
      },
      release: () => undefined,
    };

    mock.method(pool, "connect", async () => fakeClient as never);

    const orgToken = makeToken(1, "organizer");
    const attendeeToken = makeToken(2, "attendee");
    const otherAttendeeToken = makeToken(3, "attendee");

    const invalidBook = await api("/api/v1/bookings", {
      method: "POST",
      token: attendeeToken,
      body: { event_id: 1, tickets_booked: 0 },
    });
    assert.equal(invalidBook.status, 400);

    const ownEventBook = await api("/api/v1/bookings", {
      method: "POST",
      token: orgToken,
      body: { event_id: 1, tickets_booked: 1 },
    });
    assert.equal(ownEventBook.status, 403);

    const pastBook = await api("/api/v1/bookings", {
      method: "POST",
      token: attendeeToken,
      body: { event_id: 2, tickets_booked: 1 },
    });
    assert.equal(pastBook.status, 400);

    const tooManyBook = await api("/api/v1/bookings", {
      method: "POST",
      token: attendeeToken,
      body: { event_id: 1, tickets_booked: 5 },
    });
    assert.equal(tooManyBook.status, 400);

    const okBook = await api("/api/v1/bookings", {
      method: "POST",
      token: attendeeToken,
      body: { event_id: 1, tickets_booked: 2 },
    });
    assert.equal(okBook.status, 201);
    assert.equal((okBook.json.data as Record<string, unknown>).total_price, "3000.00");

    const cancelMissing = await api("/api/v1/bookings/999/cancel", {
      method: "PATCH",
      token: attendeeToken,
    });
    assert.equal(cancelMissing.status, 404);

    const cancelOther = await api("/api/v1/bookings/1/cancel", {
      method: "PATCH",
      token: otherAttendeeToken,
    });
    assert.equal(cancelOther.status, 403);

    const cancelTwice = await api("/api/v1/bookings/2/cancel", {
      method: "PATCH",
      token: attendeeToken,
    });
    assert.equal(cancelTwice.status, 409);

    const cancelPast = await api("/api/v1/bookings/3/cancel", {
      method: "PATCH",
      token: attendeeToken,
    });
    assert.equal(cancelPast.status, 400);

    const cancelOk = await api("/api/v1/bookings/1/cancel", {
      method: "PATCH",
      token: attendeeToken,
    });
    assert.equal(cancelOk.status, 200);
    assert.equal((cancelOk.json.data as Record<string, unknown>).status, "cancelled");
  });

  it("handles GET events (list, search, single with organizer) and GET user bookings", async () => {
    const now = new Date("2026-12-01T10:00:00.000Z");
    const eventDate = new Date("2026-12-20T10:00:00.000Z");
    let lastSearchParam = "";

    mock.method(pool, "query", async (sql: string, params?: unknown[]) => {
      if (sql.includes("to_regclass")) {
        return {
          rows: [{ users_tbl: "users", events_tbl: "events", bookings_tbl: "bookings" }],
        };
      }
      if (sql.includes("FROM events e") && sql.includes("INNER JOIN users u")) {
        if (params?.[0] === 999) return { rows: [] };
        return {
          rows: [
            {
              id: 1,
              title: "TS Summit",
              description: "Enterprise TS",
              category: "tech",
              date: eventDate,
              location: "Dhaka",
              total_seats: 50,
              available_seats: 48,
              price: "1500.00",
              organizer_id: 1,
              created_at: now,
              updated_at: now,
              org_id: 1,
              org_name: "Sarah Connor",
              org_email: "sarah@eventhive.com",
            },
          ],
        };
      }
      if (sql.includes("FROM events") && sql.includes("ILIKE")) {
        lastSearchParam = String(params?.[0] ?? "");
        return {
          rows: [
            {
              id: 1,
              title: "TS Summit",
              description: "Enterprise TS",
              category: "tech",
              date: eventDate,
              location: "Dhaka",
              total_seats: 50,
              available_seats: 48,
              price: "1500.00",
              organizer_id: 1,
              created_at: now,
              updated_at: now,
            },
          ],
        };
      }
      if (sql.includes("FROM events") && sql.includes("ORDER BY")) {
        return { rows: [] };
      }
      if (sql.includes("FROM bookings b") && sql.includes("INNER JOIN events e")) {
        return {
          rows: [
            {
              id: 5,
              tickets_booked: 2,
              total_price: "3000.00",
              status: "confirmed",
              created_at: now,
              event_id: 1,
              event_title: "TS Summit",
              event_date: eventDate,
              event_location: "Dhaka",
            },
          ],
        };
      }
      return { rows: [] };
    });

    const emptyEvents = await api("/api/v1/events");
    assert.equal(emptyEvents.status, 200);
    assert.deepEqual(emptyEvents.json.data, []);

    const searchedEvents = await api("/api/v1/events?search=100%25_TS");
    assert.equal(searchedEvents.status, 200);
    assert.equal(lastSearchParam, "%100\\%\\_TS%");
    assert.equal((searchedEvents.json.data as unknown[]).length, 1);

    const singleEvent = await api("/api/v1/events/1");
    assert.equal(singleEvent.status, 200);
    assert.deepEqual((singleEvent.json.data as Record<string, unknown>).organizer, {
      id: 1,
      name: "Sarah Connor",
      email: "sarah@eventhive.com",
    });

    const missingEvent = await api("/api/v1/events/999");
    assert.equal(missingEvent.status, 404);

    const invalidEventId = await api("/api/v1/events/not-an-id");
    assert.equal(invalidEventId.status, 400);

    const userBookings = await api("/api/v1/bookings", {
      token: makeToken(2, "attendee"),
    });
    assert.equal(userBookings.status, 200);
    assert.deepEqual(userBookings.json.data, [
      {
        id: 5,
        event: {
          id: 1,
          title: "TS Summit",
          date: eventDate.toISOString(),
          location: "Dhaka",
        },
        tickets_booked: 2,
        total_price: "3000.00",
        status: "confirmed",
        created_at: now.toISOString(),
      },
    ]);
  });
});
