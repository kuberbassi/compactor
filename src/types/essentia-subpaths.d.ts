declare module 'essentia.js/dist/essentia-wasm.es.js' {
  export const EssentiaWASM: {
    EssentiaJS?: new (isDebug?: boolean) => unknown;
    calledRun?: boolean;
    onRuntimeInitialized?: (() => void) | null;
    [key: string]: unknown;
  };
}

declare module 'essentia.js/dist/essentia.js-core.es.js' {
  import type { Essentia } from 'essentia.js';
  const EssentiaConstructor: new (wasm: unknown, isDebug?: boolean) => Essentia;
  export default EssentiaConstructor;
}
