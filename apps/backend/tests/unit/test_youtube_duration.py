import pytest

from youtube.access.youtubeAccess import parse_duration_to_ms


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("PT4M13S", 253_000),
        ("PT1H2M3S", 3_723_000),
        ("PT45S", 45_000),
        ("PT1H", 3_600_000),
        ("P1DT1S", 86_401_000),
        ("PT1.5S", 1_500),
        ("PT0M0S", 0),
        ("P0D", 0),
        ("", 0),
        ("4:13", 0),
    ],
)
def test_youtube_iso_durations_parse_to_milliseconds(value: str, expected: int) -> None:
    assert parse_duration_to_ms(value) == expected
