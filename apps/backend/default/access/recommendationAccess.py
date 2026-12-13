"""Playlist membership projection owned by the playlist provider."""


class RecommendationAccess:
    @staticmethod
    def playlist_edges_cte_fragment() -> str:
        """Expose membership for generic co-occurrence ranking."""
        return """SELECT pm.playlist_id, pm.media_id
                  FROM core.playlist_media pm
                  JOIN core.playlist p ON p.id = pm.playlist_id
                  WHERE p.owner_id IS NOT NULL"""
