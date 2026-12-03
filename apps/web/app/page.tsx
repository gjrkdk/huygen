import { serverClient } from "@/lib/api";

export const dynamic = "force-dynamic";

const timeOfDay = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });

export default async function StartPage() {
  const response = await serverClient().v1.status.$get();
  const { databaseAnsweredAt } = await response.json();

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-4xl font-semibold tracking-tight">Huygen</h1>
      <p className="text-lg text-stone-600">Open-source time tracking and invoicing.</p>
      <p className="text-sm text-stone-500">
        The database answered at <time dateTime={databaseAnsweredAt}>{timeOfDay.format(new Date(databaseAnsweredAt))} UTC</time>.
      </p>
    </main>
  );
}
