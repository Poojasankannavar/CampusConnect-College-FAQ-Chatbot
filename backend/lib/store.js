const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

function createStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });

  function read(name, fallback = []) {
    const file = path.join(dataDir, name);
    try {
      const value = JSON.parse(fs.readFileSync(file, "utf8"));
      return Array.isArray(value) ? value : fallback;
    } catch (error) {
      if (error.code === "ENOENT") return fallback;
      throw new Error(`Data file ${name} is invalid JSON: ${error.message}`);
    }
  }

  function write(name, value) {
    const file = path.join(dataDir, name);
    const temporaryFile = `${file}.tmp`;
    fs.writeFileSync(temporaryFile, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(temporaryFile, file);
  }

  function ensure(name, fallback = []) {
    const file = path.join(dataDir, name);
    if (!fs.existsSync(file)) write(name, fallback);
  }

  function upsert(name, item) {
    const items = read(name);
    const index = items.findIndex((entry) => entry.id === item.id);
    if (index === -1) items.push(item); else items[index] = item;
    write(name, items);
    return item;
  }

  function append(name, item) {
    const items = read(name);
    const entry = { id: randomUUID(), createdAt: new Date().toISOString(), ...item };
    items.push(entry);
    write(name, items);
    return entry;
  }

  for (const name of ["users.json", "faqs.json", "conversations.json", "feedback.json", "unanswered.json", "revoked-sessions.json"]) ensure(name);
  return { read, write, upsert, append, dataDir };
}

module.exports = { createStore };
