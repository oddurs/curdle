"use strict";

(function () {
  var PRESETS = {
    https: 'curdle --cacert /etc/ssl/certs/ca-certificates.crt https://example.com/index.html',
    pinned: "curdle --pinnedpubkey 'sha256//YhKJKSzoTt2b5FP18fvpHo7fJYqQCjAa3HWY3tvRMwE=' --json '{\"event\":\"deploy\"}' https://api.example.com/v1/hooks",
    telemetry: "curdle -s -o /dev/null -w '%{scheme} %{http_code} tls=%{time_appconnect}s total=%{time_total}s rate=%{speed_download}B/s\\n' https://example.com/",
    redirect: 'curdle -L -u alice:s3cret -d \'{"op":"sync"}\' -H "Content-Type: application/json" https://auth.example.com/session',
    ipv6: 'curdle -v -I -f https://[2001:db8::1]:8443/healthz',
    crlf: 'curdle -H "X-Trace: ok\\r\\nInjected: 1" https://example.com/'
  };

  function tokenizeShell(raw) {
    var tokens = [];
    var cur = "";
    var inToken = false;
    var quote = null;
    var i = 0;

    while (i < raw.length) {
      var ch = raw[i];
      if (quote === "'") {
        if (ch === "'") {
          quote = null;
        } else {
          cur += ch;
        }
        i += 1;
        continue;
      }
      if (quote === '"') {
        if (ch === '"') {
          quote = null;
        } else if (ch === "\\" && i + 1 < raw.length) {
          var nxt = raw[i + 1];
          if (nxt === "r") {
            cur += "\r";
          } else if (nxt === "n") {
            cur += "\n";
          } else if (nxt === "t") {
            cur += "\t";
          } else if (nxt === "0") {
            cur += "\0";
          } else {
            cur += nxt;
          }
          i += 2;
          continue;
        } else {
          cur += ch;
        }
        i += 1;
        continue;
      }

      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        if (inToken) {
          tokens.push(cur);
          cur = "";
          inToken = false;
        }
        i += 1;
        continue;
      }
      if (ch === "'" || ch === '"') {
        quote = ch;
        inToken = true;
        i += 1;
        continue;
      }
      if (ch === "\\" && i + 1 < raw.length) {
        var esc = raw[i + 1];
        inToken = true;
        if (esc === "r") {
          cur += "\r";
        } else if (esc === "n") {
          cur += "\n";
        } else {
          cur += esc;
        }
        i += 2;
        continue;
      }
      inToken = true;
      cur += ch;
      i += 1;
    }

    if (quote !== null) {
      return { ok: false, code: 2, msg: "unterminated quote in command line", crate: "curdle_args", rule: "shell tokenizer" };
    }
    if (inToken) {
      tokens.push(cur);
    }
    return { ok: true, tokens: tokens };
  }

  function hasCrlf(s) {
    return s.indexOf("\r") !== -1 || s.indexOf("\n") !== -1 || s.indexOf("\0") !== -1;
  }

  function isValidMethod(m) {
    if (!m || m.length === 0) {
      return false;
    }
    for (var i = 0; i < m.length; i += 1) {
      var c = m.charCodeAt(i);
      if (c <= 0x20 || c >= 0x7f) {
        return false;
      }
    }
    return true;
  }

  function parseUint(s) {
    if (!/^[0-9]+$/.test(s)) {
      return null;
    }
    var n = Number(s);
    if (!Number.isSafeInteger(n)) {
      return null;
    }
    return n;
  }

  function isUnreservedByte(b) {
    return (
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      (b >= 0x30 && b <= 0x39) ||
      b === 0x2d ||
      b === 0x2e ||
      b === 0x5f ||
      b === 0x7e
    );
  }

  function percentEncodeUtf8(str) {
    var bytes = new TextEncoder().encode(str);
    var hex = "0123456789ABCDEF";
    var out = "";
    for (var i = 0; i < bytes.length; i += 1) {
      var b = bytes[i];
      if (isUnreservedByte(b)) {
        out += String.fromCharCode(b);
      } else {
        out += "%" + hex[(b >> 4) & 0x0f] + hex[b & 0x0f];
      }
    }
    return out;
  }

  function urlencodeFormArg(arg) {
    if (arg.length > 0 && arg[0] === "=") {
      return percentEncodeUtf8(arg.slice(1));
    }
    var eq = arg.indexOf("=");
    if (eq !== -1) {
      return percentEncodeUtf8(arg.slice(0, eq)) + "=" + percentEncodeUtf8(arg.slice(eq + 1));
    }
    return percentEncodeUtf8(arg);
  }

  function b64Val(ch) {
    var c = ch.charCodeAt(0);
    if (c >= 0x41 && c <= 0x5a) { return c - 0x41; }
    if (c >= 0x61 && c <= 0x7a) { return c - 0x61 + 26; }
    if (c >= 0x30 && c <= 0x39) { return c - 0x30 + 52; }
    if (c === 0x2b) { return 62; }
    if (c === 0x2f) { return 63; }
    return -1;
  }

  function isValidBase64Len32(raw) {
    var clean = raw.replace(/[ \t\r\n]+/g, "");
    if (clean.length === 0 || clean.length % 4 !== 0) {
      return false;
    }
    var outLen = 0;
    for (var j = 0; j < clean.length; j += 4) {
      var isLast = j + 4 === clean.length;
      var v0 = b64Val(clean[j]);
      var v1 = b64Val(clean[j + 1]);
      if (v0 < 0 || v1 < 0) { return false; }
      if (clean[j + 2] === "=") {
        if (!isLast || clean[j + 3] !== "=" || v1 % 16 !== 0) { return false; }
        outLen += 1;
      } else if (clean[j + 3] === "=") {
        if (!isLast) { return false; }
        var v2p = b64Val(clean[j + 2]);
        if (v2p < 0 || v2p % 4 !== 0) { return false; }
        outLen += 2;
      } else {
        if (b64Val(clean[j + 2]) < 0 || b64Val(clean[j + 3]) < 0) { return false; }
        outLen += 3;
      }
    }
    return outLen === 32;
  }

  function parsePinnedPubkeys(spec) {
    if (!spec || spec.length === 0) {
      return null;
    }
    var parts = spec.split(";");
    for (var i = 0; i < parts.length; i += 1) {
      var entry = parts[i];
      if (entry.length <= 8 || entry.slice(0, 8).toLowerCase() !== "sha256//") {
        return null;
      }
      if (!isValidBase64Len32(entry.slice(8))) {
        return null;
      }
    }
    return parts.length;
  }

  function hasHeaderNamed(headers, targetLower) {
    for (var i = 0; i < headers.length; i += 1) {
      var colon = headers[i].indexOf(":");
      if (colon > 0 && headers[i].slice(0, colon).toLowerCase() === targetLower) {
        return true;
      }
    }
    return false;
  }

  function parseArgs(tokens) {
    var args = tokens.slice();
    if (args.length > 0 && (args[0] === "curdle" || args[0] === "./curdle" || args[0].slice(-7) === "/curdle")) {
      args.shift();
    }

    var opts = {
      showHelp: false,
      showVersion: false,
      url: null,
      method: "GET",
      explicitMethod: false,
      headOnly: false,
      includeHeaders: false,
      verbose: false,
      silent: false,
      showError: false,
      failOnError: false,
      followRedirects: false,
      maxRedirs: 50,
      headers: [],
      body: null,
      userAuth: null,
      userAgent: "curdle/0.1.0",
      outputType: "stdout",
      outputFile: null,
      maxTimeSecs: null,
      connectTimeoutSecs: null,
      insecure: false,
      cacert: null,
      writeOut: null,
      dumpHeader: null,
      pinnedPubkeysCount: 0,
      usedUrlencode: false
    };

    var rawExplicitMethod = null;
    var jsonMode = false;
    var positionalOnly = false;
    var i = 0;

    function appendBody(val) {
      if (opts.body === null) {
        opts.body = val;
      } else {
        opts.body = opts.body + "&" + val;
      }
    }

    function appendRawBody(val) {
      if (opts.body === null) {
        opts.body = val;
      } else {
        opts.body = opts.body + val;
      }
    }

    while (i < args.length) {
      var tok = args[i];
      i += 1;

      if (!positionalOnly && tok === "--") {
        positionalOnly = true;
        continue;
      }

      if (!positionalOnly && tok.length >= 2 && tok[0] === "-" && tok[1] === "-") {
        var eqIdx = tok.indexOf("=");
        var optName = eqIdx === -1 ? tok : tok.slice(0, eqIdx);
        var inlineVal = eqIdx === -1 ? null : tok.slice(eqIdx + 1);

        if (optName === "--help") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.showHelp = true;
        } else if (optName === "--version") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.showVersion = true;
        } else if (optName === "--include") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.includeHeaders = true;
        } else if (optName === "--head") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.headOnly = true;
        } else if (optName === "--verbose") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.verbose = true;
        } else if (optName === "--silent") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.silent = true;
        } else if (optName === "--show-error") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.showError = true;
        } else if (optName === "--fail") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.failOnError = true;
        } else if (optName === "--location") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.followRedirects = true;
        } else if (optName === "--remote-name") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.outputType = "remote";
          opts.outputFile = null;
        } else if (optName === "--insecure") {
          if (inlineVal !== null) {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
          opts.insecure = true;
        } else if (
          optName === "--request" ||
          optName === "--header" ||
          optName === "--data" ||
          optName === "--data-raw" ||
          optName === "--data-binary" ||
          optName === "--data-urlencode" ||
          optName === "--json" ||
          optName === "--max-redirs" ||
          optName === "--output" ||
          optName === "--dump-header" ||
          optName === "--referer" ||
          optName === "--range" ||
          optName === "--user" ||
          optName === "--user-agent" ||
          optName === "--max-time" ||
          optName === "--connect-timeout" ||
          optName === "--cacert" ||
          optName === "--pinnedpubkey" ||
          optName === "--write-out"
        ) {
          var lval = inlineVal;
          if (lval === null) {
            if (i >= args.length) {
              return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
            }
            lval = args[i];
            i += 1;
          }
          if (optName === "--request") {
            if (!isValidMethod(lval)) {
              return { ok: false, code: 2, msg: "invalid HTTP method token", crate: "curdle_args", rule: "validate_method (no_crlf)" };
            }
            rawExplicitMethod = lval;
          } else if (optName === "--header") {
            opts.headers.push(lval);
          } else if (optName === "--data" || optName === "--data-raw" || optName === "--data-binary") {
            appendBody(lval);
          } else if (optName === "--data-urlencode") {
            appendBody(urlencodeFormArg(lval));
            opts.usedUrlencode = true;
          } else if (optName === "--json") {
            appendRawBody(lval);
            jsonMode = true;
          } else if (optName === "--max-redirs") {
            var mr = parseUint(lval);
            if (mr === null || mr > 4294967295) {
              return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
            }
            opts.maxRedirs = mr;
          } else if (optName === "--output") {
            opts.outputType = "file";
            opts.outputFile = lval;
          } else if (optName === "--dump-header") {
            opts.dumpHeader = lval;
          } else if (optName === "--referer") {
            opts.headers.push("Referer: " + lval);
          } else if (optName === "--range") {
            opts.headers.push("Range: bytes=" + lval);
          } else if (optName === "--user") {
            opts.userAuth = lval;
          } else if (optName === "--user-agent") {
            opts.userAgent = lval;
          } else if (optName === "--max-time") {
            var mt = parseUint(lval);
            if (mt === null) {
              return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
            }
            opts.maxTimeSecs = mt;
          } else if (optName === "--connect-timeout") {
            var ct = parseUint(lval);
            if (ct === null) {
              return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
            }
            opts.connectTimeoutSecs = ct;
          } else if (optName === "--pinnedpubkey") {
            var pcount = parsePinnedPubkeys(lval);
            if (pcount === null) {
              return { ok: false, code: 2, msg: "invalid --pinnedpubkey (expected sha256//<base64>)", crate: "curdle_args", rule: "parse_pinned_pubkeys (ArgError::InvalidPinnedPubKey)" };
            }
            opts.pinnedPubkeysCount = pcount;
          } else if (optName === "--write-out") {
            opts.writeOut = lval;
          } else {
            opts.cacert = lval;
          }
        } else {
          return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
        }
        continue;
      }

      if (!positionalOnly && tok.length > 1 && tok[0] === "-") {
        var pos = 1;
        while (pos < tok.length) {
          var ch = tok[pos];
          pos += 1;
          if (ch === "i") {
            opts.includeHeaders = true;
          } else if (ch === "I") {
            opts.headOnly = true;
          } else if (ch === "v") {
            opts.verbose = true;
          } else if (ch === "s") {
            opts.silent = true;
          } else if (ch === "S") {
            opts.showError = true;
          } else if (ch === "f") {
            opts.failOnError = true;
          } else if (ch === "L") {
            opts.followRedirects = true;
          } else if (ch === "O") {
            opts.outputType = "remote";
            opts.outputFile = null;
          } else if (ch === "k") {
            opts.insecure = true;
          } else if (ch === "h") {
            opts.showHelp = true;
          } else if (ch === "V") {
            opts.showVersion = true;
          } else if (
            ch === "X" ||
            ch === "H" ||
            ch === "d" ||
            ch === "o" ||
            ch === "D" ||
            ch === "e" ||
            ch === "r" ||
            ch === "u" ||
            ch === "A" ||
            ch === "m" ||
            ch === "w"
          ) {
            var sval = null;
            if (pos < tok.length) {
              sval = tok.slice(pos);
              pos = tok.length;
            } else {
              if (i >= args.length) {
                return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
              }
              sval = args[i];
              i += 1;
            }
            if (ch === "X") {
              if (!isValidMethod(sval)) {
                return { ok: false, code: 2, msg: "invalid HTTP method token", crate: "curdle_args", rule: "validate_method (no_crlf)" };
              }
              rawExplicitMethod = sval;
            } else if (ch === "H") {
              opts.headers.push(sval);
            } else if (ch === "d") {
              appendBody(sval);
            } else if (ch === "o") {
              opts.outputType = "file";
              opts.outputFile = sval;
            } else if (ch === "D") {
              opts.dumpHeader = sval;
            } else if (ch === "e") {
              opts.headers.push("Referer: " + sval);
            } else if (ch === "r") {
              opts.headers.push("Range: bytes=" + sval);
            } else if (ch === "u") {
              opts.userAuth = sval;
            } else if (ch === "A") {
              opts.userAgent = sval;
            } else if (ch === "w") {
              opts.writeOut = sval;
            } else {
              var smt = parseUint(sval);
              if (smt === null) {
                return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
              }
              opts.maxTimeSecs = smt;
            }
          } else {
            return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
          }
        }
        continue;
      }

      if (opts.url !== null) {
        return { ok: false, code: 2, msg: "only one URL is supported per invocation", crate: "curdle_args", rule: "ArgError::MultipleUrls" };
      }
      opts.url = tok;
    }

    if (opts.showHelp || opts.showVersion) {
      return { ok: true, opts: opts };
    }
    if (opts.url === null) {
      return { ok: false, code: 2, msg: "no URL specified (try --help)", crate: "curdle_args", rule: "ArgError::MissingUrl" };
    }

    if (jsonMode) {
      if (!hasHeaderNamed(opts.headers, "content-type")) {
        opts.headers.push("Content-Type: application/json");
      }
      if (!hasHeaderNamed(opts.headers, "accept")) {
        opts.headers.push("Accept: application/json");
      }
    }

    if (rawExplicitMethod !== null) {
      opts.method = rawExplicitMethod;
      opts.explicitMethod = true;
    } else if (opts.headOnly) {
      opts.method = "HEAD";
    } else if (opts.body !== null) {
      opts.method = "POST";
    } else {
      opts.method = "GET";
    }

    return { ok: true, opts: opts };
  }

  function padZero(num, width) {
    var s = String(num);
    while (s.length < width) {
      s = "0" + s;
    }
    return s;
  }

  function formatUsSeconds(us) {
    var whole = Math.floor(us / 1000000);
    var frac = us % 1000000;
    return String(whole) + "." + padZero(frac, 6);
  }

  function formatSpeedBps(bytes, us) {
    var denom = us === 0 ? 1 : us;
    var milliBps = Math.floor((bytes * 1000000000) / denom);
    var whole = Math.floor(milliBps / 1000);
    var frac = milliBps % 1000;
    return String(whole) + "." + padZero(frac, 3);
  }

  function formatWriteOut(template, m) {
    var out = "";
    var i = 0;
    while (i < template.length) {
      var ch = template[i];
      if (ch === "\\" && i + 1 < template.length) {
        var nxt = template[i + 1];
        if (nxt === "n") {
          out += "\n";
        } else if (nxt === "r") {
          out += "\r";
        } else if (nxt === "t") {
          out += "\t";
        } else if (nxt === "\\") {
          out += "\\";
        } else {
          out += "\\" + nxt;
        }
        i += 2;
      } else if (ch === "%" && i + 1 < template.length) {
        var pnxt = template[i + 1];
        if (pnxt === "%") {
          out += "%";
          i += 2;
        } else if (pnxt === "{") {
          var end = template.indexOf("}", i + 2);
          if (end !== -1) {
            var key = template.slice(i + 2, end);
            if (key === "http_code" || key === "response_code") {
              out += padZero(m.httpCode, 3);
            } else if (key === "num_redirects") {
              out += String(m.numRedirects);
            } else if (key === "size_download") {
              out += String(m.sizeDownload);
            } else if (key === "size_header") {
              out += String(m.sizeHeader);
            } else if (key === "speed_download") {
              out += formatSpeedBps(m.sizeDownload, m.timeTotalUs);
            } else if (key === "time_connect") {
              out += formatUsSeconds(m.timeConnectUs);
            } else if (key === "time_appconnect") {
              out += formatUsSeconds(m.timeAppconnectUs);
            } else if (key === "time_starttransfer") {
              out += formatUsSeconds(m.timeStarttransferUs);
            } else if (key === "time_total") {
              out += formatUsSeconds(m.timeTotalUs);
            } else if (key === "url_effective") {
              out += m.urlEffective;
            } else if (key === "scheme") {
              out += m.scheme;
            } else {
              out += template.slice(i, end + 1);
            }
            i = end + 1;
          } else {
            out += "%";
            i += 1;
          }
        } else {
          out += "%";
          i += 1;
        }
      } else {
        out += ch;
        i += 1;
      }
    }
    return out;
  }

  function isIpv4Literal(host) {
    var parts = host.split(".");
    if (parts.length !== 4) {
      return false;
    }
    for (var i = 0; i < 4; i += 1) {
      if (!/^[0-9]{1,3}$/.test(parts[i])) {
        return false;
      }
      var n = Number(parts[i]);
      if (n < 0 || n > 255) {
        return false;
      }
    }
    return true;
  }

  function parseHttpUrl(raw) {
    if (!raw || hasCrlf(raw) || raw.indexOf(" ") !== -1) {
      return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidCharacter (no_crlf)" };
    }
    var schemeSep = raw.indexOf("://");
    if (schemeSep <= 0) {
      return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::MissingScheme" };
    }
    var scheme = raw.slice(0, schemeSep).toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      return { ok: false, code: 1, msg: "unsupported URL protocol", crate: "curdle_url", rule: "UrlError::UnsupportedScheme" };
    }

    var rest = raw.slice(schemeSep + 3);
    var hashIdx = rest.indexOf("#");
    if (hashIdx !== -1) {
      rest = rest.slice(0, hashIdx);
    }

    var pathStart = rest.length;
    var slashIdx = rest.indexOf("/");
    var qIdx = rest.indexOf("?");
    if (slashIdx !== -1 && slashIdx < pathStart) {
      pathStart = slashIdx;
    }
    if (qIdx !== -1 && qIdx < pathStart) {
      pathStart = qIdx;
    }

    var authority = rest.slice(0, pathStart);
    var tail = rest.slice(pathStart);
    if (!authority) {
      return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::EmptyHost" };
    }

    var userinfo = null;
    var atIdx = authority.lastIndexOf("@");
    var hostPort = authority;
    if (atIdx !== -1) {
      userinfo = authority.slice(0, atIdx);
      hostPort = authority.slice(atIdx + 1);
    }

    var host = "";
    var ipv6 = false;
    var defaultPort = scheme === "https" ? 443 : 80;
    var port = defaultPort;

    if (hostPort[0] === "[") {
      var closeIdx = hostPort.indexOf("]");
      if (closeIdx <= 1) {
        return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidIpv6Host" };
      }
      host = hostPort.slice(1, closeIdx);
      if (!/^[0-9a-fA-F:.]+$/.test(host) || host.indexOf(":") === -1) {
        return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidIpv6Host" };
      }
      ipv6 = true;
      var afterBracket = hostPort.slice(closeIdx + 1);
      if (afterBracket.length > 0) {
        if (afterBracket[0] !== ":") {
          return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidPort" };
        }
        var p6 = parseUint(afterBracket.slice(1));
        if (p6 === null || p6 < 1 || p6 > 65535) {
          return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidPort" };
        }
        port = p6;
      }
    } else {
      var colonIdx = hostPort.indexOf(":");
      if (colonIdx !== -1) {
        if (hostPort.indexOf(":", colonIdx + 1) !== -1) {
          return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidIpv6Host (unbracketed)" };
        }
        host = hostPort.slice(0, colonIdx);
        var p4 = parseUint(hostPort.slice(colonIdx + 1));
        if (p4 === null || p4 < 1 || p4 > 65535) {
          return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::InvalidPort" };
        }
        port = p4;
      } else {
        host = hostPort;
      }
    }

    if (!host) {
      return { ok: false, code: 3, msg: "malformed URL", crate: "curdle_url", rule: "UrlError::EmptyHost" };
    }

    var pathAndQuery = "/";
    if (tail.length > 0) {
      pathAndQuery = tail[0] === "?" ? "/" + tail : tail;
    }

    var bracketHost = ipv6 ? "[" + host + "]" : host;
    var hostHeader = port === defaultPort ? bracketHost : bracketHost + ":" + String(port);
    var connectAuthority = bracketHost + ":" + String(port);
    var effectiveUrl = scheme + "://" + hostHeader + pathAndQuery;

    return {
      ok: true,
      url: {
        scheme: scheme,
        host: host,
        ipv6: ipv6,
        isIpLiteral: ipv6 || isIpv4Literal(host),
        port: port,
        defaultPort: defaultPort,
        userinfo: userinfo,
        pathAndQuery: pathAndQuery,
        hostHeader: hostHeader,
        connectAuthority: connectAuthority,
        effectiveUrl: effectiveUrl
      }
    };
  }

  function extractRemoteFilename(pathAndQuery) {
    var q = pathAndQuery.indexOf("?");
    var pathOnly = q === -1 ? pathAndQuery : pathAndQuery.slice(0, q);
    var slash = pathOnly.lastIndexOf("/");
    var base = slash === -1 ? pathOnly : pathOnly.slice(slash + 1);
    if (!base || base === "." || base === ".." || base.indexOf("/") !== -1 || base.indexOf("\0") !== -1) {
      return null;
    }
    return base;
  }

  function encodeBase64Utf8(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = "";
    for (var i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function validateExtraHeader(line) {
    if (hasCrlf(line)) {
      return null;
    }
    var colon = line.indexOf(":");
    if (colon <= 0) {
      return null;
    }
    var name = line.slice(0, colon);
    for (var i = 0; i < name.length; i += 1) {
      var c = name.charCodeAt(i);
      if (c <= 0x20 || c >= 0x7f) {
        return null;
      }
    }
    var val = line.slice(colon + 1).replace(/^[ \t]+/, "");
    return { name: name, value: val };
  }

  function buildRequestWire(opts, parsedUrl) {
    if (hasCrlf(opts.method) || hasCrlf(parsedUrl.pathAndQuery) || hasCrlf(parsedUrl.hostHeader) || hasCrlf(opts.userAgent)) {
      return { ok: false, code: 2, msg: "invalid HTTP request or header syntax", crate: "curdle_http", rule: "serialize_request (no_crlf)" };
    }

    var parsedHeaders = [];
    var hasHost = false;
    var hasUa = false;
    var hasAccept = false;
    var hasAuth = false;
    var hasConn = false;
    var hasCt = false;
    var hasCl = false;

    for (var i = 0; i < opts.headers.length; i += 1) {
      var h = validateExtraHeader(opts.headers[i]);
      if (h === null) {
        return { ok: false, code: 2, msg: "invalid HTTP request or header syntax", crate: "curdle_http", rule: "serialize_request (no_crlf_append)" };
      }
      var lower = h.name.toLowerCase();
      if (lower === "host") { hasHost = true; }
      if (lower === "user-agent") { hasUa = true; }
      if (lower === "accept") { hasAccept = true; }
      if (lower === "authorization") { hasAuth = true; }
      if (lower === "connection") { hasConn = true; }
      if (lower === "content-type") { hasCt = true; }
      if (lower === "content-length") { hasCl = true; }
      parsedHeaders.push(h);
    }

    var lines = [];
    lines.push(opts.method + " " + parsedUrl.pathAndQuery + " HTTP/1.1\\r\\n");
    if (!hasHost) {
      lines.push("Host: " + parsedUrl.hostHeader + "\\r\\n");
    }
    if (!hasUa && opts.userAgent.length > 0) {
      lines.push("User-Agent: " + opts.userAgent + "\\r\\n");
    }
    if (!hasAccept) {
      lines.push("Accept: */*\\r\\n");
    }

    var authSource = opts.userAuth !== null ? opts.userAuth : parsedUrl.userinfo;
    if (!hasAuth && authSource !== null) {
      lines.push("Authorization: Basic " + encodeBase64Utf8(authSource) + "\\r\\n");
    }
    if (!hasConn) {
      lines.push("Connection: close\\r\\n");
    }

    var bodyBytes = opts.body !== null ? new TextEncoder().encode(opts.body).length : 0;
    if (opts.body !== null) {
      if (!hasCt) {
        lines.push("Content-Type: application/x-www-form-urlencoded\\r\\n");
      }
      if (!hasCl) {
        lines.push("Content-Length: " + String(bodyBytes) + "\\r\\n");
      }
    }

    for (var j = 0; j < parsedHeaders.length; j += 1) {
      lines.push(parsedHeaders[j].name + ": " + parsedHeaders[j].value + "\\r\\n");
    }
    lines.push("\\r\\n");

    var wire = lines.join("\n");
    if (opts.body !== null) {
      wire += "\n" + opts.body;
    }

    return { ok: true, wire: wire, hasAuth: authSource !== null || hasAuth, bodyBytes: bodyBytes };
  }

  function renderSpecRows(container, rows) {
    container.textContent = "";
    for (var i = 0; i < rows.length; i += 1) {
      var wrap = document.createElement("div");
      wrap.className = "spec-row";
      var dt = document.createElement("dt");
      dt.textContent = rows[i].label;
      var dd = document.createElement("dd");
      if (rows[i].mono) {
        dd.className = "mono";
      }
      dd.textContent = rows[i].value;
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      container.appendChild(wrap);
    }
  }

  function renderTheorems(listEl, items) {
    listEl.textContent = "";
    for (var i = 0; i < items.length; i += 1) {
      var li = document.createElement("li");
      var code = document.createElement("code");
      code.textContent = items[i].name;
      li.appendChild(code);
      li.appendChild(document.createTextNode(" — " + items[i].detail));
      listEl.appendChild(li);
    }
  }

  function evaluateCommand(rawInput) {
    var trimmed = rawInput.trim();
    if (trimmed.length === 0) {
      return { state: "empty" };
    }

    var tokRes = tokenizeShell(trimmed);
    if (!tokRes.ok) {
      return { state: "error", err: tokRes };
    }
    if (tokRes.tokens.length === 0) {
      return { state: "empty" };
    }

    var argRes = parseArgs(tokRes.tokens);
    if (!argRes.ok) {
      return { state: "error", err: argRes };
    }

    var opts = argRes.opts;
    if (opts.showVersion) {
      return {
        state: "immediate",
        kind: "Version banner (--version)",
        output: "curdle 0.1.0 (x86_64-linux) HTTP/1.1 TLS/1.3 (TLS_CHACHA20_POLY1305_SHA256)"
      };
    }
    if (opts.showHelp) {
      return {
        state: "immediate",
        kind: "Usage reference (--help)",
        output: "Usage: curdle [options...] <url>\nFlags: -X, -H, -d, --data-urlencode, --json, -i, -I, -D, -e, -r, -v, -s, -S, -f, -L, --max-redirs, -o, -O, -u, -A, -m, --connect-timeout, -k, --cacert, --pinnedpubkey, -w, -h, -V"
      };
    }

    var urlRes = parseHttpUrl(opts.url);
    if (!urlRes.ok) {
      return { state: "error", err: urlRes };
    }

    var remoteName = null;
    if (opts.outputType === "remote") {
      remoteName = extractRemoteFilename(urlRes.url.pathAndQuery);
      if (remoteName === null) {
        return {
          state: "error",
          err: {
            code: 2,
            msg: "remote file name has no valid basename",
            crate: "curdle_url",
            rule: "remote_filename (safe_filename_bytes)"
          }
        };
      }
    }

    var reqRes = buildRequestWire(opts, urlRes.url);
    if (!reqRes.ok) {
      return { state: "error", err: reqRes };
    }

    return {
      state: "valid",
      opts: opts,
      url: urlRes.url,
      remoteName: remoteName,
      req: reqRes
    };
  }

  function initInspector() {
    var form = document.getElementById("inspector-form");
    var input = document.getElementById("cmd-input");
    var clearBtn = document.getElementById("cmd-clear");
    var presetBtns = document.querySelectorAll("[data-preset]");
    var statusBox = document.getElementById("inspector-status");
    var statusState = document.getElementById("status-state");
    var statusExit = document.getElementById("status-exit");
    var leftCaption = document.getElementById("left-pane-caption");
    var wireWell = document.getElementById("wire-output");
    var telemetryWrap = document.getElementById("telemetry-preview");
    var telemetryCaption = document.getElementById("telemetry-caption");
    var telemetryWell = document.getElementById("telemetry-output");
    var specList = document.getElementById("transport-specs");
    var theoremList = document.getElementById("engaged-theorems");

    if (!form || !input) {
      return;
    }

    function hideTelemetry() {
      if (telemetryWrap) {
        telemetryWrap.hidden = true;
      }
    }

    function syncPresetPressed(currentVal) {
      var norm = currentVal.trim();
      for (var i = 0; i < presetBtns.length; i += 1) {
        var key = presetBtns[i].getAttribute("data-preset");
        var match = PRESETS[key] === norm;
        presetBtns[i].setAttribute("aria-pressed", match ? "true" : "false");
      }
    }

    function updateView() {
      syncPresetPressed(input.value);
      var res = evaluateCommand(input.value);

      if (res.state === "empty") {
        hideTelemetry();
        statusBox.setAttribute("data-state", "empty");
        statusState.textContent = "Empty command input";
        statusExit.textContent = "Enter a curdle command or choose a specimen above";
        leftCaption.textContent = "Serialized HTTP/1.1 request wire bytes";
        wireWell.setAttribute("data-error", "false");
        wireWell.textContent = "Enter a command such as:\ncurdle https://example.com/";
        renderSpecRows(specList, [
          { label: "Parser state", value: "Waiting for arguments", mono: false },
          { label: "Supported schemes", value: "https:// (TLS 1.3) and http://", mono: true }
        ]);
        renderTheorems(theoremList, [
          { name: "curdle_args::parse_args", detail: "total CLI flag parser with CRLF-free method validation" }
        ]);
        return;
      }

      if (res.state === "error") {
        hideTelemetry();
        statusBox.setAttribute("data-state", "error");
        statusState.textContent = "Rejected before network I/O";
        statusExit.textContent = "Exit code " + String(res.err.code);
        leftCaption.textContent = "Diagnostic written to stderr";
        wireWell.setAttribute("data-error", "true");
        wireWell.textContent = "curdle: (" + String(res.err.code) + ") " + res.err.msg;
        renderSpecRows(specList, [
          { label: "Halting crate", value: res.err.crate, mono: true },
          { label: "Rejection rule", value: res.err.rule, mono: true },
          { label: "Sockets opened", value: "0 (aborted in pure verified parser)", mono: false }
        ]);
        renderTheorems(theoremList, [
          { name: "no_crlf_append", detail: "blocks CR (0x0d) and LF (0x0a) in methods, targets, and headers" },
          { name: "safe_filename_bytes", detail: "blocks '/', NUL, dot (.), and dot-dot (..) in -O output basenames" }
        ]);
        return;
      }

      if (res.state === "immediate") {
        hideTelemetry();
        statusBox.setAttribute("data-state", "valid");
        statusState.textContent = res.kind;
        statusExit.textContent = "Exit code 0 (no network socket opened)";
        leftCaption.textContent = "Standard output";
        wireWell.setAttribute("data-error", "false");
        wireWell.textContent = res.output;
        renderSpecRows(specList, [
          { label: "Driver path", value: "curdle::run_cli immediate stdout exit", mono: true },
          { label: "Write failure exit", value: "23 (EXIT_WRITE_ERROR) if stdout flush fails", mono: false }
        ]);
        renderTheorems(theoremList, [
          { name: "curdle_args::parse_args", detail: "total termination (#![total]) across arbitrary byte argv" }
        ]);
        return;
      }

      var u = res.url;
      var o = res.opts;
      var isHttps = u.scheme === "https";

      statusBox.setAttribute("data-state", "valid");
      statusState.textContent = isHttps
        ? "Valid HTTPS transfer plan (TLS 1.3 + HTTP/1.1)"
        : "Valid HTTP/1.1 transfer plan (cleartext TCP)";
      if (isHttps && o.pinnedPubkeysCount > 0) {
        statusExit.textContent = o.failOnError
          ? "Exit 0 on match & HTTP < 400; exit 90 on SPKI mismatch; exit 22 on HTTP >= 400"
          : "Exit 0 on SPKI match; exit 90 before Client Finished on SPKI mismatch";
      } else {
        statusExit.textContent = o.failOnError
          ? "Exit 0 on HTTP < 400; exit 22 on HTTP >= 400 (-f)"
          : "Exit 0 on complete HTTP response";
      }
      leftCaption.textContent = "Serialized HTTP/1.1 request wire bytes";
      wireWell.setAttribute("data-error", "false");
      wireWell.textContent = res.req.wire;

      if (o.writeOut !== null && telemetryWrap && telemetryWell) {
        var sampleMetrics = {
          httpCode: 200,
          numRedirects: 0,
          sizeDownload: o.headOnly ? 0 : 1256,
          sizeHeader: 214,
          timeConnectUs: 101,
          timeAppconnectUs: isHttps ? 1862 : 0,
          timeStarttransferUs: isHttps ? 2009 : 340,
          timeTotalUs: isHttps ? 2052 : 390,
          urlEffective: u.effectiveUrl,
          scheme: isHttps ? "HTTPS" : "HTTP"
        };
        if (telemetryCaption) {
          telemetryCaption.textContent = isHttps
            ? "Formatted -w stdout preview (measured sample: HTTP 200, 1,256 B body, 1.862 ms TLS 1.3)"
            : "Formatted -w stdout preview (measured sample: HTTP 200, 1,256 B body, cleartext TCP)";
        }
        var rendered = formatWriteOut(o.writeOut, sampleMetrics);
        telemetryWell.textContent = rendered.replace(/\n$/, "");
        telemetryWrap.hidden = false;
      } else {
        hideTelemetry();
      }

      var trustMode = "none (cleartext HTTP)";
      if (isHttps) {
        if (o.insecure) {
          trustMode = "disabled (-k / --insecure)";
        } else if (o.cacert !== null) {
          trustMode = "--cacert " + o.cacert + " (64-step backtracking DFS)";
        } else {
          trustMode = "4-distro system CA bundle + 64-step backtracking DFS";
        }
      }

      var sniMode = "none (cleartext HTTP)";
      if (isHttps) {
        sniMode = u.isIpLiteral
          ? "omitted (IP literal per RFC 6066 §3)"
          : u.host + " (extension 0x0000)";
      }

      var outDest = "stdout (O(1) streaming)";
      if (o.outputType === "file") {
        outDest = o.outputFile;
      } else if (o.outputType === "remote") {
        outDest = res.remoteName + " (-O verified basename)";
      }

      var redirPolicy = "disabled (3xx returned to caller)";
      if (o.followRedirects) {
        redirPolicy = "up to " + String(o.maxRedirs) + " hops"
          + (res.req.hasAuth ? "; strips Authorization on cross-origin hop" : "");
      }

      var specRows = [
        { label: "TCP authority", value: u.connectAuthority, mono: true },
        { label: "Socket flight", value: isHttps ? "TCP_NODELAY; coalesced TLS 1.3 Finished + HTTP/1.1 write" : "TCP_NODELAY; constant-memory O(1) streaming body writer", mono: false },
        { label: "TLS 1.3 suite", value: isHttps ? "TLS_CHACHA20_POLY1305_SHA256 (0x1303), X25519 (0x001d)" : "none", mono: isHttps },
        { label: "ALPN & SNI", value: isHttps ? "http/1.1 (0x0010) · SNI: " + sniMode : "none", mono: false },
        { label: "X.509 trust", value: trustMode, mono: false }
      ];
      if (isHttps && o.pinnedPubkeysCount > 0) {
        specRows.push({
          label: "SPKI pin",
          value: String(o.pinnedPubkeysCount) + " SHA-256 SPKI pin(s) checked in constant time before Client Finished",
          mono: false
        });
      }
      specRows.push({ label: "Redirect policy", value: redirPolicy, mono: false });
      specRows.push({ label: "Output target", value: outDest, mono: o.outputType !== "stdout" });
      if (o.dumpHeader !== null) {
        specRows.push({ label: "Dump headers (-D)", value: o.dumpHeader === "-" ? "stdout (-)" : o.dumpHeader, mono: true });
      }
      if (o.writeOut !== null) {
        specRows.push({ label: "Telemetry (-w)", value: o.writeOut, mono: true });
      }
      renderSpecRows(specList, specRows);

      var theorems = [
        { name: "no_crlf_append", detail: "proves serialized request line and headers contain zero CR/LF injections" },
        { name: "smuggling_te_cl_rejected", detail: "blocks HTTP/1.1 CL.TE and TE.CL framing desyncs (RFC 9112 §6.3)" },
        { name: "chunk_cursor_trans", detail: "proves incremental O(N) chunked body cursor stays within buffer bounds" }
      ];
      if (isHttps) {
        theorems.push({ name: "tls13_record_nonce_injective_96", detail: "proves 12-byte RFC 8446 §5.3 wire nonces never collide across 2^64 records" });
        theorems.push({ name: "hkdf_label_injective", detail: "proves RFC 8446 §7.1 HkdfLabel domain separation across all (len, label, context) triples" });
        theorems.push({ name: "fe_mul_congruent", detail: "proves GF(2^255-19) Curve25519 5-limb ring multiplication homomorphism" });
        theorems.push({ name: "poly1305_step_congruent", detail: "proves GF(2^130-5) Poly1305 3-limb Horner evaluation congruence" });
        theorems.push({ name: "aead_authenticated_roundtrip", detail: "proves verify-before-decrypt AEAD byte recovery and forgery no-op safety" });
        if (o.pinnedPubkeysCount > 0) {
          theorems.push({ name: "spki_pin_singleton_iff", detail: "proves constant-time leaf DER SPKI SHA-256 pin matching before Client Finished" });
        }
        if (!o.insecure) {
          theorems.push({ name: "mont_inv64_spec_correct", detail: "proves 6-step 2-adic Hensel inverse and exact 64-bit CIOS Montgomery shift" });
        }
      }
      if (o.usedUrlencode) {
        theorems.push({ name: "percent_roundtrip", detail: "proves RFC 3986 percent-encoding round-trip recovery and CRLF-free output" });
      }
      if (res.req.hasAuth || o.followRedirects) {
        theorems.push({ name: "auth_chain_cross_hop_strips", detail: "proves RFC 6454 origin equivalence and blocks A -> B -> A credential leaks" });
      }
      if (o.outputType === "remote") {
        theorems.push({ name: "safe_filename_snoc", detail: "proves extracted -O filename contains no '/' or NUL bytes" });
      }
      if (o.failOnError) {
        theorems.push({ name: "no_http_failure_below_400", detail: "proves -f returns exit 22 if and only if HTTP status >= 400" });
      }
      if (o.writeOut !== null) {
        theorems.push({ name: "speed_denom_positive", detail: "clamps zero-microsecond elapsed time to 1 us in %{speed_download}" });
      }
      renderTheorems(theoremList, theorems);
    }

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      updateView();
    });

    input.addEventListener("input", updateView);

    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        input.value = "";
        updateView();
        input.focus();
      });
    }

    for (var i = 0; i < presetBtns.length; i += 1) {
      presetBtns[i].addEventListener("click", function (ev) {
        var key = ev.currentTarget.getAttribute("data-preset");
        if (PRESETS[key]) {
          input.value = PRESETS[key];
          updateView();
        }
      });
    }

    var params = new URLSearchParams(window.location.search);
    var qp = params.get("preset");
    if (qp === "empty") {
      input.value = "";
    } else if (qp && PRESETS[qp]) {
      input.value = PRESETS[qp];
    }

    updateView();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initInspector);
  } else {
    initInspector();
  }
})();
