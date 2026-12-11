"""Production advisor response models and normalization."""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Annotated, Literal

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError as SchemaError
from pydantic import (
    BaseModel,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    field_validator,
)

from src.catalog.enums import FIELD_LABELS, VacancyField
from src.profile_analysis.assets import ANALYSIS_SCHEMA, _parse_object
from src.profile_analysis.inputs import compact_json
from src.profile_analysis.matching import match_text

_ANALYSIS_VALIDATOR = Draft202012Validator(ANALYSIS_SCHEMA)

Dimension = Literal[
    'purpose', 'context', 'action', 'ownership', 'methodology', 'deliverable', 'impact', 'quantification',
    'baseline', 'scale', 'evaluation', 'supporting_artifacts',
]
_Options = TypeAdapter(Annotated[list[Annotated[str, StringConstraints(
    strict=True, min_length=1, max_length=48, pattern=r'\S',
)]], Field(strict=True, max_length=3)])


class RefinementQuestion(BaseModel):
    question: str
    dimension: Dimension
    options: list[str] = Field(default_factory=list)

    @field_validator('options', mode='before')
    @classmethod
    def _options_or_empty(cls, value: object) -> list[str]:
        try:
            options = _Options.validate_python(value)
        except ValidationError:
            return []
        if len({opt.strip().casefold() for opt in options}) != len(options):
            return []
        return options


MISSING = object()
_POINTER = re.compile(r"(?:/(?:[^~/]|~[01])*)+")
_QUESTION_MARKS = "?\N{FULLWIDTH QUESTION MARK}\N{ARABIC QUESTION MARK}"


def pointer_parts(pointer: str | None) -> list[str]:
    if not pointer or not _POINTER.fullmatch(pointer):
        return []
    return [part.replace("~1", "/").replace("~0", "~") for part in pointer[1:].split("/")]


def resolve_pointer(snapshot: dict, pointer: str | None):
    parts = pointer_parts(pointer)
    if not parts:
        return MISSING
    value = snapshot
    for part in parts:
        if isinstance(value, dict) and part in value:
            value = value[part]
        elif (isinstance(value, list) and len(part) <= len(str(len(value)))
              and re.fullmatch(r"0|[1-9][0-9]*", part) and int(part) < len(value)):
            value = value[int(part)]
        else:
            return MISSING
    return value


def _refinement_questions(recommendation: Recommendation) -> list[RefinementQuestion]:
    questions = []
    seen = set()
    for item in recommendation.refinement_questions:
        question = item.question.strip()
        text = " ".join(question.rstrip(_QUESTION_MARKS).split()).casefold()
        if (not text or len(question) > 300 or len(question.splitlines()) != 1 or text in seen
                or question[-1] not in _QUESTION_MARKS or sum(question.count(mark) for mark in _QUESTION_MARKS) != 1):
            continue
        questions.append(item.model_copy(update={"question": question}))
        seen.add(text)
    return questions


class Evidence(BaseModel):
    source_field: str
    excerpt: str | None = None


def _bind_evidence(snapshot: dict, item: Evidence) -> Evidence | None:
    value = resolve_pointer(snapshot, item.source_field)
    if value is MISSING:
        return None
    if not isinstance(value, str) or not value.strip():
        return item if item.excerpt is None else None
    original = match_text(value, item.excerpt) if item.excerpt is not None else None
    return item.model_copy(update={'excerpt': original}) if original is not None else None


def valid_excerpt(snapshot: dict, source: str | None, excerpt: str | None) -> bool:
    return source is not None and _bind_evidence(snapshot, Evidence(source_field=source, excerpt=excerpt)) is not None


class EditTarget(BaseModel):
    kind: Literal['no_edit', 'replace_field', 'replace_span', 'append', 'prepend', 'create']
    path: str | None = None
    original_text: str | None = None


Placement = Literal['start', 'end']


def edit_placement(kind: str | None) -> Placement | None:
    if kind == 'prepend':
        return 'start'
    if kind == 'append':
        return 'end'
    return None


class TemplateText(BaseModel, extra='forbid'):
    text: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=360)]


class TemplateBlank(BaseModel, extra='forbid'):
    hint: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=48)]
    example: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=120)]
    from_profile: bool = Field(strict=True)


class Template(BaseModel, extra='forbid'):
    parts: list[TemplateText | TemplateBlank] = Field(min_length=1, max_length=32)

    @field_validator('parts')
    @classmethod
    def _requires_blank(cls, parts: list[TemplateText | TemplateBlank]) -> list[TemplateText | TemplateBlank]:
        if not any(isinstance(part, TemplateBlank) for part in parts):
            raise ValueError('a template must contain at least one blank')
        return parts


class Editor(BaseModel):
    kind: Literal['replace_field', 'replace_span', 'append', 'prepend', 'create', 'manual', 'project_link', 'skill', 'profile']
    path: str | None = None
    original_text: str | None = None
    name: str | None = None


class Recommendation(BaseModel):
    id: str
    title: str
    evidence: list[Evidence]
    observation: str
    actionable_recommendation: str
    edit_target: Editor
    refinement_questions: list[RefinementQuestion] = Field(default_factory=list)
    suggested_rewrite: str | None = None
    # Validate optional copy independently so its length cannot discard the step.
    suggested_template: dict | None = None


class FieldNote(BaseModel):
    field: str
    assessment: str | None = None


class Strength(BaseModel):
    title: str
    observation: str
    evidence: list[Evidence] = Field(min_length=1)


_SECTIONS = {
    'about': 'about', 'projects': 'projects', 'experience': 'experience', 'languages': 'languages',
    'university': 'studies', 'degree': 'studies', 'major': 'studies', 'study_year': 'studies',
    'graduated': 'studies', 'gpa': 'studies',
}
_EXPERIENCE_DESCRIPTION = re.compile(r'/student_data/profile/experience/(?:0|[1-9][0-9]*)/description')
_PRIORITIES = ('high', 'medium', 'medium')


def _line(value: str | None, limit: int) -> str | None:
    return value if value is not None and value.strip() and len(value) <= limit else None


def _evidence_items(snapshot: dict, evidence: list[Evidence]) -> list[Evidence]:
    # Keep exact submitted clauses. Widening to a line/bullet can change which
    # claim the quote supports and exceed the display budget.
    quotes = []
    for item in evidence:
        bound = _bind_evidence(snapshot, item)
        if bound is not None and bound not in quotes:
            quotes.append(bound)
    return quotes


def _quote(snapshot: dict, items: list[Evidence], source: str | None) -> str | None:
    if source is None or resolve_pointer(snapshot, source) in (None, '', [], {}):
        return None
    for item in items:
        if (item.source_field == source or item.source_field.startswith(source + '/')) and (
            excerpt := _line(item.excerpt, 220)
        ):
            return excerpt
    return None


def _bind_editor(snapshot: dict, editor: Editor) -> EditTarget | None:
    """Bind a schema-checked editor address to the masked snapshot."""
    if editor.kind in {'profile', 'skill'}:
        return EditTarget(kind='no_edit')
    value = resolve_pointer(snapshot, editor.path)
    if value is MISSING:
        return None
    if editor.kind == 'manual':
        return EditTarget(kind='no_edit')
    if (editor.path or '').startswith('/student_data/profile/experience/') and not _EXPERIENCE_DESCRIPTION.fullmatch(
        editor.path or ''
    ):
        return None  # role and organisation are facts the student states; only the description is a rewrite target
    if editor.kind == 'project_link':
        if isinstance(value, dict) and value.get('has_link') is False:
            return EditTarget(kind='no_edit')
        return None
    if editor.kind == 'create':
        return EditTarget(kind='create', path=editor.path) if value in ('', None) else None
    if not isinstance(value, str) or not value.strip():
        return None
    if editor.kind in {'append', 'prepend'} and not re.fullmatch(
        r'/student_data/profile/(?:about|projects/(?:0|[1-9][0-9]*)/(?:title|description)'
        r'|experience/(?:0|[1-9][0-9]*)/description)', editor.path or ''
    ):
        return None
    original = value
    if editor.kind == 'replace_span':
        original = match_text(value, editor.original_text, unique=True) if editor.original_text is not None else None
        if original is None:
            return None
    return EditTarget(kind=editor.kind, path=editor.path, original_text=original)


def _step(snapshot: dict, recommendation: Recommendation, saved_skills: set[str], priority: str) -> dict | None:
    editor = recommendation.edit_target
    target = _bind_editor(snapshot, editor)
    skill = editor.name
    if target is None or (skill and skill.strip().casefold() in saved_skills):
        return None
    source = editor.path
    parts = pointer_parts(source)
    section = 'looking_for' if source == '/target_fields' else _SECTIONS.get(parts[2]) if len(parts) > 2 else None
    items = _evidence_items(snapshot, recommendation.evidence)
    questions = _refinement_questions(recommendation)
    example = _line(recommendation.suggested_rewrite, 360)
    template = None
    if recommendation.suggested_template is not None:
        try:
            template = Template.model_validate(recommendation.suggested_template).model_dump()
        except ValidationError:
            pass
    # The action points at the ready-made copy; a card whose copy did not survive is dropped whole.
    if (recommendation.suggested_rewrite is not None or recommendation.suggested_template is not None) and (
        example is None and template is None and not questions
    ):
        return None
    return {
        'id': recommendation.id, 'kind': 'skill' if skill else 'profile',
        'section': section, 'skill': skill, 'priority': priority, 'category': None,
        'title': recommendation.title, 'reason': recommendation.observation,
        'action': recommendation.actionable_recommendation,
        'evidence': None if target.kind in {'append', 'prepend'} else _quote(
            snapshot, items, source or ('/student_data/profile/skills' if skill else None)),
        'example': example, 'template': template,
        'source_field': source, 'edit_target': target.model_dump(),
        'evidence_items': [item.model_dump() for item in items],
        'evidence_status': 'partial' if questions or template else 'sufficient',
        'refinement': {'topic': None, 'original_text': None if target.kind in {'append', 'prepend'} else target.original_text,
                       'placement': edit_placement(target.kind),
                       'questions': [q.model_dump() for q in questions]}
        if questions else None,
    }


def _length_paths(errors: Sequence[SchemaError]):
    for error in errors:
        if error.validator == 'maxLength':
            yield tuple(error.absolute_path)
        # The template schema uses oneOf for fixed text and blanks.
        yield from _length_paths(error.context)


def _omit_overlong_copy(analysis: dict, errors: Sequence[SchemaError], lost_copy: set[int]) -> bool:
    paths = [path for path in _length_paths(errors)
             if len(path) >= 3 and path[0] == 'recommendations' and isinstance(path[1], int)
             and path[2] in {'suggested_rewrite', 'suggested_template', 'refinement_questions'}]
    for index in {path[1] for path in paths}:
        card = analysis['recommendations'][index]
        overlong = {path[2:] for path in paths if path[1] == index}
        for key in ('suggested_rewrite', 'suggested_template'):
            if any(path[0] == key for path in overlong):
                card.pop(key, None)
                lost_copy.add(index)  # The card's action refers to this copy.
        if not any(path[0] == 'refinement_questions' for path in overlong):
            continue
        questions = []
        for i, question in enumerate(card['refinement_questions']):
            if ('refinement_questions', i, 'question') in overlong:
                continue
            if isinstance(question, dict) and isinstance(question.get('options'), list):
                question['options'] = [option for j, option in enumerate(question['options'])
                                       if ('refinement_questions', i, 'options', j) not in overlong]
            questions.append(question)
        if questions:
            card['refinement_questions'] = questions
        else:
            card.pop('refinement_questions')
    return bool(paths)


def normalize(content: str, snapshot: dict, fields: Sequence[VacancyField]) -> dict | None:
    """Check the generation schema, dropping invalid items without repairing claims (FR-009)."""
    try:
        analysis = _parse_object('analysis response', content)
        # JSON escapes can yield lone surrogates that cannot be stored as UTF-8.
        compact_json(analysis).encode('utf-8')
    except ValueError:
        return None
    errors = list(_ANALYSIS_VALIDATOR.iter_errors(analysis))
    lost_copy: set[int] = set()
    if _omit_overlong_copy(analysis, errors, lost_copy):
        errors = list(_ANALYSIS_VALIDATOR.iter_errors(analysis))
    # A card that lost its copy and has no questions left to offer would point at a draft that does not exist.
    invalid = {('recommendations', index) for index in lost_copy
               if not analysis['recommendations'][index].get('refinement_questions')}
    for error in errors:
        path = error.absolute_path
        if len(path) < 2 or not isinstance(path[1], int):
            return None  # The whole envelope, not one item, is invalid.
        invalid.add((path[0], path[1]))

    def items(key, model):
        for i, value in enumerate(analysis[key]):
            if (key, i) not in invalid:
                try:
                    yield model.model_validate(value)
                except ValidationError:
                    continue

    by_field = {}
    for note in items('field_notes', FieldNote):
        by_field.setdefault(note.field.strip().casefold(), note)
    notes = []
    for field in fields:
        note = by_field.get(FIELD_LABELS[field].casefold())
        notes.append({'field': field, 'assessment': _line(
            note.assessment, ANALYSIS_SCHEMA['$defs']['field_note']['properties']['assessment']['maxLength'],
        ) if note else None})
    strengths = [
        {'title': item.title, 'evidence': item.observation}
        for item in items('strengths', Strength) if _evidence_items(snapshot, item.evidence)
    ]
    skills = resolve_pointer(snapshot, '/student_data/profile/skills')
    saved_skills = {name.strip().casefold() for name in skills if isinstance(name, str)} if isinstance(skills, list) else set()
    steps = {}
    for item in items('recommendations', Recommendation):
        rank = len(steps)
        priority = _PRIORITIES[rank] if rank < len(_PRIORITIES) else 'low'
        if item.id not in steps and (step := _step(snapshot, item, saved_skills, priority)) is not None:
            steps[item.id] = step
    if not steps:  # No strengths is a valid analysis; no improvements is not.
        return None
    return {'notes': notes, 'strengths': strengths, 'improvements': list(steps.values())}
