"""Load the career completion assets for the shared OpenRouter client."""

from pathlib import Path

from src.matching.openrouter import CompletionAssets

_ASSETS = Path(__file__).with_name("assets")


def load_assets() -> CompletionAssets:
    return CompletionAssets(
        route=(_ASSETS / "openrouter-route.json").read_bytes().decode("utf-8"),
        prompt=(_ASSETS / "system-prompt.txt").read_bytes().decode("utf-8"),
        schema=(_ASSETS / "response-schema.json").read_bytes().decode("utf-8"),
    )
