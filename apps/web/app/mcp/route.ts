import { getApi } from "@/lib/api";

function handle(request: Request) {
  return getApi().fetch(request);
}

export { handle as DELETE, handle as GET, handle as HEAD, handle as POST };
