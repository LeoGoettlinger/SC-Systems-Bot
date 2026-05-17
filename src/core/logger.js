const fs = require("fs");
const path = require("path");
const { LOGS } = require("./paths");

function ensureLogDir() {
  if (!fs.existsSync(LOGS)) fs.mkdirSync(LOGS, { recursive: true });
}

function timestamp() {
  return new Date().toISOString();
}

function write(level, msg, meta) {
  ensureLogDir();
  const line = `[${timestamp()}] [${level.toUpperCase()}] ${msg}${meta ? " " + JSON.stringify(meta) : ""}\n`;
  const file = path.join(LOGS, "bot.log");
  fs.appendFileSync(file, line, { encoding: "utf8" });
  const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  fn(line.trim());
}

module.exports = {
  info: (m, meta) => write("info", m, meta),
  warn: (m, meta) => write("warn", m, meta),
  error: (m, meta) => write("error", m, meta),
  debug: (m, meta) => write("debug", m, meta),
};
