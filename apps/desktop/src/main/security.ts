import { BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import path from 'node:path';
import { trustedDocumentUrl } from './document-policy';
import { accountOperations } from './operation-guard';

export function trustedAppUrl(url: string): boolean {
  return trustedDocumentUrl(url, path.resolve(__dirname, 'renderer', 'index.html'));
}

function assertSender(event: IpcMainEvent | IpcMainInvokeEvent): void {
  if (!BrowserWindow.fromWebContents(event.sender) || event.senderFrame !== event.sender.mainFrame || !trustedAppUrl(event.senderFrame?.url ?? '')) {
    throw new Error('Untrusted application frame');
  }
}

export const secureIpc = {
  handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]) {
    ipcMain.handle(channel, (event, ...args) => {
      assertSender(event);
      const work = () => listener(event, ...args);
      return ['account:verify', 'account:sign-out', 'account:request-code'].includes(channel)
        ? work() : accountOperations.run(work);
    });
  },
  on(channel: string, listener: (event: IpcMainEvent, ...args: any[]) => void) {
    ipcMain.on(channel, (event, ...args) => {
      try { assertSender(event); } catch { return; }
      listener(event, ...args);
    });
  },
};

export function secureContents(wc: WebContents): void {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (event, url) => { if (!trustedAppUrl(url)) event.preventDefault(); });
  wc.on('will-attach-webview', event => event.preventDefault());
}
