# Chord architecture

One performance session drives five views. Shape is the entry point. Players can hear a single pitch change, compare voicings, and listen to a chord one note at a time before opening the analysis tools.

## The selection

`src/routes/+page.svelte` owns the selection, the previous selection, and the live performance. Each selection stores up to eight ordered voices, a preferred root when known, a key, a scale and cents offsets by MIDI pitch. The recognized chord, note spellings, frequencies, voice colors and display labels all derive from that data.

The held keys, physical inputs, MIDI sustain groups and one-note auditions have separate lifetimes. Stop cancels pending attacks, progressions, arpeggio timers and solo playback. The selected notes stay available for Replay. A short gesture can end before a full audio measurement exists, so the replay control uses performance history independently of capture readiness.

```mermaid
flowchart LR
  Controls[Keys / MIDI / chord pads / dial] --> Session[Selection and performance]
  Session --> Chord[Chord recognition and spelling]
  Chord --> Shape[Shape]
  Session --> Atlas[Chords and voice leading]
  Session --> Audio[ChordAudio]
  Audio --> Output[Master output]
  Audio --> PCM[Isolated voice buses and worklet]
  PCM --> Inspection[InspectionSession]
  Output --> Inspection
  Inspection --> Shape
  Inspection --> Scope[Scope and miniature waveforms]
  Inspection --> Spectrum[Spectral analysis worker]
  Spectrum --> Overtones
  Spectrum --> Roughness[Terrain worker]
  Roughness --> Tuning
  Atlas --> Session
  Shape --> Session
  Overtones --> Session
  Tuning --> Session
```

## Shape and Chords

`src/lib/music/shape.ts` recognizes sixteen chord forms by matching pitch classes. It uses the bass to identify inversion and resolves ambiguous matches using a preferred root when the player supplies one. For instance, C6 and Am7 can contain the same four pitches. Without context, a pitch collection can have several valid names. Unrecognized collections are shown by count, and pairs are described by interval.

Quality changes can retain the original register, order and octave doublings. Inversions cycle the bass through chord degrees. Switching between the selected chord and the previous one swaps complete selections. A drag across several semitones counts as one comparison. `singleChange` compares MIDI pitches as multisets, so an input order change alone never produces a motion arrow.

`ShapeDial.svelte` draws one semitone per 30 degrees. Octave doublings share an angular position. Colored Bézier ribbons join neighboring selected positions in chromatic order. Their curvature expresses the angular gap. This is a schematic pitch diagram. The waveform and frequency analysis have their own views. The canvas caches the ribbon drawing between changes, composites the output pulse separately and skips stationary frames. HTML buttons provide keyboard and touch access. Arrow keys move the focused pitch.

`ChordAtlas.svelte` renders a playable SVG Tonnetz. Each major or minor triangle contains three pitch classes. The transformations keep common tones, and voice-leading paths report moves in semitones. The four-step progression owns its timing even with Latch off. A token invalidates scheduled steps when manual input or Stop takes over.

## Audio and measurement

`ChordAudio` starts Web Audio from a user gesture. The acoustic piano preloads through an offline context. A local synth is available while samples load. The instrument picker remembers separate sample and synth programs. Pure tones uses the same tuned frequencies with sine oscillators. A pending instrument download or delayed note cannot bring back a canceled voice.

Each voice has a stable ID, a mono bus and a capture version. Synth oscillators and sampled buffers accept smooth pitch changes through native AudioParams. The AudioWorklet tags isolated samples on a common audio clock. Delayed attacks join at their scheduled frames. The worklet suspends silent packets after a second. Explicit Recapture wakes it for another window without striking the notes.

`InspectionSession` owns one bounded PCM history, a stable capture, FFT analysis and the visual clock. After 45 ms of onset allowance it waits for enough aligned samples for both the trajectory and a 16,384-sample FFT. Workers receive copies. Fresh notes, new instruments and retuning invalidate stale generations. Retuning can display a labeled projection from the previous take while the new one settles. Stop keeps a matching complete take, otherwise it returns to a labeled preview. Recapturing a fully decayed piano preserves its last useful recording.

Master output level is measured after volume and limiting. Follow sound gates the visual clock on that envelope. Free run advances through silence. Freeze pauses visual time independently of audio and tuning. Only changes to capture, analysis and audible state enter Svelte. Per-frame values stay outside reactive proxies.

## Graphics and analysis

The initial Shape page can run without a GPU device. Visiting Scope or the harmonic views loads Three.js on demand. GPU views retain their cameras and projection while hidden. WebGPU is preferred, with WebGL2 as a fallback. Hidden renderers stop submitting work.

- **Scope** uses a worker to generate high-resolution finite paths. The renderer caches the completed curve and updates the colored sweep separately. Camera and zoom changes refresh the relevant geometry. Each miniature waveform samples the same capture and follows the same sweep clock. The live spectrum comes from the master output.
- **Overtones** shows measured spectral peaks with one turn per octave. A partial belongs to a voice and carries a frequency, amplitude and approximate harmonic index. Pair selection reports frequency separation and offers an alignment action.
- **Tuning** varies the second and third selected pitches while holding the others fixed. A worker samples an estimated pairwise roughness surface. Height is relative to that instrument and selection. The model cannot judge the musical quality of a chord.

## Verification and deployment

Run `pnpm check`, `pnpm lint`, `pnpm test:unit --run` and `pnpm exec playwright test`. The production browser suite covers note entry, arpeggio cancellation, comparison, simulated MIDI pedal behavior, mobile controls, capture timing, cross-view state, camera handling and fallback graphics. The Pages workflow checks both browser shards before deploying the static build under `/chord/`.

## References

- [Interface concepts](../design/futures-2026-10-30/selection.json)
- [Sethares on tuning and timbre](https://sethares.engr.wisc.edu/consemi.html)
- [Harmonics 3D and its frequency spiral](https://mir.sechsachtel.de/3d/)
- [Tymoczko on musical chord geometry](https://collaborate.princeton.edu/en/publications/the-geometry-of-musical-chords/)
