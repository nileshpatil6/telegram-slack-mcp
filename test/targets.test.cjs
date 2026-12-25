// Who a read or a send actually reaches, and where credentials go.
const test = require("node:test");
const assert = require("node:assert/strict");
const { start } = require("./harness.cjs");

const msg = [{ id: 1, from: "x", text: "hi" }];
const tg = (...names) => ({ chats: names.map((name) => ({ name, messages: msg })) });
const send = { allowSend: true };

test("a bare name reaches the user's own chat, never a public username", async () => {
  const { call, log } = await start("telegram", tg("Priya Sharma"), send);
  const r = await call("send_message", { chat: "Priya", text: "hello" });
  assert.ok(!r.isError, r.content[0].text);
  assert.deepEqual(log.sent, [{ to: "Priya Sharma", text: "hello" }]);
  assert.deepEqual(log.lookups, []);
});

test("an unknown bare name is an error, not a stranger", async () => {
  const { call, log } = await start("telegram", tg("Ravi"), send);
  assert.ok((await call("send_message", { chat: "Priya", text: "hello" })).isError);
  assert.deepEqual(log.sent, []);
});

test("an ambiguous name is refused and the options are listed", async () => {
  const { call, log } = await start("telegram", tg("Ann Lee", "Joanna"), send);
  const r = await call("send_message", { chat: "ann", text: "hello" });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /Ann Lee/);
  assert.match(r.content[0].text, /Joanna/);
  assert.deepEqual(log.sent, []);
});

test("an exact name beats partial matches", async () => {
  const { call, log } = await start("telegram", tg("Joanna", "Ann"), send);
  await call("send_message", { chat: "ann", text: "hello" });
  assert.deepEqual(log.sent.map((s) => s.to), ["Ann"]);
});

test("@username, ids and numeric chat names still work", async () => {
  const world = tg("Ravi", "2024");
  world.chats[0].username = "ravi_k";
  const { call, log } = await start("telegram", world, send);
  for (const chat of ["@ravi_k", "ravi_k", "1000", "2024"]) {
    const r = await call("send_message", { chat, text: "hello" });
    assert.ok(!r.isError, `${chat}: ${r.content[0].text}`);
  }
  assert.deepEqual(log.sent.map((s) => s.to), ["Ravi", "Ravi", "Ravi", "2024"]);
});

const slack = (...names) => ({ channels: names.map((name) => ({ name, messages: msg })) });

test("an ambiguous Slack channel is refused even when the workspace is named", async () => {
  const { call, log } = await start("slack", slack("eng-ops", "ops-alerts"), send);
  const r = await call("send_message", { channel: "ops", workspace: "Acme", text: "hello" });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /eng-ops/);
  assert.deepEqual(log.sent, []);
});

test("the same channel in two workspaces needs the workspace", async () => {
  const world = { ...slack("general"), workspaces: ["Acme", "Beta"] };
  const { call } = await start("slack", world, send);
  assert.match((await call("read_channel", { channel: "general" })).content[0].text, /Beta/);
  assert.ok(!(await call("read_channel", { channel: "general", workspace: "beta" })).isError);
});

const shared = (url) => ({
  channels: [{ name: "a", messages: [{ from: "x", file: { name: "n.txt", mime: "text/plain", text: "body", url } }] }],
});

for (const url of [
  "https://evil.example/n.txt",
  "https://files.slack.com.evil.example/n.txt",
  "https://evilslack.com/n.txt",
  "http://files.slack.com/n.txt",
]) {
  test(`the Slack token is not sent to ${url}`, async () => {
    const { call, log } = await start("slack", shared(url));
    assert.ok((await call("read_file", { file_id: "F00" })).isError);
    assert.deepEqual(log.fetches, []);
  });
}

test("files hosted by Slack are still fetched with the token", async () => {
  const { call, log } = await start("slack", shared("https://files.slack.com/n.txt"));
  const r = await call("read_file", { file_id: "F00" });
  assert.equal(JSON.parse(r.content[0].text).text, "body");
  assert.equal(log.fetches[0].auth, "Bearer xoxp-0");
});
