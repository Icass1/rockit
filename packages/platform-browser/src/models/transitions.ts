export interface WebTransitionSettings {
    enabled: boolean;
    maxSeconds: number;
    preserveAlbum: boolean;
}

export interface TransitionDeck {
    source: MediaElementAudioSourceNode;
    analyser: AnalyserNode;
    /** Loudness normalization of the track this deck plays. */
    normalization: GainNode;
    low: GainNode;
    high: GainNode;
    filters: BiquadFilterNode[];
}
