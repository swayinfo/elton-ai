#!/bin/sh
# Concatenate the sources into the single main.js Obsidian loads.
# Order matters: 10-core declares what the rest closes over.
cd "$(dirname "$0")" || exit 1
cat src/10-core.js src/12-ru-v4.js src/13-ru-v5.js src/15-waiting-sound.js src/20-ai.js src/25-spend.js src/30-vault.js src/40-agent.js src/45-schedule.js \
    src/47-scenarios.js src/48-skills.js src/49-check.js src/50-audio.js src/52-memory.js src/53-youtube.js src/54-pictures.js src/55-chat.js src/56-history.js src/57-telegram.js src/58-connector.js src/59-browse.js src/60-view.js src/62-engines.js src/64-mcp-ui.js src/65-suggest.js src/66-update.js src/67-index.js src/68-guide.js src/69-onboarding.js \
    src/70-settings.js src/80-main.js > main.js
node --check main.js && echo "built main.js ($(wc -l < main.js) lines)"
