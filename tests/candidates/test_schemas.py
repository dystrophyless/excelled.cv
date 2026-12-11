from datetime import UTC, datetime

from src.candidates.schemas import CandidateItem, CandidateOut, CandidatesOut, candidate_match
from src.matching.score import score


ITEM = dict(
    profile_id=341, full_name='Aru Example', degree='bachelor', major='Information Systems',
    university='Example University', study_year=3, graduated=False, city='almaty',
)


def _match():
    result = score(['python'], ['data_analytics'], [('python', 'Python', 'required')], 'data_analytics')
    assert result is not None
    return candidate_match(result)


def test_list_contract_reuses_match_and_omits_unlisted_fields():
    item = CandidateItem(**ITEM, match=_match(), visibility_told_at=datetime.now(UTC))
    page = CandidatesOut(
        state='candidates', vacancy={'id': 12, 'title': 'Junior Data Analyst', 'status': 'open', 'closed_by': None},
        total=1, items=[item], next_cursor=None,
    )
    assert page.model_dump(mode='json') == {
        'state': 'candidates', 'vacancy': {'id': 12, 'title': 'Junior Data Analyst', 'status': 'open', 'closed_by': None},
        'total': 1, 'items': [ITEM | {'match': {
            'status': 'scored', 'percent': 100, 'field_match': True, 'required': {'have': ['Python'], 'lack': []},
            'nice': {'have': [], 'lack': []}, 'reason': None,
        }}], 'next_cursor': None,
    }


def test_detail_contract_omits_profile_and_account_internals():
    details = dict(
        vacancy={'id': 12, 'title': 'Junior Data Analyst'}, gpa='3.62',
        about='I built a dashboard to track bike-share demand by station.',
        looking_for_fields=['data_analytics'], position_types=['internship'],
        projects=[{'title': 'Bike-share dashboard', 'description': None, 'url': None}], experiences=[],
        languages=[{'language': 'English', 'level': 'fluent'}], skills=[{'name': 'Python'}],
        email='aru@example.test', contacts=dict(phone=None, whatsapp=None, telegram='aru_example',
                                                linkedin_url=None, github_url=None, website_url=None), cv=None,
    )
    match = _match()
    detail = CandidateOut(**ITEM, **details, match=match, version=7, analysis='not public', user_id=120,
                          visibility_notice=False, visible_to_employers=True, suggestions=['SQL'])
    assert detail.model_dump(mode='json') == ITEM | details | {'match': match.model_dump(mode='json')}
