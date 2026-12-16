function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== "object") return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

/**
 * ``next``, reusing every part of ``prev`` that is deeply equal to it.
 *
 * When nothing changed, ``prev`` itself is returned, so identity checks
 * (``===``, ``React.memo``) see an unchanged value. When something changed,
 * the unchanged parts keep their identity and only the changed path is new.
 * Plain objects and arrays are compared by content; anything else by identity.
 */
export function structuralShare<T>(prev: unknown, next: T): T {
    if (Object.is(prev, next)) return next;
    if (Array.isArray(prev) && Array.isArray(next)) {
        let same = prev.length === next.length;
        const shared = next.map((item, index) => {
            const value = structuralShare(prev[index], item);
            if (value !== prev[index]) same = false;
            return value;
        });
        return (same ? prev : shared) as T;
    }
    if (isPlainObject(prev) && isPlainObject(next)) {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        let same = prevKeys.length === nextKeys.length;
        const shared: Record<string, unknown> = {};
        for (const key of nextKeys) {
            const value = structuralShare(prev[key], next[key]);
            if (value !== prev[key] || !(key in prev)) same = false;
            shared[key] = value;
        }
        return (same ? prev : shared) as T;
    }
    return next;
}
