"""Regression tests: local student links, strict per-student grading, AI balance, teacher import verification."""
from collections import Counter
from copy import deepcopy

from app.core.config import settings
from app.models.quiz import Quiz
from app.models.question import Question
from app.models.attempt import QuizAttempt
from app.services.ai_generator_service import AIGeneratorService
from app.services.public_quiz_service import get_shuffled_options


def _teacher_headers(client):
    registration = client.post('/api/v1/auth/register', json={
        'full_name': 'Verified Teacher', 'email': 'review_teacher@example.com',
        'password': 'StrongPass123!', 'confirm_password': 'StrongPass123!', 'role': 'organizer',
    })
    assert registration.status_code == 201, registration.text
    login = client.post('/api/v1/auth/login', json={
        'email': 'review_teacher@example.com', 'password': 'StrongPass123!',
    })
    assert login.status_code == 200
    return {'Authorization': f'Bearer {login.json()["access_token"]}'}


def _quiz_and_question(client, headers, shuffle_options=True):
    res = client.post('/api/v1/quizzes', headers=headers, json={
        'title': 'Student Shuffle Verification', 'duration_minutes': 20,
        'shuffle_options': shuffle_options, 'shuffle_questions': True,
    })
    assert res.status_code == 201, res.text
    quiz_id = res.json()['id']
    res = client.post(f'/api/v1/quizzes/{quiz_id}/questions', headers=headers, json={
        'question_text': 'Which choice is correct for this test?',
        'option_a': 'Correct true answer', 'option_b': 'False one',
        'option_c': 'False two', 'option_d': 'False three',
        'correct_option': 'A', 'marks': 10,
    })
    assert res.status_code == 201, res.text
    q_id = res.json()['id']
    published = client.post(f'/api/v1/quizzes/{quiz_id}/publish', headers=headers)
    assert published.status_code == 200, published.text
    shared = client.post(f'/api/v1/organizer/quizzes/{quiz_id}/share-link', headers=headers)
    assert shared.status_code == 200, shared.text
    return quiz_id, q_id, shared.json()['share_token'], shared.json()['share_url']


def test_local_share_link_uses_actual_port(client):
    headers = _teacher_headers(client)
    _, _, _, url = _quiz_and_question(client, headers)
    assert url.startswith('http://testserver/quiz/'), url
    assert settings.get_public_base_url('http://127.0.0.1:8765/') == 'http://127.0.0.1:8765'


def test_ai_balanced_positions_preserve_truth():
    original = AIGeneratorService._generate_local_quiz('Python', 12, 'medium', None, 'Python')
    old = deepcopy(original)
    changed = AIGeneratorService._balance_answer_positions(original)
    answer_letters = Counter(q['correct_option'] for q in changed['questions'])
    assert answer_letters == {'A': 3, 'B': 3, 'C': 3, 'D': 3}
    for previous, current in zip(old['questions'], changed['questions']):
        was_true = previous['option_' + previous['correct_option'].lower()]
        now_true = current['option_' + current['correct_option'].lower()]
        assert was_true == now_true
        assert {previous[f'option_{k}'] for k in 'abcd'} == {current[f'option_{k}'] for k in 'abcd'}


def test_student_shuffling_and_strict_grade(client, db_session):
    headers = _teacher_headers(client)
    quiz_id, q_id, share_token, url = _quiz_and_question(client, headers)
    student_info = client.get(f'/api/v1/quiz/{share_token}')
    assert student_info.status_code == 200
    student_page = client.get(f'/quiz/{share_token}')
    assert student_page.status_code == 200
    assert 'studentDetailsForm' in student_page.text
    assert 'email OR mobile required' in student_page.text

    seed = next(i for i in range(1, 99) if get_shuffled_options(i, q_id,
        'Correct true answer', 'False one', 'False two', 'False three', 'A')[1] != 'A')
    _, display_correct = get_shuffled_options(seed, q_id, 'Correct true answer',
                                              'False one', 'False two', 'False three', 'A')

    for num, selected, expected in [(1, 'A', 0), (2, display_correct, 10)]:
        email = f'shuffle_{num}@example.com'
        r = client.post(f'/api/v1/quiz/{share_token}/start', json={
            'full_name': 'Student Test', 'student_class': '12',
            'section': 'A', 'email': email,
        })
        assert r.status_code == 200, r.text
        token = r.json()['attempt_token']
        attempt = db_session.query(QuizAttempt).filter_by(attempt_token=token).first()
        attempt.question_order_seed = seed
        db_session.commit()
        # Reload student view after setting a stable seed for this regression test.
        r = client.post(f'/api/v1/quiz/{share_token}/start', json={
            'full_name': 'Student Test', 'student_class': '12',
            'section': 'A', 'email': email,
        })
        assert r.status_code == 200, r.text
        question = r.json()['questions'][0]
        assert question['option_' + display_correct.lower()] == 'Correct true answer'
        assert question['option_a'] != 'Correct true answer'
        submitted = client.post(f'/api/v1/attempt/{token}/submit', json={
            'answers': {str(q_id): selected},
        })
        assert submitted.status_code == 200, submitted.text
        assert submitted.json()['score_obtained'] == expected, submitted.json()
        assert submitted.json()['review'][0]['correct_option'] == display_correct


def test_teacher_must_confirm_import_keys(client, db_session):
    headers = _teacher_headers(client)
    upload = client.post('/api/v1/organizer/ai/upload-file-quiz',
        headers=headers, files={'file': ('notes.txt', b'This material explains the topic of cell mitochondria and their role in energy production.\nAnother paragraph describes active transport in a cell membrane.', 'text/plain')},
        data={'save_directly': 'false', 'num_questions': '3'})
    assert upload.status_code == 200, upload.text
    quiz_data = upload.json()
    assert quiz_data['quiz_id'] is None
    assert quiz_data['questions']
    assert all(q['correct_option'] == '' for q in quiz_data['questions'])
    req = {'title': quiz_data['title'], 'description': quiz_data['description'],
           'subject': quiz_data['subject'], 'duration_minutes': quiz_data['duration_minutes'],
           'passing_percentage': quiz_data['passing_percentage'], 'questions': quiz_data['questions']}
    invalid = client.post('/api/v1/organizer/ai/save-reviewed-quiz', headers=headers, json=req)
    assert invalid.status_code == 422, invalid.text
    req['questions'] = [{**q, 'correct_option': 'C'} for q in quiz_data['questions']]
    valid = client.post('/api/v1/organizer/ai/save-reviewed-quiz', headers=headers, json=req)
    assert valid.status_code == 200, valid.text
    saved = db_session.query(Quiz).filter_by(id=valid.json()['quiz_id']).first()
    assert saved is not None and saved.is_published is False
    questions = db_session.query(Question).filter_by(quiz_id=saved.id).all()
    assert questions and all(q.correct_option == 'C' for q in questions)
