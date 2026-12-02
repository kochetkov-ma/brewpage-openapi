// QuickJSSyncVariant over the own engine build in dist/ (design D21); use with quickjs-emscripten-core 0.32.0.
export const WASM_URL = new URL("./dist/emscripten-module.wasm", import.meta.url);
export const MEMORY_INITIAL_PAGES = 256;
export const MEMORY_MAXIMUM_PAGES = 384;

export default {
  type: "sync",
  importFFI: () => import("./dist/ffi.mjs").then((m) => m.QuickJSFFI),
  importModuleLoader: () => import("./dist/emscripten-module.mjs").then((m) => m.default),
};
