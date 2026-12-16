"""Regression tests for the exact 403 Cloudflare 1010 -> 200 User-Agent issue.
All provider calls are mocked; no real Groq key is required or accessed.
"""
import io
import json
import urllib.error

import pytest
from app.services.ai_generator_service import AIGeneratorService, QuestionGenerationUnavailable
from app.core.security import create_access_token
from app.models.user import User, UserRole


@pytest.fixture(autouse=True)
def isolate_all_cloud_keys(monkeypatch):
    for key in ('GROQ_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'GROQ_MODEL'):
        monkeypatch.delenv(key, raising=False)


def _quiz(n=3):
    questions = []
    for i in range(n):
        questions.append({
            'question_text': f'Which operating system scheduler chooses a ready process in scenario {i}?',
            'option_a': 'CPU scheduling chooses a process from the ready queue',
            'option_b': 'The file system formats the processor cache',
            'option_c': 'The page table renames the kernel',
            'option_d': 'The device driver erases CPU registers',
            'correct_option': 'A',
            'explanation': 'An operating system scheduler selects the next ready process for CPU execution.',
            'topic': 'CPU Scheduling',
            'difficulty': 'medium',
        })
    return {'title': 'Operating Systems Review', 'subject': 'Operating Systems', 'questions': questions}


class FakeHTTPResponse:
    def __init__(self, body):
        self.body = body
    def __enter__(self):
        return self
    def __exit__(self, *args):
        return False
    def read(self, limit):
        return self.body[:limit]


def _success(_req, timeout=None):
    return FakeHTTPResponse(json.dumps({'choices': [{'message': {'content': json.dumps(_quiz())}}]}).encode())


def test_real_world_user_agent_and_accept_headers(monkeypatch):
    seen = {}
    def fake_urlopen(req, timeout):
        seen['headers'] = req.headers
        seen['timeout'] = timeout
        seen['url'] = req.full_url
        seen['payload'] = json.loads(req.data)
        if req.get_header('User-agent') != 'QuizFlow/1.0':
            raise urllib.error.HTTPError(req.full_url, 403, 'Forbidden', {}, io.BytesIO(b'error code: 1010'))
        return _success(req, timeout)
    monkeypatch.setattr('urllib.request.urlopen', fake_urlopen)
    quiz = AIGeneratorService._call_groq_api('test-api-key', 'Operating Systems', 3, 'medium', None)
    assert quiz['source'] == 'groq_cloud_ai'
    assert seen['url'] == 'https://api.groq.com/openai/v1/chat/completions'
    assert seen['headers']['User-agent'] == 'QuizFlow/1.0'
    assert seen['headers']['Accept'] == 'application/json'
    assert seen['headers']['Content-type'] == 'application/json'
    assert seen['headers']['Authorization'] == 'Bearer test-api-key'
    assert 'test-api-key' not in str(seen['payload'])


@pytest.mark.parametrize('status,body,expect', [
    (401, b'{"error":{"message":"secret-token-is-not-for-display"}}', 'API key (401)'),
    (403, b'error code: 1010', 'Cloudflare blocked this request (403, code 1010)'),
    (403, b'Forbidden', 'denied this request (403)'),
    (429, b'{"error":"rate exceeded"}', 'rate limit or quota reached (429)'),
    (400, b'{"message":"bad model"}', 'rejected the request (400)'),
])
def test_provider_error_classification_no_raw_response_leak(monkeypatch, status, body, expect):
    def fake_urlopen(req, timeout):
        raise urllib.error.HTTPError(req.full_url, status, 'failed', {}, io.BytesIO(body))
    monkeypatch.setattr('urllib.request.urlopen', fake_urlopen)
    with pytest.raises(QuestionGenerationUnavailable, match=r'GroqCloud') as exc:
        AIGeneratorService._call_groq_api('dummy-key', 'History', 3, 'medium', None)
    assert expect in str(exc.value)
    assert 'secret-token-is-not-for-display' not in str(exc.value)


def test_successful_groq_http_response_reaches_teacher_endpoint(client, db_session, monkeypatch):
    monkeypatch.setenv('GROQ_API_KEY', 'dummy-test-key')
    monkeypatch.setattr('urllib.request.urlopen', _success)
    teacher = User(email='groq-fix.teacher@example.com', full_name='Groq Fix Teacher',
                   hashed_password='test-only-hash', role=UserRole.ORGANIZER.value, is_active=True)
    db_session.add(teacher)
    db_session.commit()
    token = create_access_token(subject=str(teacher.id), role=teacher.role, email=teacher.email,
                                name=teacher.full_name, password_hash=teacher.hashed_password)
    resp = client.post('/api/v1/organizer/ai/generate-quiz', json={
        'prompt': 'Operating Systems', 'num_questions': 3, 'difficulty': 'medium',
        'save_directly': False,
    }, headers={'Authorization': f'Bearer {token}'})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data['source'] == 'groq_cloud_ai'
    assert len(data['questions']) == 3
    assert {q['correct_option'] for q in data['questions']} == {'A', 'B', 'C'}
    assert all(q.get('explanation') and q['correct_option'] in 'ABCD' for q in data['questions'])


def test_unknown_subject_403_shows_specific_error_not_fake_quiz(monkeypatch):
    monkeypatch.setenv('GROQ_API_KEY', 'fake-key')
    def denied(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 403, 'blocked', {}, io.BytesIO(b'error code: 1010'))
    monkeypatch.setattr('urllib.request.urlopen', denied)
    with pytest.raises(QuestionGenerationUnavailable, match='Cloudflare blocked this request'):
        AIGeneratorService.generate_quiz_from_prompt('Medieval Indian History', 3)


def test_os_reviewed_bank_still_works_when_groq_is_offline(monkeypatch):
    monkeypatch.setenv('GROQ_API_KEY', 'fake-key')
    monkeypatch.setattr(AIGeneratorService, '_call_groq_api',
                        classmethod(lambda cls, *args: (_ for _ in ()).throw(ConnectionError('network offline'))))
    quiz = AIGeneratorService.generate_quiz_from_prompt('Operating Systems', 5)
    assert quiz['source'] == 'verified_offline_question_bank'
    assert len(quiz['questions']) == 5


def test_invalid_provider_question_json_has_actionable_error(monkeypatch):
    monkeypatch.setattr('urllib.request.urlopen', lambda req, timeout: FakeHTTPResponse(
        json.dumps({'choices': [{'message': {'content': 'not-json'}}]}).encode()
    ))
    with pytest.raises(QuestionGenerationUnavailable, match='valid question JSON'):
        AIGeneratorService._call_groq_api('fake-key', 'History', 3, 'medium', None)
