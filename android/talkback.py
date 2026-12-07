"""Drive TalkBack on the Android emulator via the emulator console (virtual touchscreen).
Usage: python3 talkback.py next|prev|dtap [N]"""
import os, re, socket, subprocess, sys, time

ADB = os.path.expanduser("~/Library/Android/sdk/platform-tools/adb")

class Console:
    def __init__(self, port=5554):
        self.s = socket.create_connection(("127.0.0.1", port))
        self._read()
        tok = open(os.path.expanduser("~/.emulator_console_auth_token")).read().strip()
        self.cmd(f"auth {tok}")
    def _read(self):
        buf = b""
        while not (buf.endswith(b"OK\r\n") or b"KO" in buf):
            buf += self.s.recv(4096)
        return buf.decode()
    def cmd(self, c):
        self.s.sendall((c + "\n").encode()); return self._read()
    def touch(self, x, y, down):
        self.cmd(f"event mouse {x} {y} 0 {1 if down else 0}")

def swipe(c, x0, y0, x1, y1, steps=8, dt=0.04):
    for i in range(steps + 1):
        c.touch(x0 + (x1 - x0) * i // steps, y0 + (y1 - y0) * i // steps, True); time.sleep(dt)
    c.touch(x1, y1, False)

def tap(c, x=540, y=1200):
    c.touch(x, y, True); time.sleep(0.03); c.touch(x, y, False)

def nxt(c):  swipe(c, 300, 1200, 800, 1200)   # one-finger swipe right = next item
def prev(c): swipe(c, 800, 1200, 300, 1200)
def dtap(c): tap(c); time.sleep(0.08); tap(c)  # double-tap = activate

def speech_since(mark):
    """Return utterance texts TalkBack logged after the logcat time mark."""
    out = subprocess.run([ADB, "logcat", "-d", "-v", "epoch", "-T", mark], capture_output=True, text=True).stdout
    said = []
    for line in out.splitlines():
        if "Actors: act()" not in line or "action=SPEAK" not in line:
            continue
        t = re.search(r'text="([^"]*)"', line)
        h = re.search(r"hint= (.*?)  hint", line)
        if t: said.append(t.group(1))
        if h and h.group(1) != "null": said.append("[hint] " + h.group(1))
    return said

def mark():
    return subprocess.run([ADB, "shell", "date", "+%s.000"], capture_output=True, text=True).stdout.strip()

if __name__ == "__main__":
    c = Console(); action = sys.argv[1]
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    for i in range(n):
        m = mark()
        {"next": nxt, "prev": prev, "dtap": dtap}[action](c)
        time.sleep(1.5)
        print(f"{action}_{i}: {' | '.join(speech_since(m)) or '(no speech logged)'}", flush=True)
