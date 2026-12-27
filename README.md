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

**Made-up reports only.** Google may use free-tier content to improve its products, so never send
a real patient's report through it.

## Put it online with Vercel (demo only)

The online version needs a password, so strangers cannot use up your API key. Run these once:

```powershell
vercel login
vercel link --yes --project medical-report-explainer --scope patillaxmikants-projects
vercel env add GEMINI_API_KEY production
vercel env add APP_PASSWORD production
```

The last two commands ask you to paste a value. The password must have at least 12 characters;
with a missing or shorter one, the app stays closed. Then deploy, and repeat this after every change:

```powershell
vercel deploy --prod --scope patillaxmikants-projects
```

- Use made-up reports only. Google may use free-tier content, and its terms do not allow giving medical advice.
- Everyone with the password shares your free daily Gemini limit.
- Photos are made smaller before sending, because Vercel accepts at most 4.5 MB per request.
- `.env` is never uploaded. To stop the app, delete the project in the Vercel dashboard.

## Files

| Path | Purpose |
|---|---|
| `index.html` | The whole app: page, AI prompt and range checks |
| `server/` | Local server that keeps the key private, and the AI connections |
| `api/`, `vercel.json`, `scripts/build.js` | Vercel version |
| `.env.example` | Template for your API key file |
| `tests/unit` | Range and safety logic tests |
| `tests/e2e` | Browser tests |
| `tests/ai` | Made-up reports, scoring and the AI accuracy test |
| `TESTING.md` | Test guide and release checks |

## Privacy

The page does not save reports, but it sends them to Claude to be read. Cover names and phone
numbers first. Never add real patient reports to this folder.
