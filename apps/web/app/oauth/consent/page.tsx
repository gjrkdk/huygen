import { serverClient } from "@/lib/api";
import { redirectToSignIn } from "@/lib/sign-in";
import { ConsentForm } from "./consent-form";

const incomplete = "This request to connect an app is not complete. Start connecting it again from the app.";

function CannotConnect({ reason }: { reason: string }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold tracking-tight">This app cannot connect</h1>
      <p role="alert" className="text-sm text-red-700">
        {reason}
      </p>
    </main>
  );
}

export default async function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  const clientId = (await searchParams).client_id;
  if (typeof clientId !== "string" || clientId === "") return <CannotConnect reason={incomplete} />;
  const response = await (await serverClient()).v1.oauth.consent.$get({ query: { client_id: clientId } });
  if (response.status === 404) return <CannotConnect reason={(await response.json()).error} />;
  if (!response.ok) return redirectToSignIn();
  const { app, workspace } = await response.json();
  return <ConsentForm app={app} workspaceName={workspace.name} />;
}
