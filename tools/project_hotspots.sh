#!/usr/bin/env bash
# Stage 1 of the hotspot pipeline: read-only Blender ray-cast id-maps (no rendering, nothing saved).
# Usage: tools/project_hotspots.sh   (run from booking-site/)
set -euo pipefail
cd "$(dirname "$0")/.."
BL=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
ROOT=${TGH_SOURCE_ROOT:-..}   # folder holding the original .blend files
OUT=media-src/blender/hotspots
P=tools/project_hotspots_blender.py
mkdir -p "$OUT"
run() { "$BL" -b "$1" --factory-startup -P "$P" -- "${@:2}" 2>&1 | grep -E "^\[hotspots\]|Error|Traceback" ; }
# Floors: master camera (same camera as renders/master_view.png and the first frame of exterior_to_corridor)
run "$ROOT/hotel_master.blend" --camera cam_master --classify floors --width 1080 --out "$OUT/floors_scene.npz"
run "$ROOT/hotel_master.blend" --camera cam_master --classify floors --width 1080 --only-classified --out "$OUT/floors_clean.npz"
# Doors: room-tour camera at frame 0 (= corridor still, = last frame of exterior_to_corridor)
run "$ROOT/renders/room_tour_refs/room_tour_animated.blend" --camera tour_cam --frame 0 --classify doors --width 1080 --zmin 19.5 --zmax 24 --out "$OUT/doors_scene.npz"
run "$ROOT/renders/room_tour_refs/room_tour_animated.blend" --camera tour_cam --frame 0 --classify doors --width 1080 --zmin 19.5 --zmax 24 --only-classified --out "$OUT/doors_clean.npz"
python3 tools/build_hotspots.py
