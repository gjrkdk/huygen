import { execFileSync } from "node:child_process";
import type { RequestListener } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { setDefaultCACertificates } from "node:tls";

export const listenerHosts = ["calendar.example", "elsewhere.example"];

function certificateFor(hosts: string[]) {
  const names = hosts.map((host) => `DNS:${host}`).join(",");
  const pem = execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=Huygen test", "-addext", `subjectAltName=${names}`, "-keyout", "-", "-out", "-"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  const start = pem.indexOf("-----BEGIN CERTIFICATE-----");
  return { key: pem.slice(0, start), cert: pem.slice(start) };
}

export async function startSecureListener(listener: RequestListener) {
  const certificate = certificateFor(listenerHosts);
  setDefaultCACertificates([certificate.cert]);
  const server = createServer(certificate, listener);
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  return {
    port: (server.address() as AddressInfo).port,
    close() {
      server.closeAllConnections();
      return new Promise((closed) => server.close(closed));
    },
  };
}
