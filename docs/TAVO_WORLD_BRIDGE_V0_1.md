# Tavo World Bridge v0.1 (experimental / opt-in)

This is a **manual snapshot import and character-scoped prompt** integration for Float.
It is intended as the first leg of an eventual Tavo ↔ Float bridge; it is NOT a direct MCP integration.

## Working data path

1. Tavo (iPhone) MCP server is running on the LAN.
2. Mac Python exporter uses only **read-only** MCP calls:
   - `initialize`, `notifications/initialized`
   - `tavo_current_chat_get`
   - `tavo_variable_get(scope="chat",chatId=...,name="tavo_story_memory_v1.bridge")`
   - `tavo_variable_get(scope="chat",chatId=...,name="tavo_lsf_v1.npc_life_v1")`
3. Export `tavo-world-snapshot-v1` JSON to Mac Downloads.
4. Send it privately to the iPhone (AirDrop / Files) or open Float on the same Mac.
5. Float → **设置** → **Connections** → **Tavo 世界同步** → **导入世界快照 JSON**.
6. Confirm source chat ID, story time, Bridge version, NPC Life count.
7. Explicitly bind one Float Character.id to one exact Tavo name; save.
8. Opt in to **启用已绑定人物的提示词注入**.
9. Review the injected text with the preview. Chat prompt assembly and its preview use the same function.

### Export command

```bash
python3 ~/Downloads/tavo-world-snapshot-export.py
```

The script asks for MCP URL and hidden Bearer Token. The token is never written to disk.
For Float on the phone, transfer only the **snapshot JSON**, never the MCP token.

## Snapshot schema

```json
{
  "format": "tavo-world-snapshot-v1",
  "chatId": 117,
  "capturedAt": "2026-12-01T16:00:00Z",
  "bridge": { "memory_context": {}, "character_profiles": [] },
  "npcLife": { "people": {} }
}
```

Example values above are illustrative. A real `bridge` contains many private fields.

### Safeguards

- Entire raw `bridge` and `npcLife` are stored **locally in IndexedDB**.
- No network upload is triggered by World Bridge.
- These two new keys are excluded from Float's normal data/cloud backups.
- The importer validates format, chat ID and `bridge.memory_context`.
- Switching source Tavo chat ID turns prompt injection off.
- Default prompt injection is OFF.
- Bindings refer to canonical Float **Character.id**; ChatContact.id is not used.
- Only an explicitly paired character's **own** selected fields can enter a private chat:
  identity, voiceprint, character_anchors, npc_memory, state, recent_life.
- Unbound characters, groups, non-chat apps and isolated prompt contexts receive nothing.
- The complete story, private Network, other characters' profiles and speculative world
  forecasts are never automatically included in AI calls.
- No Tavo write tool is ever invoked.
- AI prompt injection from imported data remains a risk: always inspect the preview
  before enabling a new pairing.

## Scope limits / not yet implemented

- No one-click Tavo iPhone → Float cloud sync; browser direct MCP remains blocked by
  Tavo's current cross-origin behavior and HTTPS→HTTP browser restrictions.
- No Float → Tavo return route, no Outbox, no Memory Gallery ingestion.
- No automatic initial creation of Float contacts, groups or characters.
- No world-book/preset transfer.
- No raw story message transfer or per-NPC Network visibility rule integration.
- Main CHAR may not have a matching `bridge.character_profiles` entry and therefore
  receives **no prompt injection** in this version.
- If NPC Life has `people: {}`, the dashboard correctly reports 0; it must not
  reinterpret morning predictions as completed life history.
- Imported context is not automatically refreshed; after changes in Tavo you must
  export and import again.
- Safari, iOS Home Screen PWA and Mac may have independent local browser storage.

## Manual validation checklist

- [ ] Fresh install: import page shows no snapshot; injection OFF.
- [ ] Wrong JSON / LSF backup rejected with readable error.
- [ ] Good snapshot: chatId and Bridge metadata visible; large file persists across reload.
- [ ] Without binding: no new Tavo prompt in prompt preview.
- [ ] With binding but toggle OFF: no new Tavo prompt in prompt preview.
- [ ] With a bound actor + toggle ON: only that actor's own limited profile appears.
- [ ] Unbound second actor: zero Tavo reference.
- [ ] Group chat: zero Tavo reference.
- [ ] Replace snapshot with a different chatId: toggle automatically OFF.
- [ ] Clear snapshot: prompt injection stops; Float messages are untouched.
- [ ] No MCP token in snapshot; no network write to Tavo.
- [ ] Normal Float cloud backup excludes Tavo snapshot and Tavo binding settings.

Do not merge or deploy broadly until these manual tests have passed.
