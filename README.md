<p>
  <img src="site/logo.svg" alt="Glass of milk mark for curdle" width="64" height="80">
</p>

# curdle

HTTP/1.1 and TLS 1.3 command-line transfer client written in Rattle and proved in AnTT for `x86_64-linux`.

[CI status](https://github.com/oddurs/curdle/actions/workflows/ci.yml) · [Documentation site](https://oddurs.github.io/curdle/) · [Manual page](docs/curdle.1) · [MIT License](LICENSE)

---

`curdle` implements a verified subset of `curl` with zero C or Rust foreign-function dependencies (`cc_deps` and `rust_deps` stay unset). All eleven protocol, parser, and cryptographic libraries prove total termination and panic freedom (`#![total]`), including machine-checked finite-field ring homomorphisms over $\mathbb{F}_{2^{255}-19}$ and $\mathbb{F}_{2^{130}-5}$ and 2-adic Hensel lifting for 64-bit Montgomery arithmetic. The `curdle` executable proves panic freedom (`#![never_panics]`, `-O3 --whole-program`) and compiles to a `512.1 KiB` static-PIE `x86_64-linux` ELF binary with an unconditional machine-code verdict (`proved = True`, zero axioms, zero proof holes).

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

# Follow 3xx redirects; cross-origin hops strip Basic credentials irreversibly
bazel-bin/cli/curdle -L -u user:secret https://example.com/login

# Pin the server leaf SPKI SHA-256 public key digest and post JSON
bazel-bin/cli/curdle \
  --pinnedpubkey 'sha256//YhKJKSzoTt2b5FP18fvpHo7fJYqQCjAa3HWY3tvRMwE=' \
  --json '{"ping":1}' \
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

- **64-bit CIOS Montgomery and Shamir ECDSA arithmetic** (`curdle_bigint`): RSA-2048/3072/4096 and NIST P-256/P-384 X.509 and `CertificateVerify` checks run word-level 64×64→128-bit Montgomery reductions (`mont_inv64_spec_correct`, `cios_low_limb_cancels`) and simultaneous double-scalar Jacobian point multiplication under `#![total]`.
- **Coalesced TLS 1.3 flight and in-place AEAD record sealing** (`curdle_tls13`, `curdle`): `seal_record` encrypts in place into one pre-sized frame buffer, and `curdle` enables `TCP_NODELAY` and coalesces the TLS 1.3 `Client Finished` record with the HTTP/1.1 request in a single `write(2)` burst.
- **Constant-memory (`O(1)`) streaming and `O(N)` chunk cursor** (`curdle_http`, `curdle`): Decrypted `Content-Length`, `chunked`, and `UntilEof` payloads stream straight to the output file descriptor (`13,220 KiB` peak child RSS regardless of payload size), while `decode_chunked_from` advances an incremental verified cursor without re-scanning earlier chunks.

## Verification ledger

Every crate stays under 1,000 lines so incremental proofs remain fast and well below the 50,000,000-step kernel limit. `./scripts/task lint` runs cold `antt check --no-cache` across all 11 standalone AnTT specification libraries (`171` admitted declarations, plus `9` Bazel-checked origin equivalence declarations in `url/specs/Lib.antt` = `180` specification declarations total).

| Crate | Path | Lines | Verdict mode | AnTT decls | Verified scope |
| :--- | :--- | ---: | :--- | ---: | :--- |
| `curdle_spec` | `spec/` | 5 | `#![total]` | 16 | Byte predicates (`no_crlf`, `safe_filename_bytes`) and `eq_ascii_ci` lowercase-quotient equivalence relation |
| `curdle_encoding` | `encoding/` | 593 | `#![total]` | 23 | RFC 4648 Base64 & RFC 3986 percent-codec round-trip proofs (`percent_roundtrip`, `b64_triplet_roundtrip`), decimal/hex parsers |
| `curdle_url` | `url/` | 886 | `#![total]` | 9* | RFC 3986 HTTP/HTTPS parser, IPv4/IPv6 authority rules, RFC 6454 `same_origin` equivalence (`same_origin_trans`) |
| `curdle_args` | `args/` | 910 | `#![total]` | 1 | `curl` flag & SPKI pin-set parser (`--pinnedpubkey`, `--json`, `--data-urlencode`, `-D`, `-e`, `-r`), `-w` telemetry (`speed_denom_positive`) |
| `curdle_http` | `http/` | 992 | `#![total]` | 5 | RFC 9110 / RFC 9112 serializer & parser, `CL.TE`/`TE.CL` smuggling exclusion (`smuggling_te_cl_rejected`), `O(N)` chunk cursor |
| `curdle_sha2` | `sha2/` | 815 | `#![total]` | 13 | SHA-256/384/512, HMAC, HKDF, `HkdfLabel` injectivity (`hkdf_label_injective`), constant-time SPKI pin matching (`spki_pin_singleton_iff`) |
| `curdle_chacha_poly` | `chacha_poly/` | 572 | `#![total]` | 38 | RFC 8439 ChaCha20, Poly1305 $\mathbb{F}_{2^{130}-5}$ Horner congruence, AEAD round-trip & forgery no-op, 96-bit wire-nonce injectivity |
| `curdle_x25519` | `x25519/` | 524 | `#![total]` | 25 | RFC 7748 Curve25519 $\mathbb{F}_{2^{255}-19}$ 5-limb carry/add/sub/mul ring homomorphisms and non-zero DH enforcement |
| `curdle_bigint` | `bigint/` | 998 | `#![total]` | 22 | 6-step 2-adic Hensel inverse (`mont_inv64_spec_correct`), CIOS cancellation, RSA-2048/3072/4096 & Shamir P-256 / P-384 ECDSA |
| `curdle_x509` | `x509/` | 993 | `#![total]` | 6 | ASN.1 DER & SPKI extractor, PEM bundle parser, RFC 6125 SAN matcher, 64-step DFS chain verifier, `pathLenConstraint` monotonicity |
| `curdle_tls13` | `tls13/` | 993 | `#![total]` | 16 | RFC 8446 TLS 1.3 handshake, `DOWNGRD` sentinel defense, leaf SPKI SHA-256 capture, ALPN `http/1.1`, `KeyUpdate` |
| `curdle` | `cli/` | 997 | `#![never_panics]` | 6 | `TCP_NODELAY` & TLS 1.3 streaming transport, pre-flight SPKI pin gate (exit `90`), irreversible redirect auth stripping, `-w` telemetry |
| **Total** | **12 crates** | **9,278** | **`proved = True`** | **180** | **171 cold `antt --no-cache` + 9* Bazel `curdle_url`; zero C/Rust FFI** |

## Machine-checked algebraic and protocol theorems

Selected theorems proved in `*/specs/*.antt` and enforced on executable Rattle functions via `requires` and `ensures` contracts:

- **`mont_inv64_spec_correct`, `cios_low_limb_cancels`, and `cios_shift_exact`** (`bigint/specs/Lib.antt`, `bigint/src/lib.rt`): Six 64-bit wrapped steps of the positive 2-adic Hensel recurrence $n_{k+1} = n_k (2 + m_0 n_k) \bmod 2^{64}$ satisfy $(1 + m_0 \cdot \text{mont\_inv64}(m_0)) \bmod 2^{64} \equiv 0$ for every odd modulus word $m_0$, guaranteeing $(t_0 + q \cdot m_0) \bmod 2^{64} \equiv 0$ (zero remainder lost on right-shift `>> 64`) and carry $< 2^{64}$ (`cios_carry_bounded`).
- **`fe_carry_congruent`, `fe_add_congruent`, `fe_sub_congruent`, and `fe_mul_congruent`** (`x25519/specs/Lib.antt`, `x25519/src/lib.rt`): Executable 5-limb radix-$2^{51}$ Curve25519 field operations (`fe_carry`, `fe_add`, `4p`-biased `fe_sub`, `fe_mul_a24`, `fe_mul`, `fe_sq`) preserve exact integer valuation congruence modulo $2^{255} - 19$.
- **`poly1305_step_congruent`** (`chacha_poly/specs/Lib.antt`, `chacha_poly/src/lib.rt`): Executable 3-limb radix-$2^{44}$ `poly1305_mul_step` satisfies $\text{poly\_h}(st_{\text{new}}) \bmod (2^{130} - 5) \equiv ((\text{poly\_h}(st_{\text{old}}) + m) \cdot r) \bmod (2^{130} - 5)$.
- **`aead_authenticated_roundtrip` and `aead_forgery_preserves_ciphertext`** (`chacha_poly/specs/Lib.antt`, `chacha_poly/src/lib.rt`): Sealing `(key, nonce, aad, pt)` and opening with the resulting tag recovers every byte of `pt`, while any modified tag (`bad_tag ≢ mac`) returns `false` before decryption and preserves the ciphertext buffer untouched (`data.new ≡ data.old`).
- **`tls13_record_nonce_injective_96`, `hkdf_label_injective`, and `epoch_ordered_fresh_nonces`** (`chacha_poly/specs/Lib.antt`, `sha2/specs/Lib.antt`, `tls13/specs/Lib.antt`): Executable 12-byte `tls13_record_nonce(iv, seq)` is injective across the entire 64-bit sequence space (`seq < 2^64`), any two ordered records `seq1 < seq2` use distinct AEAD nonces, and RFC 8446 §7.1 `HkdfLabel` serialization is injective across all `(out_len, label, context)` domain-separation triples.
- **`percent_roundtrip`, `b64_triplet_roundtrip`, and `spki_pin_singleton_iff`** (`encoding/specs/Lib.antt`, `sha2/specs/Lib.antt`): List-level RFC 3986 percent-decoding recovers every percent-encoded byte sequence (`spec_percent_decode (spec_percent_encode xs) ≡ some xs`), 24-bit RFC 4648 Base64 encoding/decoding round-trips every 3-byte quantum, and constant-time `matches_spki_pin_digest` rejects empty pin sets while matching `--pinnedpubkey` SHA-256 digests without early-return timing side channels.
- **`downgrade_tls12_sentinel_caught` and `downgrade_tls11_sentinel_caught`** (`tls13/specs/Lib.antt`, `tls13/src/lib.rt`): Constant-time 8-byte `is_downgrade_random` detects RFC 8446 §4.1.3 `DOWNGRD\x01` and `DOWNGRD\x00` tails in `ServerHello.random`.
- **`eq_ascii_ci_iff_lower_eq`, `same_origin_trans`, and `auth_chain_cross_hop_strips`** (`spec/specs/BytePredicates.antt`, `url/specs/Lib.antt`, `cli/specs/Lib.antt`): Case-insensitive hostname comparison is a quotient equivalence relation (`eq_ascii_ci xs ys ≡ true ↔ to_lower(xs) ≡ to_lower(ys)`), RFC 6454 `same_origin_spec` is reflexive/symmetric/transitive, and any cross-origin redirect hop irreversibly strips `Authorization` credentials across all remaining hops (blocking `A -> B -> A` boomerang leaks).
- **`smuggling_te_cl_rejected` and `zero_path_len_blocks_sub_ca`** (`http/specs/Lib.antt`, `x509/specs/Lib.antt`): HTTP/1.1 responses carrying both `Transfer-Encoding` and `Content-Length` are rejected (RFC 9112 §6.3), and X.509 `pathLenConstraint == 0` blocks subordinate intermediate CAs (RFC 5280 §4.2.1.9).

## Supported flags and exit codes

| Flag | Action |
| :--- | :--- |
| `-X, --request <method>` | Set HTTP request method |
| `-H, --header <line>` | Append custom request header (`Name: Value`) |
| `-d, --data <data>` | Send HTTP request body (`--data-raw`, `--data-binary`; defaults method to `POST`) |
| `--data-urlencode <data>` | Percent-encode form operand (`name=value`, `=value`, or `value`) per RFC 3986 §2.1 |
| `--json <data>` | Send JSON `POST` body and default `Content-Type` and `Accept` to `application/json` |
| `-i, --include` | Print HTTP response headers before response body |
| `-I, --head` | Send `HEAD` request and print response headers only |
| `-D, --dump-header <file>` | Write received HTTP response headers (across redirects) to `<file>` or `-` |
| `-e, --referer <url>` / `-r, --range <range>` | Send `Referer: <url>` or `Range: bytes=<range>` request headers |
| `-v, --verbose` | Log connection target, TLS 1.3 state, and HTTP headers to `stderr` |
| `-s, --silent` / `-S, --show-error` | Suppress progress diagnostics; `-S` keeps fatal error lines on `stderr` |
| `-f, --fail` | Exit with code `22` without writing body when HTTP status is `>= 400` |
| `-L, --location` / `--max-redirs <n>` | Follow HTTP `301`, `302`, `303`, `307`, `308` redirects (default cap: `50`) |
| `-o, --output <file>` / `-O, --remote-name` | Stream response to `<file>` or verified URL basename |
| `-u, --user <user:password>` | Send HTTP Basic `Authorization` header |
| `-A, --user-agent <name>` | Override `User-Agent` header (default: `curdle/0.1.0`) |
| `-m, --max-time <s>` / `--connect-timeout <s>` | Enforce transfer deadline and TCP connect timeout in seconds |
| `--cacert <file>` / `-k, --insecure` | Load custom PEM CA bundle, or skip X.509 verification (`-k`) |
| `--pinnedpubkey <hashes>` | Verify peer leaf SPKI SHA-256 against `;`-separated `sha256//<base64>` pins before `Client Finished` (exit `90`) |
| `-w, --write-out <format>` | Write transfer telemetry (`%{http_code}`, `%{time_connect}`, `%{time_appconnect}`, `%{time_starttransfer}`, `%{time_total}`, `%{size_download}`, `%{size_header}`, `%{speed_download}`, `%{num_redirects}`, `%{url_effective}`, `%{scheme}`) |
| `-h, --help` / `-V, --version` | Print usage text or build version and exit `0` |

Exit codes follow `curl`: `0` (success), `1` (unsupported scheme), `2` (bad flag or init failure), `3` (malformed URL), `6` (DNS resolution failed), `7` (TCP connect failed), `8` (malformed HTTP response or chunk framing), `22` (`-f` HTTP status `>= 400`), `23` (local output write error), `28` (timeout), `35` (TLS 1.3 handshake or record error), `47` (redirect limit exceeded), `56` (socket receive error or truncated body), `60` (X.509 peer verification failed), `77` (CA bundle unreadable or invalid PEM), `90` (leaf SPKI public key did not match `--pinnedpubkey`).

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
