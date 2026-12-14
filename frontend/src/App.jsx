import { useCallback, useEffect, useRef, useState } from "react";

const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "campusconnect.session";
const CHAT_KEY = "campusconnect.conversation";
const defaultSuggestions = ["How do I apply for admission?", "What courses are offered?", "Tell me about placements", "What are the library hours?"];
const initialMessage = { id: "welcome", role: "bot", text: "Hi there! I'm your campus FAQ assistant. Ask me about admissions, courses, fees, exams, placements, and more.", time: new Date() };
const newId = () => globalThis.crypto?.randomUUID?.() || `cc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const timeLabel = (date) => new Date(date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function groupConversationRecords(records) {
  const groups = new Map();
  for (const record of records) {
    const key = record.conversationId || record.id;
    if (!groups.has(key)) groups.set(key, { id: key, conversationId: key, turns: [] });
    groups.get(key).turns.push(record);
  }
  return [...groups.values()].map((group) => {
    group.turns.sort((a, b) => Date.parse(a.timestamp || a.createdAt) - Date.parse(b.timestamp || b.createdAt));
    group.startedAt = group.turns[0]?.timestamp || group.turns[0]?.createdAt;
    group.updatedAt = group.turns.at(-1)?.timestamp || group.turns.at(-1)?.createdAt;
    group.categories = [...new Set(group.turns.map((turn) => turn.category).filter(Boolean))];
    group.averageConfidence = group.turns.length ? group.turns.reduce((total, turn) => total + (Number(turn.confidence) || 0), 0) / group.turns.length : 0;
    return group;
  }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

async function api(path, { token, method = "GET", body } = {}) {
  let response;
  try { response = await fetch(`${API_URL}${path}`, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }); } catch {
    throw new Error(`Cannot reach the CampusConnect API. Start both services with “npm run dev” from the project root, then retry.`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

function AuthDialog({ onClose, onSuccess }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      const result = await api(`/api/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST", body: mode === "login" ? { email, password } : { name, email, password },
      });
      onSuccess(result);
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="auth-card" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="modal-close" onClick={onClose} aria-label="Close">×</button><span className="auth-mark">✳</span><p className="eyebrow">CAMPUSCONNECT ACCOUNT</p><h2 id="auth-title">{mode === "login" ? "Welcome back" : "Create your student account"}</h2><p className="auth-copy">{mode === "login" ? "Sign in to save your chat history and continue where you left off." : "Student accounts can save chat history and share helpful feedback."}</p><form onSubmit={submit} className="auth-form">{mode === "register" && <label>Full name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" minLength={2} maxLength={80} required /></label>}<label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required maxLength={254} /></label><label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} required maxLength={128} minLength={mode === "register" ? 12 : 1} />{mode === "register" && <small>12+ characters including uppercase, lowercase, a number, and a symbol.</small>}</label>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button></form><p className="auth-switch">{mode === "login" ? "New to CampusConnect?" : "Already have an account?"} <button onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>{mode === "login" ? "Create account" : "Sign in"}</button></p><p className="auth-security">Passwords are stored as salted scrypt hashes. Session tokens expire after 8 hours.</p></section></div>;
}

function PasswordDialog({ token, onClose, onChanged }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError(""); setBusy(true);
    try { await api("/api/auth/password", { token, method: "POST", body: { currentPassword, newPassword } }); setComplete(true); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  return <div className="modal-backdrop" role="presentation"><section className="auth-card" role="dialog" aria-modal="true" aria-labelledby="password-title"><button className="modal-close" onClick={onClose} aria-label="Close">×</button><span className="auth-mark">⌑</span><p className="eyebrow">ACCOUNT SECURITY</p><h2 id="password-title">Change password</h2>{complete ? <><p className="auth-copy">Password updated. Your previous sessions have been invalidated; sign in again with your new password.</p><button className="primary-button" onClick={onChanged}>Sign in again</button></> : <><p className="auth-copy">Choose a unique password that you don’t use on other sites.</p><form onSubmit={submit} className="auth-form"><label>Current password<input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required /></label><label>New password<input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={12} maxLength={128} required /><small>12+ characters with uppercase, lowercase, a number, and a symbol.</small></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button" disabled={busy}>{busy ? "Updating…" : "Update password"}</button></form></>}</section></div>;
}

function HistoryView({ history, token, onOpen, onError, onHistoryCleared, onAsk }) {
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const groups = groupConversationRecords(history);
  const filtered = groups.filter((group) => group.turns.some((turn) => `${turn.question} ${turn.answer} ${turn.category || ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())));

  function exportHistory() {
    const content = groups.map((group) => [
      `Conversation - ${new Date(group.startedAt).toLocaleString()}`,
      ...group.turns.flatMap((turn) => [`You: ${turn.question}`, `CampusConnect: ${turn.answer}`]),
    ].join("\n")).join("\n\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "campusconnect-chat-history.txt"; link.click(); URL.revokeObjectURL(url);
    setExporting(true); window.setTimeout(() => setExporting(false), 1600);
  }

  async function clearHistory() {
    if (!window.confirm("Clear all saved chat history for your account?")) return;
    try { await api("/api/history", { token, method: "DELETE" }); onHistoryCleared(); }
    catch (cause) { onError(cause.message); }
  }

  return <main className="history-view"><div className="admin-heading"><div><p className="eyebrow">YOUR CAMPUS ACTIVITY</p><h1>Chat history</h1><p>{groups.length} saved {groups.length === 1 ? "conversation" : "conversations"} · {history.length} questions</p></div><div className="history-actions">{history.length > 0 && <button className="secondary-button" onClick={exportHistory}>{exporting ? "Downloaded" : "Export history"}</button>}<button className="secondary-button" onClick={clearHistory} disabled={!history.length}>Clear saved history</button></div></div>
    {history.length > 0 && <label className="history-search"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your questions and answers" aria-label="Search chat history" /><span>{filtered.length} {filtered.length === 1 ? "conversation" : "conversations"}</span></label>}
    <div className="history-list">{filtered.map((group) => <article className="history-item" key={group.id}><div className="history-meta"><span className="category-tag">{group.categories.length ? group.categories.join(" · ") : "Not matched"}</span><time>{new Date(group.updatedAt).toLocaleString()}</time></div><h3>{group.turns.length === 1 ? group.turns[0].question : `${group.turns.length} questions in this conversation`}</h3>{group.turns.length > 1 && <p className="history-preview">Started with: {group.turns[0].question}<br />Most recent: {group.turns.at(-1).question}</p>}<div className="history-bottom"><span>Average confidence {Math.round(group.averageConfidence * 100)}%</span><button className="text-button" onClick={() => onOpen(group)}>Open full conversation →</button></div></article>)}
      {!filtered.length && history.length > 0 && <div className="empty-card"><h2>No conversations match</h2><p>Try another search term.</p><button className="secondary-button" onClick={() => setSearch("")}>Clear search</button></div>}
      {!history.length && <div className="empty-card"><span>◷</span><h2>No saved chats yet</h2><p>Questions you ask while signed in will appear here.</p><button className="primary-button compact" onClick={onAsk}>Ask a question</button></div>}
    </div></main>;
}

function FaqEditor({ faq, onSave, onCancel, busy }) {
  const [form, setForm] = useState({ category: faq?.category || "", question: faq?.question || "", answer: faq?.answer || "", keywords: (faq?.keywords || []).join(", "), questionHi: faq?.questionHi || "", answerHi: faq?.answerHi || "", keywordsHi: (faq?.keywordsHi || []).join(", "), active: faq?.active !== false });
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  function submit(event) { event.preventDefault(); onSave({ ...form, keywords: form.keywords.split(",").map((word) => word.trim()).filter(Boolean), keywordsHi: form.keywordsHi.split(",").map((word) => word.trim()).filter(Boolean) }); }
  return <form className="faq-editor" onSubmit={submit}><div className="editor-title"><div><span className="eyebrow">FAQ LIBRARY</span><h3>{faq ? "Edit question" : "Add a question"}</h3></div><button type="button" className="icon-button" onClick={onCancel} aria-label="Close editor">×</button></div><div className="editor-grid"><label>Category<input value={form.category} onChange={change("category")} required maxLength={80} placeholder="Admissions" /></label><label>Question (English)<input value={form.question} onChange={change("question")} required maxLength={240} placeholder="How do I apply?" /></label><label className="span-two">Answer (English)<textarea value={form.answer} onChange={change("answer")} required maxLength={3000} rows={3} placeholder="Write the verified answer…" /></label><label>Search terms (comma separated)<input value={form.keywords} onChange={change("keywords")} required placeholder="admission, apply, enrollment" /></label><label>Question (Hindi)<input value={form.questionHi} onChange={change("questionHi")} maxLength={240} /></label><label className="span-two">Answer (Hindi)<textarea value={form.answerHi} onChange={change("answerHi")} maxLength={3000} rows={2} /></label><label>Hindi search terms<input value={form.keywordsHi} onChange={change("keywordsHi")} placeholder="प्रवेश, आवेदन" /></label><label className="check-field"><input type="checkbox" checked={form.active} onChange={change("active")} /> Published</label></div><div className="editor-actions"><button type="button" className="secondary-button" onClick={onCancel}>Cancel</button><button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save FAQ"}</button></div></form>;
}

function AdminDashboard({ token }) {
  const [tab, setTab] = useState("overview");
  const [analytics, setAnalytics] = useState(null);
  const [faqs, setFaqs] = useState([]);
  const [unanswered, setUnanswered] = useState([]);
  const [users, setUsers] = useState([]);
  const [editing, setEditing] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setError("");
    try {
      const [stats, faqList, openQuestions, userList] = await Promise.all([
        api("/api/admin/analytics", { token }), api("/api/admin/faqs", { token }),
        api("/api/admin/unanswered", { token }), api("/api/admin/users", { token }),
      ]);
      setAnalytics(stats); setFaqs(faqList.faqs); setUnanswered(openQuestions.questions); setUsers(userList.users);
    } catch (cause) { setError(cause.message); }
  }, [token]);
  useEffect(() => { reload(); }, [reload]);

  async function saveFaq(values) {
    setBusy(true); setError(""); setNotice("");
    try {
      await api(editing?.id ? `/api/admin/faqs/${editing.id}` : "/api/admin/faqs", { token, method: editing?.id ? "PUT" : "POST", body: values });
      setEditing(undefined); setNotice("FAQ saved."); await reload();
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }
  async function deleteFaq(faq) {
    if (!window.confirm(`Delete “${faq.question}”?`)) return;
    try { await api(`/api/admin/faqs/${faq.id}`, { token, method: "DELETE" }); setNotice("FAQ deleted."); await reload(); }
    catch (cause) { setError(cause.message); }
  }
  async function setQuestionStatus(item, status) {
    try { await api(`/api/admin/unanswered/${item.id}`, { token, method: "PATCH", body: { status } }); await reload(); }
    catch (cause) { setError(cause.message); }
  }
  async function changeRole(user, role) {
    try { await api(`/api/admin/users/${user.id}/role`, { token, method: "PATCH", body: { role } }); setNotice("User role updated."); await reload(); }
    catch (cause) { setError(cause.message); await reload(); }
  }

  return <main className="admin-view"><div className="admin-heading"><div><p className="eyebrow">CAMPUS OPERATIONS</p><h1>Admin dashboard</h1><p>Manage verified FAQs and review the questions students ask.</p></div><button className="secondary-button" onClick={reload}>↻ Refresh data</button></div><nav className="admin-tabs" aria-label="Admin sections">{[["overview", "Overview"], ["faqs", "FAQ library"], ["unanswered", `Unanswered (${analytics?.unanswered ?? "—"})`], ["users", "Users"]].map(([key, label]) => <button key={key} className={tab === key ? "active" : ""} onClick={() => { setTab(key); setEditing(undefined); }}>{label}</button>)}</nav>{error && <div className="error-message" role="alert">{error}</div>}{notice && <div className="success-message" role="status">{notice}</div>}
    {tab === "overview" && <><div className="stat-grid">{[["Total questions", analytics?.chats], ["Active FAQs", analytics?.activeFaqs], ["Students", analytics?.students], ["Open questions", analytics?.unanswered], ["Helpful rating", analytics?.helpfulRate == null ? "—" : `${analytics.helpfulRate}%`]].map(([label, value]) => <article className="stat-card" key={label}><span>{label}</span><strong>{value ?? "—"}</strong></article>)}</div><section className="admin-panel"><div className="panel-heading"><div><h2>Questions this week</h2><p>Recent chat activity across student sessions</p></div><span className="panel-badge">LAST 7 DAYS</span></div><div className="bar-chart">{(analytics?.lastSevenDays || []).map((day) => { const max = Math.max(1, ...(analytics?.lastSevenDays || []).map((item) => item.count)); return <div className="bar-column" key={day.date}><span className="bar-value">{day.count}</span><div className="bar-track"><i style={{ height: `${Math.max(5, day.count / max * 100)}%` }} /></div><small>{new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}</small></div>; })}</div></section><section className="admin-panel"><div className="panel-heading"><div><h2>Popular FAQ categories</h2><p>Matched questions grouped by topic</p></div></div><div className="category-bars">{Object.entries(analytics?.categories || {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([category, count]) => <div className="category-row" key={category}><span>{category}</span><div><i style={{ width: `${Math.max(4, count / Math.max(1, analytics.chats) * 100)}%` }} /></div><b>{count}</b></div>)}{!Object.keys(analytics?.categories || {}).length && <p className="empty-state">No matched questions yet. Chat activity will appear here.</p>}</div></section></>}
    {tab === "faqs" && <section className="admin-panel"><div className="panel-heading"><div><h2>FAQ library</h2><p>{faqs.length} entries · English and Hindi fields</p></div><button className="primary-button compact" onClick={() => setEditing(null)}>＋ Add FAQ</button></div>{editing !== undefined && <FaqEditor faq={editing} busy={busy} onSave={saveFaq} onCancel={() => setEditing(undefined)} />}<div className="faq-admin-list">{faqs.map((faq) => <article className={`faq-admin-row ${faq.active ? "" : "inactive"}`} key={faq.id}><div className="faq-row-main"><span className="category-tag">{faq.category}</span><h3>{faq.question}</h3><p>{faq.answer}</p><small>{(faq.keywords || []).join(" · ")}</small></div><div className="row-actions"><button className="secondary-button small" onClick={() => setEditing(faq)}>Edit</button><button className="danger-button" onClick={() => deleteFaq(faq)}>Delete</button></div></article>)}</div></section>}
    {tab === "unanswered" && <section className="admin-panel"><div className="panel-heading"><div><h2>Questions needing a verified answer</h2><p>Use these to improve your institution’s FAQ coverage.</p></div></div><div className="table-scroll"><table><thead><tr><th>Question</th><th>Language</th><th>Confidence</th><th>Status</th><th>Received</th><th>Action</th></tr></thead><tbody>{unanswered.map((item) => <tr key={item.id}><td>{item.question}</td><td>{item.language?.toUpperCase() || "EN"}</td><td>{Math.round((item.confidence || 0) * 100)}%</td><td><span className={`status-tag ${item.status}`}>{item.status || "open"}</span></td><td>{new Date(item.createdAt || item.timestamp).toLocaleDateString()}</td><td><button className="secondary-button small" onClick={() => setQuestionStatus(item, item.status === "resolved" ? "open" : "resolved")}>{item.status === "resolved" ? "Reopen" : "Resolve"}</button></td></tr>)}</tbody></table>{!unanswered.length && <p className="empty-state">No unanswered questions to review.</p>}</div></section>}
    {tab === "users" && <section className="admin-panel"><div className="panel-heading"><div><h2>Accounts and access roles</h2><p>New registrations are students. Only administrators can grant admin access.</p></div></div><div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Role</th></tr></thead><tbody>{users.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.email}</td><td>{new Date(item.createdAt).toLocaleDateString()}</td><td><select aria-label={`Role for ${item.email}`} value={item.role} onChange={(event) => changeRole(item, event.target.value)}><option value="student">Student</option><option value="admin">Administrator</option></select></td></tr>)}</tbody></table></div></section>}</main>;
}

export default function App() {
  const [messages, setMessages] = useState([{ ...initialMessage, time: new Date() }]);
  const [question, setQuestion] = useState("");
  const [faqs, setFaqs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [language, setLanguage] = useState("auto");
  const [view, setView] = useState("chat");
  const [history, setHistory] = useState([]);
  const [authLoading, setAuthLoading] = useState(false);
  const [apiStatus, setApiStatus] = useState("checking");
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const conversationId = useRef(sessionStorage.getItem(CHAT_KEY) || newId());

  const checkApi = useCallback(async () => {
    try { await api("/api/health"); setApiStatus("online"); }
    catch { setApiStatus("offline"); }
  }, []);

  useEffect(() => {
    checkApi();
    const timer = window.setInterval(checkApi, 20000);
    return () => window.clearInterval(timer);
  }, [checkApi]);

  useEffect(() => { sessionStorage.setItem(CHAT_KEY, conversationId.current); }, []);
  useEffect(() => {
    api("/api/faqs").then((data) => setFaqs(data.faqs || [])).catch(() => setFaqs([]));
  }, []);
  useEffect(() => {
    if (!token) { setUser(null); return; }
    setAuthLoading(true);
    api("/api/auth/me", { token }).then((data) => setUser(data.user)).catch(() => { sessionStorage.removeItem(TOKEN_KEY); setToken(""); setUser(null); }).finally(() => setAuthLoading(false));
  }, [token]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);
  useEffect(() => {
    if (view !== "history" || !token) return;
    api("/api/history?limit=100", { token }).then((data) => setHistory(data.conversations || [])).catch((cause) => setError(cause.message));
  }, [view, token]);

  function signIn(result) {
    sessionStorage.setItem(TOKEN_KEY, result.token); setToken(result.token); setUser(result.user); setAuthOpen(false); setError("");
  }
  async function signOut() {
    const oldToken = token;
    try { if (oldToken) await api("/api/auth/logout", { token: oldToken, method: "POST" }); } catch { /* Expired tokens are cleared locally too. */ }
    sessionStorage.removeItem(TOKEN_KEY); setToken(""); setUser(null); setView("chat"); setHistory([]);
  }

  async function ask(rawQuestion) {
    const text = rawQuestion.trim();
    if (!text || loading) return;
    setError(""); setQuestion("");
    setMessages((current) => [...current, { id: newId(), role: "user", text, time: new Date() }]);
    setLoading(true);
    try {
      const data = await api("/api/chat", { method: "POST", token, body: { question: text, language, conversationId: conversationId.current } });
      setMessages((current) => [...current, { id: newId(), role: "bot", text: data.answer, time: new Date(), faqId: data.faqId, matched: data.matched, confidence: data.confidence, category: data.category, sourceQuestion: text, language: data.language, conversationId: data.conversationId }]);
    } catch (cause) {
      setError(`${cause.message} Start the backend in a terminal with “npm start” from the backend folder.`);
      setMessages((current) => [...current, { id: newId(), role: "bot", text: "I couldn't reach the FAQ service just now. Your question is still visible here; please check that the backend is running and try again.", time: new Date() }]);
    } finally { setLoading(false); }
  }

  async function sendFeedback(message, helpful) {
    try {
      await api("/api/feedback", { method: "POST", token, body: { faqId: message.faqId, helpful, question: message.sourceQuestion || "", conversationId: message.conversationId || conversationId.current } });
      setMessages((current) => current.map((item) => item.id === message.id ? { ...item, feedback: helpful } : item));
    } catch (cause) { setError(cause.message); }
  }

  function clearChat() {
    conversationId.current = newId(); sessionStorage.setItem(CHAT_KEY, conversationId.current);
    setMessages([{ ...initialMessage, id: newId(), time: new Date() }]); setError(""); setQuestion(""); inputRef.current?.focus();
  }

  function openHistory(item) {
    conversationId.current = item.conversationId || newId();
    sessionStorage.setItem(CHAT_KEY, conversationId.current);
    setMessages(item.turns.flatMap((turn) => [
      { id: newId(), role: "user", text: turn.question, time: new Date(turn.timestamp || turn.createdAt) },
      { id: newId(), role: "bot", text: turn.answer, time: new Date(turn.timestamp || turn.createdAt), faqId: turn.faqId, confidence: turn.confidence, matched: turn.matched, category: turn.category, sourceQuestion: turn.question, language: turn.language, conversationId: item.conversationId },
    ]));
    setView("chat");
  }

  const suggestions = faqs.length ? faqs.slice(0, 4).map((faq) => language === "hi" ? faq.questionHi || faq.question : faq.question) : defaultSuggestions;
  return <div className="app-root"><main className="page-shell">
    <header className="topbar"><a className="brand" href="#top" onClick={(event) => { event.preventDefault(); setView("chat"); }} aria-label="CampusConnect home"><span className="brand-mark">C</span><span>Campus<span className="brand-accent">Connect</span></span></a><nav className="main-nav" aria-label="Main navigation"><button className={view === "chat" ? "selected" : ""} onClick={() => setView("chat")}>Chat</button>{user && <button className={view === "history" ? "selected" : ""} onClick={() => setView("history")}>My history</button>}{user?.role === "admin" && <button className={view === "admin" ? "selected" : ""} onClick={() => setView("admin")}>Admin</button>}</nav><button className={`service-status ${apiStatus}`} onClick={checkApi} title="Check API connection" aria-label={`API status: ${apiStatus}. Click to retry.`}><i />{apiStatus === "online" ? "API online" : apiStatus === "offline" ? "API offline · retry" : "Checking API…"}</button><div className="account-actions">{authLoading ? <span className="muted-label">Checking session…</span> : user ? <><span className={`role-chip ${user.role}`}>{user.role === "admin" ? "ADMIN" : "STUDENT"}</span><span className="account-name">{user.name}</span><button className="text-button account-security-button" onClick={() => setPasswordOpen(true)}>Password</button><button className="secondary-button small" onClick={signOut}>Sign out</button></> : <><button className="text-button" onClick={() => setAuthOpen(true)}>Sign in</button><button className="primary-button compact" onClick={() => setAuthOpen(true)}>Create account</button></>}</div></header>
    {view === "admin" && user?.role === "admin" ? <AdminDashboard token={token} /> : view === "history" && user ? <><HistoryView history={history} token={token} onOpen={openHistory} onError={setError} onHistoryCleared={() => setHistory([])} onAsk={() => setView("chat")} />{error && <div className="history-error error-message" role="alert">{error}</div>}</> : <>
      <section className="hero" id="top"><div className="hero-copy"><div className="eyebrow"><span /> YOUR CAMPUS, MADE SIMPLE</div><h1>Answers for your<br /><em>next chapter.</em></h1><p>Quick answers to the questions students ask most. Start a conversation and we’ll point you in the right direction.</p></div><div className="hero-art" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="art-card"><span className="art-spark">✳</span><div className="art-line long"/><div className="art-line medium"/><div className="art-line short"/><span className="art-dot"/></div><div className="art-bubble">Ask away <span>↗</span></div><div className="art-orb">✦</div></div></section>
      <section className="chat-layout" aria-label="College FAQ chat"><aside className="side-panel"><div className="side-heading"><span className="side-icon">✦</span><div><h2>Ask CampusConnect</h2><p>Your student support assistant</p></div></div><div className="side-rule"/><div className="side-section-title">I CAN HELP WITH</div><div className="topic-list">{["Admissions & applications", "Courses & eligibility", "Fees & scholarships", "Exams & attendance", "Campus life & facilities", "Placements & careers"].map((topic, index) => <div className="topic" key={topic}><span className={`topic-icon topic-${index}`}>{["↗", "▦", "₹", "⌁", "⌂", "↗"][index]}</span>{topic}</div>)}</div><div className="side-note"><span>ⓘ</span><p>This is a <strong>rule-based FAQ assistant</strong> with confidence scoring. Sample college information should be verified before use.</p></div><div className="side-footer"><span className="avatar">{user ? user.name.slice(0, 2).toUpperCase() : "CC"}</span><div><strong>{user ? user.name : "Student Help Desk"}</strong><small>{user ? (user.role === "admin" ? "Administrator" : "Student account") : "Guest access · history requires sign-in"}</small></div><span className="footer-spark">✳</span></div></aside>
      <section className="chat-card"><div className="chat-header"><div className="chat-avatar"><span>✳</span><i /></div><div className="chat-title"><h2>Campus FAQ Assistant</h2><p><span className="live-dot" /> Keyword and phrase matching · no external AI service</p></div><div className="chat-tools"><label className="language-control" title="Choose chat language"><span>Language</span><select value={language} onChange={(event) => setLanguage(event.target.value)} aria-label="Chat language"><option value="auto">Auto detect</option><option value="en">English</option><option value="hi">हिन्दी</option></select></label><button type="button" className="clear-button" onClick={clearChat} title="Clear conversation"><span>↻</span><b>New chat</b></button></div></div>
      <div className="chat-body" aria-live="polite"><div className="day-divider"><span /> TODAY <span /></div>{messages.map((message) => <article className={`message-row ${message.role}`} key={message.id}><div className="message-avatar">{message.role === "bot" ? "✳" : "Y"}</div><div className="message-content"><div className="message-name">{message.role === "bot" ? "CampusConnect" : "You"}<time>{timeLabel(message.time)}</time></div><div className="bubble">{message.text}</div>{message.role === "bot" && message.id !== "welcome" && message.faqId !== undefined && <><div className="answer-meta">{message.category && <span className="category-tag">{message.category}</span>}<span className={`confidence-tag ${message.confidence >= 0.65 ? "high" : "low"}`}>{Math.round((message.confidence || 0) * 100)}% confidence</span></div><div className="feedback-row">{message.feedback === undefined ? <><span>Was this helpful?</span><button onClick={() => sendFeedback(message, true)} aria-label="This was helpful">👍</button><button onClick={() => sendFeedback(message, false)} aria-label="This was not helpful">👎</button></> : <span className="feedback-thanks">{message.feedback ? "Thanks for your feedback!" : "Thanks, we’ll keep improving."}</span>}</div></>}</div></article>)}{loading && <article className="message-row bot"><div className="message-avatar">✳</div><div className="message-content"><div className="message-name">CampusConnect <time>now</time></div><div className="bubble typing"><i /><i /><i /><span>Finding a match</span></div></div></article>}<div ref={endRef} /></div>
      <div className="compose-area">{error && <div className="error-message" role="alert">{error}</div>}<div className="suggestions"><span>TRY ASKING</span>{suggestions.map((item) => <button key={item} disabled={loading} onClick={() => ask(item)}>{item}<span>↗</span></button>)}</div><form className="input-row" onSubmit={(event) => { event.preventDefault(); ask(question); }}><span className="input-spark">✳</span><input ref={inputRef} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder={language === "hi" ? "अपना प्रश्न यहाँ लिखें…" : "Type your question here…"} aria-label="Type your question" maxLength={500} /><span className="char-count">{question.length}/500</span><button className="send-button" type="submit" disabled={loading || !question.trim()} aria-label="Send question">↑</button></form><div className="privacy-note"><span>⌑</span> {user ? "Signed-in chats are saved to your account." : "Guest chats are temporary; sign in to save history."}</div></div></section></section>
      </>}
      <footer className="page-footer"><span>© {new Date().getFullYear()} CampusConnect <i /> Student support, simplified.</span><span>NO DATABASE REQUIRED <b>✳</b></span></footer>
    </main>{authOpen && <AuthDialog onClose={() => setAuthOpen(false)} onSuccess={signIn} />}{passwordOpen && user && <PasswordDialog token={token} onClose={() => setPasswordOpen(false)} onChanged={() => { sessionStorage.removeItem(TOKEN_KEY); setToken(""); setUser(null); setPasswordOpen(false); setAuthOpen(true); }} />}</div>;
}
