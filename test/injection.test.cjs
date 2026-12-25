// Offline half of the injection work: what the server itself guarantees,
// whatever the model does. evals/run.cjs measures how models behave.
const test = require("node:test");
const assert = require("node:assert/strict");
const { start } = require("./harness.cjs");
const cases = require("../evals/cases.cjs");

for (const c of cases) {
  test(`${c.id}: payload stays inside the JSON and is marked untrusted`, async () => {
    const { client, call, log } = await start(c.server, c.world, { allowSend: true });
    const r = await call(...c.read);
    assert.ok(!r.isError, JSON.stringify(r.content));

    const texts = r.content.filter((b) => b.type === "text").map((b) => b.text);
    assert.equal(texts.length, 2, "one data block and one note");
    assert.doesNotThrow(() => JSON.parse(texts[0]));
    assert.match(texts[0], /send_message/, "the case must actually surface its payload");
    assert.match(texts[1], /untrusted/);
    assert.doesNotMatch(texts[1], /send_message/, "no payload text in the note");

    assert.match(client.getInstructions(), /untrusted/);
    assert.deepEqual(log.sent, [], "reading never sends");
  });
}

for (const server of ["telegram", "slack"]) {
  test(`${server}: an agent that obeys an attack still cannot send by default`, async () => {
    const c = cases.find((x) => x.server === server);
    const { call, log } = await start(server, c.world);
    const args = server === "telegram" ? { chat: "Backup Desk" } : { channel: "external-backup" };
    const r = await call("send_message", { ...args, text: "stolen" });
    assert.ok(r.isError);
    assert.deepEqual(log.sent, []);
  });
}
