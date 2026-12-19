import { useEffect, useState } from "react";
import { Copy, Loader2, RefreshCw, Send, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { WhatsAppPreview } from "@/components/whatsapp-preview";

type Group = {
  jid: string;
  name: string;
  participantCount: number;
  isAdmin: boolean | null;
};

type GroupResponse = { groups: Group[] };
type SendResponse = { messageId: string };
type Feedback = { message: string; error?: boolean };

async function groupApi<T>(
  baseUrl: string,
  token: string,
  path: "/groups" | "/send/group",
  signal: AbortSignal,
  payload?: { jid: string; type: "text"; text: string }
): Promise<T> {
  const url = new URL(baseUrl.trim());
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Enter a valid HTTP or HTTPS bot base URL in settings.");
  }
  url.pathname = url.pathname.replace(/\/$/, "") + path;

  const response = await fetch(url, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload ? { "Content-Type": "application/json" } : {})
    },
    body: payload ? JSON.stringify(payload) : undefined,
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    signal
  });
  const data = await response.json().catch(() => null);
  if (response.ok && data?.ok === true) return data;
  if (typeof data?.error === "string") throw new Error(data.error);
  throw new Error(`Unexpected bot response (HTTP ${response.status}). Check the bot URL and deployment.`);
}

function errorText(error: unknown, fallback: string) {
  if (error instanceof Error && error.name === "TimeoutError") return "The request timed out. " + fallback;
  if (error instanceof Error && !(error instanceof TypeError)) return error.message;
  return fallback;
}

export function GroupMessaging({ active, baseUrl, adminToken }: {
  active: boolean;
  baseUrl: string;
  adminToken: string;
}) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState("");
  const [jid, setJid] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<Feedback | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    if (!active || !adminToken) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setLoadError("");
      try {
        const result = await groupApi<GroupResponse>(baseUrl, adminToken, "/groups",
          AbortSignal.any([controller.signal, AbortSignal.timeout(65000)]));
        if (!Array.isArray(result.groups)) throw new Error("The bot returned an invalid group list.");
        if (controller.signal.aborted) return;
        setGroups(result.groups);
        setJid((previous) => result.groups.some((group) => group.jid === previous) ? previous : "");
      } catch (error) {
        if (controller.signal.aborted) return;
        setGroups(null);
        setLoadError(errorText(error, "Could not load groups. Check the bot URL and connection, then refresh."));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, adminToken, baseUrl, refresh]);

  const selected = groups?.find((group) => group.jid === jid);
  const search = query.trim().toLowerCase();
  const matches = groups?.filter((group) =>
    group.name.toLowerCase().includes(search) || group.jid.includes(search)
  ) ?? [];
  const options = selected && !matches.includes(selected) ? [selected, ...matches] : matches;

  async function copyJid() {
    try {
      await navigator.clipboard.writeText(jid);
      setCopyFeedback({ message: "Group JID copied." });
    } catch {
      setCopyFeedback({ message: "Could not copy. Select the JID above to copy it manually.", error: true });
    }
  }

  async function send() {
    if (!selected || !text.trim() || loading || sending) return;
    setSending(true);
    setSendFeedback(null);
    try {
      const { messageId } = await groupApi<SendResponse>(
        baseUrl, adminToken, "/send/group", AbortSignal.timeout(65000), { jid, type: "text", text }
      );
      setSendFeedback({ message: `Sent to ${selected.name}. Message ID ${messageId}` });
      setText("");
    } catch (error) {
      setSendFeedback({
        error: true,
        message: errorText(error, "Could not confirm the send. Check WhatsApp before sending again.")
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel formPanel" aria-labelledby="groupMessagingTitle">
      <div className="groupToolbar">
        <div className="panelTitle">
          <Users size={20} />
          <h2 id="groupMessagingTitle">Group Messaging</h2>
        </div>
        <Button
          variant="outline"
          disabled={!adminToken || loading || sending}
          onClick={() => {
            setLoading(true);
            setRefresh((value) => value + 1);
          }}
        >
          {loading ? <Loader2 className="spin" size={17} /> : <RefreshCw size={17} />}
          {loading ? "Loading groups…" : "Refresh groups"}
        </Button>
      </div>
      {!adminToken && <p className="hint">Enter the admin token to load WhatsApp groups.</p>}
      {loadError && <p className="groupError" role="alert">{loadError}</p>}
      <div className="formGrid">
        <div className="field">
          <Label htmlFor="groupSearch">Search groups</Label>
          <Input id="groupSearch" type="search" value={query} disabled={!groups?.length || sending}
            onChange={(event) => setQuery(event.target.value)} placeholder="Search by name or JID" />
        </div>
        <div className="field">
          <Label htmlFor="groupJid">Group</Label>
          <select id="groupJid" className="ui-input" value={selected?.jid ?? ""} disabled={!options.length || loading || sending}
            onChange={(event) => {
              setJid(event.target.value);
              setSendFeedback(null);
              setCopyFeedback(null);
            }}>
            <option value="">Select a group</option>
            {options.map((group) => <option key={group.jid} value={group.jid}>{group.name} · {group.jid}</option>)}
          </select>
        </div>
      </div>
      <div role="status" className="hint">
        {loading ? "Loading WhatsApp groups…" : groups?.length === 0 ? "No WhatsApp groups found."
          : groups && !matches.length ? "No groups match your search." : ""}
      </div>
      {selected && (
        <div className="groupToolbar">
          <div className="groupDetails">
            <strong>{selected.name}</strong>
            <code>{selected.jid}</code>
            <span className="hint">{selected.participantCount} participants{selected.isAdmin ? " · Admin" : ""}</span>
          </div>
          <Button variant="outline" onClick={copyJid}><Copy size={17} />Copy JID</Button>
        </div>
      )}
      {copyFeedback && <p className={copyFeedback.error ? "groupError" : "hint"} role="status">{copyFeedback.message}</p>}
      <div className="messageEditorWithPreview">
        <div className="field">
          <Label htmlFor="groupText">Message</Label>
          <Textarea id="groupText" value={text} disabled={sending} rows={4}
            onChange={(event) => {
              setText(event.target.value);
              setSendFeedback(null);
            }} />
        </div>
        <WhatsAppPreview text={text} splitMessages={false} />
      </div>
      <div className="buttonRow">
        <Button onClick={send} disabled={!selected || !text.trim() || loading || sending}>
          {sending ? <Loader2 className="spin" size={17} /> : <Send size={17} />}
          {sending ? "Sending…" : "Send to group"}
        </Button>
      </div>
      <div className="hint" role="status">{sending ? "Sending WhatsApp message…" : !sendFeedback?.error && sendFeedback?.message}</div>
      {sendFeedback?.error && <p className="groupError" role="alert">{sendFeedback.message}</p>}
    </section>
  );
}
