const pino = require("pino");
const { LOGS } = require("./paths");
const fs = require("fs");
const path = require("path");

if (!fs.existsSync(LOGS)) fs.mkdirSync(LOGS, { recursive: true });

const transport = {
  targets: [
    {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        ignore: "pid,hostname",
      },
      level: process.env.LOG_LEVEL || "info",
    },
    {
      target: "pino/file",
      options: {
        destination: path.join(LOGS, "bot.log"),
        mkdir: true,
        sync: false,
      },
      level: "info",
    },
  ],
};

const redact = {
  paths: [
    "*.token",
    "*.password",
    "*.secret",
    "*.key",
    "*.authorization",
    "*.cookie",
    "*.session",
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
    "meta.token",
    "meta.password",
    "meta.secret",
    "meta.key",
    "meta.authorization",
  ],
  censor: "[REDACTED]",
};

const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  redact,
  base: { service: "sc-systems-bot" },
  formatters: {
    level: (label) => ({ level: label }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
}, pino.transport(transport));

function childLogger(bindings) {
  return logger.child(bindings);
}

module.exports = {
  logger,
  child: childLogger,
  info: (msg, meta) => logger.info(meta, msg),
  warn: (msg, meta) => logger.warn(meta, msg),
  error: (msg, meta) => logger.error(meta, msg),
  debug: (msg, meta) => logger.debug(meta, msg),
  fatal: (msg, meta) => logger.fatal(meta, msg),
};

module.exports.default = logger;