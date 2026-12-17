import { RockitLikeButton } from "@rockit/ui";
import { useIsLiked, useLikeCommands } from "@rockit/ui/headless/sync";
import { useVocabulary } from "@/lib/vocabulary";

export default function MobileLikeButton({
    mediaPublicId,
}: {
    mediaPublicId: string;
}) {
    const liked = useIsLiked(mediaPublicId);
    const likes = useLikeCommands();
    const { vocabulary } = useVocabulary();
    return (
        <RockitLikeButton
            key={mediaPublicId}
            liked={liked}
            label={liked ? vocabulary.PIP_UNLIKE : vocabulary.PIP_LIKE}
            onPress={() => likes.toggle(mediaPublicId, liked)}
        />
    );
}
