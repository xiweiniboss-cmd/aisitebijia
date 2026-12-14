export const imageLimit = 5 * 1024 * 1024;
export const imageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export async function validChatImage(file: File) {
  if (!file.size || file.size > imageLimit || !imageTypes.includes(file.type)) return false;
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  switch (file.type) {
    case "image/png": return header.startsWith("\x89PNG\r\n\x1a\n");
    case "image/jpeg": return header.startsWith("\xff\xd8\xff");
    case "image/gif": return header.startsWith("GIF89a") || header.startsWith("GIF87a");
    case "image/webp": return header.startsWith("RIFF") && header.slice(8) === "WEBP";
    default: return false;
  }
}
