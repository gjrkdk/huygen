import { redirect } from "next/navigation";
import { startPath } from "@/lib/return-path";

export default function StartPage() {
  redirect(startPath);
}
