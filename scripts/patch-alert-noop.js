import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const parserPath = resolve(process.cwd(), "src/parser.js");
const serverPath = resolve(process.cwd(), "src/server.js");
const testPath = resolve(process.cwd(), "test/parser.test.js");

let parser = await readFile(parserPath, "utf8");
if (!parser.includes('prefix === "WCC_IGNORE"') && !parser.includes('prefix==="WCC_IGNORE"')) {
  const closeBranch = /if\s*\(\s*prefix\s*===\s*["']WCC_CLOSE_LONG["']\s*\|\|\s*prefix\s*===\s*["']WCC_CLOSE_SHORT["']\s*\)\s*\{/;
  const match = parser.match(closeBranch);
  if (!match) throw new Error("Could not locate parser alert dispatch point.");
  const noOp = `if (prefix === "WCC_IGNORE") {\n    return { type: "IGNORE", side: null, message: "", eventKey, symbol: null };\n  }\n\n  ${match[0]}`;
  parser = parser.replace(match[0], noOp);
  await writeFile(parserPath, parser);
}

let server = await readFile(serverPath, "utf8");
if (!server.includes('alert.type === "IGNORE"')) {
  const serverAnchor = /const alert\s*=\s*parseTradingViewAlert\(await readBody\(request\)\);/;
  const match = server.match(serverAnchor);
  if (!match) throw new Error("Could not locate server webhook dispatch point.");
  const noOp = `${match[0]}\n    if (alert.type === "IGNORE") {\n      return reply(response, 200, { ok: true, ignored: true, reason: "disabled_in_strategy_alert_settings" });\n    }`;
  server = server.replace(match[0], noOp);
  await writeFile(serverPath, server);
}

let tests = await readFile(testPath, "utf8");
if (!tests.includes("acknowledges a disabled strategy alert")) {
  tests += `\n\ntest("acknowledges a disabled strategy alert as a safe no-op", () => {\n  const parsed = parseTradingViewAlert({\n    message: "WCC_IGNORE",\n    price: "100",\n    order_id: "ignore-1",\n    time: "2026-12-27T17:00:00Z",\n    ticker: "BINANCE:BTCUSDT.P"\n  });\n  assert.equal(parsed.type, "IGNORE");\n  assert.equal(parsed.message, "");\n});\n`;
  await writeFile(testPath, tests);
}
console.log("WCC alert no-op patch applied.");
