import { modelTags, textChunks } from './languages.mjs?v=20261224-11';
let loading = null;
async function prepare() {
  if (!loading) loading = (async () => {
    const { pipeline, env } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    return pipeline('translation', 'Xenova/m2m100_418M', {
      revision: '9c374f0b7aca709787cea97b047bfbbd1559d177',
      dtype: 'q8',
      device: 'wasm',
      progress_callback: p => {
        if (p.status === 'progress') self.postMessage({type:'progress', text: 'Downloading ' + p.file + ' · ' + Math.round(p.progress || 0) + '%'});
        if (p.status === 'initiate') self.postMessage({type:'progress', text: 'Preparing ' + p.file + '…'});
      },
    });
  })().catch(error => { loading = null; throw error; });
  return loading;
}
self.onmessage = async ({data}) => {
  const { id, type, text, source, target } = data;
  try {
    if (type === 'prepare') { await prepare(); self.postMessage({id, type:'ready'}); return; }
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
