"use client";

import {
    type ChangeEvent,
    type CSSProperties,
    type JSX,
    type PointerEvent,
    type ReactNode,
} from "react";

type ChangeEventHandler<T = Element> = (event: ChangeEvent<T>) => void;
type PointerEventHandler<T = Element> = (event: PointerEvent<T>) => void;

/** Default track thickness in pixels. Must be an even number so the end
 * semicircles, the thumb and every marker share an integer center line. */
export const SLIDER_TRACK_HEIGHT = 4;

/** Diameter of the visible thumb in pixels. Even so it centers exactly on
 * the track. */
const THUMB_SIZE = 12;

/** Height of the invisible native input that receives pointer events. */
const HIT_AREA_HEIGHT = 16;

interface SliderProps {
    value: number;
    onChange?: ChangeEventHandler<HTMLInputElement> | undefined;
    onPointerDown?: PointerEventHandler<HTMLInputElement> | undefined;
    onPointerUp?: PointerEventHandler<HTMLInputElement> | undefined;
    max?: number;
    min?: number;
    step?: number;
    id: string;
    /** Track classes: width and background. */
    className?: string;
    barClassName?: string;
    /** Track thickness in pixels; keep it even. */
    trackHeight?: number;
    readOnly?: boolean;
    disabled?: boolean;
    /**
     * Elements laid out on the slider rail. The rail spans from the center of
     * the left end semicircle (0%) to the center of the right one (100%), so a
     * child at `left: N%` with `-translate-x-1/2` is centered on the exact
     * position the thumb takes for that value. Its vertical center (`top-1/2`)
     * is the track's center line.
     */
    children?: ReactNode;
}

/**
 * Horizontal slider whose fill, thumb, pointer mapping and rail children all
 * share one geometry: the value maps linearly from the center of the left end
 * semicircle to the center of the right one.
 */
export default function Slider({
    value,
    onChange,
    onPointerDown,
    onPointerUp,
    max = 100,
    min = 0,
    step,
    id,
    className = "",
    barClassName = "bg-linear-to-r from-primary to-ring",
    trackHeight = SLIDER_TRACK_HEIGHT,
    readOnly = false,
    disabled = false,
    children,
}: SliderProps): JSX.Element {
    const ratio =
        max <= min ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));

    const radius = trackHeight / 2;
    // Distance from the track's left edge to the value's center point.
    const center = `calc(${radius}px + (100% - ${trackHeight}px) * ${ratio})`;

    const style = {
        height: trackHeight,
        "--slider-track-height": `${trackHeight}px`,
        "--slider-hit-height": `${Math.max(HIT_AREA_HEIGHT, trackHeight)}px`,
    } as CSSProperties;

    return (
        // The fill and the thumb change every tick, so they share one grid cell
        // instead of being absolutely positioned: browsers move absolute
        // elements that change while zoomed out of view.
        <div
            className={`group/slider relative grid grid-cols-1 grid-rows-1 rounded-full ${className}`}
            style={style}
        >
            {/* The fill ends in a semicircle centered on the value. */}
            <div
                aria-hidden="true"
                className={`pointer-events-none col-start-1 row-start-1 h-full justify-self-start rounded-full ${barClassName}`}
                style={{ width: `calc(${center} + ${radius}px)` }}
            />

            {/* The native thumb is as wide as the track is tall, so the browser
                maps pointer positions over the same span as the rail. */}
            <input
                readOnly={readOnly}
                disabled={disabled}
                id={id}
                value={value}
                onChange={onChange}
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                type="range"
                min={min}
                max={max}
                step={step}
                className="rockit-slider peer absolute inset-x-0 top-1/2 m-0 w-full -translate-y-1/2 cursor-pointer opacity-0 disabled:cursor-default"
            />

            <div
                aria-hidden="true"
                className="bg-on-media pointer-events-none col-start-1 row-start-1 self-start justify-self-start rounded-full opacity-0 transition-opacity group-hover/slider:opacity-100 peer-focus-visible:opacity-100 peer-disabled:hidden"
                style={{
                    marginLeft: center,
                    marginTop: radius,
                    width: THUMB_SIZE,
                    height: THUMB_SIZE,
                    transform: "translate(-50%, -50%)",
                }}
            />

            {children !== undefined && (
                <div
                    className="pointer-events-none absolute inset-y-0 *:pointer-events-auto"
                    style={{ left: radius, right: radius }}
                >
                    {children}
                </div>
            )}
        </div>
    );
}
