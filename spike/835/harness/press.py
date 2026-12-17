# Throwaway: wait for the permission dialog on $DISPLAY, save what it says, then press Allow or Block by its key.
import sys, time, subprocess
from Xlib import display, X, XK
from Xlib.ext import xtest
answer, out = sys.argv[1], sys.argv[2]
d = display.Display(); root = d.screen().root
def named(w, want):
    try:
        n = w.get_full_text_property(d.intern_atom("_NET_WM_NAME")) or w.get_wm_name()
        if n and want in str(n): return w
        for c in w.query_tree().children:
            f = named(c, want)
            if f: return f
    except Exception: return None
end = time.time() + 40
while time.time() < end:
    w = named(root, "Camera & Microphone Access")
    if w: break
    time.sleep(0.2)
else:
    print("DIALOG never came"); sys.exit(1)
time.sleep(1)
g = w.get_geometry(); p = w.translate_coords(root, 0, 0)
print("DIALOG", w.get_wm_name(), g.width, g.height, flush=True)
subprocess.run(["ffmpeg","-v","error","-y","-f","x11grab","-video_size","1024x768","-i",d.get_display_name(),"-frames:v","1",out])
x0, y0 = -p.x, -p.y
# Two buttons at the bottom right: Allow, then Block.
x = x0 + g.width - (134 if answer == "allow" else 45); y = y0 + g.height - 19
xtest.fake_input(d, X.MotionNotify, x=x, y=y); d.sync(); time.sleep(0.3)
xtest.fake_input(d, X.ButtonPress, 1); d.sync(); time.sleep(0.1)
xtest.fake_input(d, X.ButtonRelease, 1); d.sync()
print("PRESSED", answer, flush=True)
