#!/bin/sh
# Run from the repository root on Linux.
set -eu
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cp start-overlay.sh "$d/"
cd "$d"
mkdir -p overlay/node_modules/.bin
printf '#!/bin/sh\necho "$@"\n' > overlay/node_modules/.bin/electron
chmod +x overlay/node_modules/.bin/electron
export PATH="$d:$PATH"
echo '#!/bin/sh' > sleep
cat > busctl <<'END'
#!/bin/sh
echo x >> ../calls
[ "$(wc -l < ../calls)" -ge "$ready" ] || exit 1
echo 'b true'
END
chmod +x sleep busctl
./start-overlay.sh --window
test ! -e calls
export ready=3
test "$(./start-overlay.sh --start-hidden --window)" = ". --start-hidden --window"
test "$(wc -l < calls)" = 3
: > calls
export ready=99
./start-overlay.sh --start-hidden
test "$(wc -l < calls)" = 20
echo PASS
