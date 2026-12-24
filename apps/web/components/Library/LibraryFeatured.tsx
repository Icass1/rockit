"use client";

import type { JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import type { ILibraryInitialData } from "@/models/interfaces/library";
import RockitFeaturedLists from "@/components/Library/RockitFeaturedLists";
import NavigationPinMenu from "@/components/Navigation/NavigationPinMenu";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

const TOP_LIMIT = 5;

/** Lists made by RockIt and the most played albums, above the user's own music. */
export function LibraryFeatured({
    initialData,
}: {
    initialData: ILibraryInitialData;
}): JSX.Element {
    const $vocabulary = useVocabulary();
    const session = useSession();
    const topAlbums =
        session?.username === initialData.username ? initialData.topAlbums : [];

    return (
        <section>
            <h2 className="px-4 pt-4 pb-3 text-2xl font-bold text-balance md:text-3xl">
                {$vocabulary.FEATURED_LISTS}
            </h2>
            <div className="scrollbar-thin scrollbar-thumb-neutral-600 scrollbar-track-transparent mb-4 flex gap-4 overflow-x-auto px-4 py-2 pb-2">
                <RockitFeaturedLists />

                {topAlbums.slice(0, TOP_LIMIT).map((album) => (
                    <NavigationPinMenu
                        key={album.publicId}
                        publicId={album.publicId}
                        title={album.name}
                        cover={album.imageUrl}
                        className="w-40 shrink-0"
                    >
                        <div className="play-target relative">
                            <Link
                                href={album.href}
                                className="block w-40 select-none [-webkit-touch-callout:none]"
                            >
                                <div className="play-collection rounded-md">
                                    <Image
                                        alt={album.name}
                                        src={
                                            album.imageUrl ??
                                            "/song-placeholder.png"
                                        }
                                        width={160}
                                        height={160}
                                        className="aspect-square w-full rounded-md object-cover select-none"
                                    />
                                </div>
                                <p className="mt-1 truncate text-center font-semibold">
                                    {album.name}
                                </p>
                                <p
                                    className="text-muted-foreground truncate text-center text-sm"
                                    title={album.subtitle ?? undefined}
                                >
                                    {album.subtitle}
                                </p>
                            </Link>
                            <CollectionPlay
                                id={album.publicId}
                                name={album.name}
                            />
                        </div>
                    </NavigationPinMenu>
                ))}
            </div>
        </section>
    );
}
