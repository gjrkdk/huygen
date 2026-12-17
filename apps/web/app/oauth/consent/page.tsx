import { serverClient } from "@/lib/api";
import { refusalOf } from "@/lib/refusal";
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

function hostOf(redirectUri: string | string[] | undefined) {
  if (typeof redirectUri !== "string" || !URL.canParse(redirectUri)) return undefined;
  return new URL(redirectUri).host || new URL(redirectUri).protocol;
}

export default async function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  const { client_id: clientId, redirect_uri: redirectUri } = await searchParams;
  const returnsTo = hostOf(redirectUri);
  if (typeof clientId !== "string" || clientId === "" || !returnsTo) return <CannotConnect reason={incomplete} />;
  const response = await (await serverClient()).v1.oauth.consent.$get({ query: { client_id: clientId } });
  if (response.status === 404) return <CannotConnect reason={(await response.json()).error} />;
  const refusal = await refusalOf(response);
  if (refusal) return <CannotConnect reason={refusal} />;
  if ((response.status as number) === 401) return redirectToSignIn();
  if (!response.ok) return <CannotConnect reason={incomplete} />;
  const { app, workspace } = await response.json();
  return <ConsentForm app={app} workspaceName={workspace.name} returnsTo={returnsTo} />;
}
