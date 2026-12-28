# webp 인코더(jSquash)

Safari(아이폰 포함)는 canvas에서 webp를 만들지 못합니다. 관리자 페이지의 사진 올리기는 그런 브라우저에서만 이 WebAssembly 인코더로 webp를 만듭니다.

- 출처: npm `@jsquash/webp` 1.5.0 (https://github.com/jamsinclair/jSquash), Apache-2.0(`LICENSE`). 안의 libwebp는 BSD(`codec/LICENSE.codec.md`).
- 고친 곳: `encode.js`에서 `wasm-feature-detect`를 불러오는 줄과 SIMD판을 고르는 부분을 뺐습니다. 늘 `codec/enc/webp_enc.js`(기본판)를 씁니다.
- 싣는 파일: `encode.js`, `meta.js`, `utils.js`, `codec/enc/webp_enc.js`, `codec/enc/webp_enc.wasm`.
- 관리자 페이지 CSP에 `'wasm-unsafe-eval'`이 있는 까닭이 이 인코더입니다(`functions/_lib/http.js`).
