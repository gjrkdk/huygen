"use client";

import type { ActivityConnection } from "@huygen/api";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ActivityConnectionTexts } from "@/lib/activity-connection-texts";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";

const buttonClass =
  "self-start rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

type GitHubConnection = Extract<ActivityConnection, { provider: "github" }>;

function Installations({ installations, texts }: { installations: GitHubConnection["installations"]; texts: ActivityConnectionTexts }) {
  if (installations === null) return <p className="text-sm text-stone-600">{texts.installationsUnavailable}</p>;
  if (installations.length === 0) return <p className="text-sm text-stone-600">{texts.installedNowhere}</p>;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p>{texts.installedOn}</p>
      <ul className="flex flex-col gap-1">
        {installations.map(({ account, repositories }) => (
          <li key={account}>
            <span className="font-medium">{account}</span> ({texts.repositories[repositories]})
          </li>
        ))}
      </ul>
    </div>
  );
}

function InstalledApp({ connection: { installations, installUrl }, texts }: { connection: GitHubConnection; texts: ActivityConnectionTexts }) {
  return (
    <>
      <Installations installations={installations} texts={texts} />
      <p className="text-sm text-stone-600">
        <a href={installUrl} className="font-medium text-stone-900 underline">
          {texts.install}
        </a>
        . {texts.ownerInstalls}
      </p>
    </>
  );
}

function Connection({ connection, texts }: { connection: ActivityConnection; texts: ActivityConnectionTexts }) {
  const { provider, status } = connection;
  const ofProvider = texts.providers[provider];
  const problem = useFormProblem([]);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function connect() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["activity-connections"][":provider"].$post({ param: { provider } });
      if (response.ok) {
        window.location.assign((await response.json()).redirectTo);
        return;
      }
      await problem.report(response, ofProvider.connectFailed);
    } catch {
      problem.fail(ofProvider.connectFailed);
    }
    setBusy(false);
  }

  async function disconnect() {
    setBusy(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile["activity-connections"][":provider"].$delete({ param: { provider } });
      if (response.ok) router.refresh();
      else await problem.report(response, ofProvider.disconnectFailed);
    } catch {
      problem.fail(ofProvider.disconnectFailed);
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {problem.formError}
      <p className="text-sm">
        <span className="font-medium">{ofProvider.name}:</span> {texts.statuses[status]}
      </p>
      {provider === "github" && status === "connected" && <InstalledApp connection={connection} texts={texts} />}
      {status !== "connected" && (
        <button type="button" onClick={connect} disabled={busy} className={buttonClass}>
          {status === "disconnected" ? ofProvider.connectAgain : ofProvider.connect}
        </button>
      )}
      {status !== "not_connected" && (
        <>
          <button type="button" onClick={disconnect} disabled={busy} className={buttonClass}>
            {ofProvider.disconnect}
          </button>
          <p className="text-sm text-stone-600">{ofProvider.whatDisconnectingDoes}</p>
        </>
      )}
    </div>
  );
}

export function ActivityConnections({ connections, texts }: { connections: ActivityConnection[]; texts: ActivityConnectionTexts }) {
  return (
    <section aria-labelledby="activity" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="activity" className="text-lg font-semibold tracking-tight">
        {texts.heading}
      </h2>
      <p className="text-sm text-stone-600">{texts.explanation}</p>
      {texts.problem && (
        <p role="alert" className="text-sm text-red-700">
          {texts.problem}
        </p>
      )}
      {connections.map((connection) => (
        <Connection key={connection.provider} connection={connection} texts={texts} />
      ))}
    </section>
  );
}
