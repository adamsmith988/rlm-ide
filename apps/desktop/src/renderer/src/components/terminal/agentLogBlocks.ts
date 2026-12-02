/** Split AGENT log text into searchable blocks (non-interactive output only). */

export type AgentLogBlock = {
  id: string;
  kind: "code" | "output" | "text";
  text: string;
};

export function parseAgentLog(log: string): AgentLogBlock[] {
  if (!log.trim()) return [];
  const parts = log.split(/\n\n(?=\$ )/);
  const blocks: AgentLogBlock[] = [];
  for (let i = 0; i < parts.length; i++) {
    const chunk = parts[i]!;
    if (!chunk.trim()) continue;
    const kind: AgentLogBlock["kind"] = chunk.startsWith("$ ") || chunk.includes("\n$ ") ? "code" : i === 0 && !chunk.startsWith("$") ? "text" : "output";
    blocks.push({ id: `b${i}`, kind, text: chunk.replace(/^\n+/, "") });
  }
  return blocks;
}

export function filterAgentLogBlocks(blocks: AgentLogBlock[], query: string): AgentLogBlock[] {
  const q = query.trim().toLowerCase();
  if (!q) return blocks;
  return blocks.filter((b) => b.text.toLowerCase().includes(q));
}
