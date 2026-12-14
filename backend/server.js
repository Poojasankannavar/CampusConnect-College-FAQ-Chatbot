require("dotenv").config();
const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const cors = require("cors");
const sampleFaqs = require("./data/faqs");
const translations = require("./data/faq-translations");
const { createStore } = require("./lib/store");
const { hashPassword, verifyPassword, createToken, readToken } = require("./lib/security");
const { detectLanguage, matchFaq } = require("./lib/nlp");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_RE = /^[\w-]{1,80}$/;
const DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5500,http://127.0.0.1:5500";

function cleanUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
}

function validPassword(password) {
  return typeof password === "string" && password.length >= 12 && password.length <= 128
    && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}

function prepareFaq(faq) {
  return { ...faq, ...(translations[faq.id] || {}), active: faq.active !== false, updatedAt: faq.updatedAt || new Date().toISOString() };
}

function createApp(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, "data");
  const store = options.store || createStore(dataDir);
  const secret = options.secret || process.env.JWT_SECRET || (process.env.NODE_ENV === "production" ? "" : crypto.randomBytes(48).toString("base64url"));
  if (secret.length < 32) throw new Error("Set JWT_SECRET to a random string of at least 32 characters.");
  const origins = (options.clientOrigins || process.env.CLIENT_URL || DEFAULT_ORIGINS).split(",").map((item) => item.trim()).filter(Boolean);

  if (store.read("faqs.json").length === 0) store.write("faqs.json", sampleFaqs.map(prepareFaq));
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", "Cache-Control": "no-store" });
    next();
  });
  app.use(cors({ origin(origin, callback) {
    if (!origin || origins.includes("*") || origins.includes(origin)) return callback(null, true);
    return callback(new Error("This website is not allowed to access the API."));
  }, methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }));
  app.use(express.json({ limit: "20kb", strict: true }));

  const attempts = new Map();
  function authRateLimit(req, res, next) {
    const key = req.ip || "unknown";
    const now = Date.now();
    const state = attempts.get(key) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (now > state.resetAt) { state.count = 0; state.resetAt = now + 15 * 60 * 1000; }
    state.count += 1;
    attempts.set(key, state);
    if (attempts.size > 1000) for (const [entry, value] of attempts) if (now > value.resetAt) attempts.delete(entry);
    if (state.count > 20) return res.status(429).json({ error: "Too many sign-in attempts. Please wait 15 minutes and try again." });
    return next();
  }

  function authenticate(req, res, next) {
    const match = /^Bearer\s+(.+)$/i.exec(req.get("authorization") || "");
    const claims = match && readToken(match[1], secret);
    if (!claims) return res.status(401).json({ error: "Sign in to continue." });
    const user = store.read("users.json").find((item) => item.id === claims.sub);
    const revoked = store.read("revoked-sessions.json").some((session) => session.id === claims.jti);
    if (!user || user.disabled || user.role !== claims.role || (user.tokenVersion || 0) !== (claims.ver || 0) || revoked) return res.status(401).json({ error: "Your session is no longer valid. Sign in again." });
    req.user = cleanUser(user);
    req.sessionClaims = claims;
    return next();
  }

  function optionalAuthenticate(req, res, next) {
    return req.get("authorization") ? authenticate(req, res, next) : next();
  }

  function requireRole(role) {
    return (req, res, next) => req.user?.role === role ? next() : res.status(403).json({ error: "Administrator access is required." });
  }

  function bootstrapAdmin(email, password) {
    if (!email && !password) return;
    if (!EMAIL_RE.test(email || "") || !validPassword(password || "")) throw new Error("ADMIN_EMAIL must be valid and ADMIN_PASSWORD must contain 12+ characters with upper/lowercase, a number, and a symbol.");
    const users = store.read("users.json");
    if (!users.some((user) => user.email === email.toLowerCase())) {
      store.append("users.json", { id: crypto.randomUUID(), name: "Campus Administrator", email: email.toLowerCase(), passwordHash: hashPassword(password), role: "admin", createdAt: new Date().toISOString(), disabled: false });
    }
  }

  app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "CampusConnect API", timestamp: new Date().toISOString() }));

  app.post("/api/auth/register", authRateLimit, (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body?.password;
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Name must be between 2 and 80 characters." });
    if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ error: "Enter a valid email address." });
    if (!validPassword(password)) return res.status(400).json({ error: "Password must be at least 12 characters and include uppercase, lowercase, a number, and a symbol." });
    const users = store.read("users.json");
    if (users.some((user) => user.email === email)) return res.status(409).json({ error: "An account with this email already exists." });
    const user = store.append("users.json", { id: crypto.randomUUID(), name, email, passwordHash: hashPassword(password), role: "student", tokenVersion: 0, disabled: false });
    const token = createToken(user, secret);
    return res.status(201).json({ token, user: cleanUser(user) });
  });

  app.post("/api/auth/login", authRateLimit, (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!EMAIL_RE.test(email) || !password || password.length > 128) return res.status(400).json({ error: "Enter your email and password." });
    const user = store.read("users.json").find((item) => item.email === email && !item.disabled);
    if (!user || !verifyPassword(password, user.passwordHash)) return res.status(401).json({ error: "Email or password is incorrect." });
    return res.json({ token: createToken(user, secret), user: cleanUser(user) });
  });

  app.get("/api/auth/me", authenticate, (req, res) => res.json({ user: req.user }));
  app.post("/api/auth/logout", authenticate, (req, res) => {
    const active = store.read("revoked-sessions.json").filter((session) => Date.parse(session.expiresAt) > Date.now());
    active.push({ id: req.sessionClaims.jti, expiresAt: new Date(req.sessionClaims.exp * 1000).toISOString() });
    store.write("revoked-sessions.json", active);
    return res.json({ ok: true, message: "Session signed out." });
  });
  app.post("/api/auth/password", authenticate, (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = req.body?.newPassword;
    const user = store.read("users.json").find((item) => item.id === req.user.id);
    if (!verifyPassword(currentPassword, user.passwordHash)) return res.status(401).json({ error: "Current password is incorrect." });
    if (!validPassword(newPassword)) return res.status(400).json({ error: "New password must be at least 12 characters and include uppercase, lowercase, a number, and a symbol." });
    if (verifyPassword(newPassword, user.passwordHash)) return res.status(400).json({ error: "Choose a new password that differs from the current password." });
    user.passwordHash = hashPassword(newPassword);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    store.upsert("users.json", user);
    return res.json({ changed: true, message: "Password updated. Sign in again on your devices." });
  });

  app.get("/api/faqs", (_req, res) => {
    const faqs = store.read("faqs.json").filter((faq) => faq.active);
    return res.json({ faqs: faqs.map(({ id, category, question, questionHi }) => ({ id, category, question, questionHi })) });
  });

  app.post("/api/chat", optionalAuthenticate, (req, res) => {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    const conversationId = typeof req.body?.conversationId === "string" ? req.body.conversationId : crypto.randomUUID();
    const requestedLanguage = ["en", "hi", "auto"].includes(req.body?.language) ? req.body.language : "auto";
    if (!question || question.length > 500) return res.status(400).json({ error: "Question must contain between 1 and 500 characters." });
    if (!ID_RE.test(conversationId)) return res.status(400).json({ error: "Invalid conversation ID." });
    const language = detectLanguage(question, requestedLanguage);
    const faqList = store.read("faqs.json").filter((faq) => faq.active);
    const result = matchFaq(question, faqList);
    const matched = result.faq && result.confidence >= 0.46;
    const answer = matched
      ? (language === "hi" ? (result.faq.answerHi || result.faq.answer) : result.faq.answer)
      : language === "hi"
        ? "मुझे उपलब्ध FAQ में इसका विश्वसनीय उत्तर नहीं मिला। कृपया प्रवेश, पाठ्यक्रम, फीस, परीक्षा, प्लेसमेंट, हॉस्टल, लाइब्रेरी या उपस्थिति के बारे में पूछें। इस प्रश्न को समीक्षा के लिए दर्ज किया गया है।"
        : "I couldn't find a reliable answer in the current FAQs. Try asking about admissions, courses, fees, exams, placements, hostel, library, or attendance. This question has been noted for review.";
    const userId = req.user?.id || null;
    const record = { conversationId, userId, question, answer, faqId: matched ? result.faq.id : null, category: matched ? result.faq.category : null, matched: Boolean(matched), confidence: result.confidence, language, timestamp: new Date().toISOString() };
    store.append("conversations.json", record);
    if (!matched) store.append("unanswered.json", { question, language, confidence: result.confidence, conversationId, userId, status: "open" });
    return res.json({ answer, faqId: record.faqId, category: record.category, matched: record.matched, confidence: record.confidence, language, conversationId });
  });

  app.post("/api/feedback", optionalAuthenticate, (req, res) => {
    const { faqId = null, helpful, question = "", conversationId = null } = req.body || {};
    if (typeof helpful !== "boolean") return res.status(400).json({ error: "Feedback must include helpful: true or false." });
    if ((faqId !== null && (typeof faqId !== "string" || faqId.length > 80)) || typeof question !== "string" || question.length > 500) return res.status(400).json({ error: "Feedback fields are invalid." });
    if (faqId && !store.read("faqs.json").some((faq) => faq.id === faqId)) return res.status(400).json({ error: "Feedback references an unknown FAQ." });
    if (conversationId !== null && (typeof conversationId !== "string" || !ID_RE.test(conversationId))) return res.status(400).json({ error: "Conversation ID is invalid." });
    return res.status(201).json({ saved: true, feedback: store.append("feedback.json", { faqId, helpful, question, conversationId, userId: req.user?.id || null }) });
  });

  app.get("/api/history", authenticate, (req, res) => {
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
    const records = store.read("conversations.json").filter((item) => item.userId === req.user.id).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return res.json({ total: records.length, conversations: records.slice(offset, offset + limit) });
  });

  app.delete("/api/history", authenticate, (req, res) => {
    const records = store.read("conversations.json");
    const remaining = records.filter((item) => item.userId !== req.user.id);
    store.write("conversations.json", remaining);
    return res.json({ deleted: records.length - remaining.length });
  });

  app.use("/api/admin", authenticate, requireRole("admin"));

  app.get("/api/admin/analytics", (_req, res) => {
    const users = store.read("users.json");
    const faqs = store.read("faqs.json");
    const chats = store.read("conversations.json");
    const unanswered = store.read("unanswered.json").filter((item) => item.status !== "resolved");
    const feedback = store.read("feedback.json");
    const categories = {};
    for (const item of chats) if (item.category) categories[item.category] = (categories[item.category] || 0) + 1;
    const lastSevenDays = Array.from({ length: 7 }, (_item, index) => {
      const date = new Date(); date.setDate(date.getDate() - (6 - index));
      const key = date.toISOString().slice(0, 10);
      return { date: key, count: chats.filter((chat) => chat.timestamp.slice(0, 10) === key).length };
    });
    return res.json({ users: users.length, students: users.filter((user) => user.role === "student").length, admins: users.filter((user) => user.role === "admin").length, activeFaqs: faqs.filter((faq) => faq.active).length, chats: chats.length, unanswered: unanswered.length, helpfulRate: feedback.length ? Math.round(feedback.filter((item) => item.helpful).length / feedback.length * 100) : null, categories, lastSevenDays });
  });

  app.get("/api/admin/faqs", (_req, res) => res.json({ faqs: store.read("faqs.json") }));

  function validateFaq(body, existing = {}) {
    const category = typeof body?.category === "string" ? body.category.trim() : "";
    const question = typeof body?.question === "string" ? body.question.trim() : "";
    const answer = typeof body?.answer === "string" ? body.answer.trim() : "";
    const keywords = Array.isArray(body?.keywords) ? body.keywords.map((value) => typeof value === "string" ? value.trim() : "").filter(Boolean).slice(0, 30) : [];
    if (category.length < 2 || category.length > 80) return { error: "Category must be between 2 and 80 characters." };
    if (question.length < 5 || question.length > 240) return { error: "Question must be between 5 and 240 characters." };
    if (answer.length < 10 || answer.length > 3000) return { error: "Answer must be between 10 and 3000 characters." };
    if (!keywords.length) return { error: "Add at least one search keyword." };
    const questionHi = typeof body.questionHi === "string" ? body.questionHi.trim().slice(0, 240) : existing.questionHi || "";
    const answerHi = typeof body.answerHi === "string" ? body.answerHi.trim().slice(0, 3000) : existing.answerHi || "";
    const keywordsHi = Array.isArray(body.keywordsHi) ? body.keywordsHi.map((value) => typeof value === "string" ? value.trim() : "").filter(Boolean).slice(0, 30) : existing.keywordsHi || [];
    const active = typeof body.active === "boolean" ? body.active : existing.active !== false;
    return { value: { ...existing, id: existing.id || crypto.randomUUID(), category, question, answer, keywords, questionHi, answerHi, keywordsHi, active, updatedAt: new Date().toISOString() } };
  }

  app.post("/api/admin/faqs", (req, res) => {
    const validated = validateFaq(req.body);
    if (validated.error) return res.status(400).json({ error: validated.error });
    return res.status(201).json({ faq: store.append("faqs.json", validated.value) });
  });

  app.put("/api/admin/faqs/:id", (req, res) => {
    const current = store.read("faqs.json").find((faq) => faq.id === req.params.id);
    if (!current) return res.status(404).json({ error: "FAQ not found." });
    const validated = validateFaq(req.body, current);
    if (validated.error) return res.status(400).json({ error: validated.error });
    return res.json({ faq: store.upsert("faqs.json", validated.value) });
  });

  app.delete("/api/admin/faqs/:id", (req, res) => {
    const faqs = store.read("faqs.json");
    if (!faqs.some((faq) => faq.id === req.params.id)) return res.status(404).json({ error: "FAQ not found." });
    store.write("faqs.json", faqs.filter((faq) => faq.id !== req.params.id));
    return res.json({ deleted: true });
  });

  app.get("/api/admin/unanswered", (_req, res) => res.json({ questions: store.read("unanswered.json").sort((a, b) => b.createdAt.localeCompare(a.createdAt)) }));
  app.patch("/api/admin/unanswered/:id", (req, res) => {
    if (!ID_RE.test(req.params.id)) return res.status(400).json({ error: "Invalid question ID." });
    const questions = store.read("unanswered.json");
    const question = questions.find((item) => item.id === req.params.id);
    if (!question) return res.status(404).json({ error: "Unanswered question not found." });
    if (req.body?.status !== "open" && req.body?.status !== "resolved") return res.status(400).json({ error: "Status must be open or resolved." });
    question.status = req.body.status;
    question.resolvedAt = req.body.status === "resolved" ? new Date().toISOString() : null;
    store.write("unanswered.json", questions);
    return res.json({ question });
  });

  app.get("/api/admin/users", (_req, res) => res.json({ users: store.read("users.json").map(cleanUser) }));
  app.patch("/api/admin/users/:id/role", (req, res) => {
    const user = store.read("users.json").find((item) => item.id === req.params.id);
    if (!user) return res.status(404).json({ error: "User not found." });
    if (req.body?.role !== "student" && req.body?.role !== "admin") return res.status(400).json({ error: "Role must be student or admin." });
    if (user.role === "admin" && req.body.role !== "admin" && store.read("users.json").filter((entry) => entry.role === "admin" && !entry.disabled).length <= 1) return res.status(409).json({ error: "The last active administrator cannot be demoted." });
    if (user.role !== req.body.role) user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.role = req.body.role;
    store.upsert("users.json", user);
    return res.json({ user: cleanUser(user) });
  });

  app.use((error, _req, res, _next) => {
    if (error instanceof SyntaxError && "body" in error) return res.status(400).json({ error: "Request body must be valid JSON." });
    if (error.message.includes("not allowed to access")) return res.status(403).json({ error: error.message });
    console.error("API error:", error.message);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  });
  return { app, store, secret };
}

if (require.main === module) {
  const adminEmail = process.env.ADMIN_EMAIL || "";
  const adminPassword = process.env.ADMIN_PASSWORD || "";
  const { app, store } = createApp();
  if (adminEmail || adminPassword) {
    if (!EMAIL_RE.test(adminEmail) || !validPassword(adminPassword)) throw new Error("Set a valid ADMIN_EMAIL and a strong 12+ character ADMIN_PASSWORD.");
    if (!store.read("users.json").some((user) => user.email === adminEmail.toLowerCase())) store.append("users.json", { id: crypto.randomUUID(), name: "Campus Administrator", email: adminEmail.toLowerCase(), passwordHash: hashPassword(adminPassword), role: "admin", disabled: false });
  }
  const port = Number(process.env.PORT) || 5000;
  app.listen(port, "0.0.0.0", () => console.log(`CampusConnect API listening on port ${port}`));
}

module.exports = { createApp, validPassword, cleanUser };
