# Local Profile A demo (not integrated)
Source pin: `7dc78f0d569fd67fa92785871f2d44285080f043`. This standalone page uses only explicit synthetic binary probabilities, preserves existing /estimate median/IQR, and has no room/network/state mutation. It consumes the existing QLF fixture file and existing Rust/wasm-bindgen output; no JS arithmetic or fallback implementation.

On a machine with the matching authorized Rust wasm32 target, locked dependencies and wasm-pack toolchain available, from repository root build the existing crate:

```sh
wasm-pack build crates/mre-core --target web --out-dir ../../tools/mre-profile-a-demo/generated -- --features wasm
python -m http.server 8739 --bind 127.0.0.1
```

Open http://127.0.0.1:8739/tools/mre-profile-a-demo/ in the local browser. Click "Check 12 bundled QLF vectors" and require exact output 12/12. No result is asserted when generated WASM is absent. Generated files are build artifacts, not source changes. The Node harness test checks only fixture comparison/reporting logic, not the Wasm calculation. Browser/runtime output and native core testing must be recorded separately.
