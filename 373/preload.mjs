import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

const host = "calendar.example.test";
const lookup = dns.promises.lookup;
dns.promises.lookup = async (name, options) => (name === host ? [{ address: "93.184.216.34", family: 4 }] : lookup(name, options));
const get = https.get;
https.get = (options, answered) =>
  options?.hostname === host
    ? http.get({ host: "127.0.0.1", port: 4373, path: options.path, headers: options.headers, signal: options.signal }, answered)
    : get(options, answered);
syncBuiltinESMExports();
