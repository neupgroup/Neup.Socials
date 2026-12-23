'use client';

import * as React from 'react';
import { Loader2, Mic, MicOff, Phone, PhoneOff } from 'lucide-react';
import { Button } from '@neup/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@neup/components/ui/dialog';
import { makeAppPath } from '@neup/core/appconfig';
import {
  waitForCallPollDelay,
  waitForIceGathering,
} from '@/services/whatsapp/webrtc-ice';

type CallUiStatus = 'idle' | 'starting' | 'ringing' | 'accepted' | 'connecting' | 'connected' | 'ending' | 'ended' | 'error';

type CallRef = {
  attemptId: string;
  callId?: string;
};

function logWebRtcDiagnostic(event: string, details: Record<string, unknown>) {
  if (process.env.NODE_ENV !== 'production') {
    console.debug('[WhatsApp call][WebRTC]', { event, ...details });
  }
}

function summarizeAudioSdp(sdp: string | null | undefined) {
  if (!sdp) return { hasAudio: false, direction: null, hasOpus: false };
  const lines = sdp.split(/\r?\n/);
  const audioStart = lines.findIndex((line) => line.startsWith('m=audio '));
  if (audioStart < 0) return { hasAudio: false, direction: null, hasOpus: false };

  const sectionEnd = lines.findIndex((line, index) => index > audioStart && line.startsWith('m='));
  const audioLines = lines.slice(audioStart, sectionEnd < 0 ? undefined : sectionEnd);
  const sessionDirection = lines
    .slice(0, audioStart)
    .find((line) => /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(line));
  const audioDirection = audioLines
    .find((line) => /^a=(sendrecv|sendonly|recvonly|inactive)$/.test(line));
  const direction = (audioDirection ?? sessionDirection)?.slice(2) ?? 'sendrecv';
  const hasOpus = audioLines.some((line) => /^a=rtpmap:\d+ opus\//i.test(line));

  return { hasAudio: true, direction, hasOpus };
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function safeAudioCodec(value: unknown): string | null {
  if (typeof value !== 'string' || !value.toLowerCase().startsWith('audio/')) return null;
  const codec = value.slice('audio/'.length).split('/')[0].toLowerCase();
  return ['opus', 'pcmu', 'pcma', 'g722', 'telephone-event'].includes(codec)
    ? codec
    : 'other-audio';
}

function summarizeRtcStats(report: RTCStatsReport) {
  const stats = Array.from(report.values()) as Array<RTCStats & Record<string, unknown>>;
  const audioCodecs = new Map<string, string>();
  const candidateTypes = new Map<string, string>();
  let dtlsState: string | null = null;
  const inboundAudio: Array<Record<string, number | string | null>> = [];
  const outboundAudio: Array<Record<string, number | string | null>> = [];
  const sourceAudioLevels: number[] = [];

  for (const stat of stats) {
    if (stat.type === 'codec') {
      const codec = safeAudioCodec(stat.mimeType);
      if (codec) audioCodecs.set(stat.id, codec);
    }
    if (stat.type === 'local-candidate' || stat.type === 'remote-candidate') {
      const candidateType = stat.candidateType;
      if (
        typeof candidateType === 'string' &&
        ['host', 'srflx', 'prflx', 'relay'].includes(candidateType)
      ) {
        candidateTypes.set(stat.id, candidateType);
      }
    }
    if (stat.type === 'transport' && typeof stat.dtlsState === 'string') {
      dtlsState = stat.dtlsState;
    }
  }

  for (const stat of stats) {
    if (stat.type === 'media-source' && stat.kind === 'audio') {
      const level = numberOrNull(stat.audioLevel);
      if (level !== null) sourceAudioLevels.push(level);
    }

    const isAudioRtp =
      (stat.type === 'inbound-rtp' || stat.type === 'outbound-rtp') &&
      (stat.kind === 'audio' || stat.mediaType === 'audio');
    if (!isAudioRtp) continue;

    const summary = {
      bytes: numberOrNull(stat.type === 'inbound-rtp' ? stat.bytesReceived : stat.bytesSent),
      packets: numberOrNull(stat.type === 'inbound-rtp' ? stat.packetsReceived : stat.packetsSent),
      audioLevel: numberOrNull(stat.audioLevel),
      codec: typeof stat.codecId === 'string' ? audioCodecs.get(stat.codecId) ?? null : null,
    };
    (stat.type === 'inbound-rtp' ? inboundAudio : outboundAudio).push(summary);
  }

  const selectedCandidatePairs = stats
    .filter((stat) => stat.type === 'candidate-pair' && (
      stat.selected === true || (stat.state === 'succeeded' && stat.nominated === true)
    ))
    .map((stat) => ({
      local: typeof stat.localCandidateId === 'string'
        ? candidateTypes.get(stat.localCandidateId) ?? null
        : null,
      remote: typeof stat.remoteCandidateId === 'string'
        ? candidateTypes.get(stat.remoteCandidateId) ?? null
        : null,
    }));

  return {
    dtlsState,
    selectedCandidatePairs,
    inboundAudio,
    outboundAudio,
    localAudioLevels: sourceAudioLevels,
  };
}

function getCallMessage(status: CallUiStatus, error: string | null) {
  if (error) return error;
  switch (status) {
    case 'starting': return 'Preparing your microphone and calling WhatsApp…';
    case 'ringing': return 'Calling the customer…';
    case 'accepted': return 'WhatsApp reports that the customer answered. Waiting for the WebRTC audio connection…';
    case 'connecting': return 'Setting up the WebRTC audio connection…';
    case 'connected': return 'WebRTC audio transport connected';
    case 'ending': return 'Ending call…';
    case 'ended': return 'Call ended';
    default: return 'Start a WhatsApp voice call with this customer.';
  }
}

export function WhatsAppVoiceCallButton({
  conversationId,
  contactName,
  disabled = false,
}: {
  conversationId: string;
  contactName: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [status, setStatus] = React.useState<CallUiStatus>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [muted, setMuted] = React.useState(false);
  const [requestingPermission, setRequestingPermission] = React.useState(false);
  const [permissionRequestSent, setPermissionRequestSent] = React.useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = React.useState(false);
  const callRef = React.useRef<CallRef | null>(null);
  const attemptControllerRef = React.useRef<AbortController | null>(null);
  const peerRef = React.useRef<RTCPeerConnection | null>(null);
  const localStreamRef = React.useRef<MediaStream | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const lastStatsLogAtRef = React.useRef(0);

  const endpoint = React.useMemo(
    () => makeAppPath(`/api/inbox/${encodeURIComponent(conversationId)}/whatsapp/call`),
    [conversationId],
  );

  const playRemoteAudio = React.useCallback(async () => {
    const audio = audioRef.current;
    if (!audio?.srcObject) return;
    try {
      await audio.play();
      setAudioPlaybackBlocked(false);
      logWebRtcDiagnostic('remote-audio-playback-started', {});
    } catch (playError) {
      setAudioPlaybackBlocked(true);
      logWebRtcDiagnostic('remote-audio-playback-blocked', {
        errorName: playError instanceof Error ? playError.name : 'UnknownError',
      });
    }
  }, []);

  const releaseMedia = React.useCallback(() => {
    const peer = peerRef.current;
    peerRef.current = null;
    if (peer) {
      peer.onconnectionstatechange = null;
      peer.oniceconnectionstatechange = null;
      peer.onicegatheringstatechange = null;
      peer.onicecandidate = null;
      peer.onicecandidateerror = null;
      peer.ontrack = null;
      peer.close();
    }
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
  }, []);

  const endCall = React.useCallback(async (notifyWhatsApp: boolean) => {
    const activeCall = callRef.current;
    callRef.current = null;
    attemptControllerRef.current?.abort();
    attemptControllerRef.current = null;
    releaseMedia();

    if (notifyWhatsApp && activeCall) {
      try {
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'terminate', attemptId: activeCall.attemptId }),
        });
      } catch (terminateError) {
        console.warn('[WhatsApp call] Could not send the terminate request.', terminateError);
      }
    }
  }, [endpoint, releaseMedia]);

  const pollCall = React.useCallback(async (
    attemptId: string,
    peer: RTCPeerConnection,
    signal: AbortSignal,
  ) => {
    const startedAt = Date.now();
    while (!signal.aborted && callRef.current?.attemptId === attemptId) {
      try {
        const response = await fetch(
          `${endpoint}?attemptId=${encodeURIComponent(attemptId)}`,
          { cache: 'no-store', signal },
        );
        const result = await response.json();
        if (signal.aborted || callRef.current?.attemptId !== attemptId || peerRef.current !== peer) return;
        if (!response.ok || !result.success) {
          throw new Error(result.error || 'Could not read WhatsApp call status.');
        }

        if (
          typeof result.answerSdp === 'string' &&
          !peer.remoteDescription
        ) {
          const expectedCallId = callRef.current?.callId;
          const answerCallId = typeof result.callId === 'string' ? result.callId : null;
          const callIdMatches = !expectedCallId || !answerCallId || expectedCallId === answerCallId;
          logWebRtcDiagnostic('remote-answer-received', {
            callIdMatches,
            answerType: 'answer',
            audio: summarizeAudioSdp(result.answerSdp),
          });
          if (!callIdMatches) {
            throw new Error('The WhatsApp call answer did not match the active call.');
          }
          try {
            await peer.setRemoteDescription({
              type: 'answer',
              sdp: result.answerSdp,
            });
          } catch (descriptionError) {
            logWebRtcDiagnostic('remote-answer-rejected', {
              errorName: descriptionError instanceof Error ? descriptionError.name : 'UnknownError',
            });
            throw descriptionError;
          }
          logWebRtcDiagnostic('remote-answer-applied', {
            callIdMatches,
            remoteDescriptionType: 'answer',
          });
          if (signal.aborted || callRef.current?.attemptId !== attemptId || peerRef.current !== peer) return;
          setStatus('connecting');
        }

        if (
          process.env.NODE_ENV !== 'production' &&
          Date.now() - lastStatsLogAtRef.current >= 5_000
        ) {
          lastStatsLogAtRef.current = Date.now();
          try {
            const stats = await peer.getStats();
            if (signal.aborted || callRef.current?.attemptId !== attemptId || peerRef.current !== peer) return;
            logWebRtcDiagnostic('media-stats', {
              connectionState: peer.connectionState,
              iceConnectionState: peer.iceConnectionState,
              ...summarizeRtcStats(stats),
            });
          } catch (statsError) {
            logWebRtcDiagnostic('media-stats-unavailable', {
              errorName: statsError instanceof Error ? statsError.name : 'UnknownError',
            });
          }
        }

        if (result.status === 'rejected' || result.status === 'ended' || result.status === 'failed') {
          const endedMessage = result.status === 'rejected'
            ? 'The customer declined the call.'
            : result.status === 'failed'
              ? result.error || 'WhatsApp could not connect the call.'
              : 'Call ended';
          await endCall(false);
          if (result.status === 'failed' || result.status === 'rejected') {
            setError(endedMessage);
            setStatus('error');
          } else {
            setStatus('ended');
          }
          return;
        }

        if (result.status === 'accepted' && peer.connectionState !== 'connected') {
          setStatus(peer.connectionState === 'connecting' ? 'connecting' : 'accepted');
        } else if (result.status === 'ringing' && peer.connectionState !== 'connected') {
          setStatus('ringing');
        }
      } catch (pollError) {
        if (signal.aborted || callRef.current?.attemptId !== attemptId) return;
        const message = pollError instanceof Error
          ? pollError.message
          : 'Could not read WhatsApp call status.';
        setError(message);
        setStatus('error');
        await endCall(true);
        return;
      }

      if (Date.now() - startedAt > 90_000 && peer.connectionState !== 'connected') {
        setError('The call did not connect within 90 seconds.');
        setStatus('error');
        await endCall(true);
        return;
      }
      await waitForCallPollDelay(1_200, signal);
    }
  }, [endCall, endpoint]);

  const startCall = async () => {
    if (disabled || callRef.current) return;
    setOpen(true);
    setError(null);
    setMuted(false);
    setPermissionRequestSent(false);
    setAudioPlaybackBlocked(false);
    lastStatsLogAtRef.current = 0;
    setStatus('starting');

    const attemptId = window.crypto.randomUUID();
    const attemptController = new AbortController();
    attemptControllerRef.current = attemptController;
    callRef.current = { attemptId };

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('Voice calling needs a supported browser in a secure connection.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      logWebRtcDiagnostic('microphone-acquired', {
        audioTrackCount: stream.getAudioTracks().length,
      });
      if (callRef.current?.attemptId !== attemptId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localStreamRef.current = stream;

      const peer = new RTCPeerConnection({
        iceServers: [{
          urls: [
            'stun:stun.l.google.com:19302',
            'stun:stun.cloudflare.com:3478',
          ],
        }],
      });
      peerRef.current = peer;
      logWebRtcDiagnostic('peer-created', { iceGatheringState: peer.iceGatheringState });
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.ontrack = (event) => {
        if (callRef.current?.attemptId !== attemptId || peerRef.current !== peer) return;
        logWebRtcDiagnostic('remote-audio-track', {
          kind: event.track.kind,
          readyState: event.track.readyState,
          streamAssociated: event.streams.length > 0,
        });
        if (!audioRef.current) return;
        audioRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void playRemoteAudio();
      };
      peer.onicecandidate = (event) => {
        logWebRtcDiagnostic('ice-candidate', {
          candidateType: event.candidate?.type ?? null,
        });
      };
      peer.onicecandidateerror = (event) => {
        logWebRtcDiagnostic('ice-candidate-error', {
          errorCode: event.errorCode,
        });
      };
      peer.onicegatheringstatechange = () => {
        logWebRtcDiagnostic('ice-gathering-state', { state: peer.iceGatheringState });
      };
      peer.oniceconnectionstatechange = () => {
        logWebRtcDiagnostic('ice-connection-state', { state: peer.iceConnectionState });
      };
      peer.onconnectionstatechange = () => {
        logWebRtcDiagnostic('peer-connection-state', { state: peer.connectionState });
        if (callRef.current?.attemptId !== attemptId || peerRef.current !== peer) return;
        if (peer.connectionState === 'connected') setStatus('connected');
        if (peer.connectionState === 'failed') {
          setError('The audio connection failed. Check your network and try again.');
          setStatus('error');
          void endCall(true);
        }
      };

      const offer = await peer.createOffer();
      logWebRtcDiagnostic('offer-created', {
        type: offer.type,
        audio: summarizeAudioSdp(offer.sdp),
      });
      if (attemptController.signal.aborted || callRef.current?.attemptId !== attemptId) return;
      await peer.setLocalDescription(offer);
      logWebRtcDiagnostic('local-description-set', {
        iceGatheringState: peer.iceGatheringState,
      });
      if (attemptController.signal.aborted || callRef.current?.attemptId !== attemptId) return;
      await waitForIceGathering(peer, { signal: attemptController.signal });
      logWebRtcDiagnostic('ice-gathering-complete', {
        iceGatheringState: peer.iceGatheringState,
      });
      if (attemptController.signal.aborted || callRef.current?.attemptId !== attemptId) return;
      const offerSdp = peer.localDescription?.sdp;
      if (!offerSdp) throw new Error('Could not prepare the WebRTC call offer.');

      logWebRtcDiagnostic('backend-connect-request-started', {});
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'connect', attemptId, offerSdp }),
      });
      const result = await response.json();
      logWebRtcDiagnostic('backend-connect-response', {
        httpStatus: response.status,
        ok: response.ok,
      });
      if (attemptController.signal.aborted || callRef.current?.attemptId !== attemptId) {
        if (response.ok && result.success) {
          await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'terminate', attemptId }),
          });
        }
        return;
      }
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'WhatsApp could not start the call.');
      }
      if (callRef.current?.attemptId !== attemptId) {
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'terminate', attemptId }),
        });
        return;
      }

      callRef.current.callId = typeof result.callId === 'string' ? result.callId : undefined;
      setStatus(result.status === 'ringing' ? 'ringing' : 'connecting');
      void pollCall(attemptId, peer, attemptController.signal);
    } catch (startError) {
      if (attemptController.signal.aborted || callRef.current?.attemptId !== attemptId) return;
      logWebRtcDiagnostic('call-start-failed', {
        errorName: startError instanceof Error ? startError.name : 'UnknownError',
      });
      const message = startError instanceof Error
        ? startError.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow microphone access and try again.'
          : startError.message
        : 'Could not start the WhatsApp voice call.';
      setError(message);
      setStatus('error');
      await endCall(false);
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  const requestPermission = async () => {
    setRequestingPermission(true);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_permission' }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Could not send a call permission request.');
      }
      setPermissionRequestSent(true);
      setStatus('ended');
      setError('Call permission request sent. You can call after the customer accepts it in WhatsApp.');
    } catch (permissionError) {
      setError(permissionError instanceof Error
        ? permissionError.message
        : 'Could not send a call permission request.');
    } finally {
      setRequestingPermission(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen && callRef.current) {
      setStatus('ending');
      void endCall(true).finally(() => setStatus('ended'));
    }
  };

  React.useEffect(() => () => {
    void endCall(true);
  }, [endCall]);

  const active = status === 'starting' || status === 'ringing' || status === 'accepted' || status === 'connecting' || status === 'connected';

  return (
    <>
      <Button
        type="ghost"
        variant="tertiary"
        size="icon"
        disabled={disabled}
        aria-label={disabled ? 'Voice calling is available only for WhatsApp conversations' : 'Start WhatsApp voice call'}
        title={disabled ? 'Voice calling is available only for WhatsApp conversations' : 'Start WhatsApp voice call'}
        onClick={() => void startCall()}
      >
        <Phone className="h-4 w-4" />
      </Button>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>WhatsApp voice call</DialogTitle>
            <DialogDescription>
              Calling {contactName}. Your browser will use the microphone for this call.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-12 rounded-lg border bg-muted/30 p-4 text-sm" role="status" aria-live="polite">
            {status === 'starting' ? <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> : null}
            {getCallMessage(status, error)}
          </div>
          {error?.toLowerCase().includes('has not given the business number permission') && !permissionRequestSent ? (
            <Button
              htmlType="button"
              type="outlined"
              variant="tertiary"
              disabled={requestingPermission}
              onClick={() => void requestPermission()}
            >
              {requestingPermission ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Phone className="mr-2 h-4 w-4" />}
              Request call permission
            </Button>
          ) : null}
          {audioPlaybackBlocked ? (
            <Button htmlType="button" type="solid" onClick={() => void playRemoteAudio()}>
              Enable call audio
            </Button>
          ) : null}
          <audio ref={audioRef} autoPlay playsInline className="hidden" />
          <DialogFooter>
            {active ? (
              <div className="flex w-full justify-end gap-2">
                <Button htmlType="button" type="outlined" variant="tertiary" onClick={toggleMute}>
                  {muted ? <MicOff className="mr-2 h-4 w-4" /> : <Mic className="mr-2 h-4 w-4" />}
                  {muted ? 'Unmute' : 'Mute'}
                </Button>
                <Button
                  htmlType="button"
                  type="solid"
                  variant="danger"
                  onClick={() => {
                    setStatus('ending');
                    void endCall(true).finally(() => setStatus('ended'));
                  }}
                >
                  <PhoneOff className="mr-2 h-4 w-4" />
                  End call
                </Button>
              </div>
            ) : (
              <Button htmlType="button" onClick={() => handleOpenChange(false)}>Close</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
