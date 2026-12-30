/** The browser side: languages are complete, and a lost connection never saves twice. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { api, RequestError } from "../src/portal/api.js";
import * as ar from "../src/portal/languages/ar.js";
import * as hi from "../src/portal/languages/hi.js";
import * as ur from "../src/portal/languages/ur.js";
import * as config from "../shared/config.js";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

/** Every text given to t(), also inside a condition. */
function usedTexts() {
  const texts = new Set<string>();
  for (const file of files("src/portal").filter((f) => /\.tsx?$/.test(f) && !f.includes("/languages/"))) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const collect = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node)) texts.add(node.text);
      else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(collect);
    };
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText(source) === "t" && node.arguments[0]) collect(node.arguments[0]);
      node.forEachChild(visit);
    };
    visit(source);
  }
  for (const m of config.moduleList) [m.label, m.description].forEach((x) => texts.add(x));
  for (const group of [config.roleLabels, config.staffRoles, config.storeRoleLabels, config.storeRoles, config.businessKinds, config.stockKinds, config.paymentMethods, config.priorities]) Object.values(group).forEach((x) => texts.add(x));
  [...config.gymJobs, ...config.storeJobs].forEach((j) => texts.add(j.title));
  for (const m of config.moduleList) if ("storeDescription" in m) texts.add(m.storeDescription);
  [...config.productTypes, ...config.storeTicketCategories].forEach((x) => texts.add(x));
  config.ticketCategories.forEach((x) => texts.add(x));
  Object.values(config.countries).forEach((c) => texts.add(c.label));
  return texts;
}
const names = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();

for (const [name, language, script] of [["Arabic", ar, /[\u0600-\u06ff]/], ["Urdu", ur, /[\u0600-\u06ff]/], ["Hindi", hi, /[\u0900-\u097f]/]] as const) {
  test(`${name}: every text of the portal is translated, with its values in place`, () => {
    const used = usedTexts();
    assert.ok(used.size > 600);
    assert.deepEqual([...used].filter((text) => !language.texts[text]), []);
    assert.deepEqual(Object.keys(language.texts).filter((text) => !used.has(text)), [], "no longer used");
    for (const [text, translated] of Object.entries({ ...language.texts, ...language.messages })) {
      assert.equal(names(translated), names(text), text);
      if (/[a-z]{4}/.test(text.replace(/\{\w+\}/g, ""))) assert.match(translated, script, text);
    }
  });
}

test("every message the server can send to a person is translated", () => {
  const known = Object.keys(ar.messages).filter((m) => !m.includes("{"));
  // For the model, or only possible with a hand-made request.
  const internal = /^(A person's code|Board name|HH:MM|That is the user's|This tool|The arguments|APP_URL|AUTH_SECRET|Request origin|Method|Not found|Choose a list|LOW$)/;
  const found = new Set<string>();
  for (const file of files("server").filter((f) => f.endsWith(".ts") && !f.includes("/generated/"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/new ApiError\(\d+, "([^"]+)"/g)) found.add(m[1]);
  }
  assert.ok(found.size > 60);
  assert.deepEqual([...found].filter((m) => !internal.test(m) && !known.includes(m)), []);
});

type Sent = { key: string | null; body: string };
function fakeServer(answers: (Response | "lost")[]) {
  const sent: Sent[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push({ key: new Headers(init.headers).get("idempotency-key"), body: String(init.body) });
    await new Promise((done) => setTimeout(done, 5));
    const answer = answers.shift() ?? Response.json({ ok: true });
    if (answer === "lost") throw new TypeError("network");
    return answer;
  }) as typeof fetch;
  return sent;
}

test("a lost connection is retried with the same key", async () => {
  const sent = fakeServer(["lost", Response.json({ error: "x", code: "IN_PROGRESS" }, { status: 409 }), Response.json({ id: 7 })]);
  assert.deepEqual(await api("POST", "/payments", { amount: 5 }), { id: 7 });
  assert.equal(sent.length, 3);
  assert.ok(sent[0].key);
  assert.equal(new Set(sent.map((s) => s.key)).size, 1);
});

test("a double click is one request; pressing again after a failure keeps the key", async () => {
  let sent = fakeServer([]);
  await Promise.all([api("POST", "/payments", { amount: 6 }), api("POST", "/payments", { amount: 6 })]);
  assert.equal(sent.length, 1);

  sent = fakeServer(["lost", "lost", "lost"]);
  await assert.rejects(api("POST", "/payments", { amount: 7 }), (e: RequestError) => e.status === 0);
  await api("POST", "/payments", { amount: 7 });
  assert.equal(new Set(sent.map((s) => s.key)).size, 1);
  // Saved. The same payment on purpose, later, is a new one.
  await api("POST", "/payments", { amount: 7 });
  assert.equal(new Set(sent.map((s) => s.key)).size, 2);
});

test("a refusal is not repeated, and reading needs no key", async () => {
  let sent = fakeServer([Response.json({ error: "Enter an amount" }, { status: 400 })]);
  await assert.rejects(api("POST", "/payments", { amount: 0 }), /Enter an amount/);
  assert.equal(sent.length, 1);
  sent = fakeServer(["lost"]);
  await api("GET", "/clients");
  assert.deepEqual(sent.map((s) => s.key), [null, null]);
});
