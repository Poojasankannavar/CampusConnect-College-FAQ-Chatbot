const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { createApp } = require("../server");
const { createStore } = require("../lib/store");
const { hashPassword } = require("../lib/security");

test("authentication, role protection, multilingual chat, history, feedback and admin workflows", async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "campusconnect-test-"));
  const store = createStore(dataDir);
  const secret = "test-secret-that-is-at-least-32-characters-long";
  const admin = store.append("users.json", { id: crypto.randomUUID(), name: "Test Admin", email: "admin@test.local", passwordHash: hashPassword("SecureAdmin123!"), role: "admin", disabled: false });
  const user = store.append("users.json", { id: crypto.randomUUID(), name: "Test Student", email: "student@test.local", passwordHash: hashPassword("SecureStudent123!"), role: "student", disabled: false });
  const { app } = createApp({ dataDir, store, secret, clientOrigins: "http://localhost:5173,http://127.0.0.1:5173" });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  async function request(endpoint, { method = "GET", body, token, origin } = {}) {
    const response = await fetch(`${base}${endpoint}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(origin ? { Origin: origin } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json(), allowOrigin: response.headers.get("access-control-allow-origin") };
  }

  const health = await request("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.data.status, "ok");
  const localPreview = await request("/api/health", { origin: "http://127.0.0.1:5173" });
  assert.equal(localPreview.status, 200);
  assert.equal(localPreview.allowOrigin, "http://127.0.0.1:5173");
  assert.equal((await request("/api/health", { origin: "http://malicious.example" })).status, 403);

  const registered = await request("/api/auth/register", { method: "POST", body: { name: "New Student", email: "new@test.local", password: "SecureNewStudent123!", role: "admin" } });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.user.role, "student");
  assert.equal(store.read("users.json").find((entry) => entry.email === "new@test.local").passwordHash.includes("SecureNewStudent123!"), false);
  assert.equal((await request("/api/auth/register", { method: "POST", body: { name: "Weak", email: "weak@test.local", password: "weak" } })).status, 400);
  assert.equal((await request("/api/auth/register", { method: "POST", body: { name: "Duplicate", email: "new@test.local", password: "SecureNewStudent123!" } })).status, 409);

  const adminLogin = await request("/api/auth/login", { method: "POST", body: { email: admin.email, password: "SecureAdmin123!" } });
  const studentLogin = await request("/api/auth/login", { method: "POST", body: { email: user.email, password: "SecureStudent123!" } });
  assert.equal(adminLogin.status, 200);
  assert.equal(studentLogin.status, 200);
  assert.equal((await request("/api/auth/login", { method: "POST", body: { email: user.email, password: "wrong-password" } })).status, 401);
  assert.equal((await request("/api/admin/analytics")).status, 401);
  assert.equal((await request("/api/admin/analytics", { token: studentLogin.data.token })).status, 403);
  assert.equal((await request("/api/history")).status, 401);
  assert.equal((await request("/api/chat", { method: "POST", token: "invalid.token.signature", body: { question: "fees" } })).status, 401);
  assert.equal((await request("/api/admin/faqs", { method: "POST", token: studentLogin.data.token, body: {} })).status, 403);

  const faqs = await request("/api/faqs");
  assert.equal(faqs.status, 200);
  assert.ok(faqs.data.faqs.length >= 10);
  for (const [question, category] of [["admission", "Admissions"], ["fees", "Fees"], ["placement", "Placements"]]) {
    const answer = await request("/api/chat", { method: "POST", body: { question, conversationId: `english-${category.toLowerCase()}` } });
    assert.equal(answer.data.matched, true, `${question} should find a sample FAQ`);
    assert.equal(answer.data.category, category);
    assert.ok(answer.data.confidence >= 0.46);
  }
  const hindiChat = await request("/api/chat", { method: "POST", token: studentLogin.data.token, body: { question: "कॉलेज की फीस कितनी है?", language: "auto", conversationId: "student-chat-1" } });
  assert.equal(hindiChat.status, 200);
  assert.equal(hindiChat.data.matched, true);
  assert.equal(hindiChat.data.language, "hi");
  assert.ok(hindiChat.data.answer.includes("फीस"));
  assert.ok(hindiChat.data.confidence >= 0.38);
  assert.equal((await request("/api/chat", { method: "POST", body: { question: "x".repeat(501) } })).status, 400);

  const unknown = await request("/api/chat", { method: "POST", token: studentLogin.data.token, body: { question: "What is the purple moon schedule?", conversationId: "student-chat-1" } });
  assert.equal(unknown.status, 200);
  assert.equal(unknown.data.matched, false);
  assert.equal((await request("/api/chat", { method: "POST", body: { question: "  " } })).status, 400);
  const history = await request("/api/history", { token: studentLogin.data.token });
  assert.equal(history.data.total, 2);
  assert.ok(history.data.conversations.every((item) => item.userId === user.id));
  const guestChat = await request("/api/chat", { method: "POST", body: { question: "supercalifragilisticexpialidocious", conversationId: "guest-chat-1" } });
  assert.equal(guestChat.data.matched, false);
  assert.equal((await request("/api/history", { token: registered.data.token })).data.total, 0);

  const feedback = await request("/api/feedback", { method: "POST", body: { faqId: hindiChat.data.faqId, helpful: true, question: "fee", conversationId: hindiChat.data.conversationId } });
  assert.equal(feedback.status, 201);
  assert.equal((await request("/api/feedback", { method: "POST", body: { helpful: "yes" } })).status, 400);

  const adminToken = adminLogin.data.token;
  const analytics = await request("/api/admin/analytics", { token: adminToken });
  assert.equal(analytics.status, 200);
  assert.equal(analytics.data.chats, 6);
  assert.ok(analytics.data.unanswered >= 1);
  assert.equal(analytics.data.helpfulRate, 100);

  const pending = await request("/api/admin/unanswered", { token: adminToken });
  const unansweredItem = pending.data.questions[0];
  assert.ok(unansweredItem);
  const resolved = await request(`/api/admin/unanswered/${unansweredItem.id}`, { method: "PATCH", token: adminToken, body: { status: "resolved" } });
  assert.equal(resolved.data.question.status, "resolved");

  const created = await request("/api/admin/faqs", { method: "POST", token: adminToken, body: { category: "Campus", question: "Where is the student lounge?", answer: "Sample answer: ask the campus office for the lounge location.", keywords: ["lounge", "student space"] } });
  assert.equal(created.status, 201);
  const faqId = created.data.faq.id;
  const updated = await request(`/api/admin/faqs/${faqId}`, { method: "PUT", token: adminToken, body: { category: "Campus", question: "Where is the student lounge?", answer: "Updated sample answer: ask the campus office for the lounge location.", keywords: ["lounge", "student space"] } });
  assert.equal(updated.data.faq.answer.startsWith("Updated"), true);
  assert.equal((await request(`/api/admin/faqs/${faqId}`, { method: "DELETE", token: adminToken })).status, 200);

  const grantAdmin = await request(`/api/admin/users/${registered.data.user.id}/role`, { method: "PATCH", token: adminToken, body: { role: "admin" } });
  assert.equal(grantAdmin.data.user.role, "admin");
  assert.equal((await request("/api/admin/analytics", { token: registered.data.token })).status, 401, "role changes invalidate old role claims");
  assert.equal((await request(`/api/admin/users/${registered.data.user.id}/role`, { method: "PATCH", token: adminToken, body: { role: "student" } })).status, 200);

  const demoted = await request(`/api/admin/users/${admin.id}/role`, { method: "PATCH", token: adminToken, body: { role: "student" } });
  assert.equal(demoted.status, 409, "the final administrator cannot demote their own account");
  assert.equal((await request("/api/history", { token: "invalid.token.signature" })).status, 401);
  assert.equal((await request("/api/auth/logout", { method: "POST", token: studentLogin.data.token })).status, 200);
  assert.equal((await request("/api/auth/me", { token: studentLogin.data.token })).status, 401, "logout revokes the signed token");
  const freshLogin = await request("/api/auth/login", { method: "POST", body: { email: user.email, password: "SecureStudent123!" } });
  assert.equal((await request("/api/auth/password", { method: "POST", token: freshLogin.data.token, body: { currentPassword: "SecureStudent123!", newPassword: "BetterStudent456!" } })).status, 200);
  assert.equal((await request("/api/auth/me", { token: freshLogin.data.token })).status, 401, "password change expires earlier sessions");
  assert.equal((await request("/api/auth/login", { method: "POST", body: { email: user.email, password: "BetterStudent456!" } })).status, 200);
});
