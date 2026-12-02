import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { ensureDbReady, pool } from "../src/config/db";
import app from "../src/app";

async function runLiveE2E(): Promise<void> {
  await ensureDbReady();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const req = async (
    path: string,
    opts: { method?: string; auth?: string; body?: unknown } = {},
  ) => {
    const headers: Record<string, string> = {};
    if (opts.auth) headers.Authorization = opts.auth;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(`${base}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  };

  const suffix = Date.now();
  const orgEmail = `org_${suffix}@eventhive.test`;
  const attEmail = `att_${suffix}@eventhive.test`;

  try {
    // 1. Signup organizer & attendee
    const orgSignup = await req("/api/v1/auth/signup", {
      method: "POST",
      body: { name: "Sarah Connor", email: orgEmail, password: "password123", role: "organizer" },
    });
    assert.equal(orgSignup.status, 201);
    assert.equal(orgSignup.json.data.password, undefined);

    const attSignup = await req("/api/v1/auth/signup", {
      method: "POST",
      body: { name: "John Doe", email: attEmail, password: "password123" },
    });
    assert.equal(attSignup.status, 201);
    assert.equal(attSignup.json.data.role, "attendee");

    // 2. Duplicate email 409
    const dup = await req("/api/v1/auth/signup", {
      method: "POST",
      body: { name: "Dup", email: orgEmail, password: "password123" },
    });
    assert.equal(dup.status, 409);

    // 3. Login
    const orgLogin = await req("/api/v1/auth/login", {
      method: "POST",
      body: { email: orgEmail, password: "password123" },
    });
    assert.equal(orgLogin.status, 200);
    const orgToken = orgLogin.json.data.token as string;

    const attLogin = await req("/api/v1/auth/login", {
      method: "POST",
      body: { email: attEmail, password: "password123" },
    });
    assert.equal(attLogin.status, 200);
    const attToken = attLogin.json.data.token as string;

    // 4. Create future & past events (test both Bearer and raw Authorization)
    const futureIso = new Date(Date.now() + 86_400_000 * 7).toISOString();
    const pastIso = new Date(Date.now() - 86_400_000).toISOString();

    const createdFuture = await req("/api/v1/events", {
      method: "POST",
      auth: `Bearer ${orgToken}`,
      body: {
        title: `TypeScript Summit ${suffix}`,
        description: "Deep dive into TS patterns",
        category: "tech",
        date: futureIso,
        location: "Dhaka Tech Hub",
        total_seats: 50,
        price: 1500,
      },
    });
    assert.equal(createdFuture.status, 201);
    assert.equal(createdFuture.json.data.available_seats, 50);
    assert.equal(createdFuture.json.data.price, "1500.00");
    const eventId = createdFuture.json.data.id as number;

    const createdPast = await req("/api/v1/events", {
      method: "POST",
      auth: orgToken, // raw token without Bearer prefix
      body: {
        title: `Past Event ${suffix}`,
        description: "Already happened",
        category: "tech",
        date: pastIso,
        location: "Online",
        total_seats: 20,
        price: 0,
      },
    });
    assert.equal(createdPast.status, 201);
    const pastEventId = createdPast.json.data.id as number;

    // 5. Public get all + search
    const searched = await req(`/api/v1/events?search=${suffix}`);
    assert.equal(searched.status, 200);
    assert.equal(searched.json.data.length, 2);

    const single = await req(`/api/v1/events/${eventId}`);
    assert.equal(single.status, 200);
    assert.equal(single.json.data.organizer.email, orgEmail);

    // 6. Book tickets & verify seats
    const ownBook = await req("/api/v1/bookings", {
      method: "POST",
      auth: `Bearer ${orgToken}`,
      body: { event_id: eventId, tickets_booked: 1 },
    });
    assert.equal(ownBook.status, 403);

    const pastBook = await req("/api/v1/bookings", {
      method: "POST",
      auth: `Bearer ${attToken}`,
      body: { event_id: pastEventId, tickets_booked: 1 },
    });
    assert.equal(pastBook.status, 400);

    const booked = await req("/api/v1/bookings", {
      method: "POST",
      auth: `Bearer ${attToken}`,
      body: { event_id: eventId, tickets_booked: 2 },
    });
    assert.equal(booked.status, 201);
    assert.equal(booked.json.data.total_price, "3000.00");
    const bookingId = booked.json.data.id as number;

    // 7. Update event seats with sold tickets
    const badResize = await req(`/api/v1/events/${eventId}`, {
      method: "PATCH",
      auth: `Bearer ${orgToken}`,
      body: { total_seats: 1 },
    });
    assert.equal(badResize.status, 400);

    const goodResize = await req(`/api/v1/events/${eventId}`, {
      method: "PATCH",
      auth: `Bearer ${orgToken}`,
      body: { total_seats: 60 },
    });
    assert.equal(goodResize.status, 200);
    assert.equal(goodResize.json.data.available_seats, 58);

    // 8. Delete blocked while booking confirmed
    const delBlocked = await req(`/api/v1/events/${eventId}`, {
      method: "DELETE",
      auth: `Bearer ${orgToken}`,
    });
    assert.equal(delBlocked.status, 400);

    // 9. Get bookings & cancel
    const history = await req("/api/v1/bookings", { auth: `Bearer ${attToken}` });
    assert.equal(history.status, 200);
    assert.equal(history.json.data.length, 1);
    assert.equal(history.json.data[0].event.id, eventId);

    const cancelled = await req(`/api/v1/bookings/${bookingId}/cancel`, {
      method: "PATCH",
      auth: `Bearer ${attToken}`,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.data.status, "cancelled");

    const cancelAgain = await req(`/api/v1/bookings/${bookingId}/cancel`, {
      method: "PATCH",
      auth: `Bearer ${attToken}`,
    });
    assert.equal(cancelAgain.status, 409);

    // 10. Delete succeeds & cascades cancelled booking
    const delOk = await req(`/api/v1/events/${eventId}`, {
      method: "DELETE",
      auth: `Bearer ${orgToken}`,
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.json.data, null);

    await req(`/api/v1/events/${pastEventId}`, {
      method: "DELETE",
      auth: `Bearer ${orgToken}`,
    });

    console.log("ALL LIVE E2E POSTGRESQL TESTS PASSED!");
  } finally {
    await pool.query("DELETE FROM users WHERE email IN ($1, $2)", [orgEmail, attEmail]);
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await pool.end();
  }
}

runLiveE2E().catch((err) => {
  console.error("LIVE E2E FAILED:", err);
  process.exit(1);
});
