"""Core projection of radio summaries, including country, codec and tags."""

from core.access.catalogProjection import register, register_media, source_key

register_media(
    "radio_browser.station",
    "station",
    dict(
        stream_url="s.stream_url",
        image_url="s.favicon_url",
        homepage="s.homepage",
        bitrate="s.bitrate",
        geo_lat="s.geo_lat",
        geo_long="s.geo_long",
        country_key=source_key("radio_browser.country", "country_id"),
        codec_key=source_key("radio_browser.codec", "codec_id"),
    ),
    image="NULL",
)
register(
    "radio_browser.country",
    "station_country",
    dict(
        source_key=source_key("radio_browser.country"), name="s.name", country_code="s.country_code"
    ),
    keys=("source_key",),
)
register(
    "radio_browser.codec",
    "station_codec",
    dict(source_key=source_key("radio_browser.codec"), name="s.name"),
    keys=("source_key",),
)
register(
    "radio_browser.tag",
    "station_tag",
    dict(source_key=source_key("radio_browser.tag"), name="s.tag"),
    keys=("source_key",),
)
register(
    "radio_browser.station_tag",
    "station_tag_link",
    dict(station_id="s.station_id", tag_key=source_key("radio_browser.tag", "tag_id")),
    keys=("station_id", "tag_key"),
)
