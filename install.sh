#!/bin/sh
# Installs the latest ol for the current user, or replaces the installed one.
# curl -fsSL https://ayremon.github.io/omp-lite/install.sh | sh
set -eu

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
	cyan=$(printf '\033[36m') green=$(printf '\033[32m') red=$(printf '\033[31m') dim=$(printf '\033[2m') reset=$(printf '\033[0m')
else
	cyan='' green='' red='' dim='' reset=''
fi

step() {
	printf '  %s✓%s %s\n' "$green" "$reset" "$1"
}

fail() {
	printf '\n  %s✗ %s%s\n  %sNothing was installed or changed.%s\n\n' "$red" "$1" "$reset" "$dim" "$reset" >&2
	exit 1
}

# A function called on the last line, so that a partly downloaded script does nothing.
main() {
	releases=${OL_RELEASES_URL:-https://github.com/ayremon/omp-lite/releases}
	dir=$HOME/.local/bin
	new=$dir/.ol.new

	printf '%s' "$cyan"
	cat <<'EOF'

         _
    ___ | |
   / _ \| |
  | (_) | |
   \___/|_|

EOF
	printf '%s  %somp-lite: omp with less memory%s\n\n' "$reset" "$dim" "$reset"

	command -v curl >/dev/null || fail "curl is missing. Install it and try again."
	case $(uname -s) in
	Darwin) os=darwin system=macOS ;;
	Linux) os=linux system=Linux ;;
	*) fail "ol has no build for $(uname -s)." ;;
	esac
	case $(uname -m) in
	x86_64 | amd64) arch=x64 ;;
	arm64 | aarch64) arch=arm64 ;;
	*) fail "ol has no build for $(uname -m) processors." ;;
	esac
	# A terminal running under Rosetta reports an Intel processor.
	if [ "$os" = darwin ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ]; then arch=arm64; fi
	if [ "$os" = linux ] && { [ -e /etc/alpine-release ] || ldd --version 2>&1 | grep -qi musl; }; then
		fail "ol does not support Alpine and other Linux systems based on musl."
	fi

	name=ol-$os-$arch
	manifest=$(curl -fsSL --retry 3 --connect-timeout 20 "$releases/latest/download/manifest.json") || fail "Could not reach GitHub. Check your connection and try again."
	version=$(printf '%s\n' "$manifest" | sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p')
	entry=$(printf '%s\n' "$manifest" | sed -n "/\"$name\"/,/}/p")
	size=$(printf '%s\n' "$entry" | sed -n 's/.*"size": *\([0-9]*\).*/\1/p')
	sha256=$(printf '%s\n' "$entry" | sed -n 's/.*"sha256": *"\([0-9a-f]*\)".*/\1/p')
	if [ -z "$version" ] || [ -z "$size" ] || [ -z "$sha256" ]; then fail "ol $version has no build for this computer ($name)."; fi
	size=$((size / 1048576))
	step "Found ol $version for $system $arch"

	mkdir -p "$dir" || fail "Could not create $dir."
	free=$(($(df -Pk "$dir" | awk 'NR == 2 { print $4 }') / 1024))
	[ "$free" -gt $((size * 11 / 10)) ] || fail "Not enough disk space: ol needs $size MB and $free MB are free."

	trap 'rm -f "$new"' EXIT
	trap 'exit 130' INT TERM HUP
	printf '\n  %sDownloading %s MB%s\n' "$cyan" "$size" "$reset"
	curl -fL --progress-bar --retry 3 --connect-timeout 20 -o "$new" "$releases/download/v$version/$name" || fail "The download failed. Please try again."
	echo
	if command -v sha256sum >/dev/null; then actual=$(sha256sum <"$new"); else actual=$(shasum -a 256 <"$new"); fi
	[ "${actual%% *}" = "$sha256" ] || fail "The downloaded file is damaged: its checksum is wrong. Please try again."
	step "Checksum is correct"

	chmod +x "$new"
	# omp sets BUN_OPTIONS for its own commands, and ol does not start with it.
	env -u BUN_OPTIONS "$new" --version >/dev/null </dev/null || fail "ol does not start on this computer."
	step "ol starts on this computer"

	mv -f "$new" "$dir/ol" || fail "Could not write to $dir."
	step "Installed in $dir"

	start='Start it with:'
	case ":$PATH:" in
	*":$dir:"*) ;;
	*)
		case "${SHELL##*/}-$os" in
		zsh-*) profile=$HOME/.zshrc ;;
		bash-darwin) profile=$HOME/.bash_profile ;;
		bash-*) profile=$HOME/.bashrc ;;
		*) profile='' ;;
		esac
		line='export PATH="$HOME/.local/bin:$PATH"'
		if [ -z "$profile" ]; then
			start="Add $dir to your PATH, then start it with:"
		elif grep -qxF "$line" "$profile" 2>/dev/null || printf '\n# Added by the ol installer\n%s\n' "$line" >>"$profile"; then
			step "Added to your PATH in $profile"
			start='Open a new terminal and start it with:'
		else
			start="Could not write to $profile. Add $dir to your PATH, then start it with:"
		fi
		;;
	esac
	printf '\n  Ready! %s %sol%s\n\n' "$start" "$cyan" "$reset"
}

main
