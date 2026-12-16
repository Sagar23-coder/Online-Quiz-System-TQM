# QuizFlow — Subject-aware AI Question Generation Fix

This patch builds on `QuizFlow_3D_SECURITY_HARDENED_LOCAL.zip`, keeping the existing 3D interface, exam-security fixes, original SQLite databases and launcher intact. No production API or database was contacted.

## What was wrong?

With no working API key, the generator previously filled requests with generic templates such as "What is the purpose of Operating System?" and "What is a best practice when using Operating System?". Those templates were not based on a syllabus, even though the UI called them AI-generated.

## What changed?

- **Recognizes subjects:** `Operating System`, `Operating Systems`, `OS`, `ऑपरेटिंग सिस्टम`, as well as focused OS chapters (`Deadlock`, `CPU Scheduling`, `Paging`, etc.).
- **Offline OS:** 32 reviewed conceptual MCQs spanning OS fundamentals, processes/threads, CPU scheduling, virtual memory and paging, deadlocks, synchronization and file systems/I/O. A broad subject prompt samples across chapters; a chapter prompt selects only relevant questions.
- **Other reviewed local subjects:** 12 Python, 8 DBMS and 7 OOP questions. Counts vary with focus. When there aren't enough relevant offline questions, the app says so instead of inventing generic options.
- **Any other subject:** requires a configured Gemini or OpenAI API key and a successful model response. The application cannot correctly generate arbitrary-subject questions offline without a general language model.
- **Cloud models:** modern configurable Gemini (`gemini-3.5-flash-lite` by default) and OpenAI (`gpt-4.1-mini` by default); prompts explicitly require academic syllabi, broad-vs-chapter coverage, correct explanations, and meaningful distractors.
- **Quality checks:** verifies requested question count, unique questions, four distinct answer options, valid answer key and explanations, and checks basic Operating Systems relevance. Invalid cloud output falls back to reviewed material or returns an error, never generic synthetic filler.
- **Answers stay correct:** existing A/B/C/D balancing and per-student shuffling are preserved.
- **UI:** examples now explain the distinction between subject-level and chapter-level prompts, and identify reviewed offline results.

## How to try it

1. Extract the **complete** ZIP in a new folder. Do not merge old source files over it.
2. Start `ONLINE QUIZ SYSTEM/START_QUIZFLOW.bat` (web portal).
3. Log in as Teacher, open **AI Studio**, and enter `Operating System`, number `5`. You should see fundamentals, process states, scheduling, paging, and deadlocks rather than generic word-based questions.
4. Try `Deadlocks in Operating Systems`, number `5`. You should see five genuine deadlock questions.
5. You can also generate within Quiz Builder, using **AI Generate**.

## Enable arbitrary-subject AI generation

Edit or create `ONLINE QUIZ SYSTEM/QuizFlow/backend/.env` and add your actual key (on your machine only):

```
GEMINI_API_KEY=your_real_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

Or use OpenAI:

```
OPENAI_API_KEY=your_real_key
OPENAI_MODEL=gpt-4.1-mini
```

Restart the server after changing keys. API access, quotas and costs depend on your provider/account. **Never put API keys into the browser or commit `.env` to GitHub.** The production database connection and secrets should remain unchanged.

## Testing and limits

- **79/79 pytest tests passed**, including earlier security suites and 20 new subject-understanding cases.
- JavaScript syntax checked with Node.
- Gemini and OpenAI HTTP calls were tested with mocks, **not live provider credentials**.
- No new database migrations, deployments, or repository changes.
- Cloud AI can still make factual mistakes; **teachers must review answers before publishing**.
- Offline questions come from a finite bank and will eventually repeat. For new or unfamiliar topics, connect a real LLM.
