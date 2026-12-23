export type IceGatheringPeer = {
  iceGatheringState: RTCIceGatheringState;
  addEventListener(
    type: 'icegatheringstatechange',
    listener: EventListener,
  ): void;
  removeEventListener(
    type: 'icegatheringstatechange',
    listener: EventListener,
  ): void;
};

export const ICE_GATHERING_TIMEOUT_MS = 12_000;

export function waitForIceGathering(
  peer: IceGatheringPeer,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<void> {
  const { signal, timeoutMs = ICE_GATHERING_TIMEOUT_MS } = options;
  if (peer.iceGatheringState === 'complete') return Promise.resolve();

  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
      peer.removeEventListener('icegatheringstatechange', finish);
      signal?.removeEventListener('abort', abort);
    };

    const finish = () => {
      if (settled || peer.iceGatheringState !== 'complete') return;
      settled = true;
      cleanup();
      resolve();
    };

    const abort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const error = new Error('ICE gathering was cancelled.');
      error.name = 'AbortError';
      reject(error);
    };

    peer.addEventListener('icegatheringstatechange', finish);
    signal?.addEventListener('abort', abort, { once: true });
    timeoutId = setTimeout(() => {
      // State may have changed just before its event callback ran.
      finish();
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(
        `Could not finish preparing the audio network connection. ICE gathering did not complete within ${timeoutMs / 1000} seconds. Check your network and try again.`,
      ));
    }, timeoutMs);

    // Recheck after listener registration so a completion at the boundary is not missed.
    finish();
    if (signal?.aborted) abort();
  });
}

export function waitForCallPollDelay(
  delayMs: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const timeoutId = setTimeout(finish, delayMs);

    function finish() {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      signal.removeEventListener('abort', finish);
      resolve();
    }

    signal.addEventListener('abort', finish, { once: true });
    if (signal.aborted) finish();
  });
}
