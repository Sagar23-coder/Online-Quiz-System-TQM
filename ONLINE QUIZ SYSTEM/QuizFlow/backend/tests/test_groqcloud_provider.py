"""GroqCloud provider adapter tests; all calls mocked, never real API credentials."""
import json
import pytest
from app.services.ai_generator_service import AIGeneratorService, QuestionGenerationUnavailable


@pytest.fixture(autouse=True)
def isolate_keys(monkeypatch):
    for key in ("GROQ_API_KEY", "XAI_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "GROQ_MODEL"):
        monkeypatch.delenv(key, raising=False)


def fixture_quiz(count=5):
    return {"title": "Operating Systems", "subject": "Operating Systems", "questions": [
        {"question_text": f"How does CPU scheduling affect ready processes in scenario {i}?",
         "option_a": "A scheduler selects a ready process for CPU execution",
         "option_b": "The scheduler destroys the kernel",
         "option_c": "The scheduler rewrites RAM hardware",
         "option_d": "The scheduler changes CPU instruction set",
         "correct_option": "A", "explanation": "The CPU scheduler selects which ready process gets the processor next.",
         "topic": "CPU Scheduling", "difficulty": "medium", "learning_objective": "Understand process scheduling"}
        for i in range(count)
    ]}


def test_groqcloud_official_endpoint_model_and_server_key(monkeypatch):
    seen = {}
    class MockResponse:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, count):
            return json.dumps({"choices": [{"message": {"content": json.dumps(fixture_quiz())}}]}).encode()
    def mock_open(req, timeout):
        seen.update(url=req.full_url, headers=req.headers, body=json.loads(req.data), timeout=timeout)
        return MockResponse()
    monkeypatch.setattr("app.services.ai_generator_service.urllib.request.urlopen", mock_open)
    got = AIGeneratorService._call_groq_api("dummy-test-secret", "Operating Systems", 5, "medium", None, "Operating Systems")
    assert seen["url"] == "https://api.groq.com/openai/v1/chat/completions"
    assert seen["body"]["model"] == "openai/gpt-oss-120b"
    assert seen["body"]["response_format"] == {"type": "json_object"}
    assert "ACADEMIC DISCIPLINE" in seen["body"]["messages"][0]["content"]
    assert seen["headers"]["Authorization"] == "Bearer dummy-test-secret"
    assert "dummy-test-secret" not in str(seen["body"])
    assert got["source"] == "groq_cloud_ai"


def test_groqcloud_is_preferred_and_answer_keys_balanced(monkeypatch):
    chosen = []
    monkeypatch.setenv("GROQ_API_KEY", "dummy")
    monkeypatch.setenv("XAI_API_KEY", "other")
    monkeypatch.setattr(AIGeneratorService, "_call_groq_api", classmethod(lambda cls, *args: chosen.append("groq") or fixture_quiz()))
    monkeypatch.setattr(AIGeneratorService, "_call_xai_api", classmethod(lambda cls, *args: chosen.append("xai") or fixture_quiz()))
    got = AIGeneratorService.generate_quiz_from_prompt("Operating Systems", num_questions=5)
    assert chosen == ["groq"]
    assert len(got["questions"]) == 5
    assert len({q["correct_option"] for q in got["questions"]}) == 4


def test_groq_custom_model_and_injection_rejection(monkeypatch):
    monkeypatch.setenv("GROQ_MODEL", "qwen/qwen3.8-27b")
    class MockResponse:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, n): return json.dumps({"choices":[{"message":{"content":json.dumps(fixture_quiz())}}]}).encode()
    seen={}
    def mock_open(req, timeout):
        seen["model"] = json.loads(req.data)["model"]
        return MockResponse()
    monkeypatch.setattr("app.services.ai_generator_service.urllib.request.urlopen", mock_open)
    AIGeneratorService._call_groq_api("dummy", "Operating Systems", 5, "medium", None)
    assert seen["model"] == "qwen/qwen3.8-27b"
    monkeypatch.setenv("GROQ_MODEL", "fake\nInjected: yes")
    with pytest.raises(ValueError, match="GROQ_MODEL"):
        AIGeneratorService._call_groq_api("dummy", "Operating Systems", 5, "medium", None)


def test_bad_groq_response_is_rejected(monkeypatch):
    class MockResponse:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, n): return json.dumps({"choices":[{"message":{"content":"[]"}}]}).encode()
    monkeypatch.setattr("app.services.ai_generator_service.urllib.request.urlopen", lambda *args, **kwargs: MockResponse())
    with pytest.raises(ValueError, match="invalid quiz JSON"):
        AIGeneratorService._call_groq_api("dummy", "Operating Systems", 5, "medium", None)


def test_groq_api_failure_reports_configuration_not_fake_questions(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-only")
    monkeypatch.setattr(AIGeneratorService, "_call_groq_api", classmethod(lambda cls, *args: (_ for _ in ()).throw(ConnectionError("offline"))))
    with pytest.raises(QuestionGenerationUnavailable, match="Check your configured API key"):
        AIGeneratorService.generate_quiz_from_prompt("Quantum Field Theory", num_questions=5)
