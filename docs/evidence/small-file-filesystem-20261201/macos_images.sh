#!/bin/bash
# Compare macOS filesystem drivers through identically sized sparse images.
set -euo pipefail
driver="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
mkdir "$2"
out="$(cd "$2" && pwd)"
volume="$out/mount"
count="${3:-100000}"
mkdir "$volume"

detach() {
  if [ "$(stat -f %d "$volume")" != "$(stat -f %d "$out")" ]; then
    hdiutil detach "$volume"
  fi
}
trap detach EXIT

for name in exfat apfs; do
  image="$out/$name.sparseimage"
  if [[ "$name" == apfs ]]; then
    hdiutil create -quiet -size 1536m -type SPARSE -fs APFS \
      -volname KOTOBA1008 -nospotlight "$image"
  else
    hdiutil create -quiet -size 1536m -type SPARSE -layout NONE "$image"
    attached="$(hdiutil attach -nomount "$image")"
    device="$(printf '%s\n' "$attached" | awk 'NF {print $1}')"
    if [[ ! "$device" =~ ^/dev/disk[0-9]+$ ]]; then
      printf 'Expected one whole device for the new blank image: %s\n' "$attached" >&2
      exit 1
    fi
    if ! /sbin/newfs_exfat -S 512 -c 8 -v KOTOBA1008 "$device" > "$out/exfat-format.txt"; then
      hdiutil detach "$device"
      exit 1
    fi
    hdiutil detach "$device"
  fi
  hdiutil attach -nobrowse -mountpoint "$volume" "$image" > "$out/$name-attach.txt"
  diskutil info -plist "$volume" > "$out/$name-volume.plist"
  units="$(/usr/libexec/PlistBuddy -c 'Print :VolumeAllocationBlockSize' "$out/$name-volume.plist")"
  if [[ "$units" != 4096 ]]; then
    printf 'Expected 4096-byte allocation unit, got %s\n' "$units" >&2
    exit 1
  fi
  df -k "$volume" > "$out/$name-free-before.txt"
  PYTHONDONTWRITEBYTECODE=1 python3 "$driver" "$volume/baseline" --count "$count" --prepare --git > "$out/$name.json"
  PYTHONDONTWRITEBYTECODE=1 python3 "$(dirname "$driver")/dev_commands.py" \
    "$volume/baseline" "$out/$name-build" --count "$count" > "$out/$name-dev.json"
  df -k "$volume" > "$out/$name-free-after.txt"
  du -k "$image" > "$out/$name-image-kib.txt"
  detach
done
