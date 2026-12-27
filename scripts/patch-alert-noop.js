import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const parserPath = resolve(process.cwd(), "src/parser.js");
const serverPath = resolve(process.cwd(), "src/server.js");
const testPath = resolve(process.cwd(), "test/parser.test.js");

let parser = await readFile(parserPath, "utf8");
const parserAnchor = '  const eventKey = `${prefix}|${envelope.ticker ?? ""}|${meta.orderId}|${meta.eventTime}|${meta.fillPrice}`;\n';
const parserPatch = `${parserAnchor}\n  // Disabled strategy alert switches are acknowledged as safe no-ops.\n  if (prefix === "WCC_IGNORE") {\n    return { type: "IGNORE", side: null, message: "", eventKey, symbol: null };\n  }\n`;
if (!parser.includes('if (prefix === "WCC_IGNORE")')) {
  if (!parser.includes(parserAnchor)) throw new Error("Could not locate parser alert dispatch point.");
  parser = parser.replace(parserAnchor, parserPatch);
  await writeFile(parserPath, parser);
}

let server = await readFile(serverPath, "utf8");
const serverAnchor = '    const alert = parseTradingViewAlert(await readBody(request));\n';
const serverPatch = `${serverAnchor}    if (alert.type === "IGNORE") {\n      return reply(response, 200, { ok: true, ignored: true, reason: "disabled_in_strategy_alert_settings" });\n    }\n`;
if (!server.includes('alert.type === "IGNORE"')) {
  if (!server.includes(serverAnchor)) throw new Error("Could not locate server webhook dispatch point.");
  server = server.replace(serverAnchor, serverPatch);
  await writeFile(serverPath, server);
}

let tests = await readFile(testPath, "utf8");
if (!tests.includes("acknowledges a disabled strategy alert")) {
  tests += `\n\ntest("acknowledges a disabled strategy alert as a safe no-op", () => {\n  const parsed = parseTradingViewAlert({\n    message: "WCC_IGNORE",\n    price: "100",\n    order_id: "ignore-1",\n    time: "2026-12-27T17:00:00Z",\n    ticker: "BINANCE:BTCUSDT.P"\n  });\n  assert.equal(parsed.type, "IGNORE");\n  assert.equal(parsed.message, "");\n});\n`;
  await writeFile(testPath, tests);
}
console.log("WCC alert no-op patch applied.");
