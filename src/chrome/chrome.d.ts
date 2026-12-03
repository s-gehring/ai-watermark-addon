declare namespace chrome {
  namespace runtime {
    interface MessageSender {
      id?: string;
      url?: string;
      frameId?: number;
      tab?: { id?: number };
    }
    type Listener = (message: unknown, sender: MessageSender, sendResponse: (response?: unknown) => void) => boolean;

    const id: string | undefined;
    const onMessage: {
      addListener(listener: Listener): void;
      removeListener(listener: Listener): void;
    };
    const onStartup: { addListener(listener: () => void): void };
    const onInstalled: { addListener(listener: () => void): void };
    function sendMessage(message: unknown): Promise<unknown>;
    function getURL(path: string): string;
    function getContexts(filter: { contextTypes: 'OFFSCREEN_DOCUMENT'[]; documentUrls?: string[] }): Promise<unknown[]>;
  }

  namespace offscreen {
    function createDocument(parameters: { url: string; reasons: 'WORKERS'[]; justification: string }): Promise<void>;
    function closeDocument(): Promise<void>;
  }
}
