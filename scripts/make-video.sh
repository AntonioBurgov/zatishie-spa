#!/usr/bin/env bash
# Header video in two parts: intro.mp4 plays once, loop.mp4 repeats the last seconds there and back, so no cut shows.
# A 720p clip can first go through scripts/upscale.swift (Apple's on-device upscaler, two 720x720 halves joined in ffmpeg).
# Usage: scripts/make-video.sh <video.mp4>     (swap in a 1080p export the same way; needs ffmpeg and cwebp)
set -euo pipefail
SRC="$1"; ROOT="$(cd "$(dirname "$0")/.." && pwd)"; O="$ROOT/assets/video"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$O"
X=(-an -c:v libx264 -preset slow -crf 19 -pix_fmt yuv420p -movflags +faststart)
F="scale='min(1920,iw)':-2:flags=lanczos"
ffmpeg -v error -y -i "$SRC" -vf "$F" "${X[@]}" "$O/intro.mp4"
ffmpeg -v error -y -ss 4.6 -i "$SRC" -filter_complex "[0:v]$F,split[a][b];[b]reverse[r];[r][a]concat=n=2:v=1" "${X[@]}" "$O/loop.mp4"
ffmpeg -v error -y -i "$SRC" -frames:v 1 "$T/a.png"; ffmpeg -v error -y -sseof -0.3 -i "$SRC" -update 1 "$T/b.png"
cwebp -quiet -q 80 "$T/a.png" -o "$ROOT/assets/img/hero-poster.webp"; cwebp -quiet -q 80 "$T/b.png" -o "$ROOT/assets/img/hero-end.webp"
ls -la "$O"
