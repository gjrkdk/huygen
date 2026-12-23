import { BlockList, isIPv4, isIPv6 } from "node:net";

const specialIPv4Networks: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const specialNetworksInGlobalIPv6: [string, number][] = [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
];

const mappedOrNat64Address = /^\[(?:::ffff|64:ff9b:):([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/;

function networks(family: "ipv4" | "ipv6", subnets: [string, number][]) {
  const list = new BlockList();
  for (const [network, prefix] of subnets) list.addSubnet(network, prefix, family);
  return list;
}

const specialIPv4 = networks("ipv4", specialIPv4Networks);
const globalIPv6 = networks("ipv6", [["2000::", 3]]);
const specialIPv6 = networks("ipv6", specialNetworksInGlobalIPv6);

function embeddedIPv4(address: string) {
  const groups = mappedOrNat64Address.exec(new URL(`http://[${address}]`).hostname)?.slice(1);
  return groups
    ?.map((group) => Number.parseInt(group, 16))
    .flatMap((group) => [group >> 8, group & 0xff])
    .join(".");
}

export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) return !specialIPv4.check(address, "ipv4");
  if (!isIPv6(address) || address.includes("%")) return false;
  const embedded = embeddedIPv4(address);
  if (embedded) return isPublicAddress(embedded);
  return globalIPv6.check(address, "ipv6") && !specialIPv6.check(address, "ipv6");
}
