import api from "../api/axios.js";
import { saveBlob } from "./download.js";
import { dayKey } from "./format.js";

export const MAX_UPLOAD_MB = 50; // also set on the server (services/backup/format.js)

const fileName = (d = new Date()) => {
  const time = [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, "0")).join("");
  return `gym-membership-system-${dayKey(d)}-${time}.jsonl.gz`;
};

/** Saves a backup of how things are now, named after this device's time. */
export async function downloadBackup(password) {
  let blob;
  try {
    ({ data: blob } = await api.post("/backup/download", { password }, { responseType: "blob" }));
  } catch (e) {
    // The reason is JSON, but everything in this request arrives as a file.
    if (e.response?.data instanceof Blob) {
      e.response.data = await e.response.data.text().then(JSON.parse).catch(() => null);
    }
    throw e;
  }
  saveBlob(blob, fileName());
  return { tooLarge: blob.size > MAX_UPLOAD_MB * 1024 * 1024 };
}
