const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function suggestedWorktreeName(ticketId: string, title: string) {
  return [slug(ticketId), slug(title)].filter(Boolean).join("-").slice(0, 200).replace(/-$/, "");
}

export function taskWorktreePrompt(task: { ticketId: string; title: string; description: string }) {
  return [`Work on ${task.ticketId}: ${task.title}`, task.description.trim()].filter(Boolean).join("\n\n");
}
