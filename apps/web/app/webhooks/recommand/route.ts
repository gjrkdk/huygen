import { getApi } from "@/lib/api";

export function POST(request: Request) {
  return getApi().fetch(request);
}
