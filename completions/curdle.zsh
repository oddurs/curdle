#compdef curdle

_curdle() {
  _arguments -s -S \
    '(-X --request)'{-X,--request}'[HTTP request method]:method:(GET HEAD POST PUT PATCH DELETE OPTIONS)' \
    '*'{-H,--header}'[Pass custom HTTP header line]:header:' \
    '*'{-d,--data,--data-raw,--data-binary}'[Send HTTP request body data]:data:' \
    '(-i --include)'{-i,--include}'[Include HTTP response headers in output]' \
    '(-I --head)'{-I,--head}'[Send HEAD request and print headers only]' \
    '(-v --verbose)'{-v,--verbose}'[Log connection, TLS 1.3, and headers to stderr]' \
    '(-s --silent)'{-s,--silent}'[Suppress diagnostic messages]' \
    '(-S --show-error)'{-S,--show-error}'[Show fatal errors even when -s is active]' \
    '(-f --fail)'{-f,--fail}'[Exit 22 without writing body on HTTP status >= 400]' \
    '(-L --location)'{-L,--location}'[Follow HTTP 3xx redirects]' \
    '--max-redirs[Maximum redirects to follow]:count:' \
    '(-o --output)'{-o,--output}'[Write response to file]:output file:_files' \
    '(-O --remote-name)'{-O,--remote-name}'[Write response to URL basename]' \
    '(-u --user)'{-u,--user}'[HTTP Basic user:password]:credentials:' \
    '(-A --user-agent)'{-A,--user-agent}'[Override User-Agent header]:agent:' \
    '(-m --max-time)'{-m,--max-time}'[Maximum transfer duration in seconds]:seconds:' \
    '--connect-timeout[Maximum TCP connect timeout in seconds]:seconds:' \
    '(-k --insecure)'{-k,--insecure}'[Skip X.509 certificate verification]' \
    '--cacert[PEM CA certificate bundle]:ca bundle:_files' \
    '(-w --write-out)'{-w,--write-out}'[Print formatted transfer telemetry]:format:' \
    '(-h --help)'{-h,--help}'[Show usage summary and exit]' \
    '(-V --version)'{-V,--version}'[Show version banner and exit]' \
    '1:URL:(https\:// http\://)'
}

_curdle "$@"
