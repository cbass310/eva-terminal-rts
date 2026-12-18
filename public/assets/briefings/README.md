# Drop-In Briefing Media Assets

Drop optional AI-generated video, image, portrait, or voiceover files directly into this folder (`public/assets/briefings/`) to automatically replace the procedural CRT cutscene visuals and voiceovers with **zero code changes**.

## Supported Filenames

| File | Purpose | Notes |
| --- | --- | --- |
| `mission1.mp4` or `mission1.jpg` | Mission 1 (`BORDER BREACH`) cutscene backdrop | `.mp4` takes priority (muted, looping). `.jpg` / `.png` gets CRT tint + slow Ken Burns pan. |
| `mission2.mp4` or `mission2.jpg` | Mission 2 (`IRON CORRIDOR`) cutscene backdrop | Same priority rules as above. |
| `mission3.mp4` or `mission3.jpg` | Mission 3 (`CITADEL CORE`) cutscene backdrop | Same priority rules as above. |
| `victory.mp4` or `victory.jpg` | Final Campaign Victory cutscene backdrop | Same priority rules as above. |
| `cmd_friendly.png` | Friendly Commander portrait | Rendered inside CRT portrait frame with monochrome phosphor filter. |
| `cmd_hostile.png` | Hostile Commander (`OVERLORD-6`) portrait | Rendered inside CRT portrait frame with crimson filter. |
| `mission1.mp3` | Mission 1 voiceover audio | Plays automatically when briefing opens (respects `SFX` mute toggle). |
| `mission2.mp3` | Mission 2 voiceover audio | Plays automatically when briefing opens. |
| `mission3.mp3` | Mission 3 voiceover audio | Plays automatically when briefing opens. |
| `victory.mp3` | Final Victory voiceover audio | Plays automatically when victory briefing opens. |

## Recommendations
- **Video:** 16:9 or ~2.3:1 landscape H.264 `.mp4`, 4–10 seconds, seamlessly looping, muted.
- **Images:** Landscape `.jpg` or `.png` (`1280×540` or `16:9`).
- **Portraits:** Square `.png` (`256×256` or `512×512`), high-contrast lighting.
- **Audio:** `.mp3`, 44.1kHz mono or stereo, 6–15 seconds.

Whenever any file above is absent, EVA Terminal RTS automatically falls back to its built-in 60fps procedural CRT satellite radar, vector portraits, and Web Audio radio-squelch synthesizer.
