import type { E2EPage } from '@stencil/playwright';

type ClipboardAction = {
  type: 'copy' | 'cut' | 'paste';
  text?: string;
  html?: string;
  waitForWrite?: boolean;
  requirePreventDefaultBeforeWrite?: boolean;
};

async function runClipboardAction(
  page: E2EPage,
  action: ClipboardAction,
) {
  return page.evaluate(async (currentAction) => {
    class DataTransferStub {
      data: Record<string, string> = {};
      types: string[] = [];
      writeCount = 0;
      constructor(private readonly event: Event) {}

      setData(type: string, value: string) {
        this.writeCount++;
        if (
          currentAction.requirePreventDefaultBeforeWrite &&
          (!this.event.defaultPrevented || this.event.eventPhase === Event.NONE)
        ) {
          throw new DOMException(
            'Modifications are not allowed for this document',
            'NoModificationAllowedError',
          );
        }
        this.data[type] = value;
        if (type === 'text/plain') {
          this.data.text = value;
        }
        if (type === 'text') {
          this.data['text/plain'] = value;
        }
        if (!this.types.includes(type)) {
          this.types.push(type);
        }
        if (type === 'text/plain' && !this.types.includes('text')) {
          this.types.push('text');
        }
      }

      getData(type: string) {
        if (type === 'text') {
          return this.data.text ?? this.data['text/plain'] ?? '';
        }
        if (type === 'text/plain') {
          return this.data['text/plain'] ?? this.data.text ?? '';
        }
        return this.data[type] ?? '';
      }
    }

    const event = new Event(currentAction.type, {
      bubbles: true,
      cancelable: true,
    }) as Event & { clipboardData?: DataTransferStub };
    const clipboardData = new DataTransferStub(event);
    if (currentAction.type === 'paste') {
      if (currentAction.text) {
        clipboardData.setData('text/plain', currentAction.text);
      }
      if (currentAction.html) {
        clipboardData.setData('text/html', currentAction.html);
      }
    }
    Object.defineProperty(event, 'clipboardData', {
      value: clipboardData,
      configurable: true,
    });

    document.dispatchEvent(event);

    if (currentAction.waitForWrite) {
      await Promise.resolve();
      await new Promise((resolve) =>
        requestAnimationFrame(() => resolve(undefined)),
      );
    }
    return {
      text: clipboardData.getData('text/plain'),
      writeCount: clipboardData.writeCount,
    };
  }, action);
}

export async function dispatchClipboardEvent(
  page: E2EPage,
  type: 'copy' | 'cut' | 'paste',
  text = '',
  html = '',
): Promise<void> {
  await runClipboardAction(page, { type, text, html });
  await page.waitForChanges();
}

export async function getCopiedText(page: E2EPage): Promise<string> {
  const result = await runClipboardAction(page, {
    type: 'copy',
    waitForWrite: true,
  });
  return result.text;
}

/**
 * Dispatches a synthetic cut event and returns the text that RevoGrid writes to
 * the event clipboard payload before the cut clear operation is applied.
 */
export async function getCutText(page: E2EPage): Promise<string> {
  return (await getCutClipboardResult(page)).text;
}

export async function getCutClipboardResult(page: E2EPage) {
  const result = await runClipboardAction(page, {
    type: 'cut',
    waitForWrite: true,
  });
  await page.waitForChanges();
  return result;
}

export async function getFirefoxCopiedText(page: E2EPage): Promise<string> {
  const result = await runClipboardAction(page, {
    type: 'copy',
    waitForWrite: true,
    requirePreventDefaultBeforeWrite: true,
  });
  return result.text;
}
