import type { ReactNode } from "react";

export function splitQueuedMessage(text: string) {
  return text
    .split(/\s*\/br\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function renderWhatsAppFormatting(text: string): ReactNode[] {
  const pattern = /(```[\s\S]+?```|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let tokenIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text))) {
    const [token] = match;
    if (match.index > cursor) {
      nodes.push(text.slice(cursor, match.index));
    }

    const content = token.startsWith("```")
      ? token.slice(3, -3)
      : token.slice(1, -1);
    const key = `format-${tokenIndex++}`;

    if (token.startsWith("```")) {
      nodes.push(<code className="whatsappCodeBlock" key={key}>{content}</code>);
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key}>{content}</code>);
    } else if (token.startsWith("*")) {
      nodes.push(<strong key={key}>{content}</strong>);
    } else if (token.startsWith("_")) {
      nodes.push(<em key={key}>{content}</em>);
    } else {
      nodes.push(<s key={key}>{content}</s>);
    }

    cursor = match.index + token.length;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }

  return nodes;
}

export function WhatsAppPreview({
  text,
  height = null,
  splitMessages = true
}: {
  text: string;
  height?: number | null;
  splitMessages?: boolean;
}) {
  const previewParts = splitMessages ? splitQueuedMessage(text) : text.trim() ? [text] : [];

  return (
    <aside
      className="whatsappPreview"
      aria-label="WhatsApp formatted message preview"
      style={height ? { height } : undefined}
    >
      <div className="whatsappPreviewHeader">
        <strong>WhatsApp preview</strong>
        <span>Formatting</span>
      </div>
      <div className="whatsappPreviewChat">
        {previewParts.length ? (
          previewParts.map((part, index) => (
            <div className="whatsappPreviewBubble" key={`preview-${index}`}>
              {previewParts.length > 1 ? (
                <span className="whatsappPreviewPartLabel">Message {index + 1}</span>
              ) : null}
              <div className="whatsappPreviewText">{renderWhatsAppFormatting(part)}</div>
              <span className="whatsappPreviewTime">now</span>
            </div>
          ))
        ) : (
          <p className="whatsappPreviewEmpty">Your message preview will appear here.</p>
        )}
      </div>
      <p className="whatsappPreviewNote">
        Uses *bold*, _italic_, ~strikethrough~, and backticks for monospace.
      </p>
    </aside>
  );
}
