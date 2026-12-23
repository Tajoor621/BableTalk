import RNFS from 'react-native-fs';
import { verifyFile, verifyModels } from '../src/models/store';
import manifest from '../models.lock.json';
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/private',
  exists: jest.fn(),
  stat: jest.fn(),
  hash: jest.fn(),
}));
beforeEach(() => jest.resetAllMocks());
it('fails closed for missing model files before inference', async () => {
  (RNFS.exists as jest.Mock).mockResolvedValue(false);
  await expect(verifyModels()).rejects.toThrow('missing');
});
it('rejects a correct-size file with a mismatched SHA-256', async () => {
  (RNFS.exists as jest.Mock).mockResolvedValue(true);
  (RNFS.stat as jest.Mock).mockResolvedValue({
    size: manifest.models[0].bytes,
  });
  (RNFS.hash as jest.Mock).mockResolvedValue('corrupt');
  await expect(verifyModels()).rejects.toThrow('verification failed');
});
it('accepts only the locked model pack', async () => {
  (RNFS.exists as jest.Mock).mockResolvedValue(true);
  for (const model of manifest.models) {
    (RNFS.stat as jest.Mock).mockResolvedValueOnce({ size: model.bytes });
    (RNFS.hash as jest.Mock).mockResolvedValueOnce(model.sha256);
  }
  await expect(verifyModels()).resolves.toEqual({
    vad: '/private/models/silero_vad.onnx',
    whisper: '/private/models/ggml-base.en-q5_1.bin',
  });
});

describe('process-local model verification cache', () => {
  const model = (file: string, bytes = 10) => ({
    file, bytes, sha256: 'verified-hash', url: 'https://example.invalid/model', license: 'test',
  });
  const metadata = (size: number, millis: number) => ({ size, mtime: new Date(millis) });

  it('hashes each unchanged model only on the first of two recording starts', async () => {
    (RNFS.exists as jest.Mock).mockResolvedValue(true);
    (RNFS.stat as jest.Mock).mockImplementation(async (path: string) => {
      const spec = manifest.models.find(item => path.endsWith(item.file))!;
      return metadata(spec.bytes, 12345);
    });
    (RNFS.hash as jest.Mock).mockImplementation(async (path: string) =>
      manifest.models.find(item => path.endsWith(item.file))!.sha256);
    await verifyModels();
    expect(RNFS.hash).toHaveBeenCalledTimes(2);
    await verifyModels();
    expect(RNFS.hash).toHaveBeenCalledTimes(2);
  });

  it('rehashes on changed mtime or a changed expected size, and rejects incorrect size', async () => {
    const spec = model('changed-test.bin');
    (RNFS.exists as jest.Mock).mockResolvedValue(true);
    (RNFS.stat as jest.Mock).mockResolvedValue(metadata(10, 1));
    (RNFS.hash as jest.Mock).mockResolvedValue(spec.sha256);
    await verifyFile(spec);
    (RNFS.stat as jest.Mock).mockResolvedValue(metadata(10, 2));
    await verifyFile(spec);
    expect(RNFS.hash).toHaveBeenCalledTimes(2);
    (RNFS.stat as jest.Mock).mockResolvedValue(metadata(11, 2));
    await expect(verifyFile(spec)).rejects.toThrow('verification failed');
    await verifyFile({ ...spec, bytes: 11 });
    expect(RNFS.hash).toHaveBeenCalledTimes(3);
  });

  it('never caches failed hashes or unavailable modification times', async () => {
    const spec = model('failure-test.bin');
    (RNFS.exists as jest.Mock).mockResolvedValue(true);
    (RNFS.stat as jest.Mock).mockResolvedValue(metadata(10, 3));
    (RNFS.hash as jest.Mock).mockResolvedValueOnce('corrupt').mockResolvedValueOnce('corrupt').mockResolvedValue(spec.sha256);
    await expect(verifyFile(spec)).rejects.toThrow('verification failed');
    await expect(verifyFile(spec)).rejects.toThrow('verification failed');
    await verifyFile(spec);
    await verifyFile(spec);
    expect(RNFS.hash).toHaveBeenCalledTimes(3);
    (RNFS.stat as jest.Mock).mockResolvedValue({ size: 10 });
    await verifyFile(spec);
    await verifyFile(spec);
    expect(RNFS.hash).toHaveBeenCalledTimes(5);
  });

  it('rejects metadata changes while hashing without caching the result', async () => {
    const spec = model('modified-during-hash.bin');
    (RNFS.exists as jest.Mock).mockResolvedValue(true);
    (RNFS.stat as jest.Mock).mockResolvedValueOnce(metadata(10, 1)).mockResolvedValue(metadata(10, 2));
    (RNFS.hash as jest.Mock).mockResolvedValue(spec.sha256);
    await expect(verifyFile(spec)).rejects.toThrow('changed during verification');
    await verifyFile(spec);
    expect(RNFS.hash).toHaveBeenCalledTimes(2);
  });
});
