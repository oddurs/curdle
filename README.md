<p>
  <img src="site/logo.svg" alt="Glass of milk mark for curdle" width="64" height="80">
</p>

# curdle

HTTP/1.1 and TLS 1.3 command-line transfer client written in Rattle and proved in AnTT for `x86_64-linux`.

[CI status](https://github.com/oddurs/curdle/actions/workflows/ci.yml) · [Documentation site](https://oddurs.github.io/curdle/) · [MIT License](LICENSE)

---

`curdle` implements a verified subset of `curl` with zero C or Rust foreign-function dependencies (`cc_deps` and `rust_deps` stay unset). All eleven protocol, parser, and cryptographic libraries prove total termination and panic freedom (`#![total]`). The `curdle` executable proves panic freedom (`#![never_panics]`, `-O3 --whole-program`) and compiles to a static-PIE `x86_64-linux` ELF binary with an unconditional machine-code verdict (`proved = True`, zero axioms, zero proof holes).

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

# Inspect response headers and TLS 1.3 handshake state
bazel-bin/cli/curdle -v -I https://example.com/

# Follow 3xx redirects; cross-origin hops strip Basic credentials automatically
bazel-bin/cli/curdle -L -u user:secret https://example.com/login

# Pin an explicit PEM trust anchor bundle and post a request body
bazel-bin/cli/curdle --cacert /etc/ssl/certs/ca-certificates.crt \
  -H "Content-Type: application/json" \
  -d '{"ping":1}' \
  https://example.com/api
```

## Verification ledger

Every crate stays under 1,000 lines so incremental proofs remain fast and well below the 50,000,000-step kernel limit. `./scripts/task lint` runs cold `antt check --no-cache` across all 11 AnTT specification libraries (63 admitted declarations).

| Crate | Path | Lines | Verdict mode | AnTT decls | Verified scope |
| :--- | :--- | ---: | :--- | ---: | :--- |
| `curdle_spec` | `spec/` | 5 | `#![total]` | 11 | Shared byte predicates (`no_crlf`, `safe_filename_bytes`, `eq_ascii_ci`) and algebraic lemmas |
| `curdle_encoding` | `encoding/` | 440 | `#![total]` | 5 | RFC 4648 Base64 codec, ASCII case-folding, bounded decimal and hex parsers |
| `curdle_url` | `url/` | 875 | `#![total]` | — | RFC 3986 HTTP/HTTPS URL parser, IPv4/IPv6 authority rules, relative `Location` resolver, origin comparison |
| `curdle_args` | `args/` | 578 | `#![total]` | 0 | `curl`-compatible flag parser with non-empty CRLF-free method token guarantees |
| `curdle_http` | `http/` | 991 | `#![total]` | 1 | RFC 9110 / RFC 9112 request serializer, response head parser, redirect state machine, chunked decoder |
| `curdle_sha2` | `sha2/` | 796 | `#![total]` | 3 | FIPS 180-4 SHA-256 / SHA-384 / SHA-512, RFC 2104 HMAC, RFC 5869 HKDF, RFC 8446 `HKDF-Expand-Label` |
| `curdle_chacha_poly` | `chacha_poly/` | 567 | `#![total]` | 21 | RFC 8439 ChaCha20, Poly1305 (`LimbsValid` bounds), constant-time verify-then-decrypt `AEAD_CHACHA20_POLY1305` |
| `curdle_x25519` | `x25519/` | 506 | `#![total]` | 4 | RFC 7748 X25519 5×51-bit Montgomery ladder and non-zero shared-secret enforcement |
| `curdle_bigint` | `bigint/` | 995 | `#![total]` | 4 | Fixed-width modular arithmetic for RSA-2048/3072/4096 (PSS and PKCS#1 v1.5) and NIST P-256 / P-384 ECDSA |
| `curdle_x509` | `x509/` | 997 | `#![total]` | 3 | ASN.1 DER reader, PEM CA bundle parser, RFC 6125 SAN matcher, 64-step backtracking X.509 chain verifier |
| `curdle_tls13` | `tls13/` | 994 | `#![total]` | 8 | RFC 8446 TLS 1.3 handshake, ALPN `http/1.1`, `TLS_CHACHA20_POLY1305_SHA256` record layer, post-handshake `KeyUpdate` |
| `curdle` | `cli/` | 997 | `#![never_panics]` | 3 | TCP and TLS 1.3 socket transport, 4-distro Linux CA bundle loader, redirect driver, `curl` exit code mapper |
| **Total** | **12 crates** | **8,741** | **`proved = True`** | **63** | **Zero C/Rust FFI (`cc_deps` unset, `rust_deps` unset)** |

## Machine-checked security theorems

Selected theorems proved in `*/specs/*.antt` and enforced on executable Rattle functions via `requires` and `ensures` contracts:

- **`chacha20_xor_roundtrip`** (`chacha_poly/specs/Lib.antt`): Applying RFC 8439 ChaCha20 keystream XOR encryption and decryption under identical `(key, counter, nonce)` recovers the exact plaintext length and every plaintext byte.
- **`open_in_place` verify-before-decrypt** (`chacha_poly/src/lib.rt`): `AEAD_CHACHA20_POLY1305` compares the 16-byte Poly1305 tag in constant time before running `chacha20_xor`; on tag mismatch (`result ≡ false`), `data.new ≡ data.old` holds unconditionally.
- **`tls13_nonce_injective` and `seq_advance_fresh_nonce`** (`tls13/specs/Lib.antt`): RFC 8446 §5.3 record nonce derivation (`iv_lo XOR seq`) is injective in `seq`, and `seq_advanced` (`new_seq ≡ old_seq + 1`) guarantees `record_nonce_lo iv_lo old_seq ≢ record_nonce_lo iv_lo new_seq`.
- **`sealed_fragment_within_bounds`** (`tls13/specs/Lib.antt`): Every TLSPlaintext fragment up to `16,384` bytes (`2^14`) seals into a valid TLSCiphertext fragment inside `[17, 16640]`.
- **`zero_shared_secret_rejected`** (`x25519/specs/Lib.antt`): An all-zero 32-byte Curve25519 Diffie-Hellman output refutes `NonZeroDhPost (some ...)` (`⊥`), ruling out low-order point contributive attacks (RFC 7748 §6.1).
- **`no_crlf_append` and `no_crlf_snoc`** (`spec/specs/BytePredicates.antt`, `encoding/specs/Lib.antt`): Request methods, targets, header names, and header values preserve CRLF freedom under concatenation, preventing HTTP header smuggling.
- **`validity_window_ordered`** (`x509/specs/Lib.antt`): Any X.509 certificate accepted by `valid_at_time` satisfies `not_before <= not_after`.
- **`no_http_failure_below_400`** (`cli/specs/Lib.antt`): HTTP status codes `<= 399` never trigger `-f` / `--fail` exit code `22`.

## Protocol and security rules

- **TLS 1.3 handshake and record layer**: Offers `TLS_CHACHA20_POLY1305_SHA256` (`0x1303`), X25519 key share (`0x001d`), SNI for DNS hosts (omitted for IPv4 and IPv6 literals per RFC 6066 §3), and ALPN `http/1.1` (`0x0010`). Rejects downgrade attempts, HelloRetryRequest loops, and unoffered ALPN protocols in `EncryptedExtensions`. Handles post-handshake `NewSessionTicket` and `KeyUpdate` (`hs_type == 24`) bidirectional traffic secret rotation.
- **X.509 chain verification**: Parses PEM trust bundles across Debian/Ubuntu (`/etc/ssl/certs/ca-certificates.crt`), RHEL/Fedora (`/etc/pki/tls/certs/ca-bundle.crt`), openSUSE (`/etc/ssl/ca-bundle.pem`), and Alpine (`/etc/ssl/cert.pem`), or an explicit `--cacert <file>`. Searches intermediate chains with a 64-step cycle-free backtracking DFS up to 8 hops so dead-end cross-signed intermediates do not mask valid trust paths.
- **HTTP/1.1 framing and redirect hygiene**: Rejects responses carrying both `Transfer-Encoding` and `Content-Length` or conflicting `Content-Length` headers (RFC 9112 §6.3). Strips `Authorization` credentials whenever `-L` crosses scheme, host, or port boundaries. Rejects `/`, `\0`, `.`, and `..` in `-O` remote filenames.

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
| `-o, --output <file>` / `-O, --remote-name` | Write response to `<file>` or verified URL basename |
| `-u, --user <user:password>` | Send HTTP Basic `Authorization` header |
| `-A, --user-agent <name>` | Override `User-Agent` header (default: `curdle/0.1.0`) |
| `-m, --max-time <s>` / `--connect-timeout <s>` | Enforce transfer deadline and TCP connect timeout in seconds |
| `--cacert <file>` / `-k, --insecure` | Load custom PEM CA bundle, or skip X.509 verification (`-k`) |
| `-h, --help` / `-V, --version` | Print usage text or build version and exit `0` |

Exit codes follow `curl`: `0` (success), `1` (unsupported scheme), `2` (bad flag or init failure), `3` (malformed URL), `6` (DNS resolution failed), `7` (TCP connect failed), `8` (malformed HTTP response or chunk framing), `22` (`-f` HTTP status `>= 400`), `23` (local output write error), `28` (timeout), `35` (TLS 1.3 handshake or record error), `47` (redirect limit exceeded), `56` (socket receive error or truncated body), `60` (X.509 peer verification failed), `77` (CA bundle unreadable or invalid PEM).

## Development workflow

All checks and branch operations run through `scripts/task` and `scripts/agent` (see [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/conventions.md](docs/conventions.md)):

```sh
./scripts/agent doctor
./scripts/agent start feat/short-slug
./scripts/task check
./scripts/agent commit "feat(scope): imperative summary"
./scripts/agent pr
./scripts/agent done
```
