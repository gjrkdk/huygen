import { redirect } from "next/navigation";
import { serverClient } from "@/lib/api";

const timeOfDay = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });

export default async function StartPage() {
  const response = await (await serverClient()).v1.status.$get();
  if (!response.ok) redirect("/sign-in");
  const { databaseAnsweredAt } = await response.json();

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">Huygen</h1>
      <p className="text-lg text-stone-600">Open-source time tracking and invoicing.</p>
      <p className="text-sm text-stone-500">
        The database answered at <time dateTime={databaseAnsweredAt}>{timeOfDay.format(new Date(databaseAnsweredAt))} UTC</time>.
      </p>
    </main>
  );
}
