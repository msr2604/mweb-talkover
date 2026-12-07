# 🧪 Demo pages

Small plain HTML pages for trying `talkover` and making the demo GIFs. No design system, no network needed.

| Page | What's on it |
|---|---|
| `checkbox.html` | Native checkboxes and ARIA `role="checkbox"` ones |
| `radios.html` | Native radios and an ARIA `radiogroup` |
| `buttons.html` | Normal, disabled, `aria-disabled`, toggle, icon-only, link and `div` buttons |
| `dialog.html` | A native `<dialog>` |

Serve them, then open `http://10.0.2.2:8771/` from the Android emulator or `http://127.0.0.1:8771/` from the iOS Simulator:

```bash
python3 -m http.server 8771 --directory fixtures
```
