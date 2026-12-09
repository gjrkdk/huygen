export const askedPathHeader = "x-huygen-asked-path";

const startPath = "/time";
const thisSite = "http://this-site.invalid";

export function returnPath(next: string | null | undefined) {
  if (!next?.startsWith("/")) return startPath;
  const url = new URL(next, thisSite);
  if (url.origin !== thisSite) return startPath;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function withReturnPath(path: string, next: string | null | undefined) {
  return next ? `${path}?${new URLSearchParams({ next })}` : path;
}
