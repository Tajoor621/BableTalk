import { Buffer } from 'buffer';
import { Pipeline } from '../src/audio/pipeline';
import Capture from '../src/audio/capture';
import { initWhisper } from 'whisper.rn/index';
import { Silero } from '../src/audio/silero';
import { verifyModels } from '../src/models/store';
let mockAudio: (data: string) => void;
const mockRemove = jest.fn();
const mockVadRelease = jest.fn();
const mockWhisperRelease = jest.fn();
const mockTranscribe = jest.fn();
jest.mock('../src/audio/capture', () => ({
  __esModule: true,
  default: {
    init: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
    on: jest.fn((_event, fn) => {
      mockAudio = fn;
      return { remove: mockRemove };
    }),
  },
}));
jest.mock('../src/linguistics/mms', () => ({ MmsLid: { create: jest.fn() } }));
jest.mock('../src/models/store', () => ({
  setCaptureActive: jest.fn(),
  verifyModels: jest.fn(async () => ({ vad: 'v', whisper: 'w' })),
}));
jest.mock('../src/audio/silero', () => ({ Silero: { create: jest.fn() } }));
jest.mock('whisper.rn/index', () => ({ initWhisper: jest.fn() }));
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
beforeEach(() => {
  jest.clearAllMocks();
  (Silero.create as jest.Mock).mockResolvedValue({
    probability: async () => 0.9,
    release: mockVadRelease,
  });
  mockTranscribe.mockReturnValue({
    promise: Promise.resolve({ result: ' Hello offline. ' }),
  });
  (initWhisper as jest.Mock).mockResolvedValue({
    transcribeData: mockTranscribe,
    release: mockWhisperRelease,
  });
});
function setup() {
  const callbacks = { onText: jest.fn(), onVad: jest.fn(), onError: jest.fn() };
  return { pipeline: new Pipeline(callbacks), ...callbacks };
}
it('captures requested format and flushes final words before release', async () => {
  const { pipeline, onText } = setup();
  await pipeline.start();
  expect(Capture.init).toHaveBeenCalledWith(
    expect.objectContaining({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
    }),
  );
  mockAudio(Buffer.alloc(512 * 2 * 10).toString('base64'));
  await pipeline.stop();
  expect(onText).toHaveBeenCalledWith(
    expect.objectContaining({ text: 'Hello offline.', reason: 'stop' }),
  );
  const data = mockTranscribe.mock.calls[0][0] as ArrayBuffer;
  expect(data.byteLength).toBe(10 * 512 * 4);
  expect(mockWhisperRelease).toHaveBeenCalledTimes(1);
  expect(mockVadRelease).toHaveBeenCalledTimes(1);
  await pipeline.stop();
  expect(mockWhisperRelease).toHaveBeenCalledTimes(1);
});
it('rejects capture overflow visibly and releases resources', async () => {
  const { pipeline, onError } = setup();
  await pipeline.start();
  mockAudio(Buffer.alloc(512 * 2 * 65).toString('base64'));
  expect(onError).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('cannot keep up'),
    }),
  );
  await pipeline.stop(false);
  expect(mockRemove).toHaveBeenCalledTimes(1);
});
it('releases VAD if Whisper initialisation fails', async () => {
  (initWhisper as jest.Mock).mockRejectedValueOnce(new Error('bad model'));
  const { pipeline } = setup();
  await expect(pipeline.start()).rejects.toThrow('bad model');
  expect(mockVadRelease).toHaveBeenCalledTimes(1);
});
it('releases both models when native transcription rejects', async () => {
  mockTranscribe.mockImplementation(() => ({
    promise: Promise.reject(new Error('native decode failed')),
  }));
  const { pipeline, onError } = setup();
  await pipeline.start();
  mockAudio(Buffer.alloc(512 * 2 * 10).toString('base64'));
  await settle();
  await pipeline.stop();
  expect(onError).toHaveBeenCalled();
  expect(mockVadRelease).toHaveBeenCalledTimes(1);
  expect(mockWhisperRelease).toHaveBeenCalledTimes(1);
});
it('cancels during model initialisation without starting the microphone or leaking contexts', async () => {
  let releaseInit: (value: unknown) => void = () => {};
  (initWhisper as jest.Mock).mockImplementationOnce(
    () =>
      new Promise(resolve => {
        releaseInit = resolve;
      }),
  );
  const { pipeline } = setup();
  const started = pipeline.start();
  // Attach a rejection handler before advancing the delayed native initialiser.
  // eslint-disable-next-line jest/valid-expect
  const expected = expect(started).rejects.toThrow('cancelled');
  await settle();
  const stopped = pipeline.stop(false);
  releaseInit({ transcribeData: mockTranscribe, release: mockWhisperRelease });
  await stopped;
  await expected;
  expect(Capture.start).not.toHaveBeenCalled();
  expect(mockWhisperRelease).toHaveBeenCalledTimes(1);
  expect(mockVadRelease).toHaveBeenCalledTimes(1);
});
it('awaits native capture initialisation and releases an allocated recorder cancelled before start', async () => {
  let completeInit: () => void = () => {};
  (Capture.init as jest.Mock).mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        completeInit = resolve;
      }),
  );
  const { pipeline } = setup();
  const started = pipeline.start();
  const caught = started.catch(e => e);
  await settle();
  expect(Capture.start).not.toHaveBeenCalled();
  const stopped = pipeline.stop(false);
  completeInit();
  await stopped;
  expect((await caught).message).toContain('cancelled');
  expect(Capture.stop).toHaveBeenCalled();
});
it('waits for native microphone shutdown before releasing inference resources', async () => {
  let finishStop: () => void = () => {};
  (Capture.stop as jest.Mock).mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        finishStop = resolve;
      }),
  );
  const { pipeline } = setup();
  await pipeline.start();
  const stopped = pipeline.stop(false);
  await settle();
  expect(mockWhisperRelease).not.toHaveBeenCalled();
  finishStop();
  await stopped;
  expect(mockWhisperRelease).toHaveBeenCalledTimes(1);
});

it('preserves Pashto speech when English audio translation fails', async () => {
  mockTranscribe
    .mockReturnValueOnce({ promise: Promise.resolve({ result: 'سلام' }) })
    .mockImplementationOnce(() => ({
      promise: Promise.reject(new Error('English decode failed')),
    }));
  const callbacks = { onText: jest.fn(), onVad: jest.fn(), onError: jest.fn() };
  const pipeline = new Pipeline(callbacks, {
    language: 'pus',
    translatePashtoSpeech: true,
  });
  await pipeline.start();
  mockAudio(Buffer.alloc(512 * 2 * 10).toString('base64'));
  await pipeline.stop();
  expect(mockTranscribe).toHaveBeenCalledTimes(2);
  const [audio, options] = mockTranscribe.mock.calls[1];
  expect(audio).toBe(mockTranscribe.mock.calls[0][0]);
  expect(options).toMatchObject({ language: 'ps', translate: true });
  expect(callbacks.onText).toHaveBeenCalledWith(
    expect.objectContaining({ text: 'سلام', englishTranslation: undefined }),
  );
  expect(callbacks.onError).not.toHaveBeenCalled();
});

it('uses the dedicated model and Cantonese token for an explicit Cantonese capture', async () => {
  const callbacks = { onText: jest.fn(), onVad: jest.fn(), onError: jest.fn() };
  const pipeline = new Pipeline(callbacks, { language: 'cmn', cantonese: true });
  await pipeline.start();
  mockAudio(Buffer.alloc(512 * 2 * 10).toString('base64'));
  await pipeline.stop();
  expect(verifyModels).toHaveBeenCalledWith('cantonese');
  expect(mockTranscribe.mock.calls[0][1]).toMatchObject({ language: 'yue', translate: false });
});

it('drains a segment enqueued in the microtask after the decode loop observes an empty queue', async () => {
  const { pipeline, onText } = setup();
  await pipeline.start();
  // Inject at the queue boundary rather than depending on nondeterministic
  // native VAD timing. The first callback enqueues in the next microtask,
  // after decode sees an empty queue but before the old .finally cleared it.
  const queue = pipeline as unknown as {
    enqueue(segment: import('../src/audio/segmenter').SpeechSegment): void;
  };
  const segment = (endSample: number) => ({
    samples: new Float32Array(512),
    endSample,
    reason: 'silence' as const,
  });
  onText.mockImplementationOnce(() => {
    void Promise.resolve().then(() => queue.enqueue(segment(1024)));
  });
  queue.enqueue(segment(512));
  await settle();
  await pipeline.stop();
  expect(mockTranscribe).toHaveBeenCalledTimes(2);
  expect(onText.mock.calls.map(([value]) => value.endMs)).toEqual([32, 64]);
  expect(mockWhisperRelease).toHaveBeenCalledTimes(1);
});
