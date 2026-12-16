import type { ReactNode } from "react";

interface ApiResponse {
  status: number;
  json(): Promise<unknown>;
}

export async function refusalOf(response: ApiResponse) {
  if (response.status !== 403) return null;
  const { error } = (await response.json()) as { error: string };
  return error;
}

export function Refusal({ title, message, children }: { title: string; message: string; children?: ReactNode }) {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-12">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p role="alert" className="text-sm text-stone-600">
          {message}
        </p>
      </div>
      {children}
    </main>
  );
}
