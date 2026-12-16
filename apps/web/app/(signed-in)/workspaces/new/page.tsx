import { NewWorkspaceForm } from "./new-workspace-form";

export default function NewWorkspacePage() {
  return (
    <main className="mx-auto flex max-w-sm flex-col gap-6 px-6 py-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">New workspace</h1>
        <p className="text-sm text-stone-600">You become its owner. Your other workspaces stay as they are.</p>
      </div>
      <NewWorkspaceForm />
    </main>
  );
}
