"use client";

import { useRef, useState, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { UserPlus } from "lucide-react";
import FriendActivityFeed from "@/components/Friends/FriendActivityFeed";
import FriendLeaderboard from "@/components/Friends/FriendLeaderboard";
import FriendRequests from "@/components/Friends/FriendRequests";
import styles from "@/components/Friends/Friends.module.css";
import FriendsList from "@/components/Friends/FriendsList";
import FriendsListeningComparison from "@/components/Friends/FriendsListeningComparison";
import FriendsOrbit from "@/components/Friends/FriendsOrbit";
import ListeningNow from "@/components/Friends/ListeningNow";
import ListeningProfileDialog from "@/components/Friends/ListeningProfileDialog";
import SharedMediaInbox from "@/components/Friends/SharedMediaInbox";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export default function FriendsClient(): JSX.Element {
    const { friendManager } = useRuntimeServices();
    const scope = useStore(friendManager.scopeAtom);
    return <FriendsContent key={scope} />;
}

function FriendsContent(): JSX.Element {
    const { friendManager, userManager } = useRuntimeServices();
    const self = useStore(userManager.sessionAtom);
    const friends = useStore(friendManager.friendsAtom);
    const activity = useStore(friendManager.activityAtom);
    const error = useStore(friendManager.errorAtom);
    const loading = useStore(friendManager.loadingAtom);
    const requests = useStore(friendManager.incomingRequestsAtom);
    const v = useVocabulary();
    const [profile, setProfile] = useState<{
        publicId?: string;
        name: string;
    } | null>(null);

    const openProfile = (publicId: string): void => {
        const friend = friendManager.friendsAtom
            .get()
            .find((person) => person.publicId === publicId);
        if (friend) setProfile({ publicId, name: friend.username });
    };
    const directory = useRef<HTMLDetailsElement>(null);
    const openDirectory = (focusSearch: boolean): void => {
        if (!directory.current) return;
        directory.current.open = true;
        directory.current.scrollIntoView({ block: "nearest" });
        if (focusSearch)
            directory.current
                .querySelector("input")
                ?.focus({ preventScroll: true });
    };
    const loadingDirectory = loading && friends.length === 0;
    const showCircle = (!loading && !error) || friends.length > 0;

    return (
        <div className={styles.root}>
            <header className={styles.header}>
                <h1 className={styles.title}>{v.FRIENDS}</h1>
                <button
                    type="button"
                    className={styles.findFriends}
                    onClick={() => openDirectory(true)}
                    disabled={loadingDirectory}
                >
                    <UserPlus size={17} aria-hidden />
                    {v.SEARCH_USERS}
                </button>
            </header>
            {error && (
                <div className={styles.error} role="alert">
                    <p>{error}</p>
                    <button onClick={() => void friendManager.fetchFriends()}>
                        {v.SOCIAL_RETRY}
                    </button>
                </div>
            )}
            {requests.length > 0 && <FriendRequests />}
            <div className={styles.friendsDashboard}>
                {showCircle && (
                    <FriendsOrbit
                        friends={friends}
                        self={self ?? undefined}
                        onProfile={openProfile}
                        onSelf={() =>
                            setProfile({ name: self?.username ?? v.SOCIAL_YOU })
                        }
                        onDirectory={() => openDirectory(false)}
                    />
                )}
                {loadingDirectory && (
                    <div
                        className={`${styles.circleRegion} ${styles.circleSkeleton}`}
                        aria-busy="true"
                        aria-label={v.SEARCH_LOADING}
                    />
                )}
                <ListeningNow
                    friends={friends}
                    activity={activity}
                    onProfile={openProfile}
                />
                <section
                    id="social-shared"
                    className={styles.friendsShared}
                    aria-labelledby="social-shared-title"
                >
                    <h2
                        className={styles.sectionTitle}
                        id="social-shared-title"
                    >
                        {v.FRIENDS_SHARED_MUSIC}
                    </h2>
                    <SharedMediaInbox />
                </section>
                <FriendActivityFeed activities={activity} />
            </div>
            <FriendsListeningComparison friends={friends} />
            <details
                ref={directory}
                id="social-circle"
                className={styles.friendsDisclosure}
            >
                <summary>{v.FRIENDS_LIST}</summary>
                <FriendsList friends={friends} onViewProfile={openProfile} />
            </details>
            <details className={styles.friendsDisclosure}>
                <summary>{v.FRIENDS_PERSONAL_PROGRESS}</summary>
                <FriendLeaderboard onViewProfile={openProfile} />
            </details>
            <ListeningProfileDialog
                key={profile ? (profile.publicId ?? "self") : "closed"}
                target={profile}
                onClose={() => setProfile(null)}
            />
        </div>
    );
}
