"use client";

import clsx from "clsx";
import { useCallback, useEffect, useRef, useState } from "react";

import { type ClipMode, pickNextClip } from "@/components/clipGraph";
import type { ClipGraph, GraphClip } from "@/schemas";

export interface ClipGraphPlayerProps {
  graph: ClipGraph;
  mode: ClipMode;
  className?: string;
}

type Slots = [GraphClip | null, GraphClip | null];

/**
 * 앵커 포즈에서 시작해 앵커 포즈로 끝나는 짧은 클립을 이어 재생합니다.
 * 영상 두 개를 번갈아 쓰며, 다음 클립을 미리 불러 두었다가 끝 프레임에서 바로 넘깁니다.
 * 다음 클립이 덜 받아졌으면 재생할 수 있을 때까지 끝 프레임(앵커 포즈)에 머뭅니다.
 * 이어지는 두 클립의 경계 프레임이 같은 앵커 포즈라 끊김 없이 이어집니다.
 */
export function ClipGraphPlayer({
  graph,
  mode,
  className,
}: ClipGraphPlayerProps) {
  const videoA = useRef<HTMLVideoElement>(null);
  const videoB = useRef<HTMLVideoElement>(null);
  const [slots, setSlots] = useState<Slots>([null, null]);
  const [active, setActive] = useState<0 | 1>(0);
  // Read in event handlers so a switch does not re-run the effects below
  const activeRef = useRef<0 | 1>(0);
  const slotsRef = useRef<Slots>(slots);
  slotsRef.current = slots;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const plannedMode = useRef(mode);

  // Start on the main anchor once mounted (random picks must not run on the server)
  useEffect(() => {
    const first = pickNextClip(graph, graph.anchors[0], modeRef.current, null);
    const next =
      first && pickNextClip(graph, first.to, modeRef.current, first.id);
    plannedMode.current = modeRef.current;
    activeRef.current = 0;
    setSlots([first, next]);
    setActive(0);
  }, [graph]);

  // Only a mode change re-plans the queued clip, so the reaction matches right
  // away; a clip switch keeps the clip that is already loading
  useEffect(() => {
    if (plannedMode.current === mode) return;
    plannedMode.current = mode;
    setSlots((current) => {
      const playingSlot = activeRef.current;
      const playing = current[playingSlot];
      if (!playing) return current;
      const updated: Slots = [...current];
      updated[playingSlot === 0 ? 1 : 0] = pickNextClip(
        graph,
        playing.to,
        mode,
        playing.id,
      );
      return updated;
    });
  }, [mode, graph]);

  const handleEnded = useCallback(
    (slot: 0 | 1) => {
      if (slot !== activeRef.current) return;
      const nextSlot = slot === 0 ? 1 : 0;
      const nextClip = slotsRef.current[nextSlot];
      const nextVideo = (nextSlot === 0 ? videoA : videoB).current;
      if (!nextClip || !nextVideo) {
        // Nothing queued: replay this clip, which ends where it started
        void (slot === 0 ? videoA : videoB).current?.play();
        return;
      }
      const switchToNext = () => {
        if (activeRef.current !== slot) return;
        // A mode change while waiting may have swapped the queued clip
        const playing = slotsRef.current[nextSlot] ?? nextClip;
        void nextVideo.play();
        activeRef.current = nextSlot;
        setActive(nextSlot);
        // The next clip now sits on top, so refilling this slot is not visible
        setSlots((current) => {
          const updated: Slots = [...current];
          updated[slot] = pickNextClip(
            graph,
            playing.to,
            modeRef.current,
            playing.id,
          );
          return updated;
        });
      };
      // Not loaded enough yet: hold the last (anchor) frame until it can play
      if (nextVideo.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
        switchToNext();
      } else {
        nextVideo.addEventListener("canplay", switchToNext, { once: true });
      }
    },
    [graph],
  );

  return (
    <div className={clsx("relative overflow-hidden", className)}>
      {([videoA, videoB] as const).map((ref, index) => {
        const clip = slots[index];
        return (
          <video
            key={index}
            ref={ref}
            src={clip?.url}
            muted
            playsInline
            preload="auto"
            autoPlay={index === active}
            onEnded={() => handleEnded(index as 0 | 1)}
            // Both stay opaque and the playing clip sits on top, so a switch
            // never shows the photo underneath
            className={clsx(
              "absolute inset-0 size-full object-cover",
              index === active ? "z-10" : "z-0",
            )}
          />
        );
      })}
    </div>
  );
}
