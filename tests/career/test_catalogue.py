import json
from collections import Counter

import pytest

from src.career.catalogue import CATALOGUE, CATALOGUE_PATH, marker_keys, validate_catalogue


def test_shipped_catalogue_covers_all_choices_and_resolves_aliases():
    assert len(CATALOGUE.kinds) == 12
    assert Counter(direction.is_group for direction in CATALOGUE.directions) == {False: 40, True: 3}
    node = CATALOGUE.directions_by_id["backend-node"]
    assert {"node.js", "nodejs", "node"} <= marker_keys(node)
    assert node.group == "backend"
    assert CATALOGUE.directions_by_id["qa-manual"].catch_all


@pytest.mark.parametrize(("break_asset", "message"), [
    (lambda asset: asset["directions"].append(asset["directions"][0]), "duplicate direction id"),
    (lambda asset: asset["kinds"].append(asset["kinds"][0]), "duplicate kind id"),
    (lambda asset: asset["directions"][0].update(field="data"), "unaccepted field"),
    (lambda asset: asset["directions"][0].update(field=None), "field"),
    (lambda asset: asset["looking_for_map"].pop("finance", None), "looking-for"),
    (lambda asset: asset["directions"][0]["markers"][0]["aliases"].append(" git "), "generic skill"),
    (lambda asset: asset["directions"][6].update(markers=[]), "needs markers"),
    (lambda asset: asset["kinds"][0]["directions"].pop(), "no kind"),
    (lambda asset: asset["kinds"][1]["directions"].append("backend-python"), "more than one kind"),
    (lambda asset: asset["kinds"][0]["directions"].append("invented-direction"), "unknown direction"),
    (lambda asset: asset["looking_for_map"].update(backend="invented-kind"), "unknown kind"),
    (lambda asset: asset["looking_for_map"].update(data="data"), "unaccepted looking-for field"),
    (lambda asset: asset["directions"][0].update(group="frontend"), "invalid group"),
    (lambda asset: asset["directions"][0].update(group="backend-java"), "invalid group"),
    (lambda asset: asset["directions"][0].update(group=None), "missing group"),
])
def test_catalogue_refuses_broken_asset(break_asset, message):
    payload = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))
    break_asset(payload)
    with pytest.raises(ValueError, match=message):
        validate_catalogue(payload)
