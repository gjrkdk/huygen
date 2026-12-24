import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const original = readFileSync("/home/worker/work/huygen/373/packages/api/test/icloud-calendar.ics", "utf8").replace(/\r?\n/g, "\r\n");
function changed(from, to) {
  const text = original.replace(from, to);
  if (text === original) throw new Error(`nothing replaced: ${from}`);
  return text;
}
export const feeds = {
  "/intact.ics": original,
  "/rrule.ics": changed("SUMMARY:Test gewoon\r\n", "SUMMARY:Test gewoon\r\nRRULE:FREQ=FOO\r\n"),
  "/colon.ics": changed("SUMMARY:Test vers", "SUMMARY Test vers"),
  "/page.ics": "<!doctype html><html><head><title>Sign in</title></head><body>This is a web page.</body></html>",
};
createServer((request, response) => {
  const text = feeds[request.url];
  response.writeHead(text ? 200 : 404, { "content-type": "text/calendar" });
  response.end(text ?? "");
}).listen(4373, "127.0.0.1");
