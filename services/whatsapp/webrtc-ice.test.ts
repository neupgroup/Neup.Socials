import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  waitForCallPollDelay,
  waitForIceGathering,
  type IceGatheringPeer,
} from './webrtc-ice';

class FakePeer extends EventTarget implements IceGatheringPeer {
  iceGatheringState: RTCIceGatheringState = 'gathering';

  complete() {
    this.iceGatheringState = 'complete';
    this.dispatchEvent(new Event('icegatheringstatechange'));
  }
}

test('resolves when ICE gathering completes after a delay', async () => {
  const peer = new FakePeer();
  const pending = waitForIceGathering(peer, { timeoutMs: 100 });
  setTimeout(() => peer.complete(), 10);
  await pending;
});

test('cancellation releases ICE listeners and permits a repeated attempt', async () => {
  const peer = new FakePeer();
  const controller = new AbortController();
  const pending = waitForIceGathering(peer, {
    signal: controller.signal,
    timeoutMs: 100,
  });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });

  const retry = waitForIceGathering(peer, { timeoutMs: 100 });
  peer.complete();
  await retry;
});

test('times out if ICE gathering never completes', async () => {
  const peer = new FakePeer();
  await assert.rejects(
    waitForIceGathering(peer, { timeoutMs: 5 }),
    /ICE gathering did not complete within 0.005 seconds/,
  );
});

test('aborting a delayed status poll clears its timer', async () => {
  const controller = new AbortController();
  const pending = waitForCallPollDelay(1_000, controller.signal);
  controller.abort();
  await pending;
});
