# Conventions

## Verification Architecture

- Pure crates (`spec`, `encoding`, `url`, `args`, `http`, `sha2`, `chacha_poly`, `x25519`, `bigint`, `x509`, `tls13`) compile with `#![targets("x86_64-linux")]`, `#![total]`, `proved = True`, and zero axioms.
- The executable crate (`cli`) compiles with `#![targets("x86_64-linux")]`, `#![never_panics]`, `proved = True`, `o3 = True`, and `whole_program = True`.
- Every crate stays strictly below 1,000 source lines.
- Every bug fix arrives with a test vector or AnTT theorem that fails without the fix.

## Algebraic and Cryptographic Verification Rules

- **2-adic Hensel lifting and CIOS word cancellation**: `curdle_bigint::mont_inv64` proves `(1 + m0 * result) % 2^64 == 0` for every odd modulus word `m0` via 6-step quadratic Hensel lifting (`mont_inv64_spec_correct`), discharging exact low-limb cancellation (`cios_low_limb_cancels`, `cios_shift_exact`) and `u64` carry bounds (`cios_carry_bounded`).
- **Finite-field ring homomorphisms**: `curdle_x25519` proves that executable `fe_carry`, `fe_add`, `fe_sub`, `fe_mul`, `fe_sq`, and `fe_mul_a24` preserve exact residue congruence modulo `2^255 - 19` (`fe_mul_congruent`, `fe_sub_congruent`). `curdle_chacha_poly` proves that `poly1305_mul_step` preserves exact Horner evaluation congruence modulo `2^130 - 5` (`poly1305_step_congruent`).
- **Authenticated round-trip, 96-bit wire-nonce injectivity, and `HkdfLabel` domain separation**: `curdle_chacha_poly` proves end-to-end AEAD round-trip recovery (`aead_authenticated_roundtrip`), forgery buffer preservation (`aead_forgery_preserves_ciphertext`), and full 12-byte wire-nonce injectivity (`tls13_record_nonce_injective_96`). `curdle_sha2` proves RFC 8446 §7.1 `HkdfLabel` serialization injectivity (`hkdf_label_injective`) so distinct `(out_len, label, context)` triples never collide onto one HKDF info block.
- **Codec round-trip completeness**: `curdle_encoding` proves list-level RFC 3986 percent-encoding round-trip recovery (`percent_roundtrip`) and 24-bit RFC 4648 Base64 3-byte quantum round-trip recovery (`b64_triplet_roundtrip`), while guaranteeing CRLF-free percent-encoded output for `--data-urlencode`.

## Performance and Streaming Rules

- **Constant-memory body streaming**: `cli` streams `Content-Length`, `Transfer-Encoding: chunked`, and `UntilEof` response bodies directly to the output file descriptor without accumulating the full payload in heap memory.
- **Linear chunk decoding**: `curdle_http::decode_chunked_from` advances a verified byte cursor (`chunk_cursor_trans`) across incremental socket reads so multi-thousand-chunk transfers run in `O(N)` time.
- **Single-flight handshake completion**: `cli` sets `TCP_NODELAY` and coalesces the TLS 1.3 `Client Finished` record and serialized HTTP/1.1 request into one outbound socket write.

## Protocol Security Rules

- **HTTP CRLF freedom and smuggling exclusion**: request serialization rejects any method, target, header name, or header value containing `\r` (`0x0d`) or `\n` (`0x0a`). Response header parsing rejects responses carrying both `Transfer-Encoding` and `Content-Length` (`smuggling_te_cl_rejected`), stacked `Transfer-Encoding` (`stacked_te_rejected`), or conflicting `Content-Length` values (RFC 9112 §6.3).
- **Irreversible cross-origin redirect credential stripping**: `curdle_url` proves RFC 6454 `same_origin_spec` is an equivalence relation (`same_origin_refl`, `same_origin_sym`, `same_origin_trans`), and `cli` monotonically disables credential forwarding across any multi-hop chain containing a cross-origin hop (`auth_chain_cross_hop_strips`), blocking `A -> B -> A` boomerang leaks.
- **Remote filename safety**: `-O` (`--remote-name`) extracts a non-empty basename free of `/` and `\0`, and rejects `.` and `..`.
- **TLS 1.3 anti-downgrade, SPKI public-key pinning, AEAD, and X.509 chain discipline**: `curdle_tls13` rejects RFC 8446 §4.1.3 `DOWNGRD\x00` and `DOWNGRD\x01` sentinels in constant time (`is_downgrade_random`), negotiates ALPN `http/1.1` (`0x0010`), rotates application traffic secrets on RFC 8446 §4.6.3 `KeyUpdate`, checks X25519 shared secrets for the all-zero output (RFC 7748 §6.1), hashes the leaf DER `SubjectPublicKeyInfo` TLV (`peer_spki_sha256`) so `--pinnedpubkey sha256//<base64>` verifies pin sets in constant time (`matches_spki_pin_digest`, `spki_pin_singleton_iff`) and aborts with exit `90` before sending `Client Finished` or HTTP request bytes, and verifies the server X.509 chain via 64-step backtracking DFS with monotonic `pathLenConstraint` enforcement (`path_len_step_monotonic`, `zero_path_len_blocks_sub_ca`).

## AnTT Proof Rules

- Run cold `--no-cache` verification (`./scripts/task lint`) across all 11 standalone specification projects (and `bazel test //...` for `url/specs/Lib.antt`) before opening any pull request.
- Keep `antt check` and `bazel build` warning-free, with zero holes and zero rejections.
- Avoid `data` as a variable name in AnTT (`data` is a reserved keyword); use `buf` or `bytes`.
