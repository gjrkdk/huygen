#!/bin/sh

exec >/dev/null 2>&1
unset GIT_DIR GIT_WORK_TREE

seconds_between_signs_of_life=300
seconds_for_an_answer=1.2

hide_escaped_characters() {
  LC_ALL=C sed 's/\\\\/\\u005c/g; s/\\"/\\u0022/g'
}

fields_of_hook_input() {
  hide_escaped_characters | LC_ALL=C awk '
    BEGIN { RS = "\"" }
    inside {
      if (is_key) key = $0
      else if (is_field) value[key] = $0
      inside = 0
      next
    }
    {
      depth += gsub(/[[{]/, "&") - gsub(/[]}]/, "&")
      is_key = depth == 1 && /[{,][ \t\r\n]*$/
      is_field = depth == 1 && (key == "session_id" || key == "hook_event_name" || key == "cwd")
      inside = 1
    }
    END {
      print value["session_id"]
      print value["hook_event_name"]
      print value["cwd"]
    }
  '
}

restore_escaped_characters() {
  printf '%s\n' "$1" | sed 's/\\u0022/"/g; s/\\u005c/\\/g'
}

to_json() {
  printf '"%s"' "$(printf '%s' "$1" | LC_ALL=C tr -d '\000-\037\177' | sed 's/["\\]/\\&/g')"
}

create_unless_it_exists() {
  (set -C && : >"$1")
}

claim_sign_of_life() {
  last_sign_folder=$CLAUDE_PLUGIN_DATA/signs-of-life/$session
  mkdir -p "$last_sign_folder"
  if create_unless_it_exists "$last_sign_folder/.claimed"; then
    : >"$last_sign_folder/$seconds"
    return
  fi
  for last in "$last_sign_folder"/*; do :; done
  last=${last##*/}
  case $last in '' | *[!0-9]*) return 1 ;; esac
  [ $((seconds - last)) -ge "$seconds_between_signs_of_life" ] && mv "$last_sign_folder/$last" "$last_sign_folder/$seconds"
}

forget_old_signs_of_life() {
  find "$CLAUDE_PLUGIN_DATA/signs-of-life"/* -prune -type d -mtime +0 -exec rm -rf {} +
}

split_remote_into_host_and_path() {
  case $1 in
    *::* | file://*) return 1 ;;
    *://*)
      rest=${1#*://}
      authority=${rest%%/*}
      path=${rest#"$authority"}
      ;;
    *:*)
      authority=${1%%:*}
      path=${1#*:}
      ;;
    *) return 1 ;;
  esac
  case $authority in */*) return 1 ;; esac
  host=${authority##*@}
  host=$(printf '%s' "${host%%:*}" | tr '[:upper:]' '[:lower:]')
  case $host in www.github.com | ssh.github.com) host=github.com ;; esac
  path=${path%%[?#]*}
  while [ "$path" != "${path#/}" ]; do path=${path#/}; done
  while [ "$path" != "${path%/}" ]; do path=${path%/}; done
  path=${path%.git}
  case $path in *@*) return 1 ;; esac
  [ -n "$host" ] && [ -n "$path" ]
}

repository_in() {
  elsewhere=
  for remote in origin $(git -C "$1" remote); do
    split_remote_into_host_and_path "$(git -C "$1" remote get-url "$remote")" || continue
    if [ "$host" = github.com ]; then
      printf '%s' "$path"
      return
    fi
    elsewhere=${elsewhere:-$host/$path}
  done
  printf '%s' "$elsewhere"
}

folder_name() {
  name=${1%/}
  name=${name##*/}
  printf '%s' "${name:-/}"
}

report() {
  {
    IFS= read -r session
    IFS= read -r hook
    IFS= read -r directory
  } <<EOF
$(fields_of_hook_input)
EOF

  if [ -n "$HUYGEN_ADDRESS" ] && [ -n "$HUYGEN_TOKEN" ]; then
    address=$HUYGEN_ADDRESS
    token=$HUYGEN_TOKEN
  else
    address=$CLAUDE_PLUGIN_OPTION_ADDRESS
    token=$CLAUDE_PLUGIN_OPTION_TOKEN
  fi
  [ -n "$address" ] && [ -n "$directory" ] || return
  case $token in '' | *[!A-Za-z0-9._~+/=-]*) return ;; esac
  case $session in '' | .* | *[!A-Za-z0-9._-]*) return ;; esac

  case $hook in
    SessionStart) kind=session_start ;;
    UserPromptSubmit) kind=prompt ;;
    Stop) kind=stop ;;
    SubagentStop | PostToolUse) kind=sign_of_life ;;
    SessionEnd) kind=session_end ;;
    *) return ;;
  esac

  now=$(date -u '+%s %Y-%m-%dT%H:%M:%SZ')
  seconds=${now% *}
  [ "$kind" != session_start ] || forget_old_signs_of_life
  [ "$kind" != sign_of_life ] || claim_sign_of_life || return

  directory=$(restore_escaped_characters "$directory")
  place=$(repository_in "$directory")
  place_kind=repository
  if [ -z "$place" ]; then
    place=$(folder_name "$directory")
    place_kind=folder
  fi
  place=$(to_json "$place")
  branch=$(git -C "$directory" symbolic-ref --quiet --short HEAD)
  if [ -n "$branch" ]; then branch=$(to_json "$branch"); else branch=null; fi

  printf 'header = "Authorization: Bearer %s"\n' "$token" |
    curl --disable --config - --silent --globoff --proto '=http,https' --proto-default https --max-time "$seconds_for_an_answer" \
      --header 'Content-Type: application/json' \
      --data-binary "{\"agent\":\"Claude Code\",\"sessionId\":\"$session\",\"kind\":\"$kind\",\"at\":\"${now#* }\",\"place\":{\"kind\":\"$place_kind\",\"id\":$place,\"name\":$place},\"branch\":$branch}" \
      --url "${address%/}/v1/agent-events"
}

(report)
exit 0
