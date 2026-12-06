import json

import pytest

from src.profile_analysis.advisor import normalize


@pytest.mark.parametrize('section', ['about', 'projects'])
def test_conflict_card_keeps_the_single_excerpt_and_editor_chosen_by_the_model(section):
    about = 'I catalogued 46 lantern slides on the archive shift.'
    description = 'I catalogued 41 lantern slides on the archive shift.'
    snapshot = {'student_data': {'profile': {'about': about, 'projects': [{'description': description}]}}}
    prefix = '/student_data/profile/'
    about_path = prefix + 'about'
    project_path = prefix + 'projects/0/description'
    path, quote = (about_path, about) if section == 'about' else (project_path, description)
    evidence = [{'source_field': path, 'excerpt': quote}]
    reason = 'About says 46 slides; the project description says 41 for the same shift.'
    action = 'Check the count: if 46 is right, fix the project description; if 41 is right, fix About.'
    content = json.dumps({
        'field_notes': [],
        'strengths': [{
            'title': 'Archival cataloguing', 'observation': 'You describe cataloguing lantern slides.', 'evidence': evidence,
        }],
        'recommendations': [{
            'id': 'r1', 'title': 'Check the slide count', 'observation': reason,
            'actionable_recommendation': action, 'evidence': evidence,
            'edit_target': {'kind': 'replace_field', 'path': path},
        }],
    })

    result = normalize(content, snapshot, [])

    step, = result['improvements']
    assert (step['kind'], step['section'], step['source_field']) == ('profile', section, path)
    assert step['edit_target'] == {'kind': 'replace_field', 'path': path, 'original_text': quote}
    assert (step['reason'], step['action']) == (reason, action)
    assert step['evidence'] == quote
    assert step['evidence_items'] == evidence
    assert step['example'] is step['template'] is step['refinement'] is None
