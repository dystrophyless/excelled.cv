"""Versioned career directions and work kinds (013 research R2)."""

import json
from collections import Counter, defaultdict
from functools import cached_property
from pathlib import Path
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.catalog.enums import ACCEPTED_FIELDS, VacancyField
from src.skills.normalize import skill_key

CATALOGUE_PATH = Path(__file__).with_name("assets") / "catalogue.json"


class _AssetEntry(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Marker(_AssetEntry):
    name: str
    aliases: tuple[str, ...]


class Direction(_AssetEntry):
    id: str
    name: str
    family: str
    summary: str
    field: VacancyField
    markers: tuple[Marker, ...]
    group: str | None
    is_group: bool
    catch_all: bool
    junior_skills: tuple[str, ...]


class Kind(_AssetEntry):
    id: str
    label: str
    description: str
    icon: str
    directions: tuple[str, ...]


def marker_keys(direction: Direction) -> frozenset[str]:
    return frozenset(skill_key(name) for marker in direction.markers for name in (marker.name, *marker.aliases))


class Catalogue(_AssetEntry):
    version: Annotated[int, Field(strict=True, ge=1, le=32767)]
    generic_skills: tuple[str, ...]
    directions: tuple[Direction, ...]
    kinds: tuple[Kind, ...]
    looking_for_map: dict[VacancyField, str]

    @cached_property
    def directions_by_id(self) -> dict[str, Direction]:
        return {direction.id: direction for direction in self.directions}

    @cached_property
    def kinds_by_id(self) -> dict[str, Kind]:
        return {kind.id: kind for kind in self.kinds}

    @model_validator(mode="after")
    def _validate_references(self) -> Self:
        if len(self.directions_by_id) != len(self.directions):
            raise ValueError("duplicate direction id")
        if len(self.kinds_by_id) != len(self.kinds):
            raise ValueError("duplicate kind id")

        generic = {skill_key(value) for value in self.generic_skills}
        split_fields: set[VacancyField] = set()
        by_field: dict[VacancyField, list[Direction]] = defaultdict(list)
        for direction in self.directions:
            if direction.field is not None and direction.field not in ACCEPTED_FIELDS:
                raise ValueError(f"unaccepted field on {direction.id}")
            if generic & marker_keys(direction):
                raise ValueError(f"marker or alias is a generic skill on {direction.id}")
            if direction.is_group:
                if direction.field is None or direction.group is not None or direction.markers or direction.catch_all:
                    raise ValueError(f"invalid group direction {direction.id}")
                split_fields.add(direction.field)
            elif direction.field is not None:
                by_field[direction.field].append(direction)

        for direction in self.directions:
            if direction.is_group:
                continue
            if direction.group is not None:
                group = self.directions_by_id.get(direction.group)
                if not group or not group.is_group or group.field != direction.field:
                    raise ValueError(f"invalid group for {direction.id}")
            elif direction.field in split_fields:
                raise ValueError(f"missing group for {direction.id}")

        for directions in by_field.values():
            if len(directions) > 1:
                for direction in directions:
                    if not direction.markers and not (direction.catch_all and direction.id == "qa-manual"):
                        raise ValueError(f"{direction.id} needs markers")

        coverage = Counter(direction_id for kind in self.kinds for direction_id in kind.directions)
        unknown = coverage.keys() - self.directions_by_id.keys()
        if unknown:
            raise ValueError(f"unknown direction in kinds: {sorted(unknown)}")
        for direction in self.directions:
            count = coverage[direction.id]
            if not count:
                raise ValueError(f"{direction.id} is covered by no kind")
            if count > 1:
                raise ValueError(f"{direction.id} is covered by more than one kind")
        for field, kind_id in self.looking_for_map.items():
            if field not in ACCEPTED_FIELDS:
                raise ValueError(f"unaccepted looking-for field: {field}")
            if kind_id not in self.kinds_by_id:
                raise ValueError(f"unknown kind in looking-for map: {kind_id}")
        missing = set(ACCEPTED_FIELDS) - {VacancyField.other} - self.looking_for_map.keys()
        if missing:
            raise ValueError(f"missing looking-for fields: {sorted(missing)}")
        return self


def validate_catalogue(payload: object) -> Catalogue:
    return Catalogue.model_validate(payload)


CATALOGUE = validate_catalogue(json.loads(CATALOGUE_PATH.read_text(encoding="utf-8")))
