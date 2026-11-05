const fs = require("fs");
const path = require("path");
const { inspect } = require("util");

/**
 * Logs information to the console and appends it to a log file.
 * @param {string} info - Information to log.
 * @param {Error} error - Error to log (optional)
 * @returns {void}
 */
function logInfo(info, error) {
  const currentdate = new Date()
    .toLocaleString("pl-PL", {
      timeZone: "Europe/Warsaw",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    })
    .replace(",", "");

  let logMessage = `[${currentdate}] - `;

  if (error) {
    logMessage += `[ERROR] ${info}: ${inspect(error)}`;
    console.error(logMessage);
  } else {
    logMessage += `[INFO] ${info}`;
    console.log(logMessage); // eslint-disable-line no-console
  }

  const logDir = path.join(__dirname, "../logs");
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const logFileName = process.argv.includes("dev") ? "dev.log" : "log.log";
  const logFilePath = path.join(logDir, logFileName);

  fs.appendFile(logFilePath, `${logMessage}\n`, (err) => {
    if (err) console.error("Error writing to log file:", err);
  });
}

module.exports = { logInfo };
