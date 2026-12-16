# QuizFlow — GroqCloud setup (local only)

**GroqCloud (`console.groq.com`) and xAI Grok (`console.x.ai`) are different providers.**
The previous Grok ZIP did not support GroqCloud. This version does.

1. Open the extracted `ONLINE QUIZ SYSTEM/QuizFlow/backend` folder in VS Code.
2. Create a file named `.env` (not `.env.example`, not `.env.txt`).
3. Add only the following lines (replace the placeholder locally):

```env
GROQ_API_KEY=gsk_YOUR_REAL_GROQ_CLOUD_KEY
GROQ_MODEL=openai/gpt-oss-120b
```

4. Save (`Ctrl+S`), restart the `START_QUIZFLOW.bat` launcher, and test AI Studio with `Operating Systems` or another discipline.
5. If generation fails, verify key permissions and model availability at https://console.groq.com/docs/models and check your account's quota. The default production model may change; update `GROQ_MODEL` to an available model ID.

### Important

- **Do not copy the entire `backend/.env.example` into your local `.env` unchanged.** That file contains placeholder production settings for database, domain and secret key. For local AI setup, the two lines above are sufficient.
- Never paste real API keys into chat or commit `.env` to GitHub.
- `DocIntel-AI/.env.example` is from a separate VS Code project; it is not included in this QuizFlow ZIP.
- The application validates the generated structure, but the teacher should review answers and accuracy before publishing.
- This package was tested with mocked API calls, **not** a real GroqCloud API key.

### 403 / Cloudflare 1010 fix (December 16, 2026)
This release sends `User-Agent: QuizFlow/1.0` and `Accept: application/json` to GroqCloud.
See `GROQ_CLOUD_CONNECTION_FIX.md` for troubleshooting and test details.
