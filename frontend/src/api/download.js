import { api } from "./client.js";

export function saveFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Files need the login token, so they are fetched here and then handed to the browser
export async function download(path, filename) {
  const res = await api(path, { raw: true });
  const sent = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  saveFile(await res.blob(), sent ?? filename);
}
