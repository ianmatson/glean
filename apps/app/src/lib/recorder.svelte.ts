import { library } from './library.svelte';
import { player } from './player.svelte';

// AAC first: every current browser can play it back after a restore.
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];

/** Once round the record dial, about ten seconds. */
export const LEVELS = 120;

function explain(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'The microphone is turned off for Glean. Allow it in your browser settings, or import a sound file.';
  if (name === 'NotFoundError') return 'No microphone was found. You can import a sound file instead.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
  return 'Recording didn’t start. Try again, or import a sound file.';
}

class Recorder {
  phase = $state<'idle' | 'asking' | 'recording' | 'saving'>('idle');
  itemId = $state<string | null>(null);
  seconds = $state(0);
  /** Input loudness every 80 ms, 0 to 1, written round and round like a dial. */
  levels = $state.raw<number[]>([]);
  /** Where on the dial the next one goes. */
  at = $state(0);
  error = $state('');

  #recorder: MediaRecorder | null = null;
  #turn = 0;
  #finished: Promise<void> = Promise.resolve();

  get supported() {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  async start(itemId: string) {
    if (this.phase !== 'idle') return;
    player.stop();
    const turn = ++this.#turn;
    this.error = '';
    this.itemId = itemId;
    this.phase = 'asking';
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (turn !== this.#turn) return stream.getTracks().forEach((track) => track.stop());
      this.#capture(stream, itemId);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (turn !== this.#turn) return;
      this.phase = 'idle';
      this.error = explain(error);
    }
  }

  #capture(stream: MediaStream, itemId: string) {
    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);

    const context = new AudioContext();
    void context.resume().catch(() => {}); // only draws the ring
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const startedAt = performance.now();
    const ticker = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0) / 128;
      const levels = [...this.levels];
      levels[this.at] = peak;
      this.levels = levels;
      this.at = (this.at + 1) % LEVELS;
      this.seconds = (performance.now() - startedAt) / 1000;
    }, 80);

    this.#finished = new Promise((resolve) => {
      recorder.onstop = async () => {
        clearInterval(ticker);
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        const seconds = (performance.now() - startedAt) / 1000;
        this.phase = 'saving';
        try {
          const sound = new Blob(chunks, { type: (recorder.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0] });
          if (seconds < 0.4 || !sound.size) this.error = 'That was too short to keep. Tap once to start and again to stop.';
          else await library.addClip(itemId, sound, 'recorded', seconds);
        } catch (error) {
          this.error = error instanceof DOMException && error.name === 'QuotaExceededError' ? 'This device is out of space, so the recording was not saved.' : 'The recording could not be saved.';
        }
        this.#recorder = null;
        this.phase = 'idle';
        resolve();
      };
    });
    // A call or an unplugged microphone ends the track; keep what was captured.
    stream.getAudioTracks()[0]?.addEventListener('ended', () => void this.stop());
    recorder.start(1000);
    this.#recorder = recorder;
    this.seconds = 0;
    this.levels = [];
    this.at = 0;
    this.phase = 'recording';
  }

  /** Stops and keeps the take. Safe to call at any time. */
  async stop() {
    if (this.phase === 'asking') {
      this.#turn++;
      this.phase = 'idle';
    } else if (this.#recorder?.state === 'recording') {
      this.#recorder.stop();
    }
    await this.#finished;
  }
}

export const recorder = new Recorder();
