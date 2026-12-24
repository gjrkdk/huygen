"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { browserClient } from "@/lib/browser-api";
import { useFormProblem } from "@/lib/form-problem";
import { LocalMoment } from "@/lib/local-moment";
import type { MachineTexts } from "@/lib/machine-texts";

interface Machine {
  id: string;
  name: string;
  typesPrompts: boolean;
  addedAt: string;
  lastReportedAt: string | null;
  revokedAt: string | null;
}

interface MachineDetails {
  name: string;
  typesPrompts: boolean;
}

interface ShownToken {
  name: string;
  token: string;
}

const fieldNames = ["name"] as const;

const installCommand = "/plugin install huygen --marketplace gjrkdk/huygen";
const shellCommands = ["claude plugin marketplace add gjrkdk/huygen", "claude plugin install huygen@huygen"];

const buttonClass =
  "rounded-md border border-stone-300 px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60";

const codeClass = "block overflow-x-auto rounded-md bg-stone-100 px-3 py-2 font-mono text-sm text-stone-900";

function detailsIn(form: HTMLFormElement): MachineDetails {
  const values = new FormData(form);
  return { name: String(values.get("name") ?? ""), typesPrompts: values.get("typesPrompts") === "on" };
}

interface MachineFormProps {
  label: string;
  texts: MachineTexts;
  machine?: MachineDetails;
  submitText: string;
  failure: string;
  submit: (details: MachineDetails) => Promise<Response>;
  onDone: (response: Response) => Promise<void> | void;
  children?: ReactNode;
}

function MachineForm({ label, texts, machine, submitText, failure, submit, onDone, children }: MachineFormProps) {
  const id = useId();
  const problem = useFormProblem(fieldNames);
  const [submitting, setSubmitting] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSubmitting(true);
    problem.clear();
    try {
      const response = await submit(detailsIn(form));
      if (response.ok) {
        form.reset();
        await onDone(response);
      } else {
        await problem.report(response, failure);
      }
    } catch {
      problem.fail(failure);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form aria-label={label} onSubmit={send} className="flex flex-col gap-3">
      <label htmlFor={`${id}-name`} className="text-sm font-medium">
        {texts.name}
      </label>
      <input
        id={`${id}-name`}
        name="name"
        defaultValue={machine?.name}
        autoComplete="off"
        className="rounded-md border border-stone-300 px-3 py-2 text-sm"
        {...problem.describedBy("name")}
      />
      {problem.fieldError("name")}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="typesPrompts"
          defaultChecked={machine?.typesPrompts ?? true}
          aria-describedby={`${id}-types-prompts`}
          className="mt-0.5"
        />
        {texts.typesPrompts}
      </label>
      <p id={`${id}-types-prompts`} className="text-sm text-stone-600">
        {texts.typesPromptsExplanation}
      </p>
      {problem.formError}
      <div className="flex gap-2">
        <button type="submit" disabled={submitting} className={buttonClass}>
          {submitText}
        </button>
        {children}
      </div>
    </form>
  );
}

function RevokeMachine({ machine, texts, onClose }: { machine: Machine; texts: MachineTexts; onClose: () => void }) {
  const router = useRouter();
  const problem = useFormProblem([]);
  const [revoking, setRevoking] = useState(false);

  async function revoke() {
    setRevoking(true);
    problem.clear();
    try {
      const response = await browserClient().v1.profile.machines[":id"].token.$delete({ param: { id: machine.id } });
      if (response.ok) {
        onClose();
        router.refresh();
      } else {
        await problem.report(response, texts.revokeFailed);
      }
    } catch {
      problem.fail(texts.revokeFailed);
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-stone-900">{texts.revokeExplanation}</p>
      {problem.formError}
      <div className="flex gap-2">
        <button type="button" disabled={revoking} onClick={onClose} className={buttonClass}>
          {texts.cancel}
        </button>
        <button type="button" disabled={revoking} onClick={revoke} className={buttonClass}>
          {texts.revokeForGood}
        </button>
      </div>
    </div>
  );
}

function MachineItem({ machine, texts }: { machine: Machine; texts: MachineTexts }) {
  const router = useRouter();
  const [open, setOpen] = useState<"change" | "revoke" | null>(null);
  const close = () => setOpen(null);

  return (
    <li aria-label={machine.name} className="flex flex-col gap-3 py-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5 text-sm">
          <span className="font-medium break-words text-stone-900">{machine.name}</span>
          <span className="text-stone-600">{machine.typesPrompts ? texts.typesPrompts : texts.doesNotTypePrompts}</span>
          <span className="text-stone-500">
            {texts.added} <LocalMoment at={machine.addedAt} locale={texts.dateLocale} />
          </span>
          <span className="text-stone-500">
            {machine.lastReportedAt ? (
              <>
                {texts.lastReported} <LocalMoment at={machine.lastReportedAt} locale={texts.dateLocale} />
              </>
            ) : (
              texts.neverReported
            )}
          </span>
          {machine.revokedAt && (
            <span className="font-medium text-stone-900">
              {texts.revoked} <LocalMoment at={machine.revokedAt} locale={texts.dateLocale} />
            </span>
          )}
        </div>
        {open === null && (
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => setOpen("change")} aria-label={`${texts.change}: ${machine.name}`} className={buttonClass}>
              {texts.change}
            </button>
            {!machine.revokedAt && (
              <button type="button" onClick={() => setOpen("revoke")} aria-label={`${texts.revoke}: ${machine.name}`} className={buttonClass}>
                {texts.revoke}
              </button>
            )}
          </div>
        )}
      </div>
      {open === "change" && (
        <MachineForm
          label={`${texts.change}: ${machine.name}`}
          texts={texts}
          machine={machine}
          submitText={texts.save}
          failure={texts.changeFailed}
          submit={(json) => browserClient().v1.profile.machines[":id"].$put({ param: { id: machine.id }, json })}
          onDone={() => {
            close();
            router.refresh();
          }}
        >
          <button type="button" onClick={close} className={buttonClass}>
            {texts.cancel}
          </button>
        </MachineForm>
      )}
      {open === "revoke" && <RevokeMachine machine={machine} texts={texts} onClose={close} />}
    </li>
  );
}

function TokenOnce({ shown: { name, token }, texts, onCopied }: { shown: ShownToken; texts: MachineTexts; onCopied: () => void }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md border border-stone-300 p-3">
      <p className="text-sm font-medium text-stone-900">
        {texts.tokenOf} {name}
      </p>
      <code className={codeClass}>{token}</code>
      <p className="text-sm text-stone-600">{texts.tokenShownOnce}</p>
      <button type="button" onClick={onCopied} className={`${buttonClass} self-start`}>
        {texts.copied}
      </button>
    </div>
  );
}

function InstallPlugin({ address, texts: { install, installSteps } }: { address: string; texts: MachineTexts }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <h3 className="font-medium text-stone-900">{install}</h3>
      <p className="text-stone-600">{installSteps.command}</p>
      <code className={codeClass}>{installCommand}</code>
      <p className="text-stone-600">{installSteps.options}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-stone-900">
        <li>
          {installSteps.address}: <code className="font-mono break-all">{address}</code>
        </li>
        <li>
          {installSteps.token}: {installSteps.tokenOfMachine}
        </li>
      </ul>
      <p className="text-stone-600">{installSteps.restart}</p>
      <p className="text-stone-600">{installSteps.server}</p>
      <code className={`${codeClass} whitespace-pre`}>{shellCommands.join("\n")}</code>
      <p className="text-stone-600">{installSteps.variables}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-stone-900">
        <li>
          <code className="font-mono break-all">HUYGEN_ADDRESS={address}</code>
        </li>
        <li>
          <code className="font-mono">HUYGEN_TOKEN</code>: {installSteps.tokenOfMachine}
        </li>
      </ul>
    </div>
  );
}

export function Machines({ machines, address, texts }: { machines: Machine[]; address: string; texts: MachineTexts }) {
  const router = useRouter();
  const [shown, setShown] = useState<ShownToken | null>(null);

  return (
    <section aria-labelledby="machines" className="flex flex-col gap-3 border-t border-stone-200 pt-6">
      <h2 id="machines" className="text-lg font-semibold tracking-tight">
        {texts.heading}
      </h2>
      <p className="text-sm text-stone-600">{texts.explanation}</p>
      {machines.length > 0 && (
        <ul className="flex flex-col divide-y divide-stone-200">
          {machines.map((machine) => (
            <MachineItem key={machine.id} machine={machine} texts={texts} />
          ))}
        </ul>
      )}
      {shown ? (
        <TokenOnce shown={shown} texts={texts} onCopied={() => setShown(null)} />
      ) : (
        <MachineForm
          label={texts.add}
          texts={texts}
          submitText={texts.add}
          failure={texts.addFailed}
          submit={(json) => browserClient().v1.profile.machines.$post({ json })}
          onDone={async (response) => {
            const { machine, token } = (await response.json()) as { machine: Machine; token: string };
            setShown({ name: machine.name, token });
            router.refresh();
          }}
        />
      )}
      <InstallPlugin address={address} texts={texts} />
    </section>
  );
}
