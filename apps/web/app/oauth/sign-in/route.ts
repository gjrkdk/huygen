import { getApi } from "@/lib/api";

export function GET(request: Request) {
  return getApi().fetch(request);
}
