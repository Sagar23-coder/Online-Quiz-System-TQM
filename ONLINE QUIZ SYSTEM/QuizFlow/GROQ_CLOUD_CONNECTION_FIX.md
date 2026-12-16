# QuizFlow GroqCloud connection fix — 403 / error code 1010

## What was wrong

On this Windows/network setup, direct requests made by Python `urllib` with its default
User-Agent were rejected by a Cloudflare rule (HTTP 403, error code 1010).
The same request succeeded with `User-Agent: QuizFlow/1.0` (HTTP 200).
The previous QuizFlow GroqCloud adapter omitted that header and then suppressed the original
provider error, leaving the teacher with a generic generation failure.

## What was changed

- GroqCloud calls now include `User-Agent: QuizFlow/1.0` and `Accept: application/json`.
- GroqCloud HTTP 400/401/403/429/5xx and malformed JSON errors are classified and reported
  via the existing teacher-facing API response, without displaying API keys or raw response bodies.
- Successful GroqCloud JSON is validated as a syllabus-relevant quiz and answer keys
  are balanced across A/B/C/D without changing which option is correct.
- A reviewed offline question bank remains available if GroqCloud is down for a supported subject;
  an unsupported subject returns an actionable provider error rather than unrelated filler.
- New mocked HTTP and teacher-endpoint regression tests were added.

## Setup on your computer

1. Extract the full ZIP to a **new folder** (or apply the source-only patch to your existing copy).
2. Create/check `QuizFlow/backend/.env` with your private credentials:

```env
GROQ_API_KEY=gsk_YOUR_PRIVATE_KEY
GROQ_MODEL=openai/gpt-oss-120b
```

3. Do not paste or commit your real API key; neither ZIP includes a `.env` key file.
4. Restart the local `START_QUIZFLOW.bat` launcher completely after editing `.env`.
5. Sign in as teacher, open AI Studio, try `Operating Systems` or an unrelated subject,
   and generate **3** questions. Review answer keys before publishing.
6. If generation fails, inspect the specific on-screen error (401, 403, 429, or JSON issue).

## Testing and limitations

The complete backend suite passed **99/99** tests, including mocked HTTP 403/1010,
mocked HTTP 200 end-to-end through the authenticated teacher endpoint,
invalid JSON, and unauthorized/valid session tests from the original project.
A real GroqCloud request was **not performed in this environment**—the user's
separate local test with the custom User-Agent returned 200.
There were no production, GitHub, or database changes.

The complete ZIP contains local SQLite data files inherited unchanged from the prior ZIP.
**Do not publish or commit the full ZIP** if it contains personal data.
