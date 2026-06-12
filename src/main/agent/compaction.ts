import type { AgentMessage, LLMProvider } from './types';
import { estimateMessagesTokens, estimateTokens } from './types';

/**
 * Context compaction: when the conversation outgrows ~70% of the model's
 * context budget, summarize everything except the recent tail into one
 * compact brief. This invalidates the prompt cache once, then the new
 * (shorter) prefix becomes the cached prefix again — far cheaper than
 * shipping a bloated history every turn or dying on context overflow.
 */
const KEEP_TAIL = 6;

export function needsCompaction(messages: AgentMessage[], contextLimit: number): boolean {
  return (
    messages.length > KEEP_TAIL + 4 &&
    estimateMessagesTokens(messages) > contextLimit * 0.7
  );
}

export async function compact(
  provider: LLMProvider,
  messages: AgentMessage[],
  maxOutputTokens: number,
  signal: AbortSignal
): Promise<AgentMessage[]> {
  const cut = findCleanCut(messages, messages.length - KEEP_TAIL);
  if (cut <= 0) return messages;

  const head = messages.slice(0, cut);
  const tail = messages.slice(cut);

  const transcript = head
    .map((m) => {
      if (m.role === 'user') return `[user] ${m.content}`;
      if (m.role === 'assistant') {
        const calls = (m.toolCalls ?? []).map((t) => `${t.name}(${JSON.stringify(t.args).slice(0, 200)})`);
        return `[assistant] ${m.content}${calls.length ? `\n[tool calls] ${calls.join('; ')}` : ''}`;
      }
      return `[tool ${m.name}] ${m.content.slice(0, 400)}`;
    })
    .join('\n')
    .slice(0, 200_000);

  const result = await provider.chat({
    system:
      'You compress agent-session history. Produce a dense factual brief that lets the agent continue seamlessly. Include: the original task and acceptance criteria; key facts learned about the codebase (paths, conventions, APIs); every file changed and how; what was verified; current state and immediate next steps. Use terse bullet points. No preamble.',
    messages: [{ role: 'user', content: `Compress this session history:\n\n${transcript}` }],
    tools: [],
    maxOutputTokens: Math.min(maxOutputTokens, 2048),
    signal,
    handlers: { onText: () => {}, onReasoning: () => {} }
  });

  const summary: AgentMessage = {
    role: 'user',
    content: `[Earlier conversation was compacted. Summary of everything before this point:]\n${result.text}`
  };
  return [summary, ...tail];
}

/**
 * A cut is clean when it doesn't separate an assistant tool-call message
 * from its tool results (providers reject orphaned tool results).
 */
function findCleanCut(messages: AgentMessage[], target: number): number {
  let cut = Math.max(0, target);
  while (cut < messages.length && messages[cut].role === 'tool') cut++;
  return cut;
}

export { estimateTokens };
