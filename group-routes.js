import express from "express";
import { jidNormalizedUser } from "@whiskeysockets/baileys";

const groupJidPattern = /^\d+(?:-\d+)?@g\.us$/;
const messageTypes = new Set(["text", "image", "document"]);
const groupJson = express.json({ limit: "10mb" });

function accountIsAdmin(group, user) {
  const identities = [user?.id, user?.lid, user?.phoneNumber].filter(Boolean).map(jidNormalizedUser);
  const participant = group.participants?.find((member) =>
    [member.id, member.lid, member.phoneNumber].some((jid) =>
      jid && identities.includes(jidNormalizedUser(jid))
    )
  );

  if (!participant) return null;
  if (participant.admin === "admin" || participant.admin === "superadmin" ||
      participant.isAdmin === true || participant.isSuperAdmin === true) return true;
  if (participant.admin === null || participant.isAdmin === false) return false;
  return null;
}

function fail(res, status, error) {
  return res.status(status).json({ ok: false, error });
}

function groupResponseHeaders(_req, res, next) {
  // The Vercel dashboard and API use separate origins and an explicit Bearer token.
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store"
  });
  next();
}

function groupPreflight(method) {
  return (_req, res) => res.set({
    "Access-Control-Allow-Methods": method,
    "Access-Control-Allow-Headers": "Authorization, Content-Type"
  }).sendStatus(204);
}

function parseGroupBody(req, res, next) {
  if (!req.is("application/json")) return fail(res, 415, "Use Content-Type: application/json");

  groupJson(req, res, (error) => {
    if (!error) return next();
    if (error.status === 413) return fail(res, 413, "Group request exceeds the 10 MB JSON limit");
    if (error.status === 415) return fail(res, 415, "Unsupported JSON encoding");
    return fail(res, 400, "Invalid JSON body");
  });
}

function validateMessage(body) {
  if (typeof body?.jid !== "string" || !groupJidPattern.test(body.jid) || !body.jid.endsWith("@g.us")) {
    return "A valid group JID ending in @g.us is required";
  }
  if (!messageTypes.has(body.type)) return "Type must be text, image or document";
  if (body.type === "text") {
    return typeof body.text === "string" && body.text.trim() ? null : "Text must be a non-empty string";
  }
  if (body.url !== undefined) return "Provide an inline attachment using dataUrl or base64";
  if ([body.text, body.caption].some((value) => value !== undefined && typeof value !== "string")) {
    return "Attachment captions must be strings";
  }

  const file = body.file ?? {};
  if (typeof file !== "object" || Array.isArray(file)) return "File must be an object";
  const dataUrl = body.dataUrl || file.dataUrl;
  const base64 = body.base64 || file.base64;
  const encoded = typeof dataUrl === "string" ? dataUrl.match(/^data:[^;,]+;base64,(.+)$/)?.[1] : base64;
  if ((dataUrl !== undefined && typeof dataUrl !== "string") ||
      typeof encoded !== "string" || encoded.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    return "A valid base64 attachment or dataUrl is required";
  }

  const metadata = [body.fileName, body.mimetype, file.fileName, file.name, file.mimetype, file.type];
  if (metadata.some((value) => value !== undefined && typeof value !== "string")) {
    return "Attachment file name and MIME type must be strings";
  }
  return null;
}

export function createGroupRouter({ requireAdmin, getConnectedSocket, buildMessagePayload }) {
  const router = express.Router();
  router.options("/groups", groupResponseHeaders, groupPreflight("GET"));
  router.options("/send/group", groupResponseHeaders, groupPreflight("POST"));

  router.get("/groups", groupResponseHeaders, requireAdmin, async (_req, res) => {
    const socket = getConnectedSocket();
    if (!socket) return fail(res, 503, "WhatsApp is not connected");

    try {
      const participating = await socket.groupFetchAllParticipating();
      if (socket !== getConnectedSocket()) return fail(res, 503, "WhatsApp connection changed");

      const groups = Object.values(participating)
        .filter((group) => groupJidPattern.test(group.id) && !group.isCommunity)
        .map((group) => ({
          jid: group.id,
          name: group.subject || group.id,
          participantCount: Number.isFinite(group.size) ? group.size : group.participants?.length ?? 0,
          isAdmin: accountIsAdmin(group, socket.user)
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.jid.localeCompare(b.jid));
      return res.json({ ok: true, groups });
    } catch {
      if (socket !== getConnectedSocket()) return fail(res, 503, "WhatsApp connection changed");
      return fail(res, 502, "Could not retrieve WhatsApp groups");
    }
  });

  router.post("/send/group", groupResponseHeaders, requireAdmin, parseGroupBody, async (req, res) => {
    const validationError = validateMessage(req.body);
    if (validationError) return fail(res, 400, validationError);

    const socket = getConnectedSocket();
    if (!socket) return fail(res, 503, "WhatsApp is not connected");
    const { jid, type, text } = req.body;

    let group;
    try {
      const participating = await socket.groupFetchAllParticipating();
      group = participating[jid];
      if (group?.announce && !group.isCommunity && accountIsAdmin(group, socket.user) === null) {
        // A targeted query may include account identifiers omitted from the list.
        group = await socket.groupMetadata(jid);
      }
    } catch (error) {
      if (socket !== getConnectedSocket()) return fail(res, 503, "WhatsApp connection changed");
      if ([403, 404].includes(error?.output?.statusCode)) {
        return fail(res, 403, "WhatsApp denied access to the group");
      }
      return fail(res, 502, "Could not verify WhatsApp group membership");
    }

    if (socket !== getConnectedSocket()) return fail(res, 503, "WhatsApp connection changed");
    if (!group || group.isCommunity) {
      return fail(res, 403, "The target must be a group chat the linked account belongs to");
    }
    if (group.announce && accountIsAdmin(group, socket.user) !== true) {
      return fail(res, 403, "Only group admins can post in this group");
    }

    try {
      const payload = await buildMessagePayload(type === "text" ? { type, text } : req.body);
      if (payload.error) return fail(res, 400, payload.error);
      if (socket !== getConnectedSocket()) return fail(res, 503, "WhatsApp connection changed");

      const sent = await socket.sendMessage(jid, payload.message);
      if (!sent?.key?.id) return fail(res, 502, "WhatsApp returned no message ID");
      return res.json({ ok: true, to: jid, type, messageId: sent.key.id });
    } catch (error) {
      if (socket !== getConnectedSocket()) return fail(res, 503, "WhatsApp connection changed during send");
      const status = error?.output?.statusCode;
      if ([401, 403, 404].includes(status)) return fail(res, 403, "WhatsApp denied posting to this group");
      if (status === 429) return fail(res, 429, "WhatsApp rate limited the send");
      return fail(res, 502, "Failed to send WhatsApp group message");
    }
  });
  return router;
}
