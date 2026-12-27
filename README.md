# Medical report explainer

Explains a lab report or prescription in simple words, in 12 languages:
Hindi, English, Bengali, Marathi, Telugu, Tamil, Gujarati, Kannada, Malayalam, Punjabi, Odia and Urdu.

**Status: prototype.** It passed 21 made-up reports with Gemini, but no real reports, and no doctor has reviewed it. Do not rely on it for real
medical decisions. It explains what is written; it does not diagnose.

## How it works

1. You add a photo, a PDF or pasted text, and choose a language.
2. The page sends it to Claude, which returns the results as structured data (JSON).
3. The page compares each value with its printed range and corrects a wrong low/normal/high label.
4. It shows the results, medicines and questions for the doctor, with Copy and Listen buttons.

If a medicine is not clearly legible, the page does not name it and says to check with a doctor or pharmacist.

## Run it on your computer

You need Node.js 22.9 or newer and an API key in `.env` (see "Add a key" below).

```powershell
npm install
npm start
```

Then open http://localhost:3000. The window should show which AI is in use. Press Ctrl+C to stop.

- Opening `index.html` by double-clicking does **not** work: a file cannot reach the AI.
- After changing `.env`, stop the server and start it again.
- An answer usually takes about 6 seconds, longer when the free tier is busy. If a model does not answer in
  30 seconds, the server tries the next one.
- The server only accepts connections from this computer. It is for testing, not for public use.
- The Listen button works only in the claude.ai version.

The same page can also run as a Claude artifact on claude.ai. There it uses the visitor's own Claude
account and needs no key.

## Tests

You need Node.js 22.9 or newer, and Google Chrome.

```powershell
npm install
npm test
```

`npm test` is free and uses a simulated AI. [TESTING.md](TESTING.md) describes every test and
the checks to finish before real patients use this.

### Add a key

The key is used by `npm start` and by the AI accuracy test.

One key is enough. If both are set, Claude is tried first. If Claude is missing or not working
(bad key, no credit, limit reached), Gemini is used.

| | Claude | Gemini |
|---|---|---|
| Cost | Paid, separate from a Claude subscription | Free tier, with request limits |
| Create a key | https://platform.claude.com | https://aistudio.google.com/apikey |
| Name in `.env` | `ANTHROPIC_API_KEY` | `GEMINI_API_KEY` |
| Model | `claude-sonnet-5-6` | `gemini-3.5-flash-lite`, then `gemini-3.6-flash` in the app |
| Its accuracy test tells you about | The claude.ai version | The local version when it uses Gemini |

1. Copy the example file:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Open `.env` and replace `your-key-here` with your key. Leave the other one as it is if you don't have it.
3. Start the app with `npm start`.

### AI accuracy test

Try one made-up report, then run them all:

```powershell
npm run test:ai -- --only=cbc-anaemia
npm run test:ai
```

Other options:

| Command | Use |
|---|---|
| `npm run test:ai -- --resume` | Continue after a daily limit stopped the run |
| `npm run test:ai -- --provider=gemini` | Use only Gemini |
| `npm run test:ai -- --provider=claude` | Use only Claude, never Gemini |

To use another model, add `GEMINI_MODEL=...` or `EVAL_MODEL=...` (Claude) to `.env`.
Your own Gemini limits are shown at https://aistudio.google.com/rate-limit.

For Claude you can also sign in with `ant auth login` instead of a key
(ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart).

**Keep keys secret.** Never put one in `index.html`, where every visitor could read it, or in a
chat or screenshot. Git ignores `.env`. If a key leaks, delete it and create a new one.
