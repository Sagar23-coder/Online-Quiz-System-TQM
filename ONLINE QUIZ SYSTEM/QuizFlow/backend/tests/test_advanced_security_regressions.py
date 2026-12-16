"""Adversarial regression coverage for highest-impact QuizFlow security risks.
These tests operate on an isolated SQLite fixture; never on production data.
"""
import io
import logging
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.core.request_guard import WindowLimiter, MAX_BODY_BYTES
from app.core.security import create_access_token, password_auth_version
from app.core.upload_security import check_office_archive
from app.models.attempt import QuizAttempt
from app.models.attempt_answer import AttemptAnswer
from app.models.live_session import LiveAnswer
from app.models.quiz import Quiz
from app.services.live_quiz_service import LiveQuizService
from tests.test_answer_shuffle_and_import_review import _teacher_headers, _quiz_and_question


def _student_start(client, share_token, email='secure_student@example.com'):
    r = client.post(f'/api/v1/quiz/{share_token}/start', json={
        'full_name': 'Security Student', 'student_class': '12', 'section': 'A', 'email': email,
    })
    assert r.status_code == 200, r.text
    return r.json()['attempt_token']


def test_anonymous_draft_and_join_code_enumeration_blocked(client):
    headers = _teacher_headers(client)
    q = client.post('/api/v1/quizzes', headers=headers, json={
        'title': 'Confidential Draft', 'duration_minutes': 15,
    }).json()
    url = f'/api/v1/quizzes/{q["id"]}'
    assert client.get(url).status_code == 404
    assert client.get(url, headers=headers).status_code == 200
    student = client.post('/api/v1/auth/register', json={
        'email': 'privateviewer@example.com', 'full_name': 'Private Viewer',
        'password': 'SafePass123!', 'confirm_password': 'SafePass123!', 'role': 'participant',
    })
    assert student.status_code == 201
    token = client.post('/api/v1/auth/login', json={
        'email': 'privateviewer@example.com', 'password': 'SafePass123!',
    }).json()['access_token']
    assert client.get(url, headers={'Authorization': f'Bearer {token}'}).status_code == 404


def test_public_exam_answers_not_available_before_submit(client):
    h = _teacher_headers(client)
    _, qid, token, _ = _quiz_and_question(client, h, shuffle_options=False)
    t = _student_start(client, token)
    before = client.get(f'/api/v1/attempt/{t}/result')
    assert before.status_code == 409, before.text
    oracle = client.post(f'/api/v1/attempt/{t}/check-answer', json={'question_id': qid, 'selected_option': 'A'})
    assert oracle.status_code == 403, oracle.text
    result = client.post(f'/api/v1/attempt/{t}/submit', json={'answers': {str(qid): 'A'}})
    assert result.status_code == 200, result.text
    assert result.json()['score_obtained'] == 10


def test_submitted_exam_cannot_be_edited_and_foreign_questions_rejected(client, db_session):
    h = _teacher_headers(client)
    _, qid, token, _ = _quiz_and_question(client, h, shuffle_options=False)
    t = _student_start(client, token)
    # Cross-quiz answer insertion is rejected before persisting data.
    foreign = client.post(f'/api/v1/attempt/{t}/submit', json={'answers': {'9999999': 'A'}})
    assert foreign.status_code == 422
    assert db_session.query(AttemptAnswer).count() == 0
    first = client.post(f'/api/v1/attempt/{t}/submit', json={'answers': {str(qid): 'A'}})
    assert first.status_code == 200 and first.json()['score_obtained'] == 10
    after = client.post(f'/api/v1/attempt/{t}/submit', json={'answers': {str(qid): 'B'}})
    assert after.status_code == 200 and after.json()['score_obtained'] == 10
    attempt = db_session.query(QuizAttempt).filter_by(attempt_token=t).first()
    answer = db_session.query(AttemptAnswer).filter_by(attempt_id=attempt.id).first()
    assert answer.selected_option == 'A'


def test_live_question_scoring_is_session_bound_and_once_only(client, admin_token, db_session):
    auth = {'Authorization': f'Bearer {admin_token}'}
    def new_live():
        quiz = client.post('/api/v1/quizzes', headers=auth, json={'title': 'Live Security Test'}).json()
        q = client.post(f'/api/v1/quizzes/{quiz["id"]}/questions', headers=auth, json={
            'question_text': 'Choose the correct element', 'option_a': 'Right',
            'option_b': 'Wrong 1', 'option_c': 'Wrong 2', 'option_d': 'Wrong 3',
            'correct_option': 'A', 'marks': 1,
        }).json()
        session = client.post('/api/v1/live/create', headers=auth, json={'quiz_id': quiz['id']}).json()
        assert 'session_pin' in session, session
        return q['id'], session['session_pin']
    q1, pin1 = new_live()
    q2, pin2 = new_live()
    part = client.post('/api/v1/live/join', json={'pin': pin1, 'nickname': 'First'}).json()
    token = part['participant_token']
    other = client.post('/api/v1/live/join', json={'pin': pin2, 'nickname': 'Second'}).json()
    assert client.post(f'/api/v1/live/{pin1}/start', headers=auth).status_code == 200
    assert client.post(f'/api/v1/live/{pin2}/start', headers=auth).status_code == 200
    cross = client.post(f'/api/v1/live/{pin2}/answer', json={
        'participant_token': token, 'question_id': q2, 'selected_option': 'A', 'time_spent_sec': 0.1,
    })
    assert cross.status_code == 403, cross.text
    valid = client.post(f'/api/v1/live/{pin1}/answer', json={
        'participant_token': token, 'question_id': q1, 'selected_option': 'A', 'time_spent_sec': 0.1,
    })
    assert valid.status_code == 200, valid.text
    assert valid.json()['points_earned'] == 600  # untrusted client time cannot inflate points
    assert valid.json()['correct_option'] is None  # no key reveal while game active
    repeated = client.post(f'/api/v1/live/{pin1}/answer', json={
        'participant_token': token, 'question_id': q1, 'selected_option': 'A', 'time_spent_sec': 0.1,
    })
    assert repeated.status_code == 409
    assert db_session.query(LiveAnswer).count() == 1
    assert LiveQuizService.get_session_state(db_session, pin2, token)['my_stats'] is None


def test_host_poisoning_does_not_control_student_link(client, monkeypatch, admin_token):
    h = {'Authorization': f'Bearer {admin_token}', 'Host': 'evil.example'}
    monkeypatch.delenv('RENDER_EXTERNAL_URL', raising=False)
    monkeypatch.delenv('TRUSTED_HOSTS', raising=False)
    orig = settings._public_base_url_env
    settings._public_base_url_env = ''
    try:
        q = client.post('/api/v1/quizzes', headers={'Authorization': f'Bearer {admin_token}'},
                        json={'title': 'Host Poisoning Check'}).json()
        forged = client.post(f'/api/v1/organizer/quizzes/{q["id"]}/share-link', headers=h)
        assert forged.status_code == 400, forged.text
    finally:
        settings._public_base_url_env = orig


def test_token_invalid_subject_and_old_token_revoked_on_password_change(client, admin_user, admin_token):
    malformed = create_access_token(subject='not-an-integer', role='admin',
        email=admin_user.email, name=admin_user.full_name, password_hash=admin_user.hashed_password)
    bad = client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {malformed}'})
    assert bad.status_code == 401
    updated = client.put('/api/v1/auth/profile', headers={'Authorization': f'Bearer {admin_token}'}, json={
        'current_password': 'AdminPass123!', 'new_password': 'NewAdminPass234!',
        'confirm_new_password': 'NewAdminPass234!',
    })
    assert updated.status_code == 200, updated.text
    revoked = client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {admin_token}'})
    assert revoked.status_code == 401
    new = client.post('/api/v1/auth/login', json={
        'email': admin_user.email, 'password': 'NewAdminPass234!',
    })
    assert new.status_code == 200
    assert client.get('/api/v1/auth/me', headers={
        'Authorization': f'Bearer {new.json()["access_token"]}'
    }).status_code == 200


def test_required_jwt_exp_and_strong_password_change(client, admin_user, admin_token):
    token = jwt.encode({
        'sub': str(admin_user.id), 'iat': datetime.now(timezone.utc),
        'av': password_auth_version(admin_user.hashed_password),
    }, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    assert client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {token}'}).status_code == 401
    weak = client.put('/api/v1/auth/profile', headers={'Authorization': f'Bearer {admin_token}'}, json={
        'current_password': 'AdminPass123!', 'new_password': 'abcdefgh',
        'confirm_new_password': 'abcdefgh',
    })
    assert weak.status_code == 400
    missing_confirmation = client.put('/api/v1/auth/profile', headers={'Authorization': f'Bearer {admin_token}'}, json={
        'current_password': 'AdminPass123!', 'new_password': 'SecurePass234!',
    })
    assert missing_confirmation.status_code == 400


def test_large_http_body_is_blocked_before_processing(client):
    result = client.post('/api/v1/auth/login', data=b'x' * (MAX_BODY_BYTES + 1),
                         headers={'Content-Type': 'application/json'})
    assert result.status_code == 413, result.text


def test_office_file_zip_bomb_is_rejected(tmp_path):
    fn = tmp_path / 'attack.docx'
    with zipfile.ZipFile(fn, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('word/document.xml', 'X' * 5_000_000)
    with pytest.raises(HTTPException) as exc:
        check_office_archive(str(fn))
    assert exc.value.status_code == 422


def test_request_security_headers_and_cors(client):
    r = client.get('/quiz/abc123')
    assert r.status_code == 200
    assert r.headers['cache-control'] == 'no-store'
    assert r.headers['x-frame-options'] == 'DENY'
    assert r.headers['referrer-policy'] == 'no-referrer'
    assert 'object-src' in r.headers['content-security-policy']
    hostile = client.options('/api/v1/auth/login', headers={
        'Origin': 'https://evil.example', 'Access-Control-Request-Method': 'POST',
    })
    assert hostile.headers.get('access-control-allow-origin') is None


def test_ip_window_limiter_has_retry_and_isolated_keys():
    lim = WindowLimiter()
    assert lim.check('first', 2) == 0
    assert lim.check('first', 2) == 0
    assert lim.check('first', 2) > 0
    assert lim.check('second', 2) == 0


def test_bootstrap_admin_does_not_promote_preclaimed_email(db_session):
    from app.database.init_db import bootstrap_admin
    from app.models.user import User, UserRole
    from app.core.security import get_password_hash
    preclaim = User(email='bootstrap@example.com', full_name='Preclaimed User',
                    hashed_password=get_password_hash('AttackerPass123!'),
                    role=UserRole.ORGANIZER.value, is_active=True)
    db_session.add(preclaim)
    db_session.commit()
    assert bootstrap_admin(email=preclaim.email, password='StrongAdmin123!A', db=db_session) is False
    db_session.refresh(preclaim)
    assert preclaim.role == UserRole.ORGANIZER.value


def test_teacher_shuffle_and_practice_settings_are_persisted(client, db_session):
    h = _teacher_headers(client)
    r = client.post('/api/v1/quizzes', headers=h, json={
        'title': 'Custom Shuffle Settings', 'mode': 'practice',
        'shuffle_options': False, 'shuffle_questions': False,
        'result_release_policy': 'manual',
    })
    assert r.status_code == 201
    quiz_id = r.json()['id']
    quiz = db_session.query(Quiz).filter_by(id=quiz_id).first()
    assert quiz.mode == 'practice'
    assert quiz.shuffle_options is False
    assert quiz.shuffle_questions is False
    assert quiz.result_release_policy == 'manual'
    u = client.put(f'/api/v1/quizzes/{quiz_id}', headers=h, json={
        'mode': 'exam', 'shuffle_options': True, 'shuffle_questions': True,
    })
    assert u.status_code == 200
    db_session.refresh(quiz)
    assert quiz.mode == 'exam'
    assert quiz.shuffle_options is True


def test_csv_export_cannot_execute_student_formula(client, db_session):
    h = _teacher_headers(client)
    qid, question_id, share, _ = _quiz_and_question(client, h, shuffle_options=False)
    start = client.post(f'/api/v1/quiz/{share}/start', json={
        'full_name': '=1+1', 'student_class': '12', 'section': 'A',
        'email': 'formula@example.com',
    })
    assert start.status_code == 200, start.text
    t = start.json()['attempt_token']
    assert client.post(f'/api/v1/attempt/{t}/submit', json={
        'answers': {str(question_id): 'A'},
    }).status_code == 200
    report = client.get(f'/api/v1/organizer/quizzes/{qid}/export-csv', headers=h)
    assert report.status_code == 200, report.text
    import csv
    parsed = list(csv.reader(io.StringIO(report.text)))
    name_column = parsed[0].index('Student Name')
    assert parsed[1][name_column] == "'=1+1"


def test_logged_in_student_cannot_read_correct_answers_mid_attempt(client, admin_token, student_token):
    from tests.test_attempts import _create_published_quiz
    quiz_id = _create_published_quiz(client, admin_token)
    h = {'Authorization': f'Bearer {student_token}'}
    start = client.post(f'/api/v1/attempts/quizzes/{quiz_id}/start', headers=h)
    assert start.status_code == 201
    attempt_id = start.json()['attempt_id']
    blocked = client.get(f'/api/v1/attempts/{attempt_id}/result', headers=h)
    assert blocked.status_code == 409, blocked.text


def test_oversized_document_upload_is_rejected(client):
    h = _teacher_headers(client)
    upload = client.post('/api/v1/organizer/ai/upload-file-quiz',
        headers=h, files={'file': ('huge.txt', b'Q' * (9*1024*1024), 'text/plain')},
        data={'num_questions': '2', 'save_directly': 'false'})
    assert upload.status_code == 413, upload.text
