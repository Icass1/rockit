"use client";

import type { JSX } from "react";
import Image from "next/image";
import type { BaseSongWithAlbumResponse } from "@/dto";
import { useStore } from "@nanostores/react";
import { isSongWithAlbum } from "@/models/types/media";
import { rockIt } from "@/lib/rockit/rockIt";
import { parseDominantColor } from "@/components/Home/hooks/useDominantColor";
import PlayButton from "@/components/Home/PlayButton";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

interface QuickAccessCardProps {
    eyebrow: string;
    title: string;
    subtitle: string;
    song: BaseSongWithAlbumResponse;
    queue: BaseSongWithAlbumResponse[];
}

export default function QuickAccessCard({
    eyebrow,
    title,
    subtitle,
    song,
    queue,
}: QuickAccessCardProps): JSX.Element {
    const $currentMedia = useStore(rockIt.queueManager.currentMediaAtom);
    const $playing = useStore(rockIt.mediaPlayerManager.playingAtom);
    const $vocabulary = useVocabulary();

    const isThisPlaying = $currentMedia?.publicId === song.publicId && $playing;
    const { hex } = parseDominantColor(song.dominantColor);

    function handlePlay(e: React.MouseEvent): void {
        e.stopPropagation();
        const playableSongs = queue.filter(isSongWithAlbum);
        if (playableSongs.length > 0) {
            void rockIt.queueManager.startQueue({
                source: "media",
                media: playableSongs,
                listPublicId: "home",
                startPublicId: song.publicId,
            });
        }
    }

    return (
        <div
            className="group relative flex h-full min-h-56 w-full cursor-pointer overflow-hidden rounded-2xl transition-transform duration-300 hover:scale-[1.02]"
            onClick={handlePlay}
        >
            <div
                className="absolute inset-0 transition-colors duration-700"
                style={{
                    background: `linear-gradient(135deg, color-mix(in srgb, ${hex} 60%, transparent) 0%, color-mix(in srgb, var(--theme-backdrop) 37.65%, transparent) 100%)`,
                }}
                aria-hidden="true"
            />
            <div
                className="bg-secondary absolute inset-0"
                style={{ zIndex: -1 }}
            />

            <Image
                src={song.imageUrl}
                alt=""
                fill
                sizes="(max-width: 768px) 90vw, 33vw"
                className="object-cover opacity-30 blur-md transition-opacity duration-500 group-hover:opacity-40"
                aria-hidden="true"
            />

            <div className="relative z-10 flex w-full flex-col justify-between p-5">
                <div>
                    <span className="text-on-media/70 text-xs font-semibold tracking-wide uppercase">
                        {eyebrow}
                    </span>
                    <h3 className="text-on-media mt-2 line-clamp-2 text-2xl font-bold">
                        {title}
                    </h3>
                    <p className="text-on-media/70 mt-1 truncate text-sm">
                        {subtitle}
                    </p>
                </div>

                <div className="mt-6 flex items-center justify-between">
                    <Image
                        src={song.imageUrl}
                        alt={$vocabulary.COVER_OF.replace("{name}", song.name)}
                        width={56}
                        height={56}
                        className="rounded-lg object-cover shadow-md"
                    />
                    <PlayButton
                        isPlaying={isThisPlaying}
                        onClick={handlePlay}
                        label={
                            isThisPlaying
                                ? $vocabulary.PAUSE_SONG_NAME.replace(
                                      "{name}",
                                      song.name
                                  )
                                : $vocabulary.PLAY_SONG_NAME.replace(
                                      "{name}",
                                      song.name
                                  )
                        }
                    />
                </div>
            </div>
        </div>
    );
}
