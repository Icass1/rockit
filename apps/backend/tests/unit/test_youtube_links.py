"""Links as people copy them from YouTube's apps and pages."""

import pytest

from youtube.framework.provider.yotubeProvider import YoutubeProvider


@pytest.mark.parametrize(
    "url",
    [
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDx&index=2",
        "https://www.youtube.com/watch?list=PLx&v=dQw4w9WgXcQ",
        "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://youtu.be/dQw4w9WgXcQ?si=abc",
        "https://www.youtube.com/shorts/dQw4w9WgXcQ",
        "https://www.youtube.com/live/dQw4w9WgXcQ?si=abc",
    ],
)
def test_every_kind_of_video_link_is_recognised(url: str) -> None:
    assert YoutubeProvider().match_url(url) == "/youtube/video/dQw4w9WgXcQ"


@pytest.mark.parametrize(
    "url",
    [
        "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/watch?vv=dQw4w9WgXcQ",
    ],
)
def test_other_links_are_left_to_their_own_provider(url: str) -> None:
    assert YoutubeProvider().match_url(url) is None
