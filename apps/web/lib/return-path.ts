export const askedPathHeader = "x-huygen-asked-path";

export const startPath = "/time";

const sameOriginProbe = "http://this-site.invalid";

export function askedPath(next: string | string[] | undefined) {
  return typeof next === "string" ? next : undefined;
}

export function returnPath(asked: string | undefined) {
  if (!asked?.startsWith("/")) return startPath;
  const url = new URL(asked, sameOriginProbe);
  if (url.origin !== sameOriginProbe || url.pathname.startsWith("//")) return startPath;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function withReturnPath(path: string, asked: string | null | undefined) {
  return asked ? `${path}?${new URLSearchParams({ next: asked })}` : path;
}
