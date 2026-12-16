"""
End-to-End Tests for QuizFlow 2.0 Full Web Application, Live Portal,
Multipart Document Upload, Question Bank Item CRUD, and HTTPS Link Resolution.
"""
import io

from app.core.config import Settings


def test_web_routes_serve_html_and_preserve_json_api(client):
    """Browser Accept: text/html gets full web app; API clients get JSON status."""
    res_json = client.get("/", headers={"Accept": "application/json"})
    assert res_json.status_code == 200
    assert res_json.json()["app"] == "QuizFlow"

    res_html = client.get("/", headers={"Accept": "text/html"})
    assert res_html.status_code == 200
    assert "text/html" in res_html.headers["content-type"]
    assert "Create, Conduct &amp; Analyze Assessments" in res_html.text
    assert "reference-blue-teal.css" in res_html.text
    assert "Create Teacher Account" in res_html.text

    for static_path in (
        "/static/css/design-system.css",
        "/static/css/reference-blue-teal.css",
        "/static/assets/3d/hero-laptop.webp",
        "/static/assets/3d/secure-login.webp",
        "/static/assets/3d/teacher-clipboard.webp",
        "/static/assets/3d/quiz-builder.webp",
        "/static/assets/3d/student-learning.webp",
        "/static/assets/3d/results-trophy.webp",
        "/static/assets/3d/security-shield.webp",
        "/static/js/brand.js",
        "/static/js/app-portal.js",
    ):
        rs = client.get(static_path)
        assert rs.status_code == 200

    for path in ("/app", "/login", "/dashboard"):
        r = client.get(path)
        assert r.status_code == 200
        assert "QuizFlow" in r.text

    for path in ("/live", "/live/LIVE-4829"):
        r = client.get(path)
        assert r.status_code == 200
        assert "Join Live Quiz Session" in r.text

    r_pub = client.get("/quiz/sampletoken123")
    assert r_pub.status_code == 200
    assert "QuizFlow" in r_pub.text


def test_public_base_url_https_resolution(monkeypatch):
    """Verify Render and HTTPS domain resolution for shareable & live links."""
    s = Settings()
    s._public_base_url_env = ""
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://online-quiz-system-tqm.onrender.com")
    assert s.PUBLIC_BASE_URL == "https://online-quiz-system-tqm.onrender.com"
    assert s.get_public_base_url() == "https://online-quiz-system-tqm.onrender.com"

    monkeypatch.delenv("RENDER_EXTERNAL_URL", raising=False)
    monkeypatch.setenv("TRUSTED_HOSTS", "online-quiz-system-tqm.onrender.com")
    assert s.get_public_base_url("http://online-quiz-system-tqm.onrender.com/") == "https://online-quiz-system-tqm.onrender.com"


def test_full_web_teacher_admin_and_student_workflows(client, admin_token):
    """Verify complete web workflows: teacher auth, quiz, AI, upload, bank, live, public quiz, admin."""
    # 1. Register & Login Teacher
    reg = client.post("/api/v1/auth/register", json={
        "full_name": "Web Teacher One",
        "email": "webteacher1@quizflow.local",
        "password": "StrongPass123!",
        "confirm_password": "StrongPass123!",
        "role": "organizer",
    })
    assert reg.status_code == 201

    login = client.post("/api/v1/auth/login", json={
        "email": "webteacher1@quizflow.local",
        "password": "StrongPass123!",
    })
    assert login.status_code == 200
    t_token = login.json()["access_token"]
    t_headers = {"Authorization": f"Bearer {t_token}"}
    a_headers = {"Authorization": f"Bearer {admin_token}"}

    # 2. Multipart Document Upload -> AI Quiz Creation
    notes_bytes = (
        b"Python is an interpreted high-level programming language.\n"
        b"Lists in Python are mutable ordered sequences.\n"
        b"Tuples in Python are immutable ordered sequences.\n"
        b"Dictionaries store key-value pairs with O(1) average lookup.\n"
    )
    upload_res = client.post(
        "/api/v1/organizer/ai/upload-file-quiz",
        headers=t_headers,
        files={"file": ("python_notes.txt", io.BytesIO(notes_bytes), "text/plain")},
        data={"num_questions": "3", "difficulty": "medium", "save_directly": "false"},
    )
    assert upload_res.status_code == 200
    uploaded_quiz = upload_res.json()
    assert uploaded_quiz["quiz_id"] is None
    assert len(uploaded_quiz["questions"]) >= 1
    assert any(q["correct_option"] == "" for q in uploaded_quiz["questions"])
    # Teacher reviews imported questions and supplies/approves the answer key.
    reviewed = [{**q, "correct_option": "A"} for q in uploaded_quiz["questions"]]
    saved_res = client.post("/api/v1/organizer/ai/save-reviewed-quiz", headers=t_headers, json={
        "title": uploaded_quiz["title"],
        "description": uploaded_quiz["description"],
        "subject": uploaded_quiz["subject"],
        "duration_minutes": uploaded_quiz["duration_minutes"],
        "passing_percentage": uploaded_quiz["passing_percentage"],
        "questions": reviewed,
    })
    assert saved_res.status_code == 200, saved_res.text
    quiz_id = saved_res.json()["quiz_id"]
    assert quiz_id is not None

    # 3. Publish & Share Link
    pub_res = client.post(f"/api/v1/quizzes/{quiz_id}/publish", headers=t_headers)
    assert pub_res.status_code == 200
    link_res = client.post(f"/api/v1/organizer/quizzes/{quiz_id}/share-link", headers=t_headers)
    assert link_res.status_code == 200
    share_token = link_res.json()["share_token"]
    assert f"/quiz/{share_token}" in link_res.json()["share_url"]

    # 4. Student Public No-Login Flow
    info_res = client.get(f"/api/v1/quiz/{share_token}")
    assert info_res.status_code == 200
    start_res = client.post(f"/api/v1/quiz/{share_token}/start", json={
        "full_name": "Web Student",
        "student_class": "B.Tech 5th Sem",
        "section": "A",
        "email": "webstudent@example.com",
        "phone": "9876543210",
    })
    assert start_res.status_code == 200
    att_data = start_res.json()
    att_token = att_data["attempt_token"]
    first_q = att_data["questions"][0]

    save_res = client.post(f"/api/v1/attempt/{att_token}/save", json={
        "question_id": first_q["id"],
        "selected_option": "A",
    })
    assert save_res.status_code == 200

    sub_res = client.post(f"/api/v1/attempt/{att_token}/submit", json={"answers": {str(first_q["id"]): "A"}})
    assert sub_res.status_code == 200
    assert sub_res.json()["student_name"] == "Web Student"

    # 5. Organizer Report & Admin Filtered Results
    rep_res = client.get(f"/api/v1/organizer/quizzes/{quiz_id}/report", headers=t_headers)
    assert rep_res.status_code == 200
    assert rep_res.json()["total_attempts"] == 1

    adm_res = client.get(f"/api/v1/admin/results?quiz_id={quiz_id}", headers=a_headers)
    assert adm_res.status_code == 200
    assert len(adm_res.json()) == 1

    # 6. Question Bank CRUD (Create, Add Item, Update Item, Delete Item)
    bank_res = client.post("/api/v1/question-banks", headers=t_headers, json={
        "title": "Web Bank",
        "subject": "CS",
        "difficulty": "medium",
    })
    assert bank_res.status_code == 201
    bank_id = bank_res.json()["id"]

    item_res = client.post(f"/api/v1/question-banks/{bank_id}/questions", headers=t_headers, json={
        "question_text": "What is FIFO?",
        "option_a": "Queue",
        "option_b": "Stack",
        "option_c": "Tree",
        "option_d": "Graph",
        "correct_option": "A",
    })
    assert item_res.status_code == 201
    item_id = item_res.json()["id"]

    upd_item = client.put(f"/api/v1/question-banks/{bank_id}/questions/{item_id}", headers=t_headers, json={
        "question_text": "Which structure follows FIFO?",
        "marks": 2,
    })
    assert upd_item.status_code == 200
    assert upd_item.json()["marks"] == 2

    del_item = client.delete(f"/api/v1/question-banks/{bank_id}/questions/{item_id}", headers=t_headers)
    assert del_item.status_code == 200

    # 7. Live Session Create + Join + Start + Answer + End
    live_res = client.post("/api/v1/live/create", headers=t_headers, json={"quiz_id": quiz_id})
    assert live_res.status_code == 200
    pin = live_res.json()["session_pin"]
    assert f"/live?pin={pin}" in live_res.json()["join_url"]

    join_res = client.post("/api/v1/live/join", json={"pin": pin, "nickname": "LivePlayer"})
    assert join_res.status_code == 200
    p_token = join_res.json()["participant_token"]

    assert client.post(f"/api/v1/live/{pin}/start", headers=t_headers).status_code == 200
    st = client.get(f"/api/v1/live/{pin}/state?token={p_token}").json()
    assert st["status"] == "active"
    assert st["current_question"] is not None
    assert client.post(f"/api/v1/live/{pin}/end", headers=t_headers).status_code == 200
