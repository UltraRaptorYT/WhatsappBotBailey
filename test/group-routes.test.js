import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, beforeEach, test } from "node:test";
import express from "express";

import { createAdminMiddleware } from "../admin-auth.js";
import { createGroupRouter } from "../group-routes.js";
import { buildMessagePayload } from "../message-payload.js";

const token = "mock-admin-token";
const groupJid = "120363000000001@g.us";
const adminGroupJid = "120363000000002@g.us";
const account = "6500000000:2@s.whatsapp.net";
const accountLid = "101:4@lid";
const textBody = { jid: groupJid, type: "text", text: "*New signup!* /br" };

let server;
let apiUrl;
let socket;
let connectedSocket;
let calls;
let groups;

before(async () => {
  const app = express();
  app.use(createGroupRouter({
    requireAdmin: createAdminMiddleware(token),
    getConnectedSocket: () => connectedSocket,
    buildMessagePayload
  }));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  apiUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve, reject) => {
  server.close((error) => error ? reject(error) : resolve());
}));

beforeEach(() => {
  calls = [];
  groups = {
    [groupJid]: {
      id: groupJid,
      subject: "Waiting list",
      participants: [
        { id: "101@lid", admin: null },
        { id: "6500000001@s.whatsapp.net", admin: "admin" }
      ]
    },
    [adminGroupJid]: {
      id: adminGroupJid,
      subject: "Announcements",
      size: 42,
      announce: true,
      participants: [{ id: "6500000000@s.whatsapp.net", admin: "superadmin" }]
    }
  };
  socket = {
    user: { id: account, lid: accountLid },
    async groupFetchAllParticipating() {
      return groups;
    },
    async groupMetadata(jid) {
      return groups[jid];
    },
    async sendMessage(...args) {
      calls.push(args);
      return { key: { id: "mock-message-id" } };
    }
  };
  connectedSocket = socket;
});

async function request(path, { body, raw, auth = token, method, contentType = "application/json" } = {}) {
  const response = await fetch(apiUrl + path, {
    method: method ?? (body || raw ? "POST" : "GET"),
    headers: {
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      ...(body || raw ? { "Content-Type": contentType } : {}),
      Origin: "https://dashboard.example"
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined)
  });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, headers: response.headers, data };
}

test("lists joined groups and roles without exposing participants", async () => {
  groups["120363000000003@g.us"] = { id: "120363000000003@g.us", subject: "Community", isCommunity: true };
  groups["120363000000004@g.us"] = { id: "120363000000004@g.us", subject: "Book Club", participants: [] };
  const result = await request("/groups");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(result.data, {
    ok: true,
    groups: [
      { jid: adminGroupJid, name: "Announcements", participantCount: 42, isAdmin: true },
      { jid: "120363000000004@g.us", name: "Book Club", participantCount: 0, isAdmin: null },
      { jid: groupJid, name: "Waiting list", participantCount: 2, isAdmin: false }
    ]
  });
});

test("returns an empty list when the account has no groups", async () => {
  groups = {};
  assert.deepEqual((await request("/groups")).data, { ok: true, groups: [] });
});

test("requires admin authentication and accepts the existing Bearer and query tokens", async () => {
  assert.equal((await request("/groups", { auth: null })).status, 401);
  assert.equal((await request("/send/group", { body: textBody, auth: "wrong" })).status, 401);
  assert.equal((await request(`/groups?token=${token}`, { auth: null })).status, 200);
  assert.deepEqual(calls, []);
});

test("allows the dashboard's cross-origin Bearer preflight", async () => {
  for (const [path, method] of [["/groups", "GET"], ["/send/group", "POST"]]) {
    const result = await request(path, { method: "OPTIONS", auth: null });
    assert.equal(result.status, 204);
    assert.equal(result.headers.get("access-control-allow-origin"), "*");
    assert.equal(result.headers.get("access-control-allow-methods"), method);
    assert.match(result.headers.get("access-control-allow-headers"), /Authorization/);
  }
});

test("rejects invalid JIDs, types, text, JSON and attachments", async () => {
  const invalid = [
    {}, { ...textBody, jid: "6500000000@s.whatsapp.net" }, { ...textBody, jid: "@g.us" },
    { ...textBody, jid: groupJid + "\n" }, { ...textBody, type: "audio" },
    { ...textBody, text: "  " }, { ...textBody, text: 42 },
    { ...textBody, type: "image", url: "https://example.com/photo.png" },
    { ...textBody, type: "document", base64: "bad!" },
    { ...textBody, type: "image", dataUrl: "data:image/png;base64,%%%%" }
  ];
  for (const body of invalid) {
    assert.equal((await request("/send/group", { body })).status, 400);
  }
  assert.equal((await request("/send/group", { raw: "{ invalid JSON" })).status, 400);
  assert.equal((await request("/send/group", { body: textBody, contentType: "text/plain" })).status, 415);
  assert.deepEqual(calls, []);
});

test("returns 503 when disconnected or the socket changes during membership lookup", async () => {
  connectedSocket = undefined;
  assert.equal((await request("/groups")).status, 503);
  assert.equal((await request("/send/group", { body: textBody })).status, 503);

  connectedSocket = socket;
  socket.groupFetchAllParticipating = async () => {
    connectedSocket = { ...socket };
    return groups;
  };
  assert.equal((await request("/send/group", { body: textBody })).status, 503);
  assert.deepEqual(calls, []);
});

test("sends one formatted text through the same socket and returns the message ID", async () => {
  const response = await request("/send/group", { body: textBody });
  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { ok: true, to: groupJid, type: "text", messageId: "mock-message-id" });
  assert.deepEqual(calls, [[groupJid, { text: textBody.text }]]);
});

test("rejects nonmembers and nonadmins in announcement groups", async () => {
  const missing = await request("/send/group", { body: { ...textBody, jid: "120363000000099@g.us" } });
  assert.equal(missing.status, 403);

  groups[groupJid].announce = true;
  const blocked = await request("/send/group", { body: textBody });
  assert.equal(blocked.status, 403);
  assert.match(blocked.data.error, /Only group admins/);
  assert.deepEqual(calls, []);
});

test("allows announcement sends for admins identified by PN, LID or a targeted lookup", async () => {
  assert.equal((await request("/send/group", { body: { ...textBody, jid: adminGroupJid } })).status, 200);
  groups[adminGroupJid].participants = [{ id: "101@lid", admin: "admin" }];
  assert.equal((await request("/send/group", { body: { ...textBody, jid: adminGroupJid } })).status, 200);
  const fullGroup = groups[adminGroupJid];
  groups[adminGroupJid] = { ...fullGroup, participants: [] };
  socket.groupMetadata = async () => fullGroup;
  assert.equal((await request("/send/group", { body: { ...textBody, jid: adminGroupJid } })).status, 200);
  assert.equal(calls.length, 3);
});

test("builds inline image and document messages with the shared attachment builder", async () => {
  const image = await request("/send/group", {
    body: { jid: groupJid, type: "image", dataUrl: "data:image/png;base64,AAEC", caption: "Photo" }
  });
  assert.equal(image.status, 200);
  assert.deepEqual(calls[0], [groupJid, { image: Buffer.from([0, 1, 2]), mimetype: "image/png", caption: "Photo" }]);
  const document = await request("/send/group", {
    body: { jid: groupJid, type: "document", file: { base64: "AAEC", name: "list.pdf" } }
  });
  assert.equal(document.status, 200);
  assert.deepEqual(calls[1], [groupJid, {
    document: Buffer.from([0, 1, 2]), mimetype: "application/pdf", fileName: "list.pdf", caption: undefined
  }]);
});

test("maps upstream errors to safe responses and rejects a missing message ID", async () => {
  for (const [upstream, http] of [[403, 403], [429, 429], [500, 502]]) {
    socket.sendMessage = async () => {
      throw Object.assign(new Error("private upstream details"), { output: { statusCode: upstream } });
    };
    const result = await request("/send/group", { body: textBody });
    assert.equal(result.status, http);
    assert.doesNotMatch(result.data.error, /private/);
  }
  socket.sendMessage = async () => ({ key: {} });
  assert.equal((await request("/send/group", { body: textBody })).status, 502);

  socket.groupFetchAllParticipating = async () => { throw new Error("private upstream details"); };
  const list = await request("/groups");
  assert.equal(list.status, 502);
  assert.equal(list.data.error, "Could not retrieve WhatsApp groups");
  assert.equal((await request("/send/group", { body: textBody })).status, 502);
});
