import { useCallback, useState } from "react";
import {
    lyricPlaybackTime,
    lyricSeekTime,
    LyricsSourceSchema,
    StoredLyricsSourceSchema,
    type LyricsWord,
    type UserRequestResponse,
} from "@rockit/shared";
import { lyricsCorrectionSchema } from "@rockit/shared/models/schemas/lyricsCorrection";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useFocusEffect } from "expo-router";
import { Linking, Pressable, Text, View } from "react-native";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";
import {
    AdminButton,
    AdminFeedback,
    useAdminStyles,
} from "@/components/Admin/AdminControls";

function parsePayload(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch {
        return undefined;
    }
}

export default function AdminLyricsProposal({
    request,
    mediaPublicId,
}: {
    request: UserRequestResponse;
    mediaPublicId: string;
}) {
    const { vocabulary: v } = useVocabulary();
    const styles = useAdminStyles();
    const [expanded, setExpanded] = useState(false);
    return (
        <View style={styles.list}>
            <AdminButton
                label={v.LYRICS_PREVIEW}
                selected={expanded}
                onPress={() => setExpanded(!expanded)}
            />
            {expanded && (
                <ProposalDetails
                    request={request}
                    mediaPublicId={mediaPublicId}
                />
            )}
        </View>
    );
}

function ProposalDetails({
    request,
    mediaPublicId,
}: {
    request: UserRequestResponse;
    mediaPublicId: string;
}) {
    const { vocabulary: v } = useVocabulary();
    const styles = useAdminStyles();
    const payload = parsePayload(request.proposedValue);
    const stored = StoredLyricsSourceSchema.safeParse(payload).data;
    const source = LyricsSourceSchema.safeParse(payload).data;
    const correction = lyricsCorrectionSchema.safeParse(payload).data;
    const [compare, setCompare] = useState(false);
    const baseline = useAsyncResource(
        async () => {
            const response = await Http.getLyricsCorrectionContextAsync(
                mediaPublicId,
                correction?.provider
            );
            if (!response.isOk()) throw new Error(response.message);
            return response.result;
        },
        mediaPublicId,
        !!correction
    );
    const proposal = compare ? baseline.data : (stored ?? correction);

    return (
        <View style={styles.list}>
            {stored && (
                <View>
                    <Text style={styles.detail}>
                        {v.LYRICS_SOURCE_RECORDING}
                    </Text>
                    <Text style={styles.strong}>{stored.trackName}</Text>
                    <Text style={styles.muted}>
                        {[stored.artistName, stored.albumName]
                            .filter(Boolean)
                            .join(" · ")}
                    </Text>
                </View>
            )}
            {source && (
                <AdminButton
                    label={`${v.LYRICS_SOURCE_OPEN} · ${source.sourceId}`}
                    onPress={() => {
                        void Linking.openURL(
                            `https://lrclib.net/api/get/${source.sourceId}`
                        ).catch(() => toasterManager.notifyError(v.ERROR));
                    }}
                />
            )}
            {correction && (
                <>
                    {request.status === "PENDING" &&
                        baseline.data &&
                        baseline.data.revision !== correction.revision && (
                            <Text style={[styles.muted, styles.warning]}>
                                {v.LYRICS_STALE_PROPOSAL}
                            </Text>
                        )}
                    {baseline.data && (
                        <AdminButton
                            label={
                                compare
                                    ? v.LYRICS_SHOW_PROPOSED
                                    : v.LYRICS_SHOW_CURRENT
                            }
                            onPress={() => setCompare(!compare)}
                        />
                    )}
                    {baseline.loading && <AdminFeedback loading />}
                    {baseline.error && (
                        <AdminFeedback
                            message={v.LYRICS_UNAVAILABLE}
                            retry={() => void baseline.refresh()}
                        />
                    )}
                </>
            )}
            {proposal && (
                <>
                    {!!proposal.offset && (
                        <Text style={styles.detail}>
                            {v.LYRICS_OFFSET_LABEL} · {proposal.offset}
                        </Text>
                    )}
                    <AudioPreview
                        mediaPublicId={mediaPublicId}
                        lines={proposal.lines}
                        offset={proposal.offset}
                    />
                </>
            )}
            {!source && !correction && (
                <Text style={styles.muted}>{v.LYRICS_LEGACY_PROPOSAL}</Text>
            )}
        </View>
    );
}

function AudioPreview({
    mediaPublicId,
    lines,
    offset,
}: {
    mediaPublicId: string;
    lines: readonly {
        text: string;
        timestamp_s: number | null;
        words?: readonly LyricsWord[] | null;
    }[];
    offset: number;
}) {
    const { vocabulary: v } = useVocabulary();
    const styles = useAdminStyles();
    const [limit, setLimit] = useState(12);
    const audio = useAsyncResource(async () => {
        const response = await Http.getSong(mediaPublicId);
        if (!response.isOk() || !response.result.audioUrl)
            throw new Error("Audio unavailable");
        return response.result.audioUrl;
    }, mediaPublicId);
    const player = useAudioPlayer(audio.data ?? null, { updateInterval: 100 });
    const { currentTime, playing, isLoaded } = useAudioPlayerStatus(player);
    useFocusEffect(
        useCallback(
            () => () => {
                player.pause();
            },
            [player]
        )
    );
    const active = isLoaded
        ? lines.findLastIndex(
              (line) =>
                  line.timestamp_s !== null &&
                  currentTime >= lyricPlaybackTime(line.timestamp_s, offset)
          )
        : -1;
    const format = (seconds: number) =>
        `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60)
            .toString()
            .padStart(2, "0")}`;
    return (
        <View style={styles.list}>
            {audio.error && (
                <Text style={styles.muted}>{v.LYRICS_PREVIEW_UNAVAILABLE}</Text>
            )}
            {audio.data && (
                <AdminButton
                    label={playing ? v.PAUSE : v.PLAY}
                    disabled={!isLoaded}
                    onPress={() => {
                        if (playing) player.pause();
                        else {
                            rockIt.mediaPlayerManager.pause();
                            player.play();
                        }
                    }}
                />
            )}
            {lines.slice(0, limit).map((line, index) => {
                const timestamp = line.timestamp_s;
                const sync = isLoaded && timestamp !== null;
                return (
                    <Pressable
                        key={index}
                        accessibilityRole={sync ? "button" : undefined}
                        disabled={!sync}
                        style={styles.row}
                        onPress={() => {
                            if (timestamp !== null)
                                void player
                                    .seekTo(lyricSeekTime(timestamp, offset))
                                    .catch(() =>
                                        toasterManager.notifyError(
                                            v.LYRICS_PREVIEW_UNAVAILABLE
                                        )
                                    );
                        }}
                    >
                        {timestamp !== null && (
                            <Text style={styles.detail}>
                                {format(timestamp)}
                            </Text>
                        )}
                        <Text
                            style={[
                                styles.grow,
                                index === active ? styles.strong : styles.muted,
                            ]}
                        >
                            {index === active && line.words?.length
                                ? line.words.map((word, wordIndex) => (
                                      <Text
                                          key={wordIndex}
                                          style={
                                              currentTime <
                                              lyricPlaybackTime(
                                                  word.timestamp_s,
                                                  offset
                                              )
                                                  ? styles.muted
                                                  : styles.strong
                                          }
                                      >
                                          {word.text}
                                      </Text>
                                  ))
                                : line.text}
                        </Text>
                    </Pressable>
                );
            })}
            {lines.length > limit && (
                <AdminButton
                    label={v.SEARCH_LOAD_MORE}
                    onPress={() => setLimit((value) => value + 12)}
                />
            )}
        </View>
    );
}
