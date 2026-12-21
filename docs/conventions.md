# Conventions

## Verification Architecture

- Pure crates (`spec`, `encoding`, `url`, `args`, `http`, `sha2`, `chacha_poly`, `x25519`, `bigint`, `x509`, `tls13`) compile with `#![targets("x86_64-linux")]`, `#![total]`, `proved = True`, and zero axioms.
- The executable crate (`cli`) compiles with `#![targets("x86_64-linux")]`, `#![never_panics]`, `proved = True`, `o3 = True`, and `whole_program = True`.
- Every crate stays strictly below 1,000 source lines.
- Every bug fix arrives with a test vector or AnTT theorem that fails without the fix.

## Performance and Streaming Rules

- **Constant-memory body streaming**: `cli` streams `Content-Length`, `Transfer-Encoding: chunked`, and `UntilEof` response bodies directly to the output file descriptor without accumulating the full payload in heap memory.
- **Linear chunk decoding**: `curdle_http::decode_chunked_from` advances a verified byte cursor (`chunk_cursor_trans`) across incremental socket reads so multi-thousand-chunk transfers run in `O(N)` time.
- **Word-level public-key arithmetic**: `curdle_bigint` executes RSA-2048/3072/4096 and NIST P-256/P-384 modular reductions via 64-bit CIOS Montgomery multiplication (`odd_word_nonzero`) and Shamir simultaneous double-scalar multiplication.
- **Single-flight handshake completion**: `cli` sets `TCP_NODELAY` and coalesces the TLS 1.3 `Client Finished` record and serialized HTTP/1.1 request into one outbound socket write when a request fits within a single flight.

## Protocol Security Rules

- **HTTP CRLF freedom**: request serialization rejects any method, target, header name, or header value containing `\r` (`0x0d`) or `\n` (`0x0a`).
- **HTTP framing disambiguation**: response header parsing rejects responses that carry both `Transfer-Encoding` and `Content-Length`, or conflicting `Content-Length` values (RFC 9112 §6.3).
- **Cross-origin redirect hygiene**: `-L` redirect resolution strips explicit `Authorization` credentials whenever scheme, host, or port changes across hops.
- **Remote filename safety**: `-O` (`--remote-name`) extracts a non-empty basename free of `/` and `\0`, and rejects `.` and `..`.
- **TLS 1.3 AEAD and key-update discipline**: `AEAD_CHACHA20_POLY1305` verifies the 16-byte Poly1305 tag in constant time before exposing plaintext, derives fresh per-record nonces (`seq_advance_fresh_nonce`), negotiates ALPN `http/1.1` (`0x0010`), rotates application traffic secrets on RFC 8446 §4.6.3 `KeyUpdate`, checks X25519 shared secrets for the all-zero output (RFC 7748 §6.1), and verifies the server X.509 certificate chain via bounded backtracking DFS against the configured CA bundle unless `-k` (`--insecure`) is explicitly requested.

## AnTT Proof Rules

- Run cold `--no-cache` verification (`./scripts/task lint`) across all 11 specification libraries before opening any pull request.
- Keep `antt check` and `bazel build` warning-free, with zero holes and zero rejections.
- Avoid `data` as a variable name in AnTT (`data` is a reserved keyword); use `buf` or `bytes`.
