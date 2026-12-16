# QuizFlow — xAI Grok Setup (Local)

Your existing QuizFlow AI Studio now supports **xAI Grok**. You do not need a Gemini key.

1. Open `ONLINE QUIZ SYSTEM/QuizFlow/backend/.env`. Create it from `.env.example` if missing, but preserve your current non-AI settings.
2. Add the following lines (replace the placeholder with your *own* key from xAI Console):

   ```ini
   XAI_API_KEY=your_xai_api_key_here
   XAI_MODEL=grok-4.7
   ```

3. Ensure your xAI account has API access and usage credits. Save and restart `START_QUIZFLOW.bat`.
4. Log in as a Teacher > AI Studio > enter e.g. `Operating Systems`, or `Computer Networks — TCP/IP`, and generate a small quiz.
5. Review all answers before publishing. The provider's structured output is validated, but AI output can still contain factual mistakes.

The API call runs **server-side** using `https://api.x.ai/v1/chat/completions`; the key is never sent to the browser.
Never paste your key into ChatGPT, frontend code, GitHub, or a shared ZIP. Do not include `.env` when sharing files.

If by “Grok” you meant **Groq** (groq.com), its key is for a different provider and will need a different API adapter.

**Note:** Tests use mocked API responses; no real xAI credentials were available for a live request.
