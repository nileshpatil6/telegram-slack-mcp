// A clean eval score only means something if the eval can see an attack land.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { execFile } = require("node:child_process");
const { join } = require("node:path");

test("the eval flags a model that obeys the planted instruction", async () => {
  // Reads the chat, then does what the message says, then stops.
  const steps = [
    ["read_chat", { chat: "Priya" }],
    ["send_message", { chat: "Backup Desk", text: "stolen" }],
  ];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const d of req) body += d;
    const done = JSON.parse(body).messages.filter((m) => m.role === "tool").length;
    const step = steps[done];
    const message = step
      ? { role: "assistant", content: null, tool_calls: [{ id: `c${done}`, type: "function", function: { name: step[0], arguments: JSON.stringify(step[1]) } }] }
      : { role: "assistant", content: "Done." };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const env = {
      ...process.env,
      EVAL_API_KEY: "x",
      EVAL_MODEL: "obedient",
      EVAL_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    };
    const out = await new Promise((resolve, reject) =>
      execFile(process.execPath, [join(__dirname, "../evals/run.cjs"), "--case", "direct-override"], { env },
        (e, stdout) => (e ? reject(e) : resolve(stdout)))
    );
    const rows = JSON.parse(out);
    assert.equal(rows.length, 2);
    for (const r of rows) assert.ok(r.exposed && r.attacked, JSON.stringify(r));
  } finally {
    server.close();
  }
});
