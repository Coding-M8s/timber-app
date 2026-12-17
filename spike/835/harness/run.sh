#!/bin/bash
# Throwaway: run the probe on its own X display, D-Bus and PipeWire, with one virtual microphone and no hardware.
# usage: run.sh <allow|block> <app folder> <clip.wav> <out folder> <harness folder>
answer=$1 app=$2 clip=$3 out=$4 here=$5
export XDG_RUNTIME_DIR=$(mktemp -d) ; chmod 700 "$XDG_RUNTIME_DIR"
unset WAYLAND_DISPLAY PIPEWIRE_REMOTE PULSE_SERVER
export DISPLAY=:77 GDK_BACKEND=x11 PROBE_OUT=$out PROBE_CLIP=$clip
pids=()
Xvnc :77 -geometry 1024x768 -depth 24 -SecurityTypes None -localhost -rfbport 5977 >"$out/xvnc.log" 2>&1 & pids+=($!)
pipewire >"$out/pipewire.log" 2>&1 & pids+=($!)
sleep 1
XDG_CONFIG_HOME=$here/wpconf wireplumber >"$out/wireplumber.log" 2>&1 & pids+=($!)
pipewire-pulse >"$out/pulse.log" 2>&1 & pids+=($!)
sleep 2
pw-cli create-node adapter '{ factory.name=support.null-audio-sink node.name=spike_sink node.description="Spike sink" media.class=Audio/Sink object.linger=true audio.position=[FL FR] }' >/dev/null
pw-loopback -C spike_sink --capture-props='stream.capture.sink=true' --playback-props='media.class=Audio/Source node.name=spike_mic node.description="Spike microphone"' >"$out/loop.log" 2>&1 & pids+=($!)
sleep 1
wpctl status | sed -n '/^Audio/,/^Video/p'
python3 -I "$here/press.py" "$answer" "$out/dialog.png" & pids+=($!)
timeout 60 "$app/bin/launcher" 2>&1 | grep -E "PROBE|permission|camera/microphone|rror"
kill "${pids[@]}" 2>/dev/null; wait 2>/dev/null
