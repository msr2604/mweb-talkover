# 🧪 Demo pages

Small plain HTML pages for trying `talkover` and making the demo GIFs. No design system, no network needed.

| Page | What's on it |
|---|---|
| `checkbox.html` | Native checkboxes and ARIA `role="checkbox"` ones |
| `radios.html` | Native radios and an ARIA `radiogroup` |
| `buttons.html` | Normal, disabled, `aria-disabled`, toggle, icon-only, link and `div` buttons |
| `dialog.html` | A native `<dialog>` |

Every page ends with the words "Demo end", so a walk knows where to stop:

```bash
npx talkover walk checkbox.html --serve fixtures --platform android --end "Demo end"
```
