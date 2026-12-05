#!/usr/bin/env bash
# Run only in the task-owned Linux guest. The loop devices back new local images.
set -euo pipefail

driver="$(realpath "$1")"
out="$2"
count="${3:-10000}"
mkdir "$out"
cd "$out"
{
  uname -srmo
  python3 --version
  git --version
  make --version | head -1
  rg --version
  mkfs.btrfs --version
  dpkg-query -W erofs-utils
} > versions.txt 2>&1

mkdir ext4 btrfs erofs
cleanup() {
  for target in erofs btrfs ext4; do
    if mountpoint -q "$target"; then
      sudo umount "$target"
    fi
  done
}
trap cleanup EXIT

for target in ext4 btrfs; do
  truncate -s 1280M "$target.img"
done
mkfs.ext4 -q -F ext4.img
mkfs.btrfs -q -f btrfs.img
for target in ext4 btrfs; do
  sudo mount -t "$target" -o loop,noatime "$target.img" "$target"
  findmnt -n -o FSTYPE,OPTIONS --target "$target" >> versions.txt
  sudo chown "$(id -u):$(id -g)" "$target"
  df -k "$target" > "$target-free-before.txt"
  python3 "$driver" "$target/baseline" --count "$count" --prepare --git > "$target.json"
  python3 "$(dirname "$driver")/dev_commands.py" "$target/baseline" "$target-build" --count "$count" > "$target-dev.json"
  df -k "$target" > "$target-free-after.txt"
  du -k "$target.img" > "$target-image-kib.txt"
done

# Build the read-only image from pristine contents without private Git metadata.
mkdir staging
git -C ext4/baseline archive HEAD | tar -xf - -C staging
start="$(date +%s%N)"
mkfs.erofs -zlz4 -Eztailpacking erofs.img staging > erofs-build.log 2>&1
end="$(date +%s%N)"
printf '{"build_ns":%s,"image_bytes":%s}\n' "$((end-start))" "$(stat -c %s erofs.img)" > erofs-layout.json
sudo mount -t erofs -o ro,loop,noatime erofs.img erofs
findmnt -n -o FSTYPE,OPTIONS --target erofs >> versions.txt
python3 "$driver" erofs --count "$count" > erofs.json
python3 "$(dirname "$driver")/dev_commands.py" erofs erofs-build --count "$count" --read-only > erofs-dev.json
