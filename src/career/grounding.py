"""Ground a schema-validated completion against the records actually sent (R4)."""

import re
from collections import Counter
from collections.abc import Mapping, Sequence
from typing import Any, Literal, NotRequired, TypedDict

from src.career.catalogue import Catalogue, Direction, marker_keys
from src.career.inputs import SavedAnswers, SourceRecord
from src.career.schemas import EvidenceSource
from src.profile_analysis.matching import match_text
from src.skills.normalize import skill_key

_FIELDS = {'about': {'about'}, 'project': {'title', 'description'}, 'experience': {'role', 'description'}, 'studies': {'major', 'university'}, 'skill': {'name'}}
_MASK = re.compile(r'\[(?:link|phone|email|redacted)\]', re.IGNORECASE)
_ORDER = {'picked': 0, 'done': 1, 'related': 2}


class StoredEvidence(TypedDict):
    id: str
    source: EvidenceSource
    label: str
    quote: str
    kind: Literal['picked', 'done', 'related']
    record_hash: NotRequired[str]
    field: NotRequired[str]
    kind_id: NotRequired[str]


class StoredClause(TypedDict):
    text: str
    claim: str
    support: list[str]


class StoredDirection(TypedDict):
    id: str
    evidence: list[StoredEvidence]
    why_clauses: list[StoredClause]


def why_text(direction: StoredDirection) -> str | None:
    return ' '.join(clause['text'] for clause in direction['why_clauses']) or None


def worth_exploring(direction: StoredDirection) -> bool:
    return not any(item['kind'] == 'done' for item in direction['evidence'])


def _profile_evidence(item: dict, record: dict | None, anchor: SourceRecord | None) -> StoredEvidence | None:
    if record is None or anchor is None:
        return None
    source, record_hash, label = anchor
    field = item['field']
    if field not in _FIELDS.get(source, ()) or (item['kind'] == 'done' and source not in ('project', 'experience', 'about')):
        return None
    if item['kind'] == 'done' and source in ('project', 'experience') and field != 'description':
        return None  # A title or role names work; only a description says what was done.
    value, quote = record[field], item['quote']
    if not isinstance(value, str) or not quote.strip():
        return None
    full_major = source == 'studies' and field == 'major' and value == quote
    if source == 'skill' or full_major:
        if value != quote:
            return None
    else:
        quote = match_text(value, quote)
        if quote is None or (len(' '.join(quote.split())) < 12 and len(quote.split()) < 3):
            return None
    if _MASK.search(quote):
        return None
    return dict(id=item['id'], source=source, kind=item['kind'], label=label, quote=quote,
                record_hash=record_hash, field=field)


def _has_marker(direction: Direction, spans: list[tuple[str, str]]) -> bool:
    keys = marker_keys(direction) - {''}
    if not keys:
        return False
    markers = re.compile(r'(?<!\w)(?:' + '|'.join(map(re.escape, sorted(keys, key=lambda key: (-len(key), key))))
                         + r')(?![\w+#])')
    for value, quote in spans:
        field, span = skill_key(value), skill_key(quote)
        # Match in the field, not a clipped quote: a partial quote ending in “Java” must not turn
        # JavaScript in the original field into a Java marker.
        for occurrence in re.finditer(f'(?={re.escape(span)})', field):
            start = occurrence.start()
            marker = markers.search(field, start)
            if marker is not None and marker.end() <= start + len(span):
                return True
    return False


def _check_clause(clause: StoredClause, evidence: Mapping[str, StoredEvidence]) -> StoredClause | None:
    text, claim, support = clause['text'], clause['claim'], clause['support']
    if not text.strip() or len(text) > 160 or _MASK.search(text):
        return None
    if claim == 'role':
        valid = not support
    else:
        valid = bool(support) and all(
            key in evidence and (
                (claim == 'did' and evidence[key]['kind'] == 'done')
                or (claim == 'picked' and evidence[key]['kind'] == 'picked')
                or (claim == 'studies' and evidence[key]['kind'] == 'related' and evidence[key]['source'] == 'studies')
            ) for key in support
        )
    return dict(text=text.strip(), claim=claim, support=support) if valid else None


def _merge(first: StoredDirection, other: StoredDirection) -> None:
    """Merge into the first occurrence, remapping direction-local IDs without dangling support."""
    evidence = first['evidence']
    used = {item['id'] for item in evidence}
    ids = {}
    for incoming in other['evidence']:
        facts = {key: value for key, value in incoming.items() if key != 'id'}
        duplicate = next((item for item in evidence if facts == {k: v for k, v in item.items() if k != 'id'}), None)
        if duplicate is not None:
            ids[incoming['id']] = duplicate['id']
        elif len(evidence) < 3:
            new_id = incoming['id']
            if new_id in used:
                new_id = next(f'e{i}' for i in range(1, 5) if f'e{i}' not in used)
            used.add(new_id)
            ids[incoming['id']] = new_id
            evidence.append({**incoming, 'id': new_id})
    clauses = first['why_clauses']
    for clause in other['why_clauses']:
        if len(clauses) == 2:
            break
        if all(key in ids for key in clause['support']):
            rewritten = {**clause, 'support': [ids[key] for key in clause['support']]}
            if rewritten not in clauses:
                clauses.append(rewritten)


def ground(answer: dict[str, Any], records: Sequence[dict[str, Any]], sources: Mapping[str, SourceRecord],
           answers: SavedAnswers, catalogue: Catalogue) -> list[StoredDirection]:
    by_source = {record['source_id']: record for record in records}
    seen = set()
    result: dict[str, StoredDirection] = {}
    for candidate in answer['directions']:
        direction_id = candidate['id']
        direction = catalogue.directions_by_id.get(direction_id)
        if direction is None or direction_id in seen:
            continue
        seen.add(direction_id)
        raw_evidence = candidate['evidence']
        counts = Counter(item['id'] for item in raw_evidence)
        checked: dict[str, StoredEvidence] = {}
        quote_ids: dict[tuple[str, str, str, str], str] = {}
        aliases: dict[str, str] = {}
        spans: list[tuple[str, str]] = []
        for item in raw_evidence:
            key = item['id']
            if not key.strip() or counts[key] != 1:
                continue
            if item['kind'] == 'picked':
                kind = catalogue.kinds_by_id.get(item['kind_id'])
                if kind and not answers.not_sure and kind.id in answers.kinds and (
                    direction_id in kind.directions or direction.group in kind.directions
                ):
                    checked[key] = dict(id=key, source='answers', kind='picked', label='You picked',
                                        quote=kind.label, kind_id=kind.id)
            else:
                source_id = item['source_id']
                grounded = _profile_evidence(item, by_source.get(source_id), sources.get(source_id))
                if grounded is not None:
                    identity = (source_id, item['field'], grounded['kind'], grounded['quote'])
                    first_id = quote_ids.setdefault(identity, key)
                    if first_id != key:
                        aliases[key] = first_id
                        continue
                    checked[key] = grounded
                    spans.append((by_source[source_id][item['field']], grounded['quote']))
        if not checked:
            continue
        evidence = sorted(checked.values(), key=lambda item: _ORDER[item['kind']])
        if direction.group and not _has_marker(direction, spans):
            direction_id = direction.group
        clauses = []
        for clause in candidate['why_clauses']:
            if aliases:
                support = list(dict.fromkeys(aliases.get(key, key) for key in clause['support']))
                clause = {**clause, 'support': support}
            if (valid := _check_clause(clause, checked)) is not None:
                clauses.append(valid)
        stored = StoredDirection(id=direction_id, evidence=evidence, why_clauses=clauses)
        if direction_id in result:
            _merge(result[direction_id], stored)
        else:
            result[direction_id] = stored
    for stored in result.values():
        stored['evidence'].sort(key=lambda item: _ORDER[item['kind']])
    return list(result.values())
