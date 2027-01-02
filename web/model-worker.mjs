import {verifyFiles} from './verify-model.mjs?v=20270102-2';
import { modelTags, textChunks } from './languages.mjs?v=20270102-2';
let loading = null;
const revision='9c374f0b7aca709787cea97b047bfbbd1559d177';
const checksums={
  "onnx/decoder_model_merged_quantized.onnx": "007654bcabb6cea6fd3bde34ce933137b431330b3755781145d7b6906270b45a",
  "onnx/encoder_model_quantized.onnx": "13a94e354a9140764eb81102d77d3ec6952d796e6f113c651eeb3c3443da0386",
  "tokenizer_config.json": "bacfd4b9da25a61e01f17abe660465f616c9a1a3f5e23ab9ad3326c3788f2d9f",
  "tokenizer.json": "03d9e111731c2d71f39a2c2a88499743e4c251385d07f0384b4349a23ba54363",
  "generation_config.json": "722210dd0bee7bef4e8e7f9a8574d8c56a2dfff723d73f390ce67892740b9009",
  "config.json": "1dbdf77ddc7809acd4c54ccf0eab46f840b40174afb1b6f6de8787244e832938"
};
async function prepare(install=false) {
  if (!loading) loading = (async () => {
    await verifyFiles('m2m100_418M',revision,checksums,install);
    const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    return pipeline('translation', 'Xenova/m2m100_418M', {
      revision,
      dtype: 'q8',
      device: 'wasm',
      progress_callback: p => {
        if (p.status === 'progress') self.postMessage({type:'progress', text: 'Loading ' + p.file + ' · ' + Math.round(p.progress || 0) + '%'});
        if (p.status === 'initiate') self.postMessage({type:'progress', text: 'Preparing ' + p.file + '…'});
      },
    });
  })().catch(error => { loading = null; throw error; });
  return loading;
}
self.onmessage = async ({data}) => {
  const { id, type, text, source, target } = data;
  try {
    if (type === 'prepare') { await prepare(true); self.postMessage({id, type:'ready'}); return; }
    if (!modelTags.includes(source) || !modelTags.includes(target)) throw new Error('The M2M100 model does not support this language pair.');
    const translator = await prepare();
    const paragraphs = [];
    for (const paragraph of text.split('\n')) {
      const parts = [];
      for (const chunk of textChunks(paragraph)) {
        const result = await translator(chunk, {src_lang:source, tgt_lang:target, max_new_tokens:384});
        const value = result[0]?.translation_text?.trim();
        if (!value) throw new Error('The model returned no translation. Rephrase and retry.');
        parts.push(value);
      }
      paragraphs.push(parts.join(' '));
    }
    self.postMessage({id, type:'result', text:paragraphs.join('\n')});
  } catch (error) { self.postMessage({id, type:'error', text:error.message || String(error)}); }
};
