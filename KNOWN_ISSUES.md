# Known issues
- Remote clients replace the creature list every snapshot (fine up to ~200 nearby creatures; delta compression would help).
- Two browser tabs in the same profile share one account token (by design for reconnection; use another profile to test two players).
- Villagers path with simple steering (no A*); they can get stuck behind cliffs (they re-plan after a few seconds).
- Large tree canopies drawn at their base row can overlap a cliff in the same diagonal row.
- Snapshot of realm civs is sent in full every 100 ms (a few KB); acceptable on LAN, could be trimmed.
- Rex boss leash/lair uses distance only; it can be kited out of the volcano and reset.
- Weather/fog effects are screen-space; underground the weather is hidden.
- Dodging through creatures is allowed (i-frames) — intended, but boss charges can push players into lava.
- Audio uses setTimeout for short arpeggios (fine in browsers, not in background tabs).
