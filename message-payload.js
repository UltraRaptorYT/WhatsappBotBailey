function getFileNameFromUrl(url) {
  try {
    const pathname = new URL(url).pathname;
    const fileName = pathname.split("/").filter(Boolean).pop();
    return fileName ? decodeURIComponent(fileName) : null;
  } catch (_error) {
    return null;
  }
}

function extensionToMimeType(fileName) {
  const extension = fileName?.split(".").pop()?.toLowerCase();
  const mimeTypes = {
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    txt: "text/plain",
    csv: "text/csv",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    zip: "application/zip"
  };

  return mimeTypes[extension] || null;
}

function parseFileBody(body) {
  const file = body.file || {};
  const dataUrl = body.dataUrl || file.dataUrl;
  const base64 = body.base64 || file.base64;
  const fileName = body.fileName || file.fileName || file.name;
  let mimetype = body.mimetype || file.mimetype || file.type || extensionToMimeType(fileName);
  let rawBase64 = base64;

  if (dataUrl) {
    const match = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/);

    if (!match) {
      return { error: "Invalid dataUrl" };
    }

    mimetype = mimetype || match[1];
    rawBase64 = match[2];
  }

  if (!rawBase64) {
    return null;
  }

  return {
    buffer: Buffer.from(String(rawBase64), "base64"),
    fileName: fileName || "upload",
    mimetype: mimetype || "application/octet-stream"
  };
}

async function getUrlMetadata(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: controller.signal
    });
    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
    const disposition = response.headers.get("content-disposition") || "";
    const fileNameMatch = disposition.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)/i);
    const headerFileName = fileNameMatch?.[1]
      ? decodeURIComponent(fileNameMatch[1].replace(/"/g, ""))
      : null;

    return {
      mimetype: contentType || null,
      fileName: headerFileName || getFileNameFromUrl(response.url || url)
    };
  } catch (error) {
    console.error(`Could not read URL metadata for ${url}:`, error.message);
    return {
      mimetype: null,
      fileName: getFileNameFromUrl(url)
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function buildMessagePayload(body) {
  const captionText = body.text ?? body.caption;
  const uploadedFile = parseFileBody(body);

  if (uploadedFile?.error) {
    return { error: uploadedFile.error };
  }

  const metadata = body.url ? await getUrlMetadata(String(body.url)) : {};
  const inferredMimeType =
    uploadedFile?.mimetype ||
    body.mimetype ||
    metadata.mimetype ||
    extensionToMimeType(metadata.fileName);
  const type =
    body.type ||
    (inferredMimeType?.startsWith("image/") && (body.url || uploadedFile) ? "image" : null) ||
    (body.url || uploadedFile ? "document" : "text");

  if (type === "text" || (!type && body.text)) {
    if (!body.text) {
      return { error: "Missing text" };
    }

    return {
      message: { text: String(body.text) },
      messageType: "text",
      responseText: String(body.text)
    };
  }

  if (type === "image") {
    if (!body.url && !uploadedFile) {
      return { error: "Missing image url or file" };
    }

    return {
      message: {
        image: uploadedFile ? uploadedFile.buffer : { url: String(body.url) },
        mimetype: inferredMimeType || undefined,
        caption: captionText ? String(captionText) : undefined
      },
      messageType: "image",
      responseText: captionText ? String(captionText) : ""
    };
  }

  if (type === "document") {
    if (!body.url && !uploadedFile) {
      return { error: "Missing document url or file" };
    }

    const fileName = uploadedFile?.fileName || body.fileName || metadata.fileName || "document";
    const mimetype = inferredMimeType || "application/octet-stream";

    return {
      message: {
        document: uploadedFile ? uploadedFile.buffer : { url: String(body.url) },
        fileName: String(fileName),
        mimetype: String(mimetype),
        caption: captionText ? String(captionText) : undefined
      },
      messageType: "document",
      responseText: captionText ? String(captionText) : ""
    };
  }

  return { error: "Unsupported message type" };
}
