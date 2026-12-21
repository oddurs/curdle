# bash completion for curdle(1)

_curdle() {
  local cur prev opts
  COMPREPLY=()
  cur="${COMP_WORDS[COMP_CWORD]}"
  prev="${COMP_WORDS[COMP_CWORD-1]}"

  case "$prev" in
    -X|--request)
      mapfile -t COMPREPLY < <(compgen -W "GET HEAD POST PUT PATCH DELETE OPTIONS" -- "$cur")
      return 0
      ;;
    -o|--output|-D|--dump-header|--cacert)
      compopt -o filenames 2>/dev/null || true
      mapfile -t COMPREPLY < <(compgen -f -- "$cur")
      return 0
      ;;
    -w|--write-out)
      mapfile -t COMPREPLY < <(compgen -W '%{http_code} %{time_appconnect} %{time_total} %{speed_download}' -- "$cur")
      return 0
      ;;
    -H|--header|-d|--data|--data-raw|--data-binary|--data-urlencode|--json|-e|--referer|-r|--range|-u|--user|-A|--user-agent|-m|--max-time|--connect-timeout|--max-redirs|--pinnedpubkey)
      return 0
      ;;
  esac

  if [[ "$cur" == -* ]]; then
    opts="-X --request -H --header -d --data --data-raw --data-binary \
      --data-urlencode --json -i --include -I --head -D --dump-header \
      -e --referer -r --range -v --verbose -s --silent -S --show-error \
      -f --fail -L --location --max-redirs -o --output -O --remote-name \
      -u --user -A --user-agent -m --max-time --connect-timeout \
      -k --insecure --cacert --pinnedpubkey -w --write-out -h --help -V --version"
    mapfile -t COMPREPLY < <(compgen -W "$opts" -- "$cur")
    return 0
  fi

  mapfile -t COMPREPLY < <(compgen -W "https:// http://" -- "$cur")
}

complete -F _curdle curdle
