import pytest
from fastapi import HTTPException

from app import validate_public_url


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://www.tiktok.com/@creator/video/1234567890?share=abc", "https://www.tiktok.com/@creator/video/1234567890"),
        ("https://www.instagram.com/reel/ABC1234/?igsh=private-token", "https://www.instagram.com/reel/ABC1234/"),
        ("https://vm.tiktok.com/ZMexample/?share=1", "https://vm.tiktok.com/ZMexample/"),
    ],
)
def test_accepts_public_video_links_and_drops_tracking(raw, expected):
    assert validate_public_url(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "http://www.tiktok.com/@creator/video/1234567890",
        "https://evil.example/@creator/video/1234567890",
        "https://www.tiktok.com.evil.example/@creator/video/1234567890",
        "https://www.tiktok.com:443/@creator/video/1234567890",
        "https://user:pass@www.instagram.com/reel/ABC1234/",
        "https://www.instagram.com/accounts/login/",
        "https://vm.tiktok.com/short/",
        "https://www.tiktok.com/@creator/photo/1234567890",
    ],
)
def test_rejects_unapproved_hosts_and_paths(raw):
    with pytest.raises(HTTPException) as error:
        validate_public_url(raw)
    assert error.value.status_code == 400
