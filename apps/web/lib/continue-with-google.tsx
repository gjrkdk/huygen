"use client";

export const googleUnreachable = "Huygen could not start signing in with Google. Try again.";

export async function goToGoogle(response: Response) {
  if (!response.ok) return false;
  const { redirectTo } = (await response.json()) as { redirectTo: string };
  window.location.assign(redirectTo);
  return true;
}

export function ContinueWithGoogle({ label = "Continue with Google", onClick, disabled }: { label?: string; onClick: () => void; disabled: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-center text-sm text-stone-500">or</p>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-900 hover:bg-stone-100 disabled:opacity-60"
      >
        {label}
      </button>
    </div>
  );
}

export function GoogleProblem({ message }: { message: string | undefined }) {
  return (
    message && (
      <p role="alert" className="text-sm text-red-700">
        {message}
      </p>
    )
  );
}
