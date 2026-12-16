# QuizFlow — Blue/Teal 3D Reference Edition (LOCAL ONLY)

This copy is an offline/local UI update based on the approved **midnight blue + teal** QuizFlow reference collage. No production deployment, GitHub commit, or cloud database change was performed.

## What's changed

- A new `backend/app/static/css/reference-blue-teal.css` layer defines the signature navy, blue, teal and ice-white design, including accessible interactive states, responsive behavior, focused student assessment styles, and subtle motion.
- Existing design tokens and frontend artwork colors were aligned with the approved palette.
- The existing interactive landing hero and sign-in page use dimensional WebP illustrations isolated from the approved reference collage. Decorative art also appears in Teacher, Institutional Admin, Quiz Builder, Student Quiz, Results and System Health views.
- Existing API integration, role control, quiz workflows, JavaScript handlers and database models remain in place.
- The public homepage is still a functional page, not an image background.

## Important visual fidelity limits

The supplied reference is a compressed multi-screen concept image, **not an editable Figma file or a collection of original high-resolution 3D models**. This build uses carefully extracted and softened reference artwork alongside functional HTML/CSS/JavaScript. It is a high-fidelity visual adaptation, **not a pixel-identical reproduction or live WebGL scene**. Some decorative cutouts may need higher-resolution replacement assets for production-quality sharpening.

The pictured institutional submodules (e.g. departments/academic structure, incident tickets) are not automatically implemented as backend functionality if the original code did not support them. This UI pass does not fabricate such modules.

## Run locally — UPDATED LAUNCHER FIX

The initial build had a launcher mismatch: `START_QUIZFLOW.bat` opened the **old CustomTkinter desktop app**, not the 3D web frontend. That is why the downloaded project looked unchanged.

1. Extract this complete ZIP to a **new folder** (do not merge with old files).
2. Double-click `ONLINE QUIZ SYSTEM/START_QUIZFLOW.bat`.
3. The launcher now starts FastAPI and opens the new blue/teal browser UI at `http://127.0.0.1:8765/` (automatically chooses another port when required).
4. To view the legacy desktop application, launch `QuizFlow/START_QUIZFLOW_DESKTOP_LEGACY.bat` intentionally.

The earlier screenshots were **web landing/login**, not desktop UI. Production Render/GitHub still have the old design until explicit deployment.

## Verification

- Node syntax check for both shared JavaScript files: passed.
- Backend pytest regression suite: **39 passed, 2 warnings** (using an isolated development SQLite database).
- Offline browser renders for landing and login: no JavaScript page errors observed in the controlled preview.
- Authenticated dashboard screenshots with real credentials and exhaustive visual fidelity verification are still pending.

## Privacy / release safety

The complete ZIP includes the local SQLite database files from the user-supplied archive **unchanged**, to preserve local data. Never upload that full ZIP to public GitHub or public hosting. For a shareable code-only update, use the separate UI patch ZIP. No `.env` credentials should be committed or shared.
