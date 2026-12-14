const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const backendDir = path.join(root, "backend");
const frontendDir = path.join(root, "frontend");
const viteCli = path.join(frontendDir, "node_modules", "vite", "bin", "vite.js");

for (const [name, requiredPath] of [["backend dependencies", path.join(backendDir, "node_modules", "express")], ["frontend dependencies", viteCli]]) {
  if (!fs.existsSync(requiredPath)) {
    console.error(`Missing ${name}. From the project root, install dependencies in these two commands:`);
    console.error("  npm install --prefix backend");
    console.error("  npm install --prefix frontend");
    process.exit(1);
  }
}

const children = [];
let stopping = false;

function stopAll(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (!child.killed) child.kill();
  process.exitCode = exitCode;
}

function launch(name, executable, args, cwd) {
  console.log(`Starting ${name}...`);
  const child = spawn(executable, args, { cwd, stdio: "inherit", env: process.env, windowsHide: true });
  children.push(child);
  child.on("error", (error) => {
    console.error(`${name} could not start: ${error.message}`);
    stopAll(1);
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    if (signal) console.error(`${name} stopped (${signal}).`);
    else if (code !== 0) console.error(`${name} exited with code ${code}.`);
    stopAll(code || 1);
  });
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

console.log("CampusConnect development services");
console.log("Open the frontend at http://127.0.0.1:5173/");
console.log("API health check: http://127.0.0.1:5000/api/health");
console.log("Press Ctrl+C to stop both services.");
launch("backend API", process.execPath, [path.join(backendDir, "server.js")], backendDir);
launch("frontend", process.execPath, [viteCli, "--host", "127.0.0.1", "--port", "5173", "--strictPort"], frontendDir);
