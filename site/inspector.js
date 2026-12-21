"use strict";

(function () {
  var PRESETS = {
    https: 'curdle --cacert /etc/ssl/certs/ca-certificates.crt https://example.com/index.html',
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
      cacert: null
    };

    var positionalOnly = false;
    var i = 0;

    function takeValue() {
      if (i + 1 >= args.length) {
        return null;
      }
      i += 1;
      return args[i];
    }

    while (i < args.length) {
      var tok = args[i];
      if (!positionalOnly && tok === "--") {
        positionalOnly = true;
        i += 1;
        continue;
      }

      if (!positionalOnly && tok.length > 1 && tok[0] === "-") {
        if (tok === "-h" || tok === "--help") {
          opts.showHelp = true;
          return { ok: true, opts: opts };
        }
        if (tok === "-V" || tok === "--version") {
          opts.showVersion = true;
          return { ok: true, opts: opts };
        }
        if (tok === "-i" || tok === "--include") {
          opts.includeHeaders = true;
        } else if (tok === "-I" || tok === "--head") {
          opts.headOnly = true;
          if (!opts.explicitMethod) {
            opts.method = "HEAD";
          }
        } else if (tok === "-v" || tok === "--verbose") {
          opts.verbose = true;
        } else if (tok === "-s" || tok === "--silent") {
          opts.silent = true;
        } else if (tok === "-S" || tok === "--show-error") {
          opts.showError = true;
        } else if (tok === "-f" || tok === "--fail") {
          opts.failOnError = true;
        } else if (tok === "-L" || tok === "--location") {
          opts.followRedirects = true;
        } else if (tok === "-O" || tok === "--remote-name") {
          opts.outputType = "remote";
        } else if (tok === "-k" || tok === "--insecure") {
          opts.insecure = true;
        } else if (tok === "-X" || tok === "--request") {
          var m = takeValue();
          if (m === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          if (!isValidMethod(m)) {
            return { ok: false, code: 2, msg: "invalid HTTP method token", crate: "curdle_args", rule: "validate_method (no_crlf)" };
          }
          opts.method = m;
          opts.explicitMethod = true;
        } else if (tok === "-H" || tok === "--header") {
          var hdr = takeValue();
          if (hdr === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          opts.headers.push(hdr);
        } else if (tok === "-d" || tok === "--data" || tok === "--data-raw" || tok === "--data-binary") {
          var body = takeValue();
          if (body === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          opts.body = body;
          if (!opts.explicitMethod && !opts.headOnly) {
            opts.method = "POST";
          }
        } else if (tok === "-o" || tok === "--output") {
          var out = takeValue();
          if (out === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          opts.outputType = "file";
          opts.outputFile = out;
        } else if (tok === "-u" || tok === "--user") {
          var usr = takeValue();
          if (usr === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          opts.userAuth = usr;
        } else if (tok === "-A" || tok === "--user-agent") {
          var ua = takeValue();
          if (ua === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          opts.userAgent = ua;
        } else if (tok === "--cacert") {
          var ca = takeValue();
          if (ca === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          opts.cacert = ca;
        } else if (tok === "--max-redirs") {
          var mrRaw = takeValue();
          if (mrRaw === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          var mr = parseUint(mrRaw);
          if (mr === null || mr > 4294967295) {
            return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
          }
          opts.maxRedirs = mr;
        } else if (tok === "-m" || tok === "--max-time") {
          var mtRaw = takeValue();
          if (mtRaw === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          var mt = parseUint(mtRaw);
          if (mt === null) {
            return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
          }
          opts.maxTimeSecs = mt;
        } else if (tok === "--connect-timeout") {
          var ctRaw = takeValue();
          if (ctRaw === null) {
            return { ok: false, code: 2, msg: "option requires an argument", crate: "curdle_args", rule: "ArgError::MissingValue" };
          }
          var ct = parseUint(ctRaw);
          if (ct === null) {
            return { ok: false, code: 2, msg: "invalid numeric option value", crate: "curdle_args", rule: "ArgError::InvalidNumber" };
          }
          opts.connectTimeoutSecs = ct;
        } else if (tok[1] !== "-" && tok.length > 2) {
          for (var k = 1; k < tok.length; k += 1) {
            var flag = tok[k];
            if (flag === "i") {
              opts.includeHeaders = true;
            } else if (flag === "I") {
              opts.headOnly = true;
              if (!opts.explicitMethod) {
                opts.method = "HEAD";
              }
            } else if (flag === "v") {
              opts.verbose = true;
            } else if (flag === "s") {
              opts.silent = true;
            } else if (flag === "S") {
              opts.showError = true;
            } else if (flag === "f") {
              opts.failOnError = true;
            } else if (flag === "L") {
              opts.followRedirects = true;
            } else if (flag === "O") {
              opts.outputType = "remote";
            } else if (flag === "k") {
              opts.insecure = true;
            } else {
              return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
            }
          }
        } else {
          return { ok: false, code: 2, msg: "unknown command-line option", crate: "curdle_args", rule: "ArgError::UnknownOption" };
        }
        i += 1;
        continue;
      }

      if (opts.url !== null) {
        return { ok: false, code: 2, msg: "only one URL is supported per invocation", crate: "curdle_args", rule: "ArgError::MultipleUrls" };
      }
      opts.url = tok;
      i += 1;
    }

    if (!opts.showHelp && !opts.showVersion && opts.url === null) {
      return { ok: false, code: 2, msg: "no URL specified (try --help)", crate: "curdle_args", rule: "ArgError::MissingUrl" };
    }
    return { ok: true, opts: opts };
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
        connectAuthority: connectAuthority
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

    for (var j = 0; j < parsedHeaders.length; j += 1) {
      lines.push(parsedHeaders[j].name + ": " + parsedHeaders[j].value + "\\r\\n");
    }

    var bodyBytes = opts.body !== null ? new TextEncoder().encode(opts.body).length : 0;
    if (opts.body !== null && !hasCl) {
      lines.push("Content-Length: " + String(bodyBytes) + "\\r\\n");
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
        output: "Usage: curdle [options...] <url>\nFlags: -X, -H, -d, -i, -I, -v, -s, -S, -f, -L, --max-redirs, -o, -O, -u, -A, -m, --connect-timeout, -k, --cacert, -h, -V"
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
    var specList = document.getElementById("transport-specs");
    var theoremList = document.getElementById("engaged-theorems");

    if (!form || !input) {
      return;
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
          { name: "no_crlf / no_crlf_append", detail: "blocks CR (0x0d) and LF (0x0a) in methods, targets, and headers" },
          { name: "safe_filename_bytes", detail: "blocks '/', NUL, dot (.), and dot-dot (..) in -O output basenames" }
        ]);
        return;
      }

      if (res.state === "immediate") {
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
      statusExit.textContent = o.failOnError
        ? "Exit 0 on HTTP < 400; exit 22 on HTTP >= 400 (-f)"
        : "Exit 0 on complete HTTP response";
      leftCaption.textContent = "Serialized HTTP/1.1 request wire bytes";
      wireWell.setAttribute("data-error", "false");
      wireWell.textContent = res.req.wire;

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

      var outDest = "stdout";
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

      renderSpecRows(specList, [
        { label: "TCP authority", value: u.connectAuthority, mono: true },
        { label: "TLS 1.3 suite", value: isHttps ? "TLS_CHACHA20_POLY1305_SHA256 (0x1303), X25519 (0x001d)" : "none", mono: isHttps },
        { label: "ALPN & SNI", value: isHttps ? "http/1.1 (0x0010) · SNI: " + sniMode : "none", mono: false },
        { label: "X.509 trust", value: trustMode, mono: false },
        { label: "Redirect policy", value: redirPolicy, mono: false },
        { label: "Output target", value: outDest, mono: o.outputType !== "stdout" }
      ]);

      var theorems = [
        { name: "no_crlf_append", detail: "proves serialized request line and headers contain zero CR/LF injections" }
      ];
      if (isHttps) {
        theorems.push({ name: "seq_advance_fresh_nonce", detail: "proves per-record AEAD nonce freshness across sequence increments" });
        theorems.push({ name: "chacha20_xor_roundtrip", detail: "proves ChaCha20 keystream encryption/decryption byte recovery" });
        theorems.push({ name: "zero_shared_secret_rejected", detail: "rejects all-zero X25519 shared secrets (RFC 7748 §6.1)" });
        if (!o.insecure) {
          theorems.push({ name: "validity_window_ordered", detail: "enforces X.509 not_before <= now_unix <= not_after" });
        }
      }
      if (res.req.hasAuth) {
        theorems.push({ name: "base64_encode & should_forward_auth", detail: "encodes Basic credentials and strips them if origin changes on -L" });
      }
      if (o.outputType === "remote") {
        theorems.push({ name: "safe_filename_snoc", detail: "proves extracted -O filename contains no '/' or NUL bytes" });
      }
      if (o.failOnError) {
        theorems.push({ name: "no_http_failure_below_400", detail: "proves -f returns exit 22 if and only if HTTP status >= 400" });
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
