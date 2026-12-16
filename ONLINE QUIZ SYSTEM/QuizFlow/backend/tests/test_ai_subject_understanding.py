"""Regression: teacher input names an academic discipline, not a keyword to decorate generic questions."""
import copy
import json
import os
from unittest.mock import patch

import pytest

from app.services.ai_generator_service import (
    AIGeneratorService,
    QuestionGenerationUnavailable,
    _recognize_subject,
)
from app.models.user import User, UserRole
from app.core.security import create_access_token


@pytest.fixture(autouse=True)
def without_external_api_keys(monkeypatch):
    monkeypatch.delenv('GROQ_API_KEY', raising=False)
    monkeypatch.delenv('XAI_API_KEY', raising=False)
    monkeypatch.delenv('GEMINI_API_KEY', raising=False)
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)


@pytest.mark.parametrize('prompt', ['Operating System', 'Operating Systems', 'OS', 'operating system', 'ऑपरेटिंग सिस्टम'])
def test_operating_system_subject_generates_real_syllabus_questions(prompt):
    quiz = AIGeneratorService.generate_quiz_from_prompt(prompt, num_questions=7)
    assert quiz['subject'] == 'Operating Systems'
    assert quiz['source'] == 'verified_offline_question_bank'
    assert len(quiz['questions']) == 7
    units = {q['topic'] for q in quiz['questions']}
    assert len(units) >= 5  # actual syllabus coverage, not 7 rephrased definition questions
    for question in quiz['questions']:
        assert 'industry best practice' not in question['question_text'].lower()
        assert 'common misconception should be avoided' not in question['question_text'].lower()
        assert question['correct_option'] in 'ABCD'
        assert len(question['explanation']) > 30
        assert len({question['option_'+letter].casefold() for letter in 'abcd'}) == 4


@pytest.mark.parametrize('prompt,unit', [
    ('Deadlocks in Operating Systems', 'Deadlocks'),
    ('OS CPU scheduling', 'CPU Scheduling'),
    ('Paging and virtual memory in OS', 'Memory Management and Paging'),
    ('OS Process and Thread', 'Processes and Threads'),
    ('Deadlock', 'Deadlocks'),
    ('Paging', 'Memory Management and Paging'),
])
def test_specific_chapter_gets_questions_on_that_chapter(prompt, unit):
    quiz = AIGeneratorService.generate_quiz_from_prompt(prompt, num_questions=5)
    assert len(quiz['questions']) == 5
    assert {q['topic'] for q in quiz['questions']} == {unit}


def test_unknown_subject_without_live_ai_fails_instead_of_faking_questions():
    with pytest.raises(QuestionGenerationUnavailable, match='needs a connected AI model'):
        AIGeneratorService.generate_quiz_from_prompt('Ancient Indian Economic History', num_questions=5)


def test_narrow_subject_insufficient_offline_bank_fails_not_fills_unrelated():
    with pytest.raises(QuestionGenerationUnavailable, match='only 4 relevant'):
        AIGeneratorService.generate_quiz_from_prompt('OS File Systems', num_questions=5)


def test_no_substring_matching_for_os():
    assert _recognize_subject('cosine and sine of an angle') is None


def test_os_correct_answer_is_preserved_after_balancing():
    a = AIGeneratorService.generate_quiz_from_prompt('OS', num_questions=12)
    b = AIGeneratorService.generate_quiz_from_prompt('OS', num_questions=12)
    for q1,q2 in zip(a['questions'],b['questions']):
        truth1=q1['option_'+q1['correct_option'].lower()]
        truth2=q2['option_'+q2['correct_option'].lower()]
        assert truth1 == truth2
    assert max([sum(q['correct_option']==x for q in a['questions']) for x in 'ABCD']) <= 3


def test_llm_validator_rejects_generic_off_topic_os_quiz():
    bad = dict(questions=[{
        'question_text': 'Which best practice applies to software development?',
        'option_a': 'Modularization', 'option_b': 'Random errors', 'option_c': 'Deleting all files', 'option_d': 'Disabling tests',
        'correct_option': 'A', 'explanation': 'General modular architecture improves testability across modern software.',
        'topic': 'General Software',
    }])
    with pytest.raises(ValueError, match='does not address operating systems'):
        AIGeneratorService._validate_llm_quiz(bad, 1, 'Operating Systems', 'operating_systems', None)


def test_llm_validator_rejects_duplicate_choices_and_questions():
    q = {'question_text':'What does a process control block store?',
         'option_a':'Registers', 'option_b':'Registers', 'option_c':'Files', 'option_d':'Network address',
         'correct_option':'A', 'topic':'Processes and Threads',
         'explanation':'A process control block stores the saved state of a process.'}
    with pytest.raises(ValueError, match='duplicate choices'):
        AIGeneratorService._validate_llm_quiz({'questions':[q]}, 1, 'OS', 'operating_systems', None)


def test_llm_validator_accepts_subject_relevant_model_data():
    q = {'question_text':'Which OS scheduler chooses the shortest CPU burst?',
         'option_a':'SJF', 'option_b':'Round Robin', 'option_c':'FCFS', 'option_d':'FIFO page replacement',
         'correct_option':'a', 'topic':'CPU Scheduling',
         'explanation':'Shortest Job First schedules the ready process with the smallest estimated next CPU burst.'}
    data = AIGeneratorService._validate_llm_quiz({'questions':[copy.deepcopy(q)]}, 1, 'CPU Scheduling in OS', 'operating_systems', None)
    assert data['questions'][0]['correct_option']=='A'
    assert data['subject']=='Operating Systems'


def test_api_subject_question_flow(client, db_session):
    user = User(email='semantic.teacher@example.com', full_name='Semantic Teacher', hashed_password='hash', role=UserRole.ORGANIZER.value, is_active=True)
    db_session.add(user); db_session.commit()
    token=create_access_token(subject=str(user.id), role=user.role, email=user.email, name=user.full_name, password_hash=user.hashed_password)
    headers={'Authorization': f'Bearer {token}'}
    response=client.post('/api/v1/organizer/ai/generate-quiz',json={'prompt':'Operating System','num_questions':5,'difficulty':'medium','save_directly':False},headers=headers)
    assert response.status_code==200, response.text
    body=response.json()
    assert body['subject']=='Operating Systems'
    assert len(body['questions'])==5
    assert len({q['topic'] for q in body['questions']})==5
    assert body['quiz_id'] is None
    unavailable=client.post('/api/v1/organizer/ai/generate-quiz', json={'prompt':'Ancient Indian Economic History','num_questions':5},headers=headers)
    assert unavailable.status_code==503
    assert 'GEMINI_API_KEY' in unavailable.json()['detail']


def test_gemini_request_uses_current_configurable_model_and_educational_system_prompt(monkeypatch):
    recorded={}
    class Response:
        def __enter__(self): return self
        def __exit__(self,*args): return False
        def read(self,n=0):
            q={'questions':[]}
            return json.dumps({'candidates':[{'content':{'parts':[{'text': json.dumps(q)}]}}]}).encode()
    def fake_urlopen(req,timeout):
        recorded['url']=req.full_url
        recorded['key']=req.headers.get('X-goog-api-key')
        recorded['payload']=json.loads(req.data)
        return Response()
    monkeypatch.setattr('urllib.request.urlopen',fake_urlopen)
    monkeypatch.setenv('GEMINI_MODEL','gemini-3.5-flash-lite')
    out=AIGeneratorService._call_gemini_api('fake-key','Operating Systems',5,'medium',None,'Operating Systems')
    assert 'gemini-3.5-flash-lite' in recorded['url']
    assert 'key=' not in recorded['url']
    assert recorded['key']=='fake-key'
    assert 'ACADEMIC DISCIPLINE' in recorded['payload']['system_instruction']['parts'][0]['text']
    assert out['source']=='gemini_ai'
