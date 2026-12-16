"""Mocked xAI provider integration; NO actual API key or network requests."""
import json
import pytest
from app.services.ai_generator_service import AIGeneratorService


@pytest.fixture(autouse=True)
def isolate_cloud_keys(monkeypatch):
    for key in ('GROQ_API_KEY', 'XAI_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY'):
        monkeypatch.delenv(key, raising=False)


def sample_quiz(count=5):
    return {"title": "Operating Systems Assessment", "subject": "Operating Systems", "questions": [
        {"question_text": f"How does process scheduling affect CPU utilization for process scenario {idx}?",
         "option_a": "The scheduler allocates CPU time among ready processes",
         "option_b": "The scheduler removes all physical memory",
         "option_c": "The scheduler disables the operating system kernel",
         "option_d": "The scheduler changes CPU instruction sets",
         "correct_option": "A", "explanation": "The CPU scheduler chooses from the ready queue and determines which process will use the CPU next.",
         "topic": "CPU Scheduling", "difficulty": "medium", "learning_objective": "Understand CPU scheduling",
         "marks": 1}
        for idx in range(count)]}


def test_grok_request_uses_official_endpoint_model_and_rubric(monkeypatch):
    seen = {}
    class Response:
        def __enter__(self): return self
        def __exit__(self,*a): pass
        def read(self, limit):
            return json.dumps({"choices":[{"message":{"content":json.dumps(sample_quiz())}}]}).encode()
    def fake_urlopen(request, timeout):
        seen['url'] = request.full_url
        seen['headers'] = request.headers
        seen['body'] = json.loads(request.data)
        seen['timeout'] = timeout
        return Response()
    monkeypatch.setattr('app.services.ai_generator_service.urllib.request.urlopen', fake_urlopen)
    quiz = AIGeneratorService._call_xai_api('secret-for-tests', 'Operating Systems', 5, 'medium', None, 'Operating Systems')
    assert seen['url'] == 'https://api.x.ai/v1/chat/completions'
    assert seen['body']['model'] == 'grok-4.7'
    assert seen['body']['response_format'] == {'type':'json_object'}
    assert 'ACADEMIC DISCIPLINE' in seen['body']['messages'][0]['content']
    assert 'Bearer secret-for-tests' == seen['headers']['Authorization']
    assert 'secret-for-tests' not in str(seen['body'])
    assert quiz['source'] == 'xai_grok_ai'


def test_xai_is_preferred_when_key_set(monkeypatch):
    calls=[]
    monkeypatch.setenv('XAI_API_KEY', 'fake-key')
    monkeypatch.setenv('GEMINI_API_KEY', 'fake-other-key')
    monkeypatch.setattr(AIGeneratorService, '_call_xai_api', classmethod(lambda cls,*args:calls.append('xai') or sample_quiz()))
    monkeypatch.setattr(AIGeneratorService, '_call_gemini_api', classmethod(lambda cls,*args:calls.append('gemini') or sample_quiz()))
    result = AIGeneratorService.generate_quiz_from_prompt('Operating Systems', num_questions=5)
    assert len(result['questions'])==5
    assert calls == ['xai']


def test_invalid_xai_model_is_rejected(monkeypatch):
    monkeypatch.setenv('XAI_MODEL', 'grok-4.7\nATTACK: text')
    with pytest.raises(ValueError, match='XAI_MODEL'):
        AIGeneratorService._call_xai_api('key', 'Operating Systems', 5, 'medium', None, 'Operating Systems')


def test_bad_model_output_rejected_by_existing_validator():
    bad = sample_quiz()
    bad['questions'][0]['correct_option'] = 'Z'
    with pytest.raises(ValueError, match='invalid answer key'):
        AIGeneratorService._validate_llm_quiz(bad, 5, 'Operating Systems', 'operating_systems', None)


def test_unavailable_grok_reports_configuration_issue_not_fake_questions(monkeypatch):
    from app.services.ai_generator_service import QuestionGenerationUnavailable
    monkeypatch.setenv('XAI_API_KEY', 'invalid-test-key')
    monkeypatch.setattr(AIGeneratorService, '_call_xai_api', classmethod(lambda cls,*args: (_ for _ in ()).throw(RuntimeError('offline'))))
    with pytest.raises(QuestionGenerationUnavailable, match='Check your configured API key'):
        AIGeneratorService.generate_quiz_from_prompt('Quantum Field Theory', num_questions=5)
