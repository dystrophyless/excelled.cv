"""Load the career completion assets for the shared OpenRouter client."""

import json
from copy import deepcopy
from pathlib import Path

from src.matching.openrouter import CompletionAssets

_ASSETS = Path(__file__).with_name("assets")


def load_assets() -> CompletionAssets:
    route = json.loads((_ASSETS / "openrouter-route.json").read_bytes())
    provider_schema = json.loads((_ASSETS / "response-schema.json").read_bytes())
    route["response_format"] = {
        "type": "json_schema",
        "json_schema": {"name": "career_directions", "strict": True, "schema": provider_schema},
    }

    # Keep the existing bounds in the prompt and local validator, not in the provider's strict schema.
    local_schema = deepcopy(provider_schema)
    directions = local_schema["properties"]["directions"]
    directions.update(minItems=0, maxItems=3)
    direction = directions["items"]["properties"]
    direction["evidence"].update(minItems=1, maxItems=3)
    direction["why_clauses"].update(minItems=1, maxItems=2)
    return CompletionAssets(
        route=json.dumps(route),
        prompt=(_ASSETS / "system-prompt.txt").read_bytes().decode("utf-8"),
        schema=json.dumps(local_schema, indent=2),
    )
