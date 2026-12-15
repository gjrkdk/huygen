export function emailPreviewText(text: string, extraLine: string) {
  const line = extraLine.trim();
  if (line === "") return text;
  const closingStart = text.lastIndexOf("\n\n") + 2;
  return `${text.slice(0, closingStart)}${line}\n\n${text.slice(closingStart)}`;
}
