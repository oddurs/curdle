<p>
  <img src="site/logo.svg" alt="Glass of milk mark for curdle" width="64" height="80">
</p>

# curdle

HTTP/1.1 and TLS 1.3 command-line transfer client written in Rattle and proved in AnTT for `x86_64-linux`.

[CI status](https://github.com/oddurs/curdle/actions/workflows/ci.yml) · [Documentation site](https://oddurs.github.io/curdle/) · [Manual page](docs/curdle.1) · [MIT License](LICENSE)

---

`curdle` implements a verified subset of `curl` with zero C or Rust foreign-function dependencies (`cc_deps` and `rust_deps` stay unset). All eleven protocol, parser, and cryptographic libraries prove total termination and panic freedom (`#![total]`). The `curdle` executable proves panic freedom (`#![never_panics]`, `-O3 --whole-program`) and compiles to a `507.9 KiB` static-PIE `x86_64-linux` ELF binary with an unconditional machine-code verdict (`proved = True`, zero axioms, zero proof holes).

## Quickstart

Clone `curdle` beside a Rattle checkout (`../rattle`, or set `RATTLE_DIR`), install repository hooks, and run the full verification suite:

```sh
./scripts/setup
./scripts/task check
```

Run transfers with the verified binary at `bazel-bin/cli/curdle`:

```sh
# Fetch an HTTPS resource using system trust anchors and TLS 1.3 ALPN http/1.1
bazel-bin/cli/curdle https://example.com/

# Measure microsecond TLS 1.3 handshake and download telemetry without saving body bytes
bazel-bin/cli/curdle -s -o /dev/null \
  -w '%{scheme} %{http_code} tls=%{time_appconnect}s total=%{time_total}s rate=%{speed_download}B/s\n' \
  https://example.com/

# Follow 3xx redirects; cross-origin hops strip Basic credentials automatically
bazel-bin/cli/curdle -L -u user:secret https://example.com/login

# Pin an explicit PEM trust anchor bundle and post a request body
bazel-bin/cli/curdle --cacert /etc/ssl/certs/ca-certificates.crt \
  -H "Content-Type: application/json" \
  -d '{"ping":1}' \
  https://example.com/api
```

## Measured performance and memory

Measured with `./scripts/task bench` ([scripts/bench](scripts/bench)) on `x86_64-linux` (AMD Ryzen 5 5600X 6-Core, loopback TCP with `TCP_NODELAY` against OpenSSL 3.5.9 `TLS_CHACHA20_POLY1305_SHA256`, `507.9 KiB` static-PIE binary):

| Workload | Certificate and framing | Median latency | Sustained rate | Child max RSS |
| :--- | :--- | ---: | ---: | ---: |
| TLS 1.3 handshake + `GET` | ECDSA P-256 leaf, RSA-4096 root CA (`64 B` body) | `2.54 ms` (`1.86 ms` TLS) | — | `13,220 KiB` |
| TLS 1.3 handshake + `GET` | RSA-2048 PSS leaf, RSA-4096 root CA (`64 B` body) | `2.93 ms` (`2.18 ms` TLS) | — | `13,220 KiB` |
| TLS 1.3 bulk stream (`32 MiB`) | `Content-Length: 33554432` (`-o /dev/null`) | `93.6 ms` | `341.9 MiB/s` | `13,220 KiB` |
| TLS 1.3 chunked stream (`8 MiB`) | `Transfer-Encoding: chunked` (`2,048 × 4 KiB` chunks) | `31.2 ms` | `256.3 MiB/s` | `13,220 KiB` |

Key architectural properties behind these numbers:

- **64-bit CIOS Montgomery and Shamir ECDSA arithmetic** (`curdle_bigint`): RSA-2048/3072/4096 and NIST P-256/P-384 X.509 and `CertificateVerify` checks run word-level 64×64→128-bit Montgomery reductions and simultaneous double-scalar Jacobian point multiplication under `#![total]`.
- **Coalesced TLS 1.3 flight and in-place AEAD record sealing** (`curdle_tls13`, `curdle`): `seal_record` encrypts in place into one pre-sized frame buffer, and `curdle` enables `TCP_NODELAY` and coalesces the TLS 1.3 `Client Finished` record with the HTTP/1.1 request in a single `write(2)` burst.
- **Constant-memory (`O(1)`) streaming and `O(N)` chunk cursor** (`curdle_http`, `curdle`): Decrypted `Content-Length`, `chunked`, and `UntilEof` payloads stream straight to the output file descriptor (`13,220 KiB` peak child RSS regardless of payload size), while `decode_chunked_from` advances an incremental verified cursor without re-scanning earlier chunks.

## Verification ledger

Every crate stays under 1,000 lines so incremental proofs remain fast and well below the 50,000,000-step kernel limit. `./scripts/task lint` runs cold `antt check --no-cache` across all 11 AnTT specification libraries (66 admitted declarations).

| Crate | Path | Lines | Verdict mode | AnTT decls | Verified scope |
| :--- | :--- | ---: | :--- | ---: | :--- |
| `curdle_spec` | `spec/` | 5 | `#![total]` | 11 | Shared byte predicates (`no_crlf`, `safe_filename_bytes`, `eq_ascii_ci`) and algebraic lemmas |
| `curdle_encoding` | `encoding/` | 440 | `#![total]` | 5 | RFC 4648 Base64 codec, ASCII case-folding, bounded decimal and hex parsers |
| `curdle_url` | `url/` | 886 | `#![total]` | — | RFC 3986 HTTP/HTTPS URL parser, IPv4/IPv6 authority rules, relative `Location` resolver, effective URL formatter |
| `curdle_args` | `args/` | 734 | `#![total]` | 1 | `curl`-compatible flag parser, CRLF-free method validator, `-w` microsecond telemetry formatter (`speed_denom_positive`) |
| `curdle_http` | `http/` | 992 | `#![total]` | 2 | RFC 9110 / RFC 9112 request serializer, response head parser, redirect state machine, `O(N)` chunk cursor (`chunk_cursor_trans`) |
| `curdle_sha2` | `sha2/` | 796 | `#![total]` | 3 | FIPS 180-4 SHA-256 / SHA-384 / SHA-512, RFC 2104 HMAC, RFC 5869 HKDF, RFC 8446 `HKDF-Expand-Label` |
| `curdle_chacha_poly` | `chacha_poly/` | 567 | `#![total]` | 21 | RFC 8439 ChaCha20, Poly1305 (`LimbsValid` bounds), constant-time verify-then-decrypt `AEAD_CHACHA20_POLY1305` |
| `curdle_x25519` | `x25519/` | 506 | `#![total]` | 4 | RFC 7748 X25519 5×51-bit Montgomery ladder and non-zero shared-secret enforcement |
| `curdle_bigint` | `bigint/` | 996 | `#![total]` | 5 | 64-bit CIOS Montgomery modular arithmetic for RSA-2048/3072/4096 and Shamir NIST P-256 / P-384 ECDSA (`odd_word_nonzero`) |
| `curdle_x509` | `x509/` | 997 | `#![total]` | 3 | ASN.1 DER reader, PEM CA bundle parser, RFC 6125 SAN matcher, 64-step backtracking X.509 chain verifier |
| `curdle_tls13` | `tls13/` | 991 | `#![total]` | 8 | RFC 8446 TLS 1.3 handshake, ALPN `http/1.1`, in-place `TLS_CHACHA20_POLY1305_SHA256` record layer, post-handshake `KeyUpdate` |
| `curdle` | `cli/` | 996 | `#![never_panics]` | 3 | `TCP_NODELAY` & TLS 1.3 streaming transport, 4-distro Linux CA loader, redirect driver, `-w` telemetry, `curl` exit codes |
| **Total** | **12 crates** | **8,906** | **`proved = True`** | **66** | **Zero C/Rust FFI (`cc_deps` unset, `rust_deps` unset)** |

## Machine-checked security and safety theorems

Selected theorems proved in `*/specs/*.antt` and enforced on executable Rattle functions via `requires` and `ensures` contracts:

- **`chacha20_xor_roundtrip`** (`chacha_poly/specs/Lib.antt`): Applying RFC 8439 ChaCha20 keystream XOR encryption and decryption under identical `(key, counter, nonce)` recovers the exact plaintext length and every plaintext byte.
- **`open_in_place` verify-before-decrypt** (`chacha_poly/src/lib.rt`): `AEAD_CHACHA20_POLY1305` compares the 16-byte Poly1305 tag in constant time before running `chacha20_xor`; on tag mismatch (`result ≡ false`), `data.new ≡ data.old` holds unconditionally.
- **`tls13_nonce_injective` and `seq_advance_fresh_nonce`** (`tls13/specs/Lib.antt`): RFC 8446 §5.3 record nonce derivation (`iv_lo XOR seq`) is injective in `seq`, and `seq_advanced` (`new_seq ≡ old_seq + 1`) guarantees `record_nonce_lo iv_lo old_seq ≢ record_nonce_lo iv_lo new_seq`.
- **`sealed_fragment_within_bounds`** (`tls13/specs/Lib.antt`): Every TLSPlaintext fragment up to `16,384` bytes (`2^14`) seals into a valid TLSCiphertext fragment inside `[17, 16640]`.
- **`zero_shared_secret_rejected`** (`x25519/specs/Lib.antt`): An all-zero 32-byte Curve25519 Diffie-Hellman output refutes `NonZeroDhPost (some ...)` (`⊥`), ruling out low-order point contributive attacks (RFC 7748 §6.1).
- **`odd_word_nonzero`, `chunk_cursor_trans`, and `speed_denom_positive`** (`bigint/specs/Lib.antt`, `http/specs/Lib.antt`, `args/specs/Lib.antt`): Odd Montgomery modulus words satisfy `1 <= m0`, incremental HTTP chunked cursors preserve transitivity within buffer bounds, and `-w` download speed formatting clamps zero-microsecond intervals to `1 us`.
- **`no_crlf_append` and `no_crlf_snoc`** (`spec/specs/BytePredicates.antt`, `encoding/specs/Lib.antt`): Request methods, targets, header names, and header values preserve CRLF freedom under concatenation, preventing HTTP header smuggling.
- **`validity_window_ordered`** (`x509/specs/Lib.antt`): Any X.509 certificate accepted by `valid_at_time` satisfies `not_before <= not_after`.
- **`no_http_failure_below_400`** (`cli/specs/Lib.antt`): HTTP status codes `<= 399` never trigger `-f` / `--fail` exit code `22`.

## Supported flags and exit codes

| Flag | Action |
| :--- | :--- |
| `-X, --request <method>` | Set HTTP request method |
| `-H, --header <line>` | Append custom request header (`Name: Value`) |
| `-d, --data <data>` | Send HTTP request body (`--data-raw`, `--data-binary`; defaults method to `POST`) |
| `-i, --include` | Print HTTP response headers before response body |
| `-I, --head` | Send `HEAD` request and print response headers only |
| `-v, --verbose` | Log connection target, TLS 1.3 state, and HTTP headers to `stderr` |
| `-s, --silent` / `-S, --show-error` | Suppress progress diagnostics; `-S` keeps fatal error lines on `stderr` |
| `-f, --fail` | Exit with code `22` without writing body when HTTP status is `>= 400` |
| `-L, --location` / `--max-redirs <n>` | Follow HTTP `301`, `302`, `303`, `307`, `308` redirects (default cap: `50`) |
| `-o, --output <file>` / `-O, --remote-name` | Stream response to `<file>` or verified URL basename |
| `-u, --user <user:password>` | Send HTTP Basic `Authorization` header |
| `-A, --user-agent <name>` | Override `User-Agent` header (default: `curdle/0.1.0`) |
| `-m, --max-time <s>` / `--connect-timeout <s>` | Enforce transfer deadline and TCP connect timeout in seconds |
| `--cacert <file>` / `-k, --insecure` | Load custom PEM CA bundle, or skip X.509 verification (`-k`) |
| `-w, --write-out <format>` | Write transfer telemetry (`%{http_code}`, `%{time_connect}`, `%{time_appconnect}`, `%{time_starttransfer}`, `%{time_total}`, `%{size_download}`, `%{size_header}`, `%{speed_download}`, `%{num_redirects}`, `%{url_effective}`, `%{scheme}`) |
| `-h, --help` / `-V, --version` | Print usage text or build version and exit `0` |

Exit codes follow `curl`: `0` (success), `1` (unsupported scheme), `2` (bad flag or init failure), `3` (malformed URL), `6` (DNS resolution failed), `7` (TCP connect failed), `8` (malformed HTTP response or chunk framing), `22` (`-f` HTTP status `>= 400`), `23` (local output write error), `28` (timeout), `35` (TLS 1.3 handshake or record error), `47` (redirect limit exceeded), `56` (socket receive error or truncated body), `60` (X.509 peer verification failed), `77` (CA bundle unreadable or invalid PEM).

## Packaging, manual page, and shell completions

Build a release archive bundling the verified `curdle` binary, UNIX manual page ([docs/curdle.1](docs/curdle.1)), and tab completions ([completions/curdle.bash](completions/curdle.bash), [completions/curdle.zsh](completions/curdle.zsh), [completions/curdle.fish](completions/curdle.fish)):

```sh
./scripts/task dist 0.1.0
man -l docs/curdle.1
```

`./scripts/task dist` writes `dist/curdle-0.1.0-x86_64-linux.tar.gz` and its `.sha256` digest ready for `/usr/local` or `~/.local` extraction.

## Development workflow

All checks and branch operations run through `scripts/task` and `scripts/agent` (see [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/conventions.md](docs/conventions.md)):

```sh
./scripts/agent doctor
./scripts/agent start feat/short-slug
./scripts/task check
./scripts/task bench
./scripts/agent commit "feat(scope): imperative summary"
./scripts/agent pr
./scripts/agent done
```
