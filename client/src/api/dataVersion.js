// Every answer of the server says which restored backup its data comes from. When
// that changes, everything this device has loaded or saved is out of date: drop
// the saved copies and load the page again.
const KEY = "dataVersion";

let current = localStorage.getItem(KEY);
let held = false;

export function reloadEverything() {
  const reload = () => window.location.reload();
  if (!("caches" in window)) return reload();
  return caches.delete("fitzone-api").then(reload, reload);
}

export function watchDataVersion(response) {
  const version = response?.headers?.["x-data-version"];
  // Answers saved by the service worker are from before, not from now.
  if (!version || response.headers["x-saved-copy"] || version === current) return;
  const known = current !== null;
  current = version;
  localStorage.setItem(KEY, version); // first, so that the page reloads only once
  if (known && !held) reloadEverything();
}

/** The admin who restores a backup first sees the result; that dialog reloads the page itself. */
export const holdReload = (hold) => {
  held = hold;
};
