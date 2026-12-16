# QuizFlow — Student Attempt, Answer Shuffle, and Teacher-Verified Import

## Run locally

1. Extract the entire archive to a **new folder**. Do not mix it with an older ZIP.
2. In `ONLINE QUIZ SYSTEM`, run `START_QUIZFLOW.bat` (the web version).
3. Log in as Teacher; open **My Quizzes → Publish → Share** or **Quiz Builder → Publish**.
4. Click **Open Student Portal**. A local URL such as `http://127.0.0.1:8765/quiz/...` should open.
5. Student enters name, class, section, and **at least one** of email or mobile number. Both cannot be blank.
6. Click **Start Quiz** to begin an attempt. A draft, disabled, closed, scheduled-in-future, or already-completed quiz may legitimately refuse a new attempt.

**Important:** `127.0.0.1` is only reachable on the computer hosting the quiz. To share with students on different devices or networks, use the correctly deployed public HTTPS address. This ZIP has not been deployed or pushed to GitHub.

## How answers are shuffled

- AI-generated questions now distribute the correct option positions across **A/B/C/D** while moving the complete answer text and preserving which answer is correct.
- When `Shuffle Options` is enabled for a quiz, every public student attempt receives a **stable, per-attempt permutation**. Refresh/resume shows the same order.
- Only the correct **displayed letter** is accepted by server-side grading; the old unshuffled letter is no longer an alternative answer.
- The question-order and option-order toggles are respected. Teacher can disable either in Quiz Builder settings.
- The correct answer is never included in the student attempt-start API response.

## How teachers set answers for imported documents

Import from **AI Studio → Import Quiz from Document** or **Quiz Builder → Import**:

1. Select your document and click **Extract & Review Answer Key**.
2. QuizFlow extracts question text and options. If the source explicitly includes an answer key, the correct letter is preselected when recognizable.
3. If a source lacks an answer key, the answer is deliberately **blank**, never silently `A`.
4. A **Review Imported Questions & Answer Key** window opens. Teacher can edit question text and option text and set A/B/C/D for each question.
5. Tick **I checked the questions...** and select **Save Reviewed Questions**.
6. QuizFlow saves the result as a **draft** for the teacher to inspect and publish.

### Recommended source text format

```text
Q1. What is 2 + 2?
A. 3
B. 4
C. 5
D. 6
Correct Answer: B

Q2. Which language is commonly used for data analysis?
A. CSS
B. HTML
C. Python
D. XML
Correct Answer: C
```

CSV columns: `question,option_a,option_b,option_c,option_d,correct_option`.

For notes without MCQ/answer keys, the extracted/synthesized draft may be imperfect: **teacher review is mandatory** before saving. Image-based uploads require an installed OCR engine (Tesseract); otherwise a clear error is shown.

## Quick verification

```bat
cd "ONLINE QUIZ SYSTEM\QuizFlow\backend"
python -m pytest -q
```

Last verification: **43 tests passed** (including new tests for answer-key distribution, strict shuffled scoring, student links, and teacher-confirmed import). Browser screenshot automation was blocked by the current environment's browser access policy, so an end-user browser test on Windows is still recommended.

## Data safety

The full ZIP preserves the local database files originally included in your project; it does not overwrite production Neon, GitHub, or Render. Avoid publishing ZIPs containing your database. The *Source Patch* archive excludes all database files.
