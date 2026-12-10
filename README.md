# U&I · The Magic Doors 🚪✨

A British English pronunciation game for school students (Class 11+, beginners to advanced), made for
[U&I](https://uandi.org.in) classes. Each word, twin pair or sentence is a locked door on a night-time London street;
say it clearly and it swings open. Pip the lantern helps along the way.

- **Offline speech AI, on the laptop:** Kokoro (British voice), Whisper base.en ("I heard…"),
  [Pronunciada](https://github.com/rizgan/pronunciada) (the judge — trained on expert-rated learner speech).
- **Lesson kinds:** 🚪 word doors · 👯 twin doors (minimal pairs like *ship / sheep*, judged on the one sound that
  differs) · 📜 sentence doors (every word scored).
- **Teacher & Volunteer Hub:** weekly word sets, an 8-lesson library for Indian learners, ✨ AI lesson builder
  (Groq / OpenRouter free models with fallback), class report, Voice check (tune pass marks on real voices),
  every scoring setting, and one-file class sharing (`.mdclass`).
- **Desktop app** (Windows .exe, fully self-contained) or **website** (one link per class).

## Run it (development)

```bash
npm install
node scripts/fetch-models.mjs            # ~390 MB of models into models/
# the judge: Python 3.12 venv with `pip install pronunciada`, then point the app at it:
#   MAGICDOORS_PYTHON=/path/to/venv/python   (Windows default: C:/Hendra/magicdoors-py/Scripts/python.exe)
node scripts/fetch-models.mjs --python "$MAGICDOORS_PYTHON"   # judge model (~52 MB)
node server/index.js                     # http://127.0.0.1:5178
npx electron .                           # or as the desktop app
```

## Build the Windows app

```bash
node scripts/build.mjs        # → ../dist/MagicDoors-Portable.exe and ../dist/Magic Doors/
```
The build freezes the Python judge (PyInstaller) and bundles the Microsoft C++ runtime next to every native engine,
so the .exe needs nothing installed on the target PC.

## AI keys

The AI lesson builder uses free Groq / OpenRouter models. Keys are **never committed**:
`node scripts/llm-keys.mjs groq=… openrouter=…` writes an encrypted `ai.pack` that builds and the server pick up.
Teachers can also add their own key in Teacher Hub → Settings → AI helper.

## Website

`deploy/` holds the scripts to run it on a Linux server (Oracle Cloud Always Free works) behind Caddy with HTTPS.
Each class gets a link like `https://<host>/c/class-11-a`.

## Tests

```bash
node scripts/test-classes.mjs   # class store, class files, inbox folder
node scripts/test-llm.mjs       # AI router fallbacks (offline, fake provider)
node scripts/secret-scan.mjs    # run before every push: no keys, tokens or student data
```

## Privacy

Children's recordings and reports stay on the laptop (desktop) or the school's server (website), in
`Magic Doors Data/`. Nothing is sent to the AI providers except what a teacher types into the AI helper.
