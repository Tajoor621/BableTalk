// Job identity is scoped to a feature, not the whole interface.
export class JobHub {
  #jobs=new Map();
  #changed;
  constructor(changed=()=>{}) {this.#changed=changed;}
  active(scope) {return this.#jobs.get(scope)||null;}
  start(scope) {
    this.cancel(scope);
    const controller=new AbortController();
    const job={
      scope,signal:controller.signal,
      current:()=>this.#jobs.get(scope)===job&&!controller.signal.aborted,
      check:()=>{if(!job.current())throw new DOMException('Cancelled.','AbortError');},
      abort:()=>controller.abort(),
    };
    this.#jobs.set(scope,job);this.#changed(scope,true);return job;
  }
  finish(job) {
    if(this.#jobs.get(job.scope)!==job)return false;
    this.#jobs.delete(job.scope);this.#changed(job.scope,false);return true;
  }
  cancel(scope) {
    const job=this.#jobs.get(scope);
    if(!job)return false;
    this.#jobs.delete(scope);job.abort();this.#changed(scope,false);return true;
  }
}
// Heavy WASM engines must not compete for mobile memory. Online jobs never wait
// here. Cancelling a queued job does not cancel the job that currently owns it.
export class SerialQueue {
  #tail=Promise.resolve();
  async run(job,fn) {
    const previous=this.#tail;
    let release;
    this.#tail=new Promise(resolve=>{release=resolve;});
    await previous;
    try{job.check();return await fn();}finally{release();}
  }
}
export function abortable(promise,signal,timeout,message='Operation timed out.') {
  return new Promise((resolve,reject)=>{
    let timer;
    const end=(fn,value)=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);fn(value);};
    const cancel=()=>end(reject,new DOMException('Cancelled.','AbortError'));
    Promise.resolve(promise).then(v=>end(resolve,v),e=>end(reject,e));
    if(signal?.aborted){cancel();return;}
    signal?.addEventListener('abort',cancel,{once:true});
    if(timeout)timer=setTimeout(()=>end(reject,new Error(message)),timeout);
  });
}
