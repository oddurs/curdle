# curdle

[![CI](https://github.com/oddurs/curdle/actions/workflows/ci.yml/badge.svg)](https://github.com/oddurs/curdle/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Formally verified HTTP/1.1 and TLS 1.3 command-line transfer client (`curl` rewrite) in Rattle and AnTT, targeting `x86_64-linux` with zero foreign-function dependencies.

Every pure protocol, parser, and cryptographic crate proves total termination and panic freedom (`#![total]`) alongside functional AnTT contracts. The `curdle` CLI binary compiles with `proved = True` (`#![never_panics]`, `-O3 --whole-program`) to an unconditional x86-64 Linux machine-code verdict.

## Quickstart

Clone `curdle` next to a local Rattle checkout (`../rattle`, or set `RATTLE_DIR`), configure hooks, and run the full verification suite:

```sh
./scripts/setup
./scripts/task check
```

## Architecture

- `spec/` (`curdle_spec`): Shared AnTT mathematical specifications, byte-encoding definitions, protocol security predicates, and machine-checked RFC test vectors.
- `encoding/` (`curdle_encoding`): Verified `#![total]` RFC 4648 Base64 codec, ASCII case-folding, and bounded decimal/hexadecimal parsers.
- `url/` (`curdle_url`): Verified `#![total]` RFC 3986 HTTP/HTTPS URL parser, origin comparator, and relative `Location` redirect resolver with cross-origin credential-stripping invariants.
- `args/` (`curdle_args`): Verified `#![total]` `curl`-compatible CLI flag parser (`-X`, `-H`, `-d`/`--data-binary`, `-i`, `-I`, `-v`, `-s`, `-S`, `-f`, `-L`/`--max-redirs`, `-o`, `-O`, `-u`, `-A`, `-m`, `--connect-timeout`, `-k`, `--cacert`).
- `http/` (`curdle_http`): Verified `#![total]` RFC 9110 / RFC 9112 HTTP/1.1 request serializer (CRLF-injection-free), response head parser (request-smuggling-resistant framing), redirect state transition rules, and chunked transfer decoder.
- `sha2/` (`curdle_sha2`): Verified `#![total]` FIPS 180-4 SHA-256 and SHA-384/512, RFC 2104 HMAC, RFC 5869 HKDF, and RFC 8446 `HKDF-Expand-Label`.
- `chacha_poly/` (`curdle_chacha_poly`): Verified `#![total]` RFC 8439 ChaCha20, Poly1305, and constant-time verify-before-decrypt `AEAD_CHACHA20_POLY1305`.
- `x25519/` (`curdle_x25519`): Verified `#![total]` RFC 7748 Curve25519 / X25519 Montgomery ladder and non-zero shared-secret check.
- `bigint/` (`curdle_bigint`): Verified `#![total]` fixed-width multi-precision modular arithmetic powering RSA-2048/3072/4096 (PKCS#1 v1.5 and RSASSA-PSS) and NIST P-256 / P-384 ECDSA signature verification.
- `x509/` (`curdle_x509`): Verified `#![total]` ASN.1 DER reader, PEM CA bundle parser, RFC 6125 hostname/SAN matcher, validity window checker, and X.509 certificate chain verifier.
- `tls13/` (`curdle_tls13`): Verified `#![total]` RFC 8446 TLS 1.3 client handshake, key schedule, `TLS_CHACHA20_POLY1305_SHA256` record layer, and `CertificateVerify` / `Finished` authentication.
- `cli/` (`curdle`): Verified `#![never_panics]` network transport, `/etc/ssl/certs/ca-certificates.crt` loader, redirect driver, and `curdle` CLI executable.

## Development

Run `./scripts/setup` once after cloning. All branch, worktree, and pull request operations run through `scripts/agent` (see [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/conventions.md](docs/conventions.md)):

```sh
./scripts/agent doctor
./scripts/agent start feat/my-change
./scripts/agent check
./scripts/agent commit "feat: describe change"
./scripts/agent pr
./scripts/agent done
```
