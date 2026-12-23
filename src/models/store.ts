import RNFS from 'react-native-fs';
import manifest from '../../models.lock.json';
import optional from '../../optional-models.lock.json';
export const modelDirectory = `${RNFS.DocumentDirectoryPath}/models`;
export type ModelSpec = {
  file: string;
  url: string;
  sha256: string;
  bytes: number;
  license: string;
  group?: string;
};
export function coreModels(
  mode: 'english' | 'multilingual' = 'english',
): ModelSpec[] {
  return manifest.models.filter(
    model =>
      model.file === 'silero_vad.onnx' ||
      model.file ===
        (mode === 'english' ? 'ggml-base.en-q5_1.bin' : 'ggml-base-q5_1.bin'),
  );
}
// Process-only cache. A fresh process always checks the actual file before loading.
const verifiedFiles = new Map<string, { size: number; mtime: number; sha256: string }>();
function modifiedAt(stat: { mtime?: unknown }) {
  // RNFS returns Date at runtime, despite its numeric type declaration.
  return stat.mtime instanceof Date ? stat.mtime.getTime() :
    typeof stat.mtime === 'number' ? stat.mtime : NaN;
}
export async function verifyFile(model: ModelSpec) {
  const path = `${modelDirectory}/${model.file}`;
  const previous = verifiedFiles.get(path);
  // Any failed existence/stat/hash check must invalidate the prior result.
  verifiedFiles.delete(path);
  if (!(await RNFS.exists(path))) {
    throw new Error(`Install models first: missing ${model.file}`);
  }
  const stat = await RNFS.stat(path);
  const size = Number(stat.size);
  const mtime = modifiedAt(stat);
  if (size === model.bytes && Number.isFinite(mtime) &&
      previous?.size === size && previous.mtime === mtime && previous.sha256 === model.sha256) {
    verifiedFiles.set(path, previous);
    return path;
  }
  if (size !== model.bytes || (await RNFS.hash(path, 'sha256')) !== model.sha256) {
    throw new Error(`Model verification failed: ${model.file}. Reinstall the model pack.`);
  }
  // Never cache a file whose metadata cannot be compared, or that changed
  // while hashing. The hash was verified even if this platform omits mtime.
  if (Number.isFinite(mtime)) {
    const after = await RNFS.stat(path);
    if (Number(after.size) !== size || modifiedAt(after) !== mtime) {
      throw new Error(`Model verification failed: ${model.file} changed during verification. Reinstall the model pack.`);
    }
    verifiedFiles.set(path, { size, mtime, sha256: model.sha256 });
  }
  return path;
}
export async function verifyModels(
  mode: 'english' | 'multilingual' | 'cantonese' = 'english',
) {
  if (mode === 'cantonese') {
    const vadModel = manifest.models.find(model => model.file === 'silero_vad.onnx');
    if (!vadModel) {
      throw new Error('Voice activity model metadata is missing.');
    }
    const [vad, whisper] = await Promise.all([
      verifyFile(vadModel),
      verifyFile(optionalModel('cantonese')),
    ]);
    return { vad, whisper };
  }
  for (const model of coreModels(mode)) {
    await verifyFile(model);
  }
  return {
    vad: `${modelDirectory}/silero_vad.onnx`,
    whisper: `${modelDirectory}/${
      mode === 'english' ? 'ggml-base.en-q5_1.bin' : 'ggml-base-q5_1.bin'
    }`,
  };
}
let downloadActive = false;
let captureActive = false;
export function setCaptureActive(active: boolean) {
  if (active && downloadActive) {
    throw new Error('Wait for model installation before recording');
  }
  captureActive = active;
}
function optionalModel(group: 'mms' | 'cantonese'): ModelSpec {
  const model = optional.models.find(item => item.group === group);
  if (!model) {
    throw new Error('Optional speech model metadata is missing.');
  }
  return model;
}

export async function downloadModels(
  onProgress: (label: string, progress: number) => void,
  includeMms: boolean | 'cantonese' = false,
) {
  if (downloadActive || captureActive) {
    throw new Error('End recording and wait for the current download');
  }
  downloadActive = true;
  try {
    await RNFS.mkdir(modelDirectory, { NSURLIsExcludedFromBackupKey: true });
    const models: ModelSpec[] = includeMms
      ? [optionalModel(includeMms === true ? 'mms' : includeMms)]
      : coreModels('multilingual');
    for (const model of models) {
      try {
        await verifyFile(model);
        onProgress(model.file, 1);
        continue;
      } catch {
        /* Explicit repair requested. */
      }
      const free = await RNFS.getFSInfo();
      if (free.freeSpace < model.bytes * 2 + 100_000_000) {
        throw new Error('Free additional storage before installing models');
      }
      const destination = `${modelDirectory}/${model.file}`;
      const temp = `${destination}.part`;
      // Invalidate before every repair, including failed writes and replacements.
      verifiedFiles.delete(destination);
      verifiedFiles.delete(temp);
      try {
        const result = await RNFS.downloadFile({
          fromUrl: model.url,
          toFile: temp,
          progressDivider: 2,
          progress: e =>
            onProgress(
              model.file,
              e.contentLength ? e.bytesWritten / e.contentLength : 0,
            ),
        }).promise;
        if (
          result.statusCode !== 200 ||
          Number((await RNFS.stat(temp)).size) !== model.bytes ||
          (await RNFS.hash(temp, 'sha256')) !== model.sha256
        ) {
          throw new Error(`Download verification failed: ${model.file}`);
        }
        verifiedFiles.delete(destination);
        if (await RNFS.exists(destination)) {
          await RNFS.unlink(destination);
        }
        await RNFS.moveFile(temp, destination);
        onProgress(model.file, 1);
      } finally {
        verifiedFiles.delete(temp);
        if (await RNFS.exists(temp)) {
          await RNFS.unlink(temp);
        }
      }
    }
  } finally {
    downloadActive = false;
  }
}
export async function verifyMms() {
  return verifyFile(optionalModel('mms'));
}
