import type { ChatEvent, DisplayItem } from './types';

/**
 * Pure reducer mapping stream events onto the transcript. Used by both
 * the main process (persistence) and the renderer (live UI) so the two
 * never drift.
 */
export function applyEventToDisplay(display: DisplayItem[], event: ChatEvent): DisplayItem[] {
  switch (event.type) {
    case 'assistant-start':
      return [...display, { kind: 'assistant', id: event.itemId, text: '' }];
    case 'text-delta':
      return display.map((i) =>
        i.id === event.itemId && i.kind === 'assistant' ? { ...i, text: i.text + event.text } : i
      );
    case 'reasoning-delta':
      return display.map((i) =>
        i.id === event.itemId && i.kind === 'assistant'
          ? { ...i, reasoning: (i.reasoning ?? '') + event.text }
          : i
      );
    case 'tool-start':
      return [
        ...display,
        { kind: 'tool', id: event.itemId, name: event.name, args: event.args, status: 'running' }
      ];
    case 'tool-end':
      return display.map((i) =>
        i.id === event.itemId && i.kind === 'tool'
          ? {
              ...i,
              status: event.status,
              summary: event.summary,
              output: event.output,
              images: event.images
            }
          : i
      );
    case 'note':
      return [...display, { kind: 'note', id: event.itemId, text: event.text }];
    case 'error':
      return [...display, { kind: 'note', id: `err-${display.length}`, text: `出错了：${event.message}` }];
    case 'aborted':
      return [...display, { kind: 'note', id: `abort-${display.length}`, text: '已停止本次运行' }];
    default:
      return display;
  }
}
