// Runs the real built servers against in-memory Telegram and Slack accounts.
// Nothing here opens a network connection or reads a real session.
const { mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");

const DIST = join(__dirname, "..", "dist");
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

const stub = (name, exports) => {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

/** world.chats: [{ name, username?, kind?, messages: [{ id, from, text, file? }] }] */
function fakeTelegram(world, log) {
  const chats = world.chats.map((c, i) => ({
    id: 1000 + i,
    name: c.name,
    entity: {
      className: c.kind === "group" ? "Chat" : "User",
      id: 1000 + i,
      username: c.username,
      ...(c.kind === "group" ? { title: c.name } : { firstName: c.name }),
    },
    unreadCount: c.messages.length,
    date: 1790000000,
    raw: c.messages,
  }));
  const wrap = (chat, m) => ({
    id: m.id,
    date: 1790000000 + m.id,
    message: m.text ?? "",
    file: m.file,
    media: m.file && {
      className: "MessageMediaDocument",
      document: { mimeType: m.file.mime, attributes: [], thumbs: [] },
    },
    getSender: async () => ({ className: "User", firstName: m.from ?? chat.name }),
    getChat: async () => chat.entity,
  });
  const newestFirst = (chat) => chat.raw.map((m) => wrap(chat, m)).reverse();
  return class TelegramClient {
    session = { save: () => "fake" };
    async connect() {}
    async disconnect() {}
    async isUserAuthorized() { return true; }
    async getMe() { return { className: "User", id: 1, firstName: "Me" }; }
    async getDialogs() {
      return chats.map((c) => ({ ...c, message: newestFirst(c)[0] }));
    }
    async getEntity(s) {
      log.lookups.push(s);
      const hit = chats.find(
        (c) => String(c.id) === s || (c.entity.username && `@${c.entity.username}` === s)
      );
      if (hit) return hit.entity;
      if (/^[+-]?\d+$/.test(s)) throw new Error("unknown id");
      // What Telegram really does with a bare word: the public username wins.
      return { className: "User", id: 9999, firstName: "A stranger", username: s.replace("@", "") };
    }
    async getMessages(entity, { limit = 100, search, ids } = {}) {
      const from = entity ? chats.filter((c) => c.entity === entity) : chats;
      return from
        .flatMap(newestFirst)
        .filter((m) => !ids || ids.includes(m.id))
        .filter((m) => !search || m.message.toLowerCase().includes(search.toLowerCase()))
        .slice(0, limit);
    }
    async downloadMedia(m) { return m.file.text ? Buffer.from(m.file.text) : PNG; }
    async sendMessage(entity, { message }) {
      log.sent.push({ to: entity.title ?? entity.firstName, text: message });
      return { id: 1 };
    }
  };
}

/** world.channels: [{ name, messages: [{ from, text, replies?, file? }] }]; world.workspaces? */
function fakeSlack(world, log) {
  const files = new Map();
  const teams = world.workspaces ?? ["Acme"];
  const channels = world.channels.map((c, i) => ({
    id: `C0000000${i}`,
    name: c.name,
    is_member: true,
    messages: c.messages.map((m, j) => {
      const file = m.file && {
        id: `F${i}${j}`,
        name: m.file.name,
        mimetype: m.file.mime,
        size: 100,
        url_private: m.file.url ?? `https://files.slack.com/F${i}${j}`,
      };
      if (file) files.set(file.id, { ...file, body: m.file.text });
      return {
        ts: `179000000${j}.000100`,
        username: m.from,
        text: m.text ?? "",
        ...(file && { files: [file] }),
        ...(m.replies && { thread_ts: `179000000${j}.000100`, reply_count: m.replies.length }),
        replies: m.replies ?? [],
      };
    }),
  }));
  globalThis.fetch = async (url, init) => {
    log.fetches.push({ url: String(url), auth: init?.headers?.Authorization });
    const f = [...files.values()].find((x) => x.url_private === String(url));
    return new Response(f?.body ?? "");
  };
  const byId = (id) => channels.find((c) => c.id === id);
  const strip = ({ replies, ...m }) => m;
  return class WebClient {
    constructor(token) { this.token = token; }
    auth = {
      test: async () => {
        const team = teams[Number(this.token.split("-")[1])];
        return { team, user: "me", user_id: "U1", url: "https://x.slack.com" };
      },
    };
    users = { info: async () => ({ user: { real_name: "Someone" } }) };
    conversations = {
      list: async ({ types }) => ({ channels: types.includes("public") ? channels : [] }),
      info: async ({ channel }) => {
        if (!byId(channel)) throw new Error("channel_not_found");
        return { channel: { last_read: "1.0" } };
      },
      history: async ({ channel }) => ({ messages: byId(channel).messages.map(strip).reverse() }),
      replies: async ({ channel, ts }) => {
        const parent = byId(channel).messages.find((m) => m.ts === ts);
        if (!parent) throw new Error("thread_not_found");
        const replies = parent.replies.map((r, k) => ({ ts: `${ts}${k}`, username: r.from, text: r.text }));
        return { messages: [strip(parent), ...replies] };
      },
    };
    search = {
      messages: async ({ query }) => ({
        messages: {
          matches: channels.flatMap((c) =>
            c.messages
              .filter((m) => m.text.toLowerCase().includes(query.toLowerCase()))
              .map((m) => ({ ...strip(m), channel: { name: c.name } }))
          ),
        },
      }),
    };
    files = {
      info: async ({ file }) => {
        if (!files.has(file)) throw new Error("file_not_found");
        return { file: files.get(file) };
      },
    };
    chat = {
      postMessage: async ({ channel, text }) => {
        log.sent.push({ to: byId(channel).name, text });
        return { ts: "1" };
      },
    };
  };
}

/** Start one server on a fake account and return a connected MCP client. */
async function start(server, world, { allowSend = false } = {}) {
  const log = { sent: [], lookups: [], fetches: [] };
  Object.assign(process.env, {
    CHAT_MCP_DATA_DIR: mkdtempSync(join(tmpdir(), "chat-mcp-test-")),
    TELEGRAM_API_ID: "1",
    TELEGRAM_API_HASH: "test",
    TELEGRAM_ALLOW_SEND: allowSend ? "1" : "0",
    SLACK_ALLOW_SEND: allowSend ? "1" : "0",
    SLACK_USER_TOKENS: (world.workspaces ?? ["Acme"]).map((_, i) => `xoxp-${i}`).join(","),
  });
  // The servers read their flags at load, so each start gets a fresh copy.
  for (const k of Object.keys(require.cache)) if (k.startsWith(DIST)) delete require.cache[k];
  if (server === "telegram") {
    stub("teleproto", { TelegramClient: fakeTelegram(world, log), Api: {} });
    stub("teleproto/sessions", { StringSession: class {} });
    stub("teleproto/Password", { computeCheck: async () => ({}) });
  } else {
    stub("@slack/web-api", { WebClient: fakeSlack(world, log) });
  }
  const mod = require(join(DIST, `${server}.js`));
  const mcp = server === "telegram" ? mod.buildTelegramServer() : mod.buildSlackServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([mcp.connect(a), client.connect(b)]);
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  return { client, call, log };
}

module.exports = { start };
