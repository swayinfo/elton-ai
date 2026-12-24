# Elton AI

**Capture anywhere. Find it filed.** Talk, type or snap a photo — in Obsidian,
on your phone or in Telegram. Elton AI files it into your own templates and
folders, and answers from what you wrote.

**[Русский](#elton-ai-по-русски) · English**

Works on desktop and on mobile (Android / iOS), and in your own Telegram.

> **Feedback goes to the Telegram bot [@elton_feedback_bot](https://t.me/elton_feedback_bot).**
> A bug, a missing feature, something awkward on the phone — send it an
> ordinary message, a screenshot helps. No GitHub account, no form. Every
> message is read, and the next versions are built from them.

![Elton AI — Capture anywhere. Find it filed.](docs/hero-en.jpg)

|  |  |
| --- | --- |
| ![Ask in Obsidian](docs/card-ask-en.jpg) | ![One tap on the open note](docs/card-acts-en.jpg) |
| **Ask right where you write** — a panel beside your notes. It reads what you have and answers from it, with sources. Type, or hold a key and talk. | **The note you are on, at hand** — in brief, related notes, what to improve, next steps: one tap. Type `[[` to point at any other note. |
| ![Feed](docs/card-feed-en.jpg) | ![Photo](docs/card-photo-en.jpg) |
| **Your notes as a feed** — on the phone, one note per screen, swipe for the next. | **A photo, done your way** — into a note, as text read off the page, or *"what is this?"* |
| ![Memory](docs/card-memory-en.jpg) | ![Trust](docs/card-trust-en.jpg) |
| **It remembers the conversation** — *"and add…"* lands in the same note; undo right under the answer. | **You decide how far it reaches** — read only, read and write, or full; private folders are never read. |

---

## What it does

**One assistant, three places.** A panel in Obsidian, an app on the phone, a bot in
your Telegram — the same assistant, and it remembers the conversation. Your notes
never move to a server: the phone asks, **your computer answers**, and everything
in between is end-to-end encrypted.

**Asking your own notes.** *"What did I decide about the flat in March?"*,
*"What have I been thinking about this week?"* — it searches by words and by
meaning, reads what it finds and answers from it. Asked about the world rather than
your notes, it simply answers — and points at where your notes touch the subject.

**Search by meaning, set up in the welcome.** Ask about *"burnout"* and it finds the
note that says *"I have nothing left in the tank"*. The welcome has a step for it, so
nobody has to go looking: one pass over your notes, a fraction of a cent each, then
new and changed notes join the index by themselves. A vault of 10–20 thousand
notes takes about a quarter of an hour instead of an evening, and an interrupted
pass picks up where it stopped. If the service you answer with has no embedding
models, another one can make the index: Settings → Index → **What the index is made
with**.

**Your notes as a feed.** On the phone the first tab is your own vault, one note per
screen — swipe up for the next, the way you scroll TikTok. Each note comes with its
picture; from there you can read it whole, ask about it or take it into a chat.
Daily notes, boards or a folder you'd rather not scroll past can be left out of
the feed (Settings → Connections → Phone); the assistant still sees them.

**Writing things down, properly.** *"Take down a thought: …"* — and every next
message, with no instruction, goes into the same note. New notes come out of
**your templates**, land in **your folders** and carry **your properties**, so they
look like the ones you wrote by hand.

**Turning a sentence into structure.** *"A project to learn ESP32"* becomes a real
Kanban board, filled with the actual steps. *"Sort my inbox"* proposes a folder for
every loose note and moves nothing until you say so.

**A photo, done your way.** Into today's note as a picture, as text read off a page
of handwriting, or *"what is this?"* — you choose on the phone before sending.

**Routines.** A long brief behind a short phrase (*"wrap up the day"*), or behind a
time of day (a morning digest that lands in a note, in Telegram or in the app).

**Voice both ways.** Hold a key anywhere in Obsidian and speak. Answers are read
aloud by a cloud voice or the free system voice — or stay silent if you prefer text.

---

## Can I trust it with my notes?

The fair question, and the answer is built in rather than promised:

- **Three levels of access**, chosen in one tap: *read only*, *read and write*,
  *full*. A switched-off permission is not a request the AI is asked to respect —
  the tool simply does not exist for it.
- **Private folders** — health, money, other people's details — are never read,
  never searched, never indexed and never sent, even when the note is open on
  your screen.
- **Every change can be undone.** Each note the assistant creates or edits is saved
  first. Undo it from the answer itself, from the phone, or from the list of
  changes in the settings — the note goes back exactly as it was.
- **It never deletes on its own.** Deleting always stops and asks you at the
  keyboard; from the phone or Telegram it does not delete at all.
- **No telemetry, no hidden addresses.** Every address the plugin can contact is
  listed [below](#privacy-and-external-services). With a local model nothing leaves
  your machine at all.

---

## Start in a minute

1. Settings → Community plugins → Browse → **Elton AI** → Install → Enable.
2. A short welcome asks where answers come from and how far the assistant may reach.
3. Open the panel from the ribbon — the cursor is already in the box — and ask.

**Where answers come from — your choice:**

| Option | What you need | Cost |
|---|---|---|
| Your own key | OpenAI or OpenRouter | what the provider charges |
| A local model | Ollama or LM Studio | free, nothing leaves the computer |
| Your subscription | Claude Code or Codex installed and signed in | already paid |
| **Elton AI key** | [@elton_ai_obsidian_bot](https://t.me/elton_ai_obsidian_bot) → Start; promo code **Gift** gives credits to try everything | top up any amount, or **Unlimited** — 490 ₽ / 30 days |

The phone app ([app.eltonlabs.org](https://app.eltonlabs.org)) needs the Elton AI key;
the plugin and your own Telegram bot work with any of the above.

---

## What's new in 5.0.3

- **The index can be made by another service.** The assistant answers through one service, and Elton AI, OpenRouter or a model on your computer makes the index. Settings → Index → «What the index is made with».
- **Your own embedding model.** The field for it is back, in the same place, and every service has its own default: `baai/bge-m3` for Elton AI and OpenRouter, `text-embedding-3-small` for OpenAI, `bge-m3` for Ollama. 5.0 used the first one everywhere, so with OpenAI or Ollama the index could not be built.
- **Changing the model is safe.** The plugin says that the index was made with another one and offers to rebuild it; the old index is only thrown away once the new service has answered.
- When nothing could be indexed, it says which service refused, why, and where to change it.
- **Your own service no longer needs our quick model.** The plugin searches your notes with a small model it picks itself. If your service does not have it, the model you chose does the whole job; until now the answer ended in «HTTP 404».

## What's new in 5.0.2

- **Share a screenshot from Android.** In any app tap Share → Elton AI: the picture opens in a new chat of the phone app. (iPhone can't do this for web apps; use the camera button in the chat.)
- **A feed of only what you want.** Pick folders or tags under Settings → Connections → Phone, and the phone's feed shows only them.
- **Ask in any language.** Ask in English about notes written in Russian: the assistant searches in the language of your notes and answers in yours.
- The payment window links to the offer; small style fixes.

## What's new in 5.0.1

- **Choose what the phone's feed shows** — hide folders, tags, daily notes or kanban
  boards from the feed and the circles above it (Settings → Connections → Phone).
  The assistant still finds and reads them.
- **Fixes** — templates no longer show in the circles above the feed, and a changed
  setting reaches the feed at once.

## What's new in 5.0

- **Your Claude or ChatGPT subscription can answer** — if Claude Code or Codex is
  installed and signed in on the computer, pick it in Settings → Connections → MCP.
  No key needed; the free system voice reads the answers.
- **Send a link to a video or an article** — get the gist; a video comes with
  clickable time codes (videos need your own free Apify key, articles work
  without one).
- **Screenshots and photos in the chat** — paste, drop or attach them.
- **Tables that really open** — ask for a base or a Dataview list; it is checked
  before you see it, and mistakes are fixed on the spot.
- **«Which films have I not watched?»** — it filters notes by their properties and
  looks at every note, not at a sample.
- **Conversation history** — switch between chats in one click; `/` in the box lists
  the commands.
- **A guide inside the plugin** — every feature and every setting, a page at a time.
- **Simpler settings** — one «Connections» tab for the phone, Telegram and MCP; one
  list of private folders.

---

## What's new in 4.0

- **A feed like TikTok** — one note per screen, swipe for the next, never the same
  note twice. Prefer a list? One tap switches.
- **It remembers the conversation** — on the phone and in Telegram too, across
  restarts. A message that never reached the computer is picked up from the phone.
- **A new phone app** — Feed, Chats, Folders and Settings at the bottom, like any
  app. Notes open looking the way they do in Obsidian: callouts, tasks, tables,
  links you can follow, pictures.
- **Photos do what you choose** — into a note, as text, or a question.
- **Every change can be undone** — from the answer, the phone or the settings.
- **Search by meaning for everyone** — its own step in the welcome; indexing is many
  times faster, saves as it goes, resumes, and keeps itself up to date.
- **Daily notes named your way** — DD-MM-YYYY, YYYY-MM-DD, with weekdays or folders:
  the format comes from Obsidian's Daily notes or Periodic Notes settings.
- **Simpler settings** — a Home tab with the state of everything, three levels of
  access, folders picked from a list.

---

## Install

Settings → Community plugins → Browse → search for **Elton AI** → Install →
Enable. If *Restricted mode* is on at the top of that page, turn it off first —
while it is on, Obsidian runs no community plugin at all.

The welcome opens the first time you run it, and can be reopened any time
from Settings → Elton AI → **Home** → **Welcome tour**.

### Beta versions, with BRAT

1. Install **BRAT** from the community plugins list.
2. BRAT → *Add beta plugin* → `swayinfo/elton-ai`
3. Enable **Elton AI** in Community plugins.

### By hand

Download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/swayinfo/elton-ai/releases/latest) into
`<vault>/.obsidian/plugins/elton-ai/`, then reload Obsidian.

---

## Privacy and external services

### Private folders

Answering a question sends parts of your notes to your provider. So there is a list of folders it never touches: **Settings → Elton AI → Access → Private folders**.

"Never" means: not read, not found by search, not indexed, not sent — and not offered as "the note on screen" even when it is open in front of you. The check runs before every other one and does not depend on the working scope: in "whole vault" mode private folders are still closed. Subfolders are closed with their parent.

This is where medical records, finances, passwords, other people's information and anything under an agreement belong.

(Up to 4.x there was also "where it may work", a second folder list with three modes. 5.0 folds it into this one: folders that were outside the working area become private on the first start, so nothing hidden before becomes visible.)

There is also a weaker list, **"Left out of the index"**: those notes can still be opened when you ask for one by name, they are simply never sent away in bulk when the index is built. As useful for a large archive you would rather not pay to embed as for anything delicate.

### Where requests go

The plugin contacts the provider you chose in settings, the service that makes your index if you chose another one for it, and — only if you switched them on yourself — the bot and the connector. It carries no key of its own and no hidden addresses; this list is exhaustive.

| Address | When it is used | What is sent |
|---|---|---|
| `api.eltonlabs.org` | the **Elton AI** provider, or an index made by it | the request, the note fragments found for it, and the audio of what you said, for transcription; for the index, the text of the notes |
| `openrouter.ai` | the **OpenRouter** provider, an index made by it, and web search | the same |
| `api.openai.com` | the **OpenAI** provider, or an index made by it | the same |
| `localhost:11434` | a local model (Ollama / LM Studio) | nothing leaves the machine |
| `api.telegram.org` | only if you connected a bot | your messages to the bot and the assistant's replies |
| `media.giphy.com` | only the Telegram waiting animation, once | nothing — a picture is downloaded |
| `app.eltonlabs.org` | only if you switched the **connector** on | your messages from the app and the assistant's replies, and the notes, folder names and pictures you open in the app's feed and folders — all encrypted end to end, so the relay carries text it cannot read, and a note you opened is deleted from it the moment the phone has it. Besides those, your Elton AI key, once every few hours: a connection code is only claimed against a working key, or anyone could reach a vault by inventing twelve characters. The key itself is not stored on the server |
| `relay.eltonlabs.org` | the same, as a fallback address | the same |
| `base.eltonlabs.org` | only when you top the balance up from the app | the amount and your key, to get a payment link back |
| `api.eltonlabs.org/skills` | only with the Elton AI provider | nothing is sent; short guides to Obsidian's own file formats are fetched, so the assistant writes a Kanban board or a Base that actually renders |
| `api.apify.com` | only if you added your own Apify key and send a YouTube link, or a page the plugin could not read by itself | the link, with your Apify key; the transcript or the page text comes back |
| the site of a link you send | only when you send a link to an article and ask about it | an ordinary page request, as a browser would make; nothing of yours is sent |
| `github.com`, `raw.githubusercontent.com` | twice a day at most, unless switched off on the Home tab | nothing — the plugin reads the version number of the latest release, to tell you an update is out. It never downloads or installs it: the button opens the plugin's page in Community plugins, and Obsidian updates it |
| `127.0.0.1:27271` | only with Claude Code or Codex chosen, or "Open the vault to agents" switched on | a local address on your own computer, closed to the network and to web pages; it gives your Claude Code or Codex the same vault tools the panel has, behind a secret key |

### Programs on your computer and files outside the vault (desktop only)

Only if you choose **Claude Code** or **Codex** in Settings → Connections → MCP: the plugin runs that program — the official, unmodified one you installed and signed in to yourself — to get an answer, the same way you would run it in a terminal. The plugin never sees or stores your sign-in; the answer is billed to your own subscription. While it runs, a few temporary files (the instructions and any picture you attached) live in the system's temporary folder and are deleted afterwards. The buttons **Add to Claude Code / Add to Codex** run that program's own `mcp add` command, which writes one entry to its configuration in your home folder. Nothing of this happens on a phone, or unless you chose it.

Elton AI is the author's own service, for people who would rather not set up an account and a key somewhere first: one balance, topped up from a Telegram bot, no card details left with a foreign provider and no separate signup. There is a free trial to see whether the whole thing suits you — promo code `Gift` — and what it costs, which models it covers and how to top it up is on **[eltonlabs.org/en/elton-ai](https://eltonlabs.org/en/elton-ai)**. Using it is also what pays for this plugin being worked on. Every other provider works without it and the plugin loses nothing.

**Two things the catalogue's review flags for any plugin like this, spelled out.** The plugin asks Obsidian for the list of files in the vault — that is what makes search possible at all — but a file being listed is not a file being read: contents are only opened when a question needs them, and private folders are excluded from the list itself. And it writes to the system clipboard, for the "copy" buttons under an answer and under an automation's result. It never reads the clipboard.

**No telemetry, and no self-updating.** The plugin collects nothing about you, keeps no statistics, and sends no analytics anywhere. It does not download code, dependencies or updates of itself — new versions come from the community catalogue or from BRAT, like any other plugin. The guides mentioned above are plain text for the model to read, not code, and the plugin ships with its own copies built in; the service only adds to them.

Requests to a provider are seen by that provider, as with any API — that is true of OpenAI and OpenRouter as much as of Elton AI, which keeps no copies of your notes. If you would rather not rely on someone else's service at all, use your own key or a local model, and the author's service is never contacted.

Your notes stay in your vault. Only the text needed to answer the question at hand is sent: the fragments found, the note on screen, and the context note. With search by meaning on, the text of each note that is neither private nor left out of the index also goes, once, to the service that makes the index: the one that answers, or another you choose under Settings → Index.

Keys are stored in `data.json` inside the plugin's folder as plain text — that is how every Obsidian plugin works. Do not keep keys in a vault you share publicly.

With a local model, nothing goes out at all.

---

## Open source

**The plugin is here, in the open** — every line that runs inside your Obsidian
is in `src/`, and `main.js` in each release is built from it by the workflow in
this repository, with build provenance attested. Read it, fork it, build it
yourself, check what it sends.

What is *not* published is the relay the app talks to, and that is deliberate
rather than coy. The relay exists because almost nobody has a server: without it
you would need a public address for your own computer, a certificate and an open
port, which is not a thing to ask of someone who just wants to write a line from
the bus. Running it is a service — a postman, nothing more — and it is free to
use. It carries ciphertext it cannot read, keeps a message for at most three days
and stores no notes at all: the [privacy section](#privacy-and-external-services)
lists everything that crosses it.

If you would rather depend on nobody, the plugin is fully usable without the
relay: the panel, the voice, the tasks and a local model in Ollama need no
network at all.

---

## Who makes this

I'm Elton. I work where marketing, AI and knowledge systems meet, and I have
been building in digital for six years — the long version, with the numbers, is
on **[eltonlabs.org/en/about](https://eltonlabs.org/en/about)**.

Why that matters for a plugin that asks for a key and reads your notes: you are
trusting a person, so here is where to check them.

- **Two plugins in Obsidian's official catalogue**, reviewed by its maintainers,
  not side-loaded: this one and
  **[Book Reader](https://github.com/swayinfo/elton-reader)**. Both are listed in
  [community-plugins.json](https://github.com/obsidianmd/obsidian-releases/blob/master/community-plugins.json)
  under `swayinfo`.
- **A YouTube channel** the plugin grew out of —
  **[@Elton_Labs](https://www.youtube.com/@Elton_Labs)** — where every feature
  here has been shown running, on camera, before it shipped.
- **A community that answers** — the Obsidian & Mind Club, and a Telegram
  channel at **[@eltonlabs](https://t.me/eltonlabs)**. Bugs get answered by me,
  not by a form.
- **A real address and a real name** on the site, on the invoice and in the
  plugin's own settings. Not a handle.

If something here breaks, you know who to ask, and I am easy to find.

---

## Building from source

`main.js` is assembled from the files in `src/` by concatenation, in the order
`build.sh` lists — no bundler, no build step to trust.

```sh
sh build.sh      # writes main.js
npm run lint     # the checks the community scanner runs
npm test         # 502 assertions
```

`deploy.sh` copies the three files Obsidian reads into a vault of your choice;
point it there with `VAULT_PLUGIN_DIR` or a `.vault-path` file.

---

## Licence

MIT — see [LICENSE](LICENSE).

---
---

# Elton AI по-русски

**Записывай откуда угодно — найдёшь уже разложенным.** Говорите, пишите или
фотографируйте — в Obsidian, на телефоне или в Телеграме. Elton AI положит это
в ваши шаблоны и папки и ответит по вашим же заметкам.

**Русский · [English](#elton-ai)**

Работает на компьютере и на телефоне (Android / iOS), а ещё в вашем Телеграме.

> **Отзывы — в телеграм-бот [@elton_feedback_bot](https://t.me/elton_feedback_bot).**
> Ошибка, не хватает функции, неудобно на телефоне — напишите обычным
> сообщением, скриншот поможет. Без аккаунта на GitHub и без форм. Читаем
> каждое, и следующие версии собираются из них.

![Elton AI — записывай откуда угодно, найдёшь уже разложенным](docs/hero.jpg)

|  |  |
| --- | --- |
| ![Спросить в Obsidian](docs/card-ask.jpg) | ![Открытая заметка в одно касание](docs/card-acts.jpg) |
| **Спросите там же, где пишете** — панель рядом с заметками. Читает то, что у вас есть, и отвечает по этому, с источниками. Пишите или зажмите клавишу и говорите. | **Открытая заметка — под рукой** — кратко, связанные, что улучшить, план действий: одно касание. `[[` — указать на любую другую заметку. |
| ![Лента](docs/card-feed.jpg) | ![Фото](docs/card-photo.jpg) |
| **Заметки лентой** — на телефоне, одна заметка на экран, свайп — следующая. | **Фото — как вам нужно** — в заметку, текстом со страницы или *«что это?»* |
| ![Память](docs/card-memory.jpg) | ![Доступ](docs/card-trust.jpg) |
| **Помнит разговор** — *«и добавь…»* попадает в ту же заметку; отмена прямо под ответом. | **Вы решаете, куда ему можно** — только читать, читать и писать или полный; личные папки не читаются. |

---

## Что он умеет

**Один ассистент — три места.** Панель в Obsidian, приложение на телефоне, бот в
вашем Телеграме — один и тот же ассистент, и он помнит разговор. Заметки не
переезжают на сервер: телефон спрашивает — **отвечает ваш компьютер**, а всё, что
между ними, зашифровано из конца в конец.

**Спросить свои заметки.** «Что я решил про квартиру в марте?», «О чём я думал на
этой неделе?» — ищет по словам и по смыслу, читает найденное и отвечает из него.
Спросите о мире, а не о заметках, — просто ответит и покажет, где ваши заметки
этого касаются.

**Поиск по смыслу — прямо в приветствии.** Спросите про «выгорание» — найдётся
заметка, где написано «сил больше нет совсем». В приветствии для этого отдельный шаг,
искать настройку не нужно: один проход по заметкам, доли копейки за каждую, дальше
новые и изменённые заметки попадают в индекс сами. Хранилище на 10–20 тысяч заметок
индексируется примерно за четверть часа, а не за вечер, а прерванный проход
продолжается с того же места. Если у сервиса, который отвечает, нет моделей
эмбеддингов, индекс может считать другой: «Настройки → Индекс → **Чем считать
индекс**».

**Заметки лентой.** На телефоне первая вкладка — ваше собственное хранилище, одна
заметка на экран: свайп вверх — следующая, как в TikTok. Каждая — со своей картинкой;
отсюда её можно открыть целиком, спросить о ней или забрать в чат.
Ежедневные заметки, доски или папку, которую не хочется листать, можно убрать из
ленты («Настройки → Подключения → Телефон») — ассистент их по-прежнему видит.

**Записать по-настоящему.** «Запиши мысль: …» — и каждое следующее сообщение, без
всяких команд, ляжет в ту же заметку. Новые заметки — **по вашим шаблонам**, в
**ваши папки** и с **вашими свойствами**: выглядят так же, как написанные руками.

**Фраза — в структуру.** «Проект: выучить ESP32» превращается в настоящую
канбан-доску с реальными шагами. «Разбери входящие» — предложит папку каждой
бесхозной заметке и ничего не тронет, пока вы не скажете.

**Фото — куда скажете.** Картинкой в сегодняшнюю заметку, текстом с исписанной
страницы или «что это?» — выбираете на телефоне перед отправкой.

**Ритуалы.** Длинная просьба за короткой фразой («итоги дня») или за временем
(утренняя сводка — в заметку, в Телеграм или в приложение).

**Голос в обе стороны.** Зажмите клавишу в любом месте Obsidian и говорите. Ответы
читает облачный голос или бесплатный системный — или молчит, если вам удобнее текст.

---

## Можно ли доверить ему заметки?

Честный вопрос. Ответ — не обещание, а устройство:

- **Три уровня доступа** одним нажатием: *только читать*, *читать и записывать*,
  *полный*. Выключенное разрешение — не просьба к ИИ: такого инструмента у него
  просто нет.
- **Личные папки** — здоровье, деньги, чужие данные — не читаются, не ищутся, не
  индексируются и никуда не отправляются, даже если заметка открыта у вас на экране.
- **Любую правку можно отменить.** Каждая заметка, которую ассистент создал или
  поправил, сначала сохраняется. Отменить можно прямо из ответа, с телефона или из
  списка изменений в настройках — заметка вернётся ровно такой, какой была.
- **Сам ничего не удаляет.** Удаление всегда останавливается и спрашивает вас за
  клавиатурой, а с телефона и из Телеграма не удаляет вообще.
- **Никакой телеметрии и скрытых адресов.** Все адреса, куда плагин может
  обратиться, перечислены [ниже](#приватность-и-внешние-сервисы). С локальной
  моделью наружу не уходит ничего.

---

## Начать за минуту

1. Настройки → Сторонние плагины → Обзор → **Elton AI** → Установить → Включить.
2. Короткое знакомство спросит, откуда брать ответы и что ассистенту можно.
3. Откройте панель значком слева — курсор уже в поле — и спросите.

**Откуда берутся ответы — выбираете вы:**

| Вариант | Что нужно | Сколько стоит |
|---|---|---|
| Свой ключ | OpenAI или OpenRouter | по тарифам провайдера |
| Локальная модель | Ollama или LM Studio | бесплатно, наружу ничего не уходит |
| Ваша подписка | Claude Code или Codex на компьютере | уже оплачена |
| **Ключ Elton AI** | [@elton_ai_obsidian_bot](https://t.me/elton_ai_obsidian_bot) → «Старт»; промокод **«Подарок»** даёт кредиты попробовать всё | пополнение на любую сумму или **Безлимит** — 490 ₽ / 30 дней; работает без VPN |

Приложению на телефоне ([app.eltonlabs.org](https://app.eltonlabs.org)) нужен ключ Elton AI;
плагин и ваш собственный Телеграм-бот работают с любым вариантом выше.

---

## Что нового в 5.0.3

- **Индекс может считать другой сервис.** Ассистент отвечает через один сервис, а индекс считает Elton AI, OpenRouter или модель на вашем компьютере. «Настройки → Индекс → Чем считать индекс».
- **Своя модель эмбеддингов.** Поле для неё вернулось, оно там же, и у каждого сервиса своя модель по умолчанию: `baai/bge-m3` у Elton AI и OpenRouter, `text-embedding-3-small` у OpenAI, `bge-m3` у Ollama. В 5.0 у всех стояла первая, поэтому с OpenAI и Ollama индекс не строился.
- **Менять модель безопасно.** Плагин скажет, что индекс сделан другой моделью, и предложит пересобрать; старый индекс удаляется, только когда новый сервис ответил.
- Если не проиндексировалось ничего, видно, какой сервис отказал, почему и где его сменить.
- **Своему сервису больше не нужна наша быстрая модель.** Искать по заметкам плагин поручает маленькой модели, которую выбирает сам. Если у вашего сервиса её нет, всё делает модель, выбранная вами; раньше ответ обрывался на «HTTP 404».

## Что нового в 5.0.2

- **Скрин с Андроида через «Поделиться».** В любом приложении «Поделиться» → Elton AI: картинка откроется в новом чате приложения на телефоне. (На айфоне веб-приложения так не умеют — там кнопка камеры в чате.)
- **Лента только из нужного.** Настройки → Подключения → Телефон: выберите папки или теги — лента покажет только их.
- **Спрашивайте на любом языке.** Спросите по-английски про заметки на русском: ассистент ищет на языке заметок, а отвечает на вашем.
- В окне оплаты — ссылка на оферту; мелкие правки стилей.

## Что нового в 5.0.1

- **Вы выбираете, что показывать в ленте** — папки, теги, ежедневные заметки и
  канбан-доски можно убрать из ленты и кружков над ней («Настройки → Подключения →
  Телефон»). Ассистент их по-прежнему находит и читает.
- **Исправления** — шаблоны больше не попадают в кружки над лентой, а изменённая
  настройка доходит до ленты сразу.

## Что нового в 5.0

- **Отвечать может ваша подписка Claude или ChatGPT** — если на компьютере установлен
  и залогинен Claude Code или Codex, выберите его в «Настройки → Подключения → MCP».
  Ключ не нужен; ответы читает бесплатный системный голос.
- **Пришлите ссылку на видео или статью** — получите суть, у видео с
  кликабельными таймкодами (для видео нужен свой бесплатный ключ Apify, статьи
  работают без него).
- **Скриншоты и фото в чате** — вставить, перетащить или прикрепить.
- **Таблицы, которые открываются** — попросите базу или список Dataview: он проверяется
  до того, как вы его увидите, ошибки исправляются сразу.
- **«Какие фильмы я не смотрел?»** — отбирает заметки по свойствам и смотрит все, а не
  часть.
- **История разговоров** — переключение между чатами в один клик; `/` в поле ввода
  показывает команды.
- **Гайд внутри плагина** — каждая функция и каждая настройка, по странице.
- **Настройки проще** — одна вкладка «Подключения» для телефона, Telegram и MCP; один
  список личных папок.

---

## Что нового в 4.0

- **Лента как в TikTok** — одна заметка на экран, свайп — следующая, без повторов.
  Удобнее списком — переключается одним нажатием.
- **Помнит разговор** — и на телефоне, и в Телеграме, даже после перезапуска.
  Сообщение, не дошедшее до компьютера, подхватывается с телефона.
- **Новое приложение на телефоне** — Лента, Чаты, Папки и Настройки внизу, как в
  любом приложении. Заметки открываются такими же, как в Obsidian: выноски,
  задачи, таблицы, ссылки, по которым можно перейти, картинки.
- **Фото — куда выберете** — в заметку, текстом или вопросом.
- **Любую правку можно отменить** — из ответа, с телефона или в настройках.
- **Поиск по смыслу — для всех** — отдельный шаг в приветствии; индексация в разы
  быстрее, сохраняется по ходу, продолжает с места остановки и обновляется сама.
- **Ежедневные заметки — как названы у вас** — ДД-ММ-ГГГГ, ГГГГ-ММ-ДД, с днём недели
  или по папкам: формат берётся из настроек «Ежедневных заметок» или Periodic Notes.
- **Настройки проще** — вкладка «Главная», где видно всё сразу, три уровня
  доступа, папки выбираются из списка.

---

## Установка

Настройки → Сторонние плагины → Обзор → в поиске **Elton AI** → Установить →
Включить. Если сверху висит «Ограниченный режим» — сначала выключите его: пока
он включён, Obsidian не даёт работать ни одному стороннему плагину.

При первом запуске откроется пошаговая настройка. Её всегда можно вызвать
заново: Настройки → Elton AI → **Главная** → **Знакомство**.

### Бета-версии, через BRAT

1. Поставьте **BRAT** из списка сторонних плагинов.
2. BRAT → *Add Beta Plugin* → `swayinfo/elton-ai`
3. Включите **Elton AI** в списке сторонних плагинов.

### Вручную

Скачайте `main.js`, `manifest.json` и `styles.css` со
[страницы релизов](https://github.com/swayinfo/elton-ai/releases/latest) в
`<ваше хранилище>/.obsidian/plugins/elton-ai/` и перезапустите Obsidian.

---

## Приватность и внешние сервисы

### Личные папки

Чтобы ответить, ассистент отправляет провайдеру куски ваших заметок. Поэтому есть список папок, которые он не трогает никогда: **Настройки → Elton AI → Доступ → Личные папки**.

Что значит «никогда»: такие заметки не читаются, не находятся поиском, не попадают в индекс, не уходят провайдеру — и не подставляются как «заметка на экране», даже если она открыта прямо сейчас. Проверка стоит перед всеми остальными и не зависит от области работы: в режиме «всё хранилище» личные папки всё равно закрыты. Вложенные папки закрыты вместе с родительской.

Сюда стоит положить медицину, финансы, пароли, сведения о других людях и всё, что вы обязались не разглашать.

(До 4.x был ещё второй список — «где ему работать», с тремя режимами. В 5.0 он влит в этот: папки, которые были вне области работы, при первом запуске становятся личными — ничего скрытого раньше не открывается.)

Отдельно есть список **«Не индексировать»** — обещание послабее: такие заметки ассистент откроет, если попросить по имени, но они не уезжают пачкой при построении индекса. Годится для большого архива, который не хочется оплачивать, не меньше, чем для деликатного.

### Куда уходят запросы

Плагин ходит к провайдеру, которого вы выбрали в настройках, к сервису, который считает индекс, если для него вы выбрали другой, и — только если вы сами их включили — к боту и к коннектору. Своего ключа в нём нет, скрытых адресов тоже: список исчерпывающий.

| Адрес | Когда используется | Что уходит |
|---|---|---|
| `api.eltonlabs.org` | провайдер **Elton AI** или индекс через него | текст запроса, найденные фрагменты заметок, аудио вашей реплики для распознавания; для индекса — текст заметок |
| `openrouter.ai` | провайдер **OpenRouter**, индекс через него и веб-поиск | то же самое |
| `api.openai.com` | провайдер **OpenAI** или индекс через него | то же самое |
| `localhost:11434` | локальная модель (Ollama / LM Studio) | ничего не покидает компьютер |
| `api.telegram.org` | только если вы подключили бота | ваши сообщения боту и ответы ассистента |
| `media.giphy.com` | только гифка ожидания в Telegram, один раз | ничего — просто скачивается картинка |
| `app.eltonlabs.org` | только если вы включили **коннектор** | ваши сообщения из приложения и ответы ассистента, а также заметки, названия папок и картинки, которые вы открываете в ленте и папках приложения, — всё под сквозным шифром: посредник несёт текст, который не может прочитать, а открытая заметка удаляется с него, как только телефон её получил. Кроме этого — ваш ключ Elton AI, раз в несколько часов: код подключения закрепляется только по действующему ключу, иначе чужое хранилище открывалось бы по придуманным двенадцати знакам. Сам ключ на сервере не хранится |
| `relay.eltonlabs.org` | то же самое, запасной адрес | то же самое |
| `base.eltonlabs.org` | только при пополнении баланса из приложения | сумма и ваш ключ, в ответ приходит ссылка на оплату |
| `api.eltonlabs.org/skills` | только с провайдером Elton AI | ничего не отправляется; скачиваются короткие справки по форматам самого Obsidian, чтобы ассистент писал канбан-доску или Base, которые действительно рисуются |
| `api.apify.com` | только если вы добавили свой ключ Apify и прислали ссылку на YouTube или страницу, которую плагин не смог прочитать сам | ссылка и ваш ключ Apify; в ответ приходит расшифровка или текст страницы |
| сайт присланной ссылки | только когда вы присылаете ссылку на статью и спрашиваете о ней | обычный запрос страницы, как из браузера; ничего вашего не уходит |
| `github.com`, `raw.githubusercontent.com` | не чаще двух раз в день, если не выключено на «Главной» | ничего — плагин читает номер последней версии, чтобы сказать, что вышло обновление. Сам он его не скачивает и не ставит: кнопка открывает страницу плагина в «Сторонних плагинах», обновляет Obsidian |
| `127.0.0.1:27271` | только если выбран Claude Code или Codex либо включено «Открыть хранилище агентам» | локальный адрес на вашем же компьютере, закрытый для сети и для веб-страниц; через него ваш Claude Code или Codex получает те же инструменты хранилища, что и панель, по секретному ключу |

### Программы на компьютере и файлы вне хранилища (только компьютер)

Только если вы выбрали **Claude Code** или **Codex** в «Настройки → Подключения → MCP»: плагин запускает эту программу — официальную, без изменений, которую вы сами установили и в которую вошли, — чтобы получить ответ, так же, как вы запустили бы её в терминале. Ваш вход плагин не видит и не хранит; ответ идёт за счёт вашей подписки. Пока она работает, несколько временных файлов (инструкция и приложенная картинка) лежат во временной папке системы и потом удаляются. Кнопки **«Добавить в Claude Code / в Codex»** запускают собственную команду этой программы `mcp add`, которая дописывает одну строку в её настройки в вашей домашней папке. На телефоне ничего этого нет, и без вашего выбора тоже.

Elton AI — собственный сервис автора для тех, кому не хочется сначала заводить где-то аккаунт и ключ: один баланс, пополняется из телеграм-бота, без карты у зарубежного провайдера и без отдельной регистрации. Есть бесплатный пробный доступ, чтобы посмотреть, подходит ли вам всё это, — промокод `Подарок`. Сколько стоит, какие модели доступны и как пополнять — на **[eltonlabs.org/elton-ai](https://eltonlabs.org/elton-ai)**. Этим же оплачивается работа над плагином. Любой другой провайдер работает без него, и плагин от этого ничего не теряет.

**Две вещи, которые проверка каталога отмечает у любого такого плагина — говорю прямо.** Плагин запрашивает у Obsidian список файлов хранилища: без этого поиск невозможен в принципе. Но попасть в список — не то же самое, что быть прочитанным: содержимое открывается, только когда оно нужно для ответа, а личные папки не попадают даже в сам список. И он пишет в системный буфер обмена — для кнопок «копировать» под ответом и под результатом автоматизации. Читать буфер он не умеет.

**Ни телеметрии, ни самообновления.** Плагин ничего не собирает о вас, не считает статистику и не отправляет аналитику никуда. Он не докачивает ни код, ни зависимости, ни собственные обновления — новые версии приходят из каталога или из BRAT, как у любого плагина. Справки, упомянутые выше, — это текст для модели, а не код, и свои копии плагин несёт в себе; сервис их только дополняет.

Заметки остаются в вашем хранилище. Провайдеру уходит только текст, нужный для ответа на конкретный вопрос: найденные фрагменты, открытая заметка и заметка с контекстом. Если включён поиск по смыслу, текст каждой заметки, кроме личных и исключённых из индекса, один раз уходит ещё и в сервис, который считает индекс: тот же, что отвечает, или другой, выбранный в «Настройки → Индекс».

Ключи хранятся в `data.json` внутри папки плагина открытым текстом — так устроены все плагины Obsidian. Не держите ключи в хранилище, которым делитесь публично.

С локальной моделью в сеть не уходит ничего.

---

## Про открытый код

**Плагин лежит здесь, открытым** — каждая строка, которая работает внутри вашего
Obsidian, находится в `src/`, а `main.js` в каждом релизе собирается из него
воркфлоу этого репозитория, с подтверждённым происхождением сборки. Читайте,
форкайте, собирайте сами, проверяйте, что уходит наружу.

Чего в открытом виде нет — так это релея, с которым говорит приложение, и это
осознанно, а не из скрытности. Релей существует потому, что сервера почти ни у
кого нет: без него понадобился бы публичный адрес для вашего компьютера,
сертификат и открытый порт — этого нельзя требовать от человека, который просто
хочет записать строчку из автобуса. Держать релей — это услуга, работа почтальона
и не больше, и она бесплатная. Он несёт шифр, который не может прочитать, держит
сообщение не дольше трёх суток и заметок не хранит вовсе: всё, что через него
проходит, перечислено в [разделе о приватности](#приватность-и-внешние-сервисы).

Если не хочется зависеть ни от кого — плагин полностью работает и без релея:
панель, голос, задания и локальная модель в Ollama не требуют сети совсем.

---

## Кто это делает

Меня зовут Элтон. Работаю на стыке маркетинга, ИИ и систем знаний, в digital
шесть лет — подробно и с цифрами на
**[eltonlabs.org/about](https://eltonlabs.org/about)**.

Почему это вообще важно для плагина, который просит ключ и читает ваши заметки:
вы доверяете человеку, поэтому вот где его можно проверить.

- **Два плагина в официальном каталоге Obsidian**, прошедшие проверку его
  сопровождающих, а не поставленные в обход: этот и
  **[Book Reader](https://github.com/swayinfo/elton-reader)**. Оба есть в
  [community-plugins.json](https://github.com/obsidianmd/obsidian-releases/blob/master/community-plugins.json)
  под `swayinfo`.
- **Ютуб-канал**, из которого плагин и вырос —
  **[@Elton_Labs](https://www.youtube.com/@Elton_Labs)**: каждая функция отсюда
  показана в работе, на камеру, до того как попала в релиз.
- **Сообщество, где отвечают** — «Obsidian & Mind Club» и телеграм-канал
  **[@eltonlabs](https://t.me/eltonlabs)**. На баг отвечаю я, а не форма.
- **Настоящий адрес и настоящее имя** — на сайте, в чеке и в самих настройках
  плагина. Не ник.

Если что-то сломается — понятно, кого спрашивать, и найти меня легко.

---

## Сборка из исходников

`main.js` собирается из файлов в `src/` простой склейкой, в том порядке, который
перечислен в `build.sh` — ни сборщика, ни шага, которому надо доверять.

```sh
sh build.sh      # соберёт main.js
npm run lint     # те же проверки, что гоняет сканер каталога
npm test         # 502 проверки
```

`deploy.sh` копирует три файла, которые читает Obsidian, в хранилище на ваш
выбор; путь задаётся через `VAULT_PLUGIN_DIR` или файл `.vault-path`.

---

## Лицензия

MIT — см. [LICENSE](LICENSE).
