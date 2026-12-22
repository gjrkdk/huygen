const agentAccounts = ["claude", "copilot", "cursoragent"];

const agentTrailers = [
  /^co-authored-by:[^<\n]*<(?:noreply@anthropic\.com|noreply@openai\.com|cursoragent@cursor\.com|(?:\d+\+)?copilot@users\.noreply\.github\.com)>\s*$/im,
  /^made[- ]with:? cursor\s*$/im,
];

export function namesCodingAgent(message: string, authorLogins: string[]) {
  return authorLogins.some((login) => agentAccounts.includes(login.toLowerCase())) || agentTrailers.some((trailer) => trailer.test(message));
}
