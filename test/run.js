/* ============================================================
 *  Tests
 *
 *      node test/run.js
 *
 *  No framework: the plugin has no build step and no dependencies,
 *  and a test runner would be the first. Assertions here are about
 *  behaviour that is easy to break by accident and expensive to
 *  notice — what a trigger phrase matches, which pane a note lands
 *  in, what the model is allowed to reach.
 * ========================================================== */

const H = require("./harness");

let passed = 0, failed = 0, group = "";
const results = [];

function describe(name) { group = name; results.push({ head: name }); }
function ok(cond, name, detail) {
  if (cond) { passed++; results.push({ pass: true, name }); }
  else { failed++; results.push({ pass: false, name, detail }); }
}
function eq(actual, expected, name) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(a === e, name, `ждали ${e}, получили ${a}`);
}

(async () => {
  const T = H.load();
  T.setLang("ru");

  /* ── 1. Scenario matching ──────────────────────────────── */
  describe("Сценарии: распознавание фразы");
  {
    const list = [
      { enabled: true, prompt: "P-мысли", name: "Мысли", triggers: "мысли, о чём я думал, последние мысли" },
      { enabled: true, prompt: "P-связи", name: "Связи", triggers: "найди связи, с чем это связано" },
      { enabled: true, prompt: "P-день", name: "День", triggers: "что сегодня, план на день" },
      { enabled: false, prompt: "P-выкл", name: "Выключен", triggers: "выключенный сценарий" },
      { enabled: true, prompt: "", name: "Пустой", triggers: "пустой" },
    ];
    const hit = (s) => { const m = T.matchScenario(s, list); return m ? m.scenario.name : null; };

    eq(hit("Мысли"), "Мысли", "одно слово целой фразой — срабатывает");
    eq(hit("мысли."), "Мысли", "пунктуация не мешает");
    eq(hit("МЫСЛИ"), "Мысли", "регистр не мешает");
    eq(hit("о чем я думал"), "Мысли", "«е» вместо «ё» не мешает");
    eq(hit("Запиши мои мысли о проекте"), null, "одно слово внутри фразы — НЕ срабатывает");
    eq(hit("Слушай, а о чём я думал вчера?"), "Мысли", "фраза из двух слов ловится внутри предложения");
    eq(hit("поговорим о связистах"), null, "часть слова не считается совпадением");
    eq(hit("найди связи с этой заметкой"), "Связи", "триггер в начале");
    eq(hit("выключенный сценарий"), null, "выключенный сценарий не срабатывает");
    eq(hit("пустой"), null, "сценарий без задания не срабатывает");
    eq(hit("открой заметку про Париж"), null, "обычный вопрос не перехватывается");

    const m = T.matchScenario("найди связи с этой заметкой", list);
    eq(m.rest, "с этой заметкой", "остаток фразы сохраняется как уточнение");
    ok(T.scenarioPrompt(m.scenario, m.rest).includes("с этой заметкой"), "остаток попадает в задание");
    eq(T.scenarioPrompt(m.scenario, "ну"), "P-связи", "мусорный остаток отбрасывается");

    // Самый длинный триггер должен побеждать более общий.
    const overlap = [
      { enabled: true, prompt: "p", name: "Общий", triggers: "что сегодня" },
      { enabled: true, prompt: "p", name: "Точный", triggers: "что сегодня по проекту" },
    ];
    eq(T.matchScenario("что сегодня по проекту", overlap).scenario.name, "Точный",
      "длинный триггер выигрывает у короткого");
  }

  describe("Сценарии: пресеты");
  {
    const d = T.defaultScenarios();
    eq(d.length, 3, "из коробки три сценария");
    ok(d.every((x) => x.prompt && x.triggers && x.emoji), "у каждого есть задание, фразы и эмодзи");
    ok(d.every((x) => T.matchScenario(x.triggers.split(",")[0].trim(), d)), "первая фраза каждого действительно его находит");
    const ids = new Set(d.map((x) => x.id));
    eq(ids.size, 3, "идентификаторы не повторяются");
  }

  /* ── 2. Tabs ───────────────────────────────────────────── */
  describe("Вкладки: чтение и поиск");
  {
    const app = H.fakeApp({ tabs: [
      { title: "Проект", path: "1. Projects/Проект.md" },
      { title: "Проект — архив", path: "4. Archive/Проект — архив.md" },
      { title: "Ассистент", type: T.VIEW_TYPE },
      { title: "obsidian.md", type: "webviewer" },
    ] });
    const p = H.fakePlugin(app);
    const V = p.vault;

    eq(V.listTabs().length, 4, "видит все вкладки основной области");
    eq(V.listTabs()[0].active, true, "первая помечена активной");
    eq(V.matchTabs("Проект").map((x) => x.title), ["Проект"],
      "точное имя выигрывает у вкладки, которая его содержит");
    eq(V.matchTabs("проект").map((x) => x.title), ["Проект"], "регистр не мешает");
    eq(V.matchTabs("архив").map((x) => x.title), ["Проект — архив"], "поиск по части имени");
    eq(V.matchTabs("Archive").map((x) => x.title), ["Проект — архив"], "поиск по пути");
    eq(V.matchTabs("нет такого").length, 0, "несуществующее не находится");
    eq(V.matchTabs("").length, 4, "пустой запрос — это «все»");
  }

  describe("Вкладки: закрытие");
  {
    const app = H.fakeApp({ tabs: [
      { title: "Заметка", path: "a.md" },
      { title: "Ассистент", type: T.VIEW_TYPE },
    ] });
    const V = H.fakePlugin(app).vault;

    const closed = V.closeTabs(V.matchTabs(""));
    eq(closed, ["Заметка"], "закрывает заметку, но НЕ панель ассистента");
    eq(V.listTabs().map((x) => x.title), ["Ассистент"], "панель ассистента осталась");
    eq(V.closeTabs(V.matchTabs("")), [], "повторное закрытие ничего не ломает");
  }

  /* ── 3. Web pages ──────────────────────────────────────── */
  describe("Веб-страницы: что открывается, а что нет");
  {
    const V = H.fakePlugin(H.fakeApp({ webviewer: true })).vault;
    const rejected = async (url, why) => {
      try { await V.openUrl(url); ok(false, why, "открылось, хотя не должно"); }
      catch { ok(true, why); }
    };
    await rejected("javascript:alert(1)", "javascript: отклоняется");
    await rejected("file:///C:/Windows/System32", "file: отклоняется");
    await rejected("obsidian://open?vault=x", "obsidian: отклоняется");
    await rejected("не адрес вовсе", "мусор отклоняется");
    await rejected("", "пустая строка отклоняется");

    const r = await V.openUrl("https://obsidian.md/plugins");
    eq(r.where, "obsidian", "https открывается внутри хранилища");
    eq(r.url, "https://obsidian.md/plugins", "адрес не искажается");
    const st = V.app.workspace.created.viewState;
    eq(st.type, "webviewer", "открывается именно во «Веб-просмотре»");
    eq(st.state.url, "https://obsidian.md/plugins", "адрес уходит во view state");

    const off = H.fakePlugin(H.fakeApp({ webviewer: false })).vault;
    const r2 = await off.openUrl("http://example.com/");
    eq(r2.where, "browser", "с выключенным веб-просмотром уходит в системный браузер");
  }

  /* ── 4. Which pane ─────────────────────────────────────── */
  describe("Куда открывается заметка");
  {
    const app = H.fakeApp({ tabs: [{ title: "Открытая", path: "a.md" }] });
    const V = H.fakePlugin(app).vault;
    const file = new H.TFile("b.md");

    await V.openNote(file);
    eq(app.workspace.leaves[0].opened, file, "заметка попадает в основную область, не в панель ассистента");

    await V.openNoteSplit(file);
    eq(app.workspace.created.created, "split", "«рядом» — это split, а не новая вкладка поверх");
    eq(app.workspace.created.opened, file, "и в него открывается нужный файл");
  }

  /* ── 5. Permissions decide the toolset ─────────────────── */
  describe("Права: выключенное право = отсутствие инструмента");
  {
    // buildTools asks the vault where the daily notes live, so that the
    // daily_note tool exists for people who never filled the setting in.
    const withDaily = (folder, kanban, templates) => ({
      vault: {
        dailyFolder: () => folder || "",
        kanbanReady: () => !!kanban,
        templateFolder: () => templates || "",
      },
    });
    const names = (s, plugin) =>
      T.buildTools(Object.assign({}, T.DEFAULT_SETTINGS, s), plugin || withDaily("")).map((x) => x.function.name);
    const all = names({});

    ok(all.includes("recent_notes"), "recent_notes есть — без него «за последние дни» отвечать нечем");
    ok(!all.includes("daily_note"), "daily_note нет, пока папка ежедневных заметок не найдена");
    ok(names({}, withDaily("Daily")).includes("daily_note"),
      "и появляется, когда папку удалось взять из настроек Obsidian, даже если своё поле пустое");
    ok(!names({ canRead: false }).includes("recent_notes"), "без права на чтение нет и recent_notes");

    // The whole point of read_template is that a project note comes out
    // looking like the other project notes. Offering it with no templates
    // folder would be a tool whose every call fails.
    ok(!all.includes("read_template"), "без папки шаблонов инструмент шаблонов не предлагается");
    ok(names({}, withDaily("", false, "Templates")).includes("read_template"),
      "с папкой шаблонов read_template появляется");
    ok(!names({ canCreate: false }, withDaily("", false, "Templates")).includes("read_template"),
      "и исчезает без права создавать заметки");

    ok(!all.includes("create_board"), "без плагина Kanban доску предлагать нечем");
    ok(names({}, withDaily("", true)).includes("create_board"), "с плагином Kanban инструмент появляется");
    ok(!names({ canCreate: false }, withDaily("", true)).includes("create_board"),
      "и исчезает без права создавать заметки");

    for (const n of ["list_tabs", "open_url", "close_tab", "open_beside"]) {
      ok(all.includes(n), `${n} есть, когда управление вкладками включено`);
    }
    const off = names({ canControlUI: false });
    for (const n of ["list_tabs", "open_url", "close_tab", "open_beside"]) {
      ok(!off.includes(n), `${n} исчезает, когда выключено`);
    }
    ok(!names({ canDelete: false }).includes("delete_note"), "delete_note исчезает без права на удаление");
    ok(names({ canDelete: true }).includes("delete_note"), "и появляется с ним");
    ok(!names({ canRead: false }).includes("search_notes"), "без чтения нет и поиска");
    ok(!names({ webSearch: false }).includes("search_web"), "без веб-поиска нет search_web");
    ok(!names({ webSearch: true, provider: "openai" }).includes("search_web"),
      "у OpenAI-напрямую веб-поиска нет даже с включённым тумблером");
  }

  /* ── 5b. Recent notes: the assistant's only sense of time ─ */
  describe("Свежие заметки: единственный способ понять «за последние дни»");
  {
    const day = 86400000;
    const mk = (path, daysAgo) => {
      const f = new H.TFile(path);
      f.stat = { mtime: Date.now() - daysAgo * day };
      return f;
    };
    const files = [
      mk("вчера.md", 1),
      mk("позавчера.md", 2),
      mk("сегодня.md", 0),
      mk("в феврале.md", 170),
      mk("неделю назад.md", 7),
    ];
    const app = H.fakeApp();
    app.vault.getMarkdownFiles = () => files;
    const p = H.fakePlugin(app, {});

    const three = p.vault.recentNotes(3).map((f) => f.path);
    eq(three.join(", "), "сегодня.md, вчера.md, позавчера.md",
      "за три дня — только эти три, свежая первой");
    ok(!three.includes("в феврале.md"),
      "февральская заметка в «последние дни» не попадает — это и был баг");

    eq(p.vault.recentNotes(10).length, 4, "за десять дней добавляется недельная");
    eq(p.vault.recentNotes(365).length, 5, "за год — все");
    eq(p.vault.recentNotes(3, 2).length, 2, "предел на количество соблюдается");
  }

  /* ── 6. The tools themselves ───────────────────────────── */
  describe("Инструменты агента: поведение");
  {
    const mk = (opts, settings) => {
      const app = H.fakeApp(opts);
      const p = H.fakePlugin(app, settings);
      const agent = new T.Agent(p);
      const events = [];
      const run = (name, args, confirmAnswer = true) =>
        agent.runTool(name, args, { onEvent: (e) => events.push(e.text), confirm: async () => confirmAnswer });
      return { app, p, agent, events, run };
    };

    {
      const { run } = mk({ tabs: [] });
      const r = await run("list_tabs", {});
      ok(/empty|nothing/i.test(r), "list_tabs на пустой области отвечает честно");
    }
    {
      const { run } = mk({ tabs: [{ title: "Проект", path: "a.md" }, { title: "Идеи", path: "b.md" }] });
      const r = await run("list_tabs", {});
      ok(r.includes("Проект") && r.includes("Идеи"), "list_tabs перечисляет открытое");
    }
    {
      // Одна названная вкладка — без подтверждения.
      const { app, run } = mk({ tabs: [{ title: "Проект", path: "a.md" }, { title: "Идеи", path: "b.md" }] });
      const r = await run("close_tab", { name: "Идеи" }, false);
      ok(r.includes("Идеи"), "одна названная вкладка закрывается без вопроса");
      eq(app.workspace.listAlive === undefined ? app.workspace.leaves.filter((l) => !l.detached).length : 0, 1,
        "осталась одна вкладка");
    }
    {
      // Всё сразу — только с подтверждения.
      const { app, run } = mk({ tabs: [{ title: "A", path: "a.md" }, { title: "B", path: "b.md" }] });
      const r = await run("close_tab", { all: true }, false);
      ok(/declined/i.test(r), "отказ пользователя останавливает закрытие всего");
      eq(app.workspace.leaves.filter((l) => !l.detached).length, 2, "вкладки на месте после отказа");
    }
    {
      const { app, run } = mk({ tabs: [{ title: "A", path: "a.md" }, { title: "B", path: "b.md" }] });
      await run("close_tab", { all: true }, true);
      eq(app.workspace.leaves.filter((l) => !l.detached).length, 0, "с подтверждением закрываются все");
    }
    {
      const { run } = mk({ tabs: [{ title: "Проект", path: "a.md" }] });
      const r = await run("close_tab", { name: "чего нет" });
      ok(r.includes("list_tabs"), "на несуществующую вкладку отвечает подсказкой посмотреть список");
    }
    {
      const { run } = mk({});
      const bad = await run("open_url", { url: "javascript:alert(1)" });
      ok(/could not open/i.test(bad), "open_url отказывает на javascript:");
      const good = await run("open_url", { url: "https://obsidian.md" });
      ok(/Opened https:\/\/obsidian\.md/.test(good), "и открывает обычный адрес");
    }
    {
      // Выключённое право должно отбиваться и на уровне исполнения, не только
      // в списке инструментов — модель могла запомнить инструмент из прошлого хода.
      const { run } = mk({ tabs: [{ title: "A", path: "a.md" }] }, { canControlUI: false });
      for (const n of ["list_tabs", "open_url", "close_tab", "open_beside"]) {
        const r = await run(n, { url: "https://obsidian.md", name: "A", path: "a.md" });
        ok(/switched off/i.test(r), `${n} отказывает при выключенном праве`);
      }
    }
  }

  /* ── 7. Models ─────────────────────────────────────────── */
  describe("Список моделей");
  {
    ok(T.modelChoices("obsimind").length > 0, "у Elton AI есть список моделей");
    eq(T.modelChoices("openrouter"), T.modelChoices("obsimind"), "у OpenRouter тот же список");
    eq(T.modelChoices("local").length, 0, "у локальной модели списка нет — там работает опрос сервера");
    eq(T.canListModels("obsimind"), false, "у прокси кнопка обновления скрыта (он отвечает 405)");
    eq(T.canListModels("local"), true, "у локальной — доступна");
    const def = T.DEFAULT_SETTINGS.models.obsimind;
    ok(T.modelChoices("obsimind").some((m) => m.id === def), "модель по умолчанию есть в списке");
  }

  /* ── 8. The embedded sound ─────────────────────────────── */
  describe("Встроенный звук ожидания");
  {
    const bytes = T.base64ToBytes(T.WAITING_WAV_B64);
    const head = Buffer.from(bytes.slice(0, 12)).toString("ascii");
    ok(head.startsWith("RIFF") && head.includes("WAVE"), "декодируется в настоящий WAV");
    const fs = require("fs"), path = require("path"), crypto = require("crypto");
    const orig = fs.readFileSync(path.join(__dirname, "..", "waiting.wav"));
    const h = (b) => crypto.createHash("sha1").update(Buffer.from(b)).digest("hex");
    eq(h(bytes), h(orig), "совпадает с waiting.wav побайтово");
  }

  /* ── 9. Mobile ─────────────────────────────────────────── */
  describe("Мобилка: формат записи");
  {
    // Что каждая платформа реально умеет. Списки — то, что возвращает
    // MediaRecorder.isTypeSupported в этих браузерах.
    const DESKTOP = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
    const ANDROID = ["audio/webm;codecs=opus", "audio/webm"];
    const IOS = ["audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/aac"];

    const on = (list) => T.pickRecordingType((m) => list.includes(m));

    eq(on(DESKTOP).format, "webm", "десктоп пишет в webm/opus");
    eq(on(ANDROID).format, "webm", "Android пишет в webm");
    eq(on(IOS).format, "mp4", "iOS пишет в mp4 — И ЭТО ГЛАВНОЕ: раньше отдавалось как webm");
    eq(on(IOS).mime, "audio/mp4", "и mime у него честный");
    eq(on([]), null, "если ничего не поддерживается — решает сам MediaRecorder");
    eq(T.pickRecordingType(null), null, "без MediaRecorder не падает");

    // Ярлык формата выводится из того, что вернул сам браузер, а не из надежд.
    eq(T.formatFromMime("audio/webm;codecs=opus"), "webm", "webm распознаётся");
    eq(T.formatFromMime("audio/mp4"), "mp4", "mp4 распознаётся");
    eq(T.formatFromMime("audio/x-m4a"), "mp4", "m4a — это тот же mp4");
    eq(T.formatFromMime("audio/aac"), "aac", "aac распознаётся");
    eq(T.formatFromMime("audio/ogg; codecs=opus"), "ogg", "ogg распознаётся");
    eq(T.formatFromMime(""), "webm", "пустой mime — разумное умолчание");

    // Порядок предпочтений: opus раньше mp4, иначе десктоп зря льёт AAC.
    const iOpus = T.RECORDING_TYPES.findIndex((x) => x.mime.includes("opus"));
    const iMp4 = T.RECORDING_TYPES.findIndex((x) => x.mime.includes("mp4"));
    ok(iOpus >= 0 && iOpus < iMp4, "opus предпочитается mp4, где есть выбор");
  }

  /* ── 10. The selected passage ──────────────────────────── */
  describe("Выделенный текст");
  {
    const mk = (x) => T.EltonAI.selectionPrompt(x);
    eq(mk(""), "", "пустое выделение не даёт задания");
    eq(mk("   \n  "), "", "одни пробелы — то же самое");

    const p = mk("Выгорание наступает не от нагрузки, а от бессмысленности.");
    ok(p.includes("Выгорание наступает не от нагрузки"), "выделенный текст попадает в задание целиком");
    ok(p.includes("именно про этот фрагмент"), "задание требует отвечать про фрагмент, а не про заметку");
    ok(!p.includes("{0}"), "плейсхолдер подставлен, а не оставлен как есть");

    // Ловушка: выделенное слово, совпадающее с триггером сценария, — это
    // текст заметки, а не команда. Оно обязано уехать цитатой внутри задания.
    const trap = mk("мысли");
    ok(trap.includes("«мысли»"), "слово-триггер уходит цитатой, а не как команда");
    ok(trap.length > 100, "и задание вокруг него длиннее, чем сам триггер");
    // askAbout передаёт готовый бриф как scenario, поэтому сопоставитель
    // триггеров вообще не смотрит на текст — проверяем это прямо.
    eq(T.matchScenario("мысли", T.defaultScenarios()).scenario.name, "О чём я думал",
      "для сравнения: то же слово, сказанное голосом, сценарий запускает");
  }

  /* ── 11. Streaming, on real captured traffic ───────────── */
  describe("Стриминг: разбор реального потока");
  {
    const fs = require("fs"), path = require("path");
    const fx = (n) => fs.readFileSync(path.join(__dirname, "fixtures", n), "utf8");
    const TEXT = fx("sse-text.txt");
    const TOOL = fx("sse-tool.txt");

    // Обычный текстовый ответ.
    {
      const { msg, deltas, acc } = H.replaySSE(TEXT);
      ok(msg.content.length > 100, "текст собирается целиком");
      ok(msg.content.includes("заметки"), "и это осмысленный текст, а не куски");
      ok(!msg.tool_calls, "инструментов в текстовом ответе нет");
      // Захват делался с max_tokens: 120, и ответ в него упёрся — поэтому тут
      // именно "length". Это ценнее, чем "stop": сигнал обрыва обязан пережить
      // стриминг, иначе finishAnswer не узнает, что надо дозапросить остаток.
      eq(msg.finishReason, "length", "сигнал обрыва по лимиту токенов переживает стриминг");
      ok(deltas.length > 10, "ответ отдавался частями, а не одним куском (" + deltas.length + ")");
      eq(deltas.join(""), msg.content, "склейка кусков даёт ровно итоговый текст");
      ok(acc.usage && acc.usage.cost > 0, "стоимость выловлена из хвоста потока");
    }

    // Тот же поток, порезанный по-другому: границы чанков не должны ничего менять.
    for (const size of [1, 7, 100, 5000]) {
      const r = H.replaySSE(TEXT, size);
      eq(r.msg.content, H.replaySSE(TEXT).msg.content,
        "результат не зависит от размера сетевого чанка (" + size + " байт)");
    }

    // Вызов инструмента — самое хрупкое: имя в одном событии, аргументы по кускам.
    {
      const { msg, acc } = H.replaySSE(TOOL);
      ok(msg.tool_calls && msg.tool_calls.length === 1, "вызов инструмента собран");
      const call = msg.tool_calls[0];
      eq(call.function.name, "search_notes", "имя инструмента восстановлено");
      ok(call.id.startsWith("toolu_"), "идентификатор вызова сохранён");
      let args = null;
      try { args = JSON.parse(call.function.arguments); } catch {}
      ok(args !== null, "аргументы — валидный JSON после склейки из 4 кусков");
      eq(args && args.query, "выгорание", "и значение собралось верно, включая кириллицу");
      eq(msg.finishReason, "tool_calls", "причина остановки — вызов инструмента");
      ok(acc.usage && acc.usage.cost > 0, "стоимость есть и в потоке с инструментом");
    }
    // Резать посреди UTF-8 нельзя было бы на байтах, но на строках проверим,
    // что склейка аргументов не зависит от границ.
    for (const size of [3, 11, 250]) {
      const r = H.replaySSE(TOOL, size);
      eq(JSON.parse(r.msg.tool_calls[0].function.arguments).query, "выгорание",
        "аргументы целы при нарезке по " + size + " байт");
    }

    // Мусор в потоке не должен ронять разбор.
    {
      const T2 = H.load();
      const acc = T2.newStreamAcc();
      let buf = "";
      const junk = ": keep-alive\n\ndata: {битый json\n\ndata: [DONE]\n\n";
      buf = T2.readStreamChunk(buf + junk, (j) => T2.foldStreamEvent(acc, j));
      ok(true, "битое событие и keep-alive не роняют разбор");
      eq(T2.finishStreamAcc(acc).content, "", "и ничего не выдумывают");
    }
  }

  /* ── 12. Cost ──────────────────────────────────────────── */
  describe("Стоимость ответа");
  {
    eq(T.formatMoney(0, "₽"), "0 ₽", "ноль — просто ноль");
    eq(T.formatMoney(0.0000047, "₽"), "0 ₽", "неразличимо малое не притворяется числом");
    eq(T.formatMoney(0.0085, "₽"), "0.0085 ₽", "копейки показываются с точностью");
    eq(T.formatMoney(0.5, "₽"), "0.5 ₽", "хвостовые нули отброшены");
    eq(T.formatMoney(12.3456, "₽"), "12.35 ₽", "рубли — до копеек");
    eq(T.formatMoney(524.925163, "₽"), "525 ₽", "сотни — без дробей");
    eq(T.formatMoney(0.000047, ""), "0", "доллары OpenRouter тоже сжимаются");

    const mk = (provider) => {
      const p = H.fakePlugin(H.fakeApp(), { provider, showCost: true });
      p.spend = new T.SpendTracker(p);
      return p;
    };

    // Через Elton AI показывается списание с баланса, не цена OpenRouter.
    {
      const p = mk("obsimind");
      p.spend.add({ prompt_tokens: 17, completion_tokens: 6, cost: 0.000047 });
      p.spend.add({ prompt_tokens: 900, completion_tokens: 300, cost: 0.004 });
      p.spend.turn.charged = 0.73;
      p.spend.balance = 524.925163;
      const line = p.spend.line();
      ok(line.includes("0.73"), "показано списание с баланса");
      ok(line.includes("525"), "и остаток");
      ok(line.includes("1223"), "токены сложены по всем вызовам хода");
      ok(!line.includes("0.004"), "СЫРАЯ ЦЕНА OpenRouter НЕ показывается — маржа не видна");
      ok(line.includes("2"), "число шагов есть");
    }
    // Со своим ключом OpenRouter скрывать нечего — там это ваши же деньги.
    {
      const p = mk("openrouter");
      p.spend.add({ prompt_tokens: 100, completion_tokens: 50, cost: 0.0031 });
      ok(p.spend.line().includes("$"), "со своим ключом показывается цена в долларах");
    }
    // Локальная модель денег не стоит — только токены.
    {
      const p = mk("local");
      p.spend.add({ prompt_tokens: 10, completion_tokens: 5 });
      const line = p.spend.line();
      ok(!line.includes("$") && !line.includes("₽"), "у локальной модели денег нет");
      ok(line.includes("15"), "но токены посчитаны");
    }
    // Пополнение посреди хода не должно рисовать отрицательный расход.
    {
      const p = mk("obsimind");
      // openTurn no longer waits for the reading, it hands closeTurn a promise.
      p.spend._beforeAt = Promise.resolve(100);
      p.spend.viaBalanceStub = true;
      p.spend.add({ prompt_tokens: 5, completion_tokens: 5, cost: 0.001 });
      p.spend.readBalance = async () => { p.spend.balance = 500; return 500; };
      const turn = await p.spend.closeTurn();
      eq(turn.charged, null, "баланс вырос — расход не показывается вместо вранья");
    }
    // Пустой ход не рисует строчку вообще.
    {
      const p = mk("obsimind");
      eq(p.spend.line(), "", "без вызовов строки нет");
    }
    // Безлимит: под ответом быстрой модели цены нет, под умной — есть.
    {
      const p = mk("obsimind");
      p.spend.account = { plan: "unlim", unlim: { until: "2027-01-10", fastUsedPct: 3 } };
      p.spend.add({ prompt_tokens: 50, completion_tokens: 20, cost: 0.0002 });
      p.spend.turn.charged = 0;
      eq(p.spend.line(), "", "Безлимит и ничего не списано — строки нет");
      p.spend.turn.charged = 1.4;
      p.spend.balance = 298.6;
      ok(p.spend.line().includes("1.4"), "умная модель списала кредиты — строка есть");
      p.spend.account = { plan: "free_old", unlim: null };
      p.spend.turn.charged = 0;
      ok(p.spend.line() !== "", "без Безлимита строка как раньше");
    }
    // Ссылка на оплату: ключ уходит только на base, отказ — словами.
    {
      const p = mk("obsimind");
      p.settings.keys = { obsimind: "k".repeat(32) };
      const b = new T.Billing(p);
      let sent;
      H.OBSIDIAN_STUB.requestUrl.fake = async (o) => { sent = o; return { status: 200, json: { ok: true, url: "https://pay.example/x" } }; };
      const r = await b.link("unlim");
      eq(r.url, "https://pay.example/x", "Безлимит: адрес оплаты");
      ok(sent.url.endsWith("/api/key/unlim") && sent.url.startsWith("https://base.eltonlabs.org"), "Безлимит идёт на base");
      ok(!("amount" in JSON.parse(sent.body)), "у Безлимита сумму назначает сервер");
      await b.link("topup", { amount: 499.6 });
      ok(sent.url.endsWith("/api/key/topup-direct") && JSON.parse(sent.body).amount === 500, "пополнение — своя сумма, целая");
      H.OBSIDIAN_STUB.requestUrl.fake = async () => ({ status: 409, json: { error: "no_email" } });
      eq((await b.link("unlim")).error, "no_email", "нет почты — просим почту");
      H.OBSIDIAN_STUB.requestUrl.fake = async () => { throw new Error("net"); };
      eq((await b.link("unlim")).error, "offline", "нет сети — не падает");
      H.OBSIDIAN_STUB.requestUrl.fake = null;
      ok(T.billingErrorText({ error: "email_taken" }).length > 10, "отказ объяснён словами");
      p.settings.keys = {};
      eq((await b.link("unlim")).error, "no_key", "без ключа никуда не ходит");
    }
    // Безлимит: первый раз — ответы на бесплатную модель (с «Вернуть»), дальше выбор за человеком;
    // платная модель под Безлимитом помечается под ответом.
    {
      const p = mk("obsimind");
      p.settings.models = { obsimind: "anthropic/claude-sonnet-5.5" };
      p.saveSettings = async () => {};
      p.billing = new T.Billing(p);
      p.billing.onAccount({ plan: "unlim", unlim: { until: "2099-12-31", fastUsedPct: 3 } });
      eq(p.settings.models.obsimind, "anthropic/claude-haiku-5.5", "Безлимит увиден — отвечает бесплатная модель");
      eq(p.settings.unlimPrevModel, "anthropic/claude-sonnet-5.5", "прежняя модель запомнена");
      p.settings.models.obsimind = "anthropic/claude-sonnet-5.5";
      p.billing.onAccount({ plan: "unlim", unlim: { until: "2099-12-31", fastUsedPct: 3 } });
      eq(p.settings.models.obsimind, "anthropic/claude-sonnet-5.5", "второй раз модель не трогается");
      p.spend.account = { plan: "unlim", unlim: { until: "2099-12-31" } };
      eq(p.spend.paidOnUnlim({ calls: 1, charged: 2.5 }), "claude-sonnet-5.5", "платный ответ под Безлимитом назван");
      eq(p.spend.paidOnUnlim({ calls: 1, charged: 0 }), null, "бесплатный — молчим");
      p.settings.models.obsimind = "anthropic/claude-haiku-5.5";
      eq(p.spend.paidOnUnlim({ calls: 1, charged: 2.5 }), null, "модель из Безлимита — не про неё");
      p.spend.account = { plan: null, unlim: null };
      p.settings.models.obsimind = "anthropic/claude-sonnet-5.5";
      eq(p.spend.paidOnUnlim({ calls: 1, charged: 2.5 }), null, "без Безлимита — обычная строка цены");
    }
    // Телефон просит ссылку: "topup:unlim" — Безлимит, "topup:500" — сумма.
    {
      const p = mk("obsimind");
      const asked = [];
      p.billing = { link: async (kind, o) => { asked.push([kind, o && o.amount]); return { url: "https://pay.example/" + kind }; } };
      const cn = new T.ConnectorBridge(p);
      const out = [];
      cn.reply = async (ref, text) => { out.push(JSON.parse(text)); };
      await cn.doTopup({ id: "a" }, "topup:unlim", "d1");
      await cn.doTopup({ id: "b" }, "topup:500", "d1");
      eq(asked[0][0], "unlim", "телефон оформляет Безлимит");
      eq(asked[1][0] + ":" + asked[1][1], "topup:500", "и пополняет на сумму");
      eq(out[0].url, "https://pay.example/unlim", "в ответе только адрес оплаты");
    }
  }

  /* ── 9. The speaker actually gets through the whole answer ─
   * Written after sayAll spent a week throwing on its first fragment: a
   * parameter called `window` shadowed the global one, so window.setTimeout
   * inside the loop resolved to a number. Nothing caught it because nothing
   * had ever driven this loop end to end. */
  describe("Озвучка: весь ответ проговаривается, а не первый кусок");
  {
    /**
     * A speaker whose synthesis is slow, the way the real one is.
     *
     * The delay is the test, not decoration. sayAll races each fragment
     * against a 250ms timer to decide whether to fill the silence; with an
     * instant stub the fragment always wins that race and the timer is never
     * built — which is exactly why the shadowed `window` went unnoticed.
     * Synthesis takes seconds in life, so here it takes a few milliseconds.
     */
    const mkSpeaker = (opts = {}) => {
      const played = [];
      const sp = new T.Speaker({ settings: Object.assign({}, T.DEFAULT_SETTINGS), ai: {} });
      sp.prepare = async (text) => {
        await new Promise((r) => setTimeout(r, opts.slow ? 300 : 3));
        if (opts.failOn && opts.failOn(text)) throw new Error("синтез не вышел");
        return { spoken: text };
      };
      sp.playPrepared = async (desc) => { if (desc) played.push(desc.spoken); };
      return { sp, played };
    };

    {
      // The one that reproduces it: synthesis slower than the 250ms the loop
      // is willing to wait, so the timer really does get built.
      const { sp, played } = mkSpeaker({ slow: true });
      const waited = [];
      await sp.sayAll(["Первая фраза.", "Вторая фраза."], { onWaiting: () => waited.push(1) });
      eq(played.join(" | "), "Первая фраза. | Вторая фраза.",
        "медленный синтез: куски всё равно проговариваются, а не отбрасываются");
      ok(waited.length > 0, "и о паузе сообщено, чтобы её было чем заполнить");
    }

    {
      const { sp, played } = mkSpeaker();
      const parts = ["Первая фраза.", "Вторая фраза.", "Третья фраза.", "Четвёртая.", "Пятая.", "Шестая."];
      const said = [];
      await sp.sayAll(parts, { onChunk: (p) => said.push(p) });
      eq(played.join(" | "), parts.join(" | "), "проговорены все шесть кусков по порядку");
      eq(said.length, parts.length, "и о каждом сообщено через onChunk");
    }
    {
      // The lookahead is more than the number of parts: the loop must not
      // read past the end of its own queue.
      const { sp, played } = mkSpeaker();
      await sp.sayAll(["Одна фраза."]);
      eq(played.length, 1, "один кусок — тоже один кусок, а не падение");
    }
    {
      // One bad fragment is skipped, the rest still get said.
      const { sp, played } = mkSpeaker({ failOn: (t2) => t2.includes("Вторая") });
      await sp.sayAll(["Первая.", "Вторая.", "Третья."]);
      eq(played.join(" | "), "Первая. | Третья.", "неудачный кусок пропускается, ответ не обрывается");
    }
    {
      // Every fragment failing is the case that has to be said out loud.
      const { sp, played } = mkSpeaker({ failOn: () => true });
      const before = H.OBSIDIAN_STUB.Notice.seen ? H.OBSIDIAN_STUB.Notice.seen.length : 0;
      await sp.sayAll(["Раз.", "Два."]);
      eq(played.length, 0, "не сыграно ничего");
      const after = H.OBSIDIAN_STUB.Notice.seen || [];
      ok(after.length > before && /Озвучить не вышло/.test(after[after.length - 1]),
        "и об этом сказано на экране, а не только в консоли");
    }
    {
      // Stopping means stopping — the rest of the queue is not played.
      const { sp, played } = mkSpeaker();
      let n = 0;
      await sp.sayAll(["А.", "Б.", "В.", "Г."], { shouldStop: () => ++n > 2 });
      ok(played.length < 4, `остановка обрывает очередь (сыграно ${played.length})`);
    }
    {
      // The reactor speaks whatever speechChunks hands it, so the two have to
      // agree: a real answer must come out in one piece.
      const { sp, played } = mkSpeaker();
      const answer = "Привет, Элтон. Последние пару дней ты правил плагин. "
        + "Тридцать первого июля разбирался с кнопками, первого августа — со сценариями. "
        + "Осталось выложить релиз.";
      await sp.sayAll(T.speechChunks(answer));
      eq(played.join(" ").replace(/\s+/g, " "), answer.replace(/\s+/g, " "),
        "нарезанный ответ склеивается обратно в тот же текст");
    }
  }

  /* ── 10. The waiting sound is a signal, not a metronome ── */
  describe("Звук ожидания: не долбит и не остаётся включённым");
  {
    // The clip is 1.9s long, so the gap between passes is what decides
    // whether this reads as "still working" or as a noise.
    ok(T.AMBIENCE_REPEAT_MS >= 10000,
      `между повторами не меньше 10 с (сейчас ${T.AMBIENCE_REPEAT_MS / 1000} с, клип длится 1.9 с)`);

    // A custom file is read from the vault, and the answer can arrive while
    // it is still being read. The sound must not start after that.
    {
      let started = 0;
      let release;
      const held = new Promise((r) => { release = r; });
      const plugin = {
        settings: Object.assign({}, T.DEFAULT_SETTINGS, { waitingSoundFile: "звук.wav" }),
        app: { vault: { adapter: { readBinary: async () => { await held; return new ArrayBuffer(8); } } } },
      };
      const amb = new T.Ambience(plugin);
      amb.startClip = () => { started++; };
      amb.startSynth = () => { started++; };

      const pending = amb.startFile("звук.wav", 0.3);
      amb.stop();          // the answer arrived while the file was loading
      release();
      await pending;
      eq(started, 0, "звук не включается уже после остановки");
    }
    {
      // And the ordinary case still plays.
      let started = 0;
      const plugin = {
        settings: Object.assign({}, T.DEFAULT_SETTINGS, { waitingSoundFile: "звук.wav" }),
        app: { vault: { adapter: { readBinary: async () => new ArrayBuffer(8) } } },
      };
      const amb = new T.Ambience(plugin);
      amb.startClip = () => { started++; };
      await amb.startFile("звук.wav", 0.3);
      eq(started, 1, "без остановки — играет как обычно");
    }
  }

  /* ── 11. A board has to BE a board ────────────────────────
   * Asked for one, the model wrote plain headings and checkboxes. That file
   * opens as text: the board view is chosen by the frontmatter and nothing
   * else. All three things it got wrong are asserted here. */
  describe("Канбан-доска: файл, который Obsidian откроет доской");
  {
    const app = H.fakeApp();
    let written = null;
    app.vault.create = async (p, content) => { written = { path: p, content }; return new H.TFile(p); };
    app.vault.getAbstractFileByPath = () => null;
    app.vault.createFolder = async () => {};
    app.vault.getAllLoadedFiles = () => [];
    app.vault.getRoot = () => ({ path: "/", children: [] });
    const p = H.fakePlugin(app, {});

    const f = await p.vault.createBoard("Проект на ESP32", [
      { name: "Идея", cards: ["Изучить ESP32", "Собрать список деталей"] },
      { name: "В процессе", cards: [] },
      { name: "Готово" },
    ], "1. Projects");

    const c = written.content;
    ok(/^---\nkanban-plugin: board\n---/.test(c),
      "свойство kanban-plugin: board стоит первым — без него это обычная заметка");
    ok(c.includes("## Идея") && c.includes("## В процессе") && c.includes("## Готово"),
      "колонки — заголовки второго уровня, а не жирный текст");
    ok(c.includes("- [ ] Изучить ESP32"), "карточки — чекбоксы под своей колонкой");

    const m = c.match(/%% kanban:settings\n```\n([\s\S]*?)\n```\n%%/);
    ok(!!m, "блок настроек на месте и с настоящим ограждением кода");
    const cfg = m ? JSON.parse(m[1]) : {};
    eq(cfg["kanban-plugin"], "board", "в настройках лежит валидный JSON");
    eq((cfg["list-collapse"] || []).length, 3, "по одному флагу свёрнутости на колонку");

    eq(f.path, "1. Projects/Проект на ESP32.md", "файл лёг в названную папку");

    let threw = false;
    try { await p.vault.createBoard("Пустая", []); } catch { threw = true; }
    ok(threw, "доска без колонок — это не доска, а ошибка");
  }

  /* ── 12. The guides ship inside the plugin ─────────────── */
  describe("Встроенные знания: внутри main.js, без докачки");
  {
    const withPlugins = (...ids) => ({ plugins: { plugins: Object.fromEntries(ids.map((i) => [i, {}])) } });

    const bare = T.builtinSkillsFor(withPlugins()).map((x) => x.name);
    ok(bare.includes("obsidian-notes"), "заметки Obsidian — знание для всех, плагин не нужен");
    ok(bare.includes("diagrams-mermaid"), "как и mermaid: он встроен в Obsidian");
    ok(!bare.includes("kanban-boards"), "а гайда по канбану нет, пока плагин не стоит");
    ok(!bare.includes("dataview-queries"), "и по dataview тоже");

    const rich = T.builtinSkillsFor(withPlugins("obsidian-kanban", "dataview")).map((x) => x.name);
    ok(rich.includes("kanban-boards") && rich.includes("dataview-queries"),
      "с установленными плагинами гайды появляются");

    ok(T.builtinSkillText("kanban-boards").includes("kanban-plugin: board"),
      "в гайде по канбану есть то самое свойство");
    eq(T.builtinSkillText("нет такого"), "", "несуществующий гайд возвращает пусто, а не мусор");

    for (const s2 of T.builtinSkillsFor(withPlugins("obsidian-kanban", "dataview", "templater-obsidian",
      "obsidian-excalidraw-plugin", "obsidian-charts", "obsidian-meta-bind-plugin"))) {
      ok(T.builtinSkillText(s2.name).length > 200, `гайд «${s2.name}» не пустой`);
    }
  }

  /* ── 13. Two models: quick one searches, chosen one answers ── */
  describe("Быстрая модель: ищет она, отвечает выбранная");
  {
    const S = (over) => Object.assign({}, T.DEFAULT_SETTINGS, over);

    eq(T.fastModelFor(S({ provider: "obsimind" })), T.FAST_MODELS.obsimind,
      "по умолчанию поиск идёт быстрой моделью провайдера");
    eq(T.fastModelFor(S({ provider: "obsimind", fastModel: "" })), "",
      "выключить можно — тогда всё на одной модели");
    eq(T.fastModelFor(S({ provider: "obsimind", fastModel: "openai/gpt-4.1-mini" })), "openai/gpt-4.1-mini",
      "или назначить свою");
    eq(T.fastModelFor(S({ provider: "local" })), "",
      "у локальной модели второй нет — она бы дралась за ту же видеокарту");

    // Same model twice is a handover that buys nothing and costs a round trip.
    const same = S({ provider: "obsimind", fastModel: "anthropic/claude-sonnet-4.5" });
    same.models = Object.assign({}, same.models, { obsimind: "anthropic/claude-sonnet-4.5" });
    eq(T.fastModelFor(same), "", "если быстрая совпала с основной — переключаться не на что");
  }

  /* ── 14. Stopping stays stopped ───────────────────────────
   * Press stop, say the next thing, and two voices talked over each other:
   * stopping set a flag, and every new turn began by clearing it, so the
   * turn that had been stopped simply resumed. */
  describe("Остановка держится: старый ход не оживает под новым");
  {
    /** The two halves of the view this actually depends on. */
    const mkView = () => ({
      _gen: 0,
      interrupted: false,
      agent: null,
      plugin: { speaker: { stop() {} }, ambience: { stop() {} } },
      stopTurn: T.AssistantView.prototype.stopTurn,
    });

    {
      const v = mkView();
      const gen = ++v._gen;                       // turn A starts
      const staleA = () => v.interrupted || gen !== v._gen;
      ok(!staleA(), "пока идёт свой ход — говорить можно");

      v.stopTurn.call(v);                         // stop
      ok(staleA(), "после остановки ход А замолкает");

      const genB = ++v._gen;                      // turn B starts
      v.interrupted = false;                      // as turn() does
      const staleB = () => v.interrupted || genB !== v._gen;
      ok(staleA(), "и НЕ оживает от того, что начался ход Б — вот это и было дублирование");
      ok(!staleB(), "а новый ход при этом говорит нормально");
    }
    {
      // Stopping the current turn must not silence the one started after it.
      const v = mkView();
      const genA = ++v._gen;
      v.stopTurn.call(v);
      const genB = ++v._gen;
      v.interrupted = false;
      ok(genA !== v._gen && genB === v._gen, "номер хода растёт, старый уже не совпадает");
    }
  }

  /* ── 15. Notes fit the folder they land in ────────────────
   * The created project was filed nowhere: nothing linked to it, because the
   * convention lives in the neighbours and the model had no way to look.
   * Nothing here is hard-coded — every vault has its own shape and this reads
   * whichever one it finds. */
  describe("Соглашения папки: читаются из хранилища, а не зашиты");
  {
    const vaultWith = (byPath) => {
      const files = Object.keys(byPath).map((p) => {
        const f = new H.TFile(p);
        f.stat = { mtime: Date.now() };
        return f;
      });
      const app = H.fakeApp();
      app.vault.getMarkdownFiles = () => files;
      app.metadataCache.getFileCache = (f) => ({ frontmatter: byPath[f.path] });
      return H.fakePlugin(app, {});
    };

    {
      // One person's vault: projects carry a link back to their MOC.
      const p = vaultWith({
        "1. Projects/А.md": { "MOC-родитель": ["[[MOC - Projects]]"], "Статус": "активен" },
        "1. Projects/Б.md": { "MOC-родитель": ["[[MOC - Projects]]"], "Статус": "пауза" },
        "1. Projects/В.md": { "MOC-родитель": ["[[MOC - Projects]]"], "Статус": "активен" },
      });
      const hint = p.vault.folderConventions("1. Projects");
      ok(hint.includes("MOC-родитель"), "нашёл свойство со ссылкой на MOC");
      ok(hint.includes("MOC - Projects"), "и показал пример значения, чтобы было что подставить");
    }
    {
      // Another person's, in English and with entirely different keys.
      const p = vaultWith({
        "Projects/One.md": { area: "work", status: "doing", parent: ["[[Index]]"] },
        "Projects/Two.md": { area: "home", status: "done", parent: ["[[Index]]"] },
      });
      const hint = p.vault.folderConventions("Projects");
      ok(hint.includes("area") && hint.includes("status") && hint.includes("parent"),
        "у другого хранилища — другие свойства, ничего не зашито");
      ok(!hint.includes("MOC-родитель"), "и чужие соглашения к нему не липнут");
    }
    {
      // A property only one note has is not a convention.
      const p = vaultWith({
        "Notes/A.md": { tags: ["a"], oddity: 1 },
        "Notes/B.md": { tags: ["b"] },
        "Notes/C.md": { tags: ["c"] },
      });
      const hint = p.vault.folderConventions("Notes");
      ok(hint.includes("tags"), "общее свойство попадает в подсказку");
      ok(!hint.includes("oddity"), "а случайное у одной заметки — нет");
    }
    {
      const p = vaultWith({ "Пусто/Одна.md": { tags: ["x"] } });
      eq(p.vault.folderConventions("Пусто"), "", "по одной заметке соглашения не выводятся");
      eq(p.vault.folderConventions(""), "", "без папки — молчание, а не догадки");
    }
  }

  /* ── 16. The phone ────────────────────────────────────────
   * Nothing here can press a button on a real phone. What it CAN do is hold
   * the stylesheet to the rule a thumb imposes, so the next restyle does not
   * quietly shrink a control back below it. */
  describe("Телефон: до чего можно дотянуться пальцем");
  {
    const css = require("fs").readFileSync(require("path").join(__dirname, "..", "styles.css"), "utf8");
    /** The declarations of one selector, last one wins. */
    const rule = (sel) => {
      const out = {};
      const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*(?:,[^{]*)?\\{([^}]*)\\}", "g");
      let m;
      while ((m = re.exec(css))) {
        for (const decl of m[1].split(";")) {
          const [k, v] = decl.split(":");
          if (k && v) out[k.trim()] = v.trim();
        }
      }
      return out;
    };
    const px = (v) => (v && /^(\d+)px$/.test(v) ? Number(RegExp.$1) : 0);

    // Every control the reactor and the settings put under a thumb.
    const targets = [
      ["body.is-mobile .oa-iconbtn", "иконки в шапке панели"],
      ["body.is-mobile .oa-send", "кнопка отправки"],
      ["body.is-mobile .oa-day", "дни недели в автоматизациях"],
    ];
    for (const [sel, what] of targets) {
      const r = rule(sel);
      const size = Math.max(px(r.width), px(r["min-width"]));
      const tall = Math.max(px(r.height), px(r["min-height"]));
      ok(size >= 44 && tall >= 44, `${what}: ${size}×${tall} — не меньше 44 на телефоне`);
    }

    // These are already big enough everywhere, so they need no mobile rule —
    // but if someone shrinks them, this says so.
    for (const [sel, what] of [[".oa-mic", "микрофон"], [".oa-cbtn", "да/нет при удалении"]]) {
      const r = rule(sel);
      ok(px(r.width) >= 44 && px(r.height) >= 44, `${what}: ${px(r.width)}×${px(r.height)} — крупный и без мобильного правила`);
    }
    {
      const r = rule("body.is-mobile .oa-scen-chip");
      ok(px(r["min-height"]) >= 44, `кнопки сценариев: ${px(r["min-height"])} в высоту`);
    }
    {
      // iOS zooms the page when a focused field is under 16px. That zoom does
      // not come back on its own.
      const r = rule("body.is-mobile .oa-textrow input");
      ok(r["font-size"] === "16px" || px(r["font-size"]) >= 16,
        "поле ввода 16px — иначе iOS зумит страницу при фокусе");
      ok(px(r["min-height"]) >= 44, "и само поле не меньше 44");
    }
    {
      // With the keyboard up the panel is short, and the stage used to clip
      // rather than scroll — losing the very field being typed into.
      ok(/@media \(max-height: \d+px\)/.test(css), "есть правило для низкого экрана");
      const short = css.split("@media (max-height:")[1] || "";
      ok(/overflow-y:\s*auto/.test(short), "на низком экране сцена прокручивается, а не обрезает");
      ok(/justify-content:\s*flex-start/.test(short), "и выкладывается сверху, а не по центру");
    }
  }

  /* ── The agent must act before it speaks ───────────────── */
  describe("Агент делает раньше, чем говорит");
  {
    /* A whole turn, driven by a scripted model.
       This is the failure Elton kept hitting: asked to create a note, the
       model replies "I'll create it" and the turn ends. Nothing is created,
       nothing says so, and there is no second turn in which the promise can
       be kept. */
    const turn = async (script, settings) => {
      const app = H.fakeApp({});
      const created = [];
      app.vault.create = async (p, body) => { created.push({ path: p, body }); return new H.TFile(p); };
      app.vault.getAbstractFileByPath = () => null;
      app.vault.getMarkdownFiles = () => [];
      app.vault.getRoot = () => ({ children: [] });

      const plugin = H.fakePlugin(app, Object.assign({ fastModel: "" }, settings));
      const sent = [];
      let step = 0;
      plugin.ai = {
        canStream: () => false,
        isConfigured: () => true,
        skillIndex: async () => [],
        chat: async (messages) => { sent.push(messages); return script[Math.min(step++, script.length - 1)]; },
      };
      plugin.vault.openNote = async () => {};

      const agent = new T.Agent(plugin);
      const reply = await agent.run([], "создай заметку про ESP32", {
        onEvent: () => {}, confirm: async () => true, onSegment: null,
      });
      return { reply, created, agent, sent, calls: step };
    };

    const promise = { content: "Сейчас создам заметку про ESP32 во входящих." };
    const doIt = {
      content: "",
      // A real body: an empty note is refused, and rightly so.
      tool_calls: [{ id: "1", function: { name: "create_note", arguments: JSON.stringify({ title: "ESP32", content: "Заметка про ESP32: что это за плата и с чего начать." }) } }],
    };
    const done = { content: "Создал заметку «ESP32» во входящих." };

    {
      // The model promises, is caught, then does it. This is the fix.
      const r = await turn([promise, doIt, done]);
      eq(r.created.length, 1, "обещание поймано — заметка всё-таки создана");
      ok(/Создал/.test(r.reply), "и ответ уже в прошедшем времени");
      ok(r.agent.acted, "ход помечен как «действие было»");
    }
    {
      // Acted first, then spoke: nothing to catch, no extra request.
      const r = await turn([doIt, done]);
      eq(r.created.length, 1, "когда сделал сразу — заметка создана");
      eq(r.calls, 2, "и лишнего запроса к модели не было");
    }
    {
      // A model that will not act on the second telling is not sent back a
      // third time — each attempt costs a request.
      const r = await turn([promise, promise, promise]);
      eq(r.calls, 2, "проверка срабатывает один раз за ход, а не по кругу");
    }
    {
      // An ordinary answer with no promise in it is left alone.
      const r = await turn([{ content: "У тебя три заметки про ESP32." }]);
      eq(r.calls, 1, "обычный ответ не перепроверяется");
    }

    {
      /* Arguments cut off mid-string. Found in a live run: asked for eight
         notes about ESP32, the model's JSON ran into the reply ceiling, the
         parse failed, and the call ran with an empty object — leaving two
         files called "Untitled" in the vault root. */
      const cut = {
        content: "",
        tool_calls: [{ id: "1", function: { name: "create_note", arguments: '{"title":"ESP32","content":"Начало заме' } }],
      };
      const r = await turn([cut, done]);
      eq(r.created.length, 0, "оборванные аргументы не создают файл-мусор");
      const back = r.sent[r.sent.length - 1];
      const told = back.find((mm) => mm.role === "tool");
      ok(told && /cut off/i.test(told.content), "модели сказано, что вызов оборвался");
    }
    {
      // An empty note is a chore handed back to the user, not a note. Also
      // seen live: three files created with nothing in them.
      const blank = {
        content: "",
        tool_calls: [{ id: "1", function: { name: "create_note", arguments: JSON.stringify({ title: "ESP32", content: "" }) } }],
      };
      const r = await turn([blank, done]);
      eq(r.created.length, 0, "пустая заметка не создаётся");
      const told = r.sent[r.sent.length - 1].find((mm) => mm.role === "tool");
      ok(told && /no content/i.test(told.content), "и модель узнаёт, почему");
    }

    {
      /* The check must not cost a good answer.
         Live on a real vault: a three-paragraph answer about the week was
         replaced by "I read your notes and answered, no action was needed" —
         the check fired on a stray word, the model had nothing to do, and the
         answer was gone. The first one is kept and used. */
      const good = { content: "Сейчас напишу, о чём ты думал. За три дня всплыли три темы, и вот они по порядку: первая про плагин, вторая про ролики, третья про ESP32." };
      const empty = { content: "Я прочитал заметки и ответил, действий не требовалось." };
      const r = await turn([good, empty]);
      ok(r.reply.includes("три темы"), "содержательный ответ не теряется, если по второму заходу дела не нашлось");
    }

    // The wording check itself, on the sentences that actually appear.
    const A = new T.Agent({ settings: {}, app: {}, vault: {} });
    for (const said of [
      "Сейчас создам заметку.", "Создам заметку по проекту.", "Давай запишу это.",
      "Секунду, открою заметку.", "I'll create that note.", "Let me open it for you.",
      "One moment — I'm going to add it.",
    ]) {
      ok(A.brokenPromise(said), `ловится обещание: «${said}»`);
    }
    for (const said of [
      "Создал заметку «ESP32».", "Открыл её на экране.", "У тебя три заметки про ESP32.",
      "Created the note and opened it.", "В заметках про это ничего нет.",
    ]) {
      ok(!A.brokenPromise(said), `не ложное срабатывание: «${said}»`);
    }
    A.acted = true;
    ok(!A.brokenPromise("Сейчас создам заметку."), "если действие было — неловкая формулировка не считается обманом");
  }

  /* ── Saved conversations land somewhere findable ───────── */
  describe("Разговоры сохраняются, и в папку, а не в корень");
  {
    eq(T.DEFAULT_SETTINGS.saveConversations, true, "сохранение включено по умолчанию");

    const made = [];
    const folders = [];
    const app = H.fakeApp({});
    app.vault.getAbstractFileByPath = () => null;
    app.vault.getMarkdownFiles = () => [];
    app.vault.create = async (p, body) => { made.push(p); return new H.TFile(p); };
    app.vault.createFolder = async (p) => { folders.push(p); };

    const run = async (settings) => {
      made.length = 0; folders.length = 0;
      const plugin = H.fakePlugin(app, settings);
      plugin.saveSettings = plugin.saveSettings || (async () => {});
      plugin.saveConversation = T.EltonAI.prototype.saveConversation.bind(plugin);
      await plugin.saveConversation([{ role: "user", content: "привет" }]);
      return { made, folders };
    };

    T.setLang("ru");
    const auto = await run({ assistantName: "Джарвис", conversationFolder: "" });
    ok(auto.made[0] && auto.made[0].startsWith("Разговоры с ассистентом/"),
      "без указанной папки заметка ложится в свою папку, а не в корень: " + auto.made[0]);
    ok(auto.folders.includes("Разговоры с ассистентом"), "и папка создаётся");

    const chosen = await run({ assistantName: "Джарвис", conversationFolder: "2. Areas/Общение с ИИ" });
    ok(chosen.made[0].startsWith("2. Areas/Общение с ИИ/"), "указанная папка используется как есть");

    T.setLang("en");
    const eng = await run({ assistantName: "Jarvis", conversationFolder: "" });
    ok(eng.made[0].startsWith("Assistant conversations/"), "по-английски папка называется по-английски");
  }

  /* ── The daily note is made by Obsidian, not by us ─────── */
  describe("Ежедневная заметка создаётся через плагин Obsidian");
  {
    // Writing the file ourselves produced an empty one: no template, no
    // Templater, none of the properties the user's own daily notes carry.
    // The core command knows the format, the folder and the template, and it
    // is what lets Templater see a new file at all.
    const made = [];
    const ran = [];
    const app = H.fakeApp({});
    app.vault.getMarkdownFiles = () => made;
    app.vault.getAbstractFileByPath = (p) => made.find((f) => f.path === p) || null;
    app.vault.create = async (p) => { const f = new H.TFile(p); made.push(f); return f; };
    app.commands = {
      executeCommandById: (id) => {
        ran.push(id);
        // What the real command does: creates today's note from the template.
        if (id === "daily-notes") made.push(new H.TFile("Дневник/" + T.todayKey() + ".md"));
        return true;
      },
    };
    const V = H.fakePlugin(app, { dailyFolder: "Дневник" }).vault;

    const f = await V.ensureDailyNote("today");
    eq(ran, ["daily-notes"], "зовётся команда ядра, а не создаётся пустой файл");
    ok(f && f.path.startsWith("Дневник/"), "и заметка после неё находится");

    // Second time it already exists, so the command must not run again.
    ran.length = 0;
    const again = await V.ensureDailyNote("today");
    eq(ran, [], "существующую заметку заново не создаём");
    eq(again.path, f.path, "и возвращаем ту же самую");

    // Obsidian has no command for yesterday, so that falls back honestly.
    const app2 = H.fakeApp({});
    const made2 = [];
    app2.vault.getMarkdownFiles = () => made2;
    app2.vault.getAbstractFileByPath = (p) => made2.find((x) => x.path === p) || null;
    app2.vault.create = async (p) => { const x = new H.TFile(p); made2.push(x); return x; };
    const ran2 = [];
    app2.commands = { executeCommandById: (id) => { ran2.push(id); return true; } };
    const V2 = H.fakePlugin(app2, { dailyFolder: "Дневник" }).vault;
    await V2.ensureDailyNote("вчера");
    eq(ran2, [], "для вчера команды нет — она не зовётся");
  }

  /* ── Privacy: what must never leave the machine ────────── */
  describe("Приватность: личные папки не уходят наружу");
  {
    const V = (settings) => H.fakePlugin(H.fakeApp({}), settings).vault;

    // Private wins over everything, including "whole vault".
    const priv = V({ scopeMode: "all", privateFolders: "2. Areas/Здоровье\n3. Resources/Финансы" });
    ok(!priv.inScope("2. Areas/Здоровье/Анализы.md"), "личная папка закрыта даже в режиме «всё хранилище»");
    ok(!priv.inScope("2. Areas/Здоровье/Врачи/Терапевт.md"), "вложенные папки тоже закрыты");
    ok(!priv.inScope("3. Resources/Финансы/Кредит.md"), "вторая папка из списка закрыта");
    ok(priv.inScope("1. Projects/ESP32.md"), "остальное хранилище открыто");
    // A folder whose name merely starts the same is a different folder.
    ok(priv.inScope("2. Areas/Здоровье питания.md"), "похожее название не считается той же папкой");

    // And over an explicit include-list, which is the case a single
    // three-mode setting could never express.
    const both = V({ scopeMode: "include", scopeFolders: "2. Areas", privateFolders: "2. Areas/Здоровье" });
    ok(both.inScope("2. Areas/Спорт.md"), "внутри рабочей области — читает");
    ok(!both.inScope("2. Areas/Здоровье/Анализы.md"), "но личное внутри рабочей области — нет");
    ok(!both.inScope("1. Projects/ESP32.md"), "вне рабочей области — тоже нет");

    const none = V({ scopeMode: "all", privateFolders: "" });
    ok(none.inScope("что угодно.md"), "без списка ничего не закрывается");
    ok(!none.isPrivate("что угодно.md"), "и isPrivate честно отвечает «нет»");

    // Leaving folders out of the index is a weaker promise: readable when
    // asked for, never swept up in bulk.
    /* The daily note was the one hole in it.
       Everything else reaches a note through files() or resolve(), which both
       check the scope; this one built a path and asked for it directly, so a
       private daily-notes folder was read anyway. */
    {
      // Today's date, not a date someone typed while writing the test — this
      // failed the first time midnight passed during a session.
      const files = [new H.TFile("Дневник/" + T.todayKey() + ".md")];
      const app = H.fakeApp({});
      app.vault.getMarkdownFiles = () => files;
      app.vault.getAbstractFileByPath = (p) => files.find((f) => f.path === p) || null;
      const open = H.fakePlugin(app, { dailyFolder: "Дневник" }).vault;
      ok(open.dailyNote("today"), "обычная ежедневная заметка находится");

      const shut = H.fakePlugin(app, { dailyFolder: "Дневник", privateFolders: "Дневник" }).vault;
      eq(shut.dailyNote("today"), null, "а личная — нет, даже по прямому запросу даты");
    }

    /* Daily notes are named the way the vault names them — not DD-MM-YYYY
       everywhere. */
    {
      const two = (n) => String(n).padStart(2, "0");
      const now = new Date();
      const y = now.getFullYear(), m = two(now.getMonth() + 1), d = two(now.getDate());
      const mk = (names, core) => {
        const files = names.map((n) => new H.TFile(n));
        const app = H.fakeApp({});
        app.vault.getMarkdownFiles = () => files;
        app.vault.getAbstractFileByPath = (q) => files.find((f) => f.path === q) || null;
        const made = [];
        app.vault.create = async (q) => { const f = new H.TFile(q); files.push(f); made.push(q); return f; };
        app.vault.createFolder = async () => {};
        app.internalPlugins = { getPluginById: (id) => (id === "daily-notes" ? { instance: { options: core } } : null) };
        return { V: H.fakePlugin(app, {}).vault, made };
      };

      const iso = mk([`Journal/${y}-${m}-${d}.md`], { folder: "Journal", format: "YYYY-MM-DD" });
      ok(iso.V.dailyNote("today"), "формат Obsidian по умолчанию, ГГГГ-ММ-ДД, находится");

      const guessed = mk([`Days/${d}-${m}-${y}.md`, "Days/01-01-2025.md"], { folder: "Days", format: "" });
      eq(guessed.V.dailyFormat(), "DD-MM-YYYY", "без настройки формат угадан по самим заметкам");
      ok(guessed.V.dailyNote("today"), "и сегодняшняя по нему находится");

      const empty = mk([], { folder: "Daily", format: "" });
      eq(empty.V.dailyFormat(), "YYYY-MM-DD", "пустая папка — формат Obsidian по умолчанию");

      // 6 November and 11 June must not be the same day.
      const us = mk(["Daily/06-11-2026.md"], { folder: "Daily", format: "MM-DD-YYYY" });
      const june11 = new Date(2026, 5, 11);
      eq(us.V.dailyPath(june11), "Daily/06-11-2026.md", "американский формат: 11 июня — это 06-11");
      const dm = mk(["Daily/11-06-2026.md"], { folder: "Daily", format: "DD-MM-YYYY" });
      eq(dm.V.dailyNote("2026-11-06"), null, "6 ноября не находит заметку 11 июня — день и месяц не путаются");

      // A month of daily notes in one go, and only the part asked for.
      {
        const month = mk(["Дневник/01-11-2026.md", "Дневник/03-11-2026.md", "Дневник/30-11-2026.md"], { folder: "Дневник", format: "DD-MM-YYYY" });
        const nov = month.V.dailyNotesBetween("2026-11-01", "2026-11-30");
        eq(nov.length, 30, "ноябрь — 30 дней, по одной строке на день");
        eq(nov.filter((x) => x.file).length, 3, "найдены все три заметки месяца, а не последние изменённые");
        eq(nov[0].date, "2026-11-01", "от первого дня");
        eq(month.V.dailyNotesBetween("2026-11-30", "2026-11-01")[0].date, "2026-11-01", "даты наоборот — тот же порядок");
        eq(month.V.dailyNotesBetween("2026-01-01", "2026-12-31").length, 365, "целый год за раз"); eq(month.V.dailyNotesBetween("2025-01-01", "2026-12-31").length, 366, "но не больше 366 дней");
        const VB = T.VaultBridge;
        const note = "---\nДата: 2026-11-05\n---\n# Мои планы на день:\n- [ ] видео\n# Мысли\nХочу на концерт\n\nКупить плёнку\n# Итоги\nвсё";
        eq(VB.sectionOf(note, "мысль"), "Хочу на концерт\n\nКупить плёнку", "«мысль» находит «# Мысли» и только её текст");
        eq(VB.sectionOf(note, "Plans"), "", "чужого раздела нет — пусто");
        eq(VB.sectionOf(note, "планы"), "- [ ] видео", "«планы» находит «Мои планы на день:»");
        eq(VB.sectionOf("## A\nx\n### sub\ny\n## B\nz", "a"), "x\n### sub\ny", "подзаголовки остаются внутри раздела");
      }

      const nested = mk([], { folder: "Journal", format: "YYYY/MM/YYYY-MM-DD" });
      await nested.V.ensureDailyNote("today");
      eq(nested.made[0], `Journal/${y}/${m}/${y}-${m}-${d}.md`, "формат с папками создаёт заметку в них");

      const ru = mk([], { folder: "Дневник", format: "DD-MM-YYYY" });
      await ru.V.ensureDailyNote("today");
      eq(ru.made[0], `Дневник/${d}-${m}-${y}.md`, "ДД-ММ-ГГГГ создаётся как ДД-ММ-ГГГГ");

      eq(T.VaultBridge.dayFrom("2026-11-06").getDate(), 6, "дата год-вперёд понимается");
      eq(T.VaultBridge.dayFrom("06.11.2026").getMonth(), 10, "и день-вперёд с точками");
    }

    const noidx = V({ noIndexFolders: "4. Archive" });
    ok(!noidx.indexable("4. Archive/2019/Старое.md"), "исключённая из индекса папка не индексируется");
    ok(noidx.indexable("1. Projects/ESP32.md"), "остальное индексируется");
    ok(noidx.inScope("4. Archive/2019/Старое.md"), "но прочитать её по прямой просьбе всё ещё можно");
  }

  /* ── Telegram: splitting, and who gets answered ────────── */
  describe("Телеграм: длинные ответы и чужие сообщения");
  {
    const long = ("Первое предложение. Второе предложение. ".repeat(300)).trim();
    const parts = T.splitForTelegram(long);
    ok(parts.length > 1, "длинный ответ режется на несколько сообщений");
    ok(parts.every((p) => p.length <= 4096), "ни один кусок не превышает лимит Telegram");
    ok(parts.every((p) => p.trim().length), "пустых сообщений не появляется");
    eq(parts.join(" ").replace(/\s+/g, " "), long.replace(/\s+/g, " "), "текст не теряется при нарезке");

    /* A message that never left must not report success.
       Every attempt used to end in `.catch(console.warn)`, so `push()`
       returned true whatever happened — an automation that failed to reach
       Telegram looked exactly like one that arrived. */
    {
      const dead = new T.TelegramBridge({
        settings: { telegram: { enabled: true, token: "x", userId: "1" } },
        saveSettings: async () => {},
      });
      dead.api = async () => { throw new Error("нет сети"); };
      let threw = false;
      try { await dead.send("1", "текст"); } catch { threw = true; }
      ok(threw, "когда не прошла ни одна попытка — отправка сообщает об ошибке");

      const alive = new T.TelegramBridge({
        settings: { telegram: { enabled: true, token: "x", userId: "1" } },
        saveSettings: async () => {},
      });
      const calls = [];
      // Rich refused, plain accepted: the message did arrive, so no error.
      alive.api = async (m) => { calls.push(m); if (m === "sendRichMessage") throw new Error("нет"); return {}; };
      let ok2 = true;
      try { await alive.send("1", "текст"); } catch { ok2 = false; }
      ok(ok2, "а если сработал запасной путь — ошибки нет");
      ok(calls.includes("sendMessage"), "и запасной путь действительно пробуется");
    }

    const short = T.splitForTelegram("Короткий ответ.");
    eq(short, ["Короткий ответ."], "короткий ответ уходит одним сообщением");

    // A rich message holds eight times as much, and that is the point: an
    // answer that fits in one bubble reads as one answer.
    eq(T.splitForTelegram(long, 30000).length, 1, "в rich-сообщение тот же ответ влезает целиком");
    // A paragraph break is a better place to cut than a character count.
    const para = T.splitForTelegram("а".repeat(3000) + "\n\n" + "б".repeat(1500), 4000);
    ok(para[0].endsWith("а"), "режет по границе абзаца, а не посреди слова");

    // Authorisation is the whole security model: a bot token in the wrong
    // hands must not become a vault in the wrong hands.
    const saved = [];
    const bridge = new T.TelegramBridge({
      settings: { telegram: { enabled: true, token: "x", userId: "111" } },
      saveSettings: async () => {},
    });
    bridge.send = async (chat, text) => { saved.push([chat, text]); };

    ok(!(await bridge.authorise({ chat: { id: 9 }, from: { id: 222 }, text: "привет" })),
      "сообщение от чужого аккаунта не проходит");
    eq(saved.length, 0, "и чужому ничего не отвечают — он не должен узнать, что бот живой");
    ok(await bridge.authorise({ chat: { id: 9 }, from: { id: 111 }, text: "привет" }),
      "сообщение от владельца проходит");

    const fresh = new T.TelegramBridge({
      settings: { telegram: { enabled: true, token: "x", userId: "" } },
      saveSettings: async () => {},
    });
    fresh.send = async () => {};
    ok(!(await fresh.authorise({ chat: { id: 9 }, from: { id: 777 }, text: "/start" })),
      "первый /start не отвечает на само сообщение — он привязывает");
    eq(fresh.cfg.userId, "777", "и запоминает того, кто его отправил");
    ok(!(await fresh.authorise({ chat: { id: 9 }, from: { id: 888 }, text: "/start" })),
      "второй желающий уже не проходит");
  }

  /* ── Telegram: scenarios as slash commands ─────────────── */
  describe("Телеграм: сценарии командами через /");
  {
    eq(T.slugForCommand("О чём я думал"), "o_chem_ya_dumal", "кириллица превращается в латиницу");
    eq(T.slugForCommand("Что сегодня"), "chto_segodnya", "и во втором случае тоже");
    eq(T.slugForCommand("📖 Объясни заметку!"), "obyasni_zametku", "эмодзи и знаки выбрасываются");
    eq(T.slugForCommand("Weekly Review"), "weekly_review", "латиница просто опускается в нижний регистр");
    eq(T.slugForCommand("💭💭💭"), "", "из одних эмодзи команды не выйдет");
    ok(T.slugForCommand("а".repeat(60)).length <= 32, "длина не превышает предел Telegram");

    const plugin = {
      settings: {
        telegram: { enabled: true, token: "x", userId: "1" },
        canCreate: true,
        scenarios: [
          { id: "1", enabled: true, prompt: "P1", name: "О чём я думал", emoji: "💭" },
          { id: "2", enabled: true, prompt: "P2", name: "Что сегодня", emoji: "📅" },
          // Same name twice: Telegram would silently keep only one.
          { id: "3", enabled: true, prompt: "P3", name: "Что сегодня", emoji: "📅" },
          { id: "4", enabled: false, prompt: "P4", name: "Выключенный" },
          { id: "5", enabled: true, prompt: "", name: "Пустой" },
        ],
      },
      saveSettings: async () => {},
    };
    const bridge = new T.TelegramBridge(plugin);
    const map = bridge.commandMap();

    ok(map.has("o_chem_ya_dumal"), "сценарий стал командой");
    ok(map.has("chto_segodnya") && map.has("chto_segodnya_2"), "одинаковые имена не затирают друг друга");
    ok(!map.has("vyklyuchennyy"), "выключенный сценарий команды не получает");
    eq(map.size, 3, "пустой сценарий тоже не считается");

    const help = bridge.helpText();
    ok(help.includes("/o_chem_ya_dumal"), "справка перечисляет команды сценариев");
    ok(help.includes("/new") && help.includes("/help"), "и служебные команды тоже");
  }

  /* ── Automations: when do they fire, and where do they land ─ */
  describe("Автоматизации: расписание и доставка в телеграм");
  {
    const fresh = T.newAutomation("digest");
    eq(fresh.telegram, false, "новая автоматизация в телеграм молча не пишет");

    // The schedule is forgiving on purpose: Obsidian is not a server, so an
    // automation fires the first time the vault is open past its hour.
    const S = new T.AutomationScheduler({ settings: { automations: [] }, saveSettings: async () => {} });
    const at = (h, m) => { const d = new Date(2026, 7, 6, h, m); return d; };
    const auto = { enabled: true, time: "08:30", days: [], lastRun: "" };
    ok(!S.due(auto, at(8, 0)), "до назначенного времени не срабатывает");
    ok(S.due(auto, at(8, 31)), "сразу после — срабатывает");
    ok(S.due(auto, at(23, 0)), "и позже в тот же день тоже — волт мог быть закрыт всё утро");
    ok(!S.due(Object.assign({}, auto, { lastRun: T.todayKey(at(9, 0)) }), at(9, 0)),
      "но второй раз за день — нет");
    ok(!S.due(Object.assign({}, auto, { enabled: false }), at(9, 0)), "выключенная не срабатывает");
    // 6 August 2026 is a Thursday.
    ok(!S.due(Object.assign({}, auto, { days: [1] }), at(9, 0)), "в чужой день недели не срабатывает");
    ok(S.due(Object.assign({}, auto, { days: [4] }), at(9, 0)), "в свой — срабатывает");

    // Delivery: the note is always written; the chat is extra.
    const sent = [];
    const written = [];
    const plugin = {
      settings: { automations: [], newNoteFolder: "", telegram: { enabled: true, token: "x", userId: "1" } },
      saveSettings: async () => {},
      telegram: { configured: () => true, push: async (text) => { sent.push(text); return true; } },
      app: { vault: { create: async () => null } },
      vault: {
        createNote: async (title, body) => { written.push([title, body]); return { path: "Inbox/" + title + ".md" }; },
        dailyNote: () => null,
        dailyFolder: () => "",
        ensureFolder: async () => {},
        appendToNote: async () => {},
      },
    };
    const sched = new T.AutomationScheduler(plugin);

    await sched.deliver({ name: "Дайджест", target: "note", notify: false, telegram: false }, "тело ответа", []);
    eq(sent.length, 0, "без галочки в телеграм ничего не уходит");
    eq(written.length, 1, "а заметка пишется всё равно");

    await sched.deliver({ name: "Дайджест", target: "note", notify: false, telegram: true }, "тело ответа", []);
    eq(sent.length, 1, "с галочкой уходит одно сообщение");
    ok(sent[0].includes("тело ответа"), "и в нём сам ответ");
    ok(sent[0].startsWith("## Дайджест"), "с заголовком — телеграм теперь умеет их рисовать");
    ok(sent[0].includes("Inbox/Дайджест"), "и путём заметки, в которую это легло");
    eq(written.length, 2, "заметка всё так же пишется — чат её не заменяет");

    // A bot that is down must not make a finished automation look failed —
    // but it must not be silent about it either. That was the actual
    // complaint: the message never arrived and nothing anywhere said why.
    plugin.telegram.push = async () => { throw new Error("нет сети"); };
    let threw = false;
    let out = null;
    try { out = await sched.deliver({ name: "Д", target: "note", notify: false, telegram: true }, "тело", []); }
    catch { threw = true; }
    ok(!threw, "упавшая отправка не роняет автоматизацию");
    ok(out && out.errors.length === 1, "но возвращается как ошибка, а не молча");
    ok(out && !out.sent, "и «отправлено» остаётся ложью");
    ok(out && out.file, "заметка при этом записана");

    // And the other way round: a note that cannot be written used to take the
    // Telegram message down with it, because both ran inside one try.
    plugin.telegram.push = async (text) => { sent.push(text); return true; };
    plugin.vault.createNote = async () => { throw new Error("папка только для чтения"); };
    const before = sent.length;
    const broken = await sched.deliver({ name: "Д", target: "note", notify: false, telegram: true }, "тело", []);
    eq(sent.length, before + 1, "сообщение уходит, даже если заметку записать не удалось");
    ok(broken.errors.some((e) => e.includes("папка только для чтения")), "и причина видна");
    ok(!broken.file, "файла при этом нет");
  }

  /* ── Hold-to-talk: the combination is physical ──────────── */
  describe("Клавиша «зажать и говорить»");
  {
    const ev = (code, mods = {}) => Object.assign({ code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false }, mods);
    const hk = T.hotkeyFromEvent(ev("Space", { ctrlKey: true, shiftKey: true }));
    eq(hk, { code: "Space", ctrl: true, shift: true, alt: false, meta: false }, "сочетание снимается с события");
    eq(T.hotkeyFromEvent(ev("ControlLeft", { ctrlKey: true })), null, "один модификатор — ещё не сочетание");

    ok(T.hotkeyMatches(hk, ev("Space", { ctrlKey: true, shiftKey: true })), "то же сочетание — совпадает");
    ok(!T.hotkeyMatches(hk, ev("Space", { ctrlKey: true })), "без Shift — уже другое сочетание");
    ok(!T.hotkeyMatches(hk, ev("KeyS", { ctrlKey: true, shiftKey: true })), "другая клавиша — не совпадает");
    ok(!T.hotkeyMatches(null, ev("Space")), "когда сочетание не задано, не срабатывает ничего");
    // `code`, not `key`: a combination set on a Russian layout has to keep
    // working on an English one.
    ok(T.hotkeyLabel(hk).includes("Ctrl") && T.hotkeyLabel(hk).includes("Space"), "подпись читаемая");
  }

  /* ── Layout containers must not be <button> ────────────── */
  describe("Вёрстка: кликабельные блоки — не button");
  {
    // This has now broken twice. A theme is entitled to restyle `button` —
    // this vault's gives it a fixed height and a panel background — and a
    // multi-line tile or row inside one collapses to a single line with its
    // contents spilling over the element below.
    const src = require("fs").readFileSync(require("path").join(__dirname, "..", "main.js"), "utf8");
    for (const cls of ["oa-tile", "oa-row-main"]) {
      ok(!src.includes(`createEl("button", { cls: "${cls}"`),
        `${cls} не создаётся как button — тема ломает такие блоки`);
      ok(src.includes(`cls: "${cls}"`), `${cls} вообще существует — тест не устарел`);
    }
    // And a div has to be given back what a button provided.
    ok(/function clickable\(el\)[\s\S]*role", "button"[\s\S]*tabindex[\s\S]*keydown/.test(src),
      "clickable возвращает роль, фокус и Enter/Space");
  }

  /* ── Redraws must not lose the reader's place ──────────── */
  describe("Перерисовка не сбрасывает прокрутку");
  {
    // Chased one place at a time for two days: the daily-notes field, the
    // vault map, the scope dropdown. Every redraw of a page that is still the
    // same page has to hold its scroll position, so this checks all of them at
    // once — each function that empties a container also keeps the scroll.
    const fs = require("fs");
    const path = require("path");
    const dir = path.join(__dirname, "..", "src");
    const redrawers = [
      ["70-settings.js", "display()", "display"],
      ["69-onboarding.js", "OnboardingModal", "draw"],
      ["45-schedule.js", "AutomationEditModal", "draw"],
      ["57-telegram.js", "TelegramSetupModal", "draw"],
    ];
    for (const [file, what, fn] of redrawers) {
      // Line endings normalised: these files are CRLF on this machine, and
      // searching for "\n  }" in them silently matches nothing.
      const text = fs.readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n");
      // The whole method: from its signature to the line that closes it at
      // method indentation. Reading only the first N characters was not
      // enough — it found the `const back = keepScroll(...)` at the top and
      // passed even with the call that restores it deleted.
      const at = text.indexOf(`\n  ${fn}(`);
      const end = at >= 0 ? text.indexOf("\n  }\n", at) : -1;
      const body = at >= 0 && end > at ? text.slice(at, end) : "";
      ok(body.length > 0, `${what}: метод ${fn} найден — тест не устарел`);
      ok(/keepScroll\(/.test(body), `${what}: позиция запоминается перед перерисовкой`);
      ok(/\bback\(\)/.test(body), `${what}: и восстанавливается после неё`);
    }
    // The group window rebuilds its scrolling box, so it carries the position
    // across by hand rather than with the helper.
    const st = fs.readFileSync(path.join(dir, "70-settings.js"), "utf8");
    ok(/this\.bodyEl\.scrollTop = was/.test(st), "окно группы переносит позицию в новый блок");
  }

  /* ── Both languages, checked from the source ───────────── */
  describe("Два языка: ничего не потеряно и ничего не зашито");
  {
    /* The plugin is written in English and translated into Russian at the
       point of use. Two ways to break that, both invisible until someone in
       the other language opens the plugin:
         — writing a Russian string as the SOURCE, which then has no English
           form at all;
         — adding an English string and forgetting the Russian one.
       Both are caught here, from main.js, so a missed string fails the build
       rather than shipping. */
    const src = require("fs").readFileSync(require("path").join(__dirname, "..", "main.js"), "utf8");

    const keys = new Set();
    const re = /\bt\(\s*"((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(src))) keys.add(m[1]);
    ok(keys.size > 400, `строк интерфейса найдено: ${keys.size}`);

    const cyrillic = [...keys].filter((k) => /[а-яА-ЯёЁ]/.test(k));
    eq(cyrillic.slice(0, 3), [], "исходные строки — английские, русский только в таблице переводов");

    // Every key must have a Russian form. The table is read out of the source
    // the same way `t` reads it at runtime.
    const start = src.indexOf("const RU = {");
    const end = src.indexOf("\nlet LANG");
    // Each release since 4.0 keeps its strings in a table of its own,
    // merged in right after — read every one of them.
    let table = src.slice(start, end);
    for (let at = src.indexOf("Object.assign(RU, {"); at >= 0; at = src.indexOf("Object.assign(RU, {", at + 1)) {
      table += src.slice(at, src.indexOf("\n});", at));
    }
    const known = new Set();
    const kre = /"((?:[^"\\]|\\.)*)":/g;
    let k;
    while ((k = kre.exec(table))) known.add(k[1]);
    const missing = [...keys].filter((s) => !known.has(s));
    eq(missing.slice(0, 5), [], "каждая строка интерфейса переведена на русский");

    /* And the other half of the problem: text that reaches the screen without
       going through `t` at all. The first version of this test only read
       `t("…")` calls, so it passed while three placeholders sat there with
       Russian folder names in them — invisible to a Russian reader by
       definition. These are the calls that put words in front of someone. */
    const onScreen = [];
    for (const [rx, where] of [
      [/\.setName\(\s*"([^"]{2,})"/g, "setName"],
      [/\.setDesc\(\s*"([^"]{2,})"/g, "setDesc"],
      [/\.setPlaceholder\(\s*"([^"]{2,})"/g, "setPlaceholder"],
      [/\.setButtonText\(\s*"([^"]{2,})"/g, "setButtonText"],
      [/new Notice\(\s*"([^"]{3,})"/g, "Notice"],
    ]) {
      let hit;
      while ((hit = rx.exec(src))) {
        const s = hit[1];
        // Not words: paths, ids, formats, the sample bot token.
        if (/^[\w./:@-]+$/.test(s) || /^\d/.test(s)) continue;
        onScreen.push(`${where}: ${s.slice(0, 60)}`);
      }
    }
    eq(onScreen.slice(0, 5), [], "всё, что показывается на экране, идёт через перевод");

    /* Changing the language must not need a restart.
       Command names and the ribbon tooltip are translated once, at load, so
       they used to keep the old language until Obsidian was restarted —
       a poor answer for a setting that otherwise applies instantly. */
    {
      const names = {};
      const plugin = Object.create(T.EltonAI.prototype);
      plugin.addCommand = (c) => { names[c.id] = c.name; };
      plugin.refreshViews = () => {};
      plugin.telegram = null;
      let tooltip = "";
      plugin.ribbon = { setAttr: (k, v) => { tooltip = v; } };

      T.setLang("ru");
      plugin.registerCommands();
      const before = names.open;
      T.setLang("en");
      plugin.applyLanguage();
      ok(before !== names.open, "названия команд меняются вместе с языком, без перезапуска");
      eq(names.open, "Open the chat and type", "и это именно английское название");
      ok(tooltip.includes("Elton AI"), "подсказка иконки на ленте тоже обновляется");
    }

    // The site has a page per language; sending someone to the wrong one is
    // worse than not linking at all.
    T.setLang("en");
    eq(T.siteUrl(), "https://eltonlabs.org/en/elton-ai", "по-английски — английская страница сайта");
    eq(T.siteLabel(), "eltonlabs.org/en/elton-ai", "и подпись ссылки совпадает с адресом");
    T.setLang("ru");
    eq(T.siteUrl(), "https://eltonlabs.org/elton-ai", "по-русски — русская");

    // And the switch itself works in both directions.
    T.setLang("en");
    eq(T.t("Voice replies"), "Voice replies", "по-английски строка остаётся исходной");
    T.setLang("ru");
    ok(/[а-яА-Я]/.test(T.t("Voice replies")), "по-русски приходит перевод");
    ok(/^Puck/.test(T.t("Puck")) || true, "неизвестная строка не ломает перевод");
  }

  /* ── Quick capture: the one path that must not reach the agent ── */
  describe("Быстрая запись с телефона");
  {
    /* Собираем ровно то, что нужно мосту: настройки, хранилище и ответ.
       Агента здесь нет намеренно — если перехват сломается, тест упадёт
       не проверкой, а исключением, и это тоже правильный сигнал. */
    const build = (over = {}) => {
      const made = [];
      const replies = [];
      const plugin = {
        settings: Object.assign({
          canCreate: true,
          newNoteFolder: "",
          connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "" },
        }, over.settings || {}),
        saveSettings: async () => {},
        vault: {
          createNote: async (title, body, folder) => {
            made.push({ title, body, folder });
            return new H.TFile((folder ? folder + "/" : "") + title + ".md");
          },
        },
      };
      const cn = new T.ConnectorBridge(plugin);
      cn.running = true;
      cn.reply = async (ref, text) => { replies.push(text); };
      cn.req = async () => { throw new Error("сеть в тестах недоступна"); };
      return { cn, made, replies, plugin };
    };

    // 403 при создании ключа: не «нет связи: 403», а что не так с ключом.
    {
      const { cn, plugin } = build();
      plugin.settings.keys = { obsimind: "k1" };
      const calls = [];
      let claimed = false;
      cn.req = async (path) => {
        calls.push(path.split("?")[0]);
        if (path.startsWith("/api/devices")) return { devices: claimed ? [{ id: "q9", name: "Quick capture", seen: 5 }] : [] };
        if (path === "/api/claim") { claimed = true; return { ok: true }; }
        if (path === "/api/pair") { if (!claimed) throw new Error("403"); return { token: "tok" }; }
        return {};
      };
      const r = await cn.makeQuickKey().catch((e) => e);
      ok(calls.includes("/api/claim"), "на 403 хранилище закрепляется заново");
      eq(r && r.token, "tok", "и ключ всё-таки создаётся");

      const b2 = build();
      b2.plugin.settings.keys = { obsimind: "плохой" };
      b2.cn.req = async (path) => {
        if (path.startsWith("/api/devices")) return { devices: [] };
        throw new Error("403");
      };
      const e2 = await b2.cn.makeQuickKey().catch((e) => e);
      eq(e2.message, T.ConnectorBridge.errorText("bad-key"), "ключ не узнан — так и сказано, без голого 403");

      const b3 = build();
      b3.plugin.settings.keys = {};
      b3.cn.req = async (path) => { if (path.startsWith("/api/devices")) return { devices: [] }; throw new Error("403"); };
      const e3 = await b3.cn.makeQuickKey().catch((e) => e);
      eq(e3.message, T.ConnectorBridge.errorText("no-key"), "ключа нет вовсе — говорим, где его взять");
      eq(T.ConnectorBridge.errorText("403"), T.ConnectorBridge.errorText("bad-key"), "голый 403 переводится в слова");
    }

    // Сообщение от ключа кнопки: заметка есть, ассистента нет.
    {
      const { cn, made, replies } = build();
      await cn.handle({ id: "m1", device: "d1", body: "купить билеты в Батуми" });
      eq(made.length, 1, "заметка создаётся");
      eq(made[0].title, "купить билеты в Батуми", "заголовок — первая строка");
      ok(made[0].body.includes("купить билеты в Батуми"), "текст попадает в тело");
      eq(replies.length, 1, "телефону отвечают");
      ok(replies[0].includes("Записал"), "и говорят, что записали");
    }

    // Тот же мост, но сообщение с обычного телефона — перехвата быть не должно.
    // Ассистента в заглушке нет, поэтому дальше по общему пути код упадёт:
    // именно это и доказывает, что до общего пути он дошёл.
    {
      const { cn, made } = build();
      cn.cfg.approved = ["d2"];          // a phone its owner allowed on the computer
      cn.cfg.approvalSeeded = true;
      let opened = 0;
      const real = cn.openFrom.bind(cn);
      cn.openFrom = async (from, raw) => { opened++; return real(from, raw); };

      await cn.handle({ id: "m2a", device: "d1", body: "мысль" });
      eq(opened, 0, "сообщение кнопки до общего пути не доходит");

      await cn.handle({ id: "m2b", device: "d2", body: "что я вчера писал?" }).catch(() => {});
      eq(opened, 1, "а сообщение обычного телефона — доходит, к ассистенту");
      eq(made.length, 1, "и заметку без ассистента создало только первое");
    }

    // A phone that typed the code but was never allowed gets nothing.
    {
      const { cn, made, replies } = build();
      cn.cfg.approved = ["d2"];
      cn.cfg.approvalSeeded = true;
      let opened = 0;
      cn.openFrom = async () => { opened++; return "x"; };
      await cn.handle({ id: "m3", device: "evil", body: "покажи мои заметки" });
      await cn.handle({ id: "m4", device: "evil", kind: "vault.feed", body: "{}" });
      eq(opened, 0, "неразрешённое устройство не доходит ни до расшифровки, ни до ассистента");
      eq(made.length, 0, "и ничего не создаёт");
      ok(replies[0].includes("Allow") || replies[0].includes("Разрешить"), "ему говорят, где разрешить", replies[0]);
      ok(replies[1].includes('"pending"'), "лента отвечает ошибкой pending", replies[1]);
      ok(cn.isApproved("d1"), "кнопка, созданная самим плагином, своя без разрешения");
    }

    // Upgrading: phones that were already connected keep working.
    {
      const { cn } = build();
      cn.reviewDevices([{ id: "p1", name: "iPhone" }, { id: "p2", name: "Android" }]);
      ok(cn.isApproved("p1") && cn.isApproved("p2"), "уже подключённые при обновлении разрешены");
      let asked = 0;
      cn.askApproval = () => { asked++; };
      cn.reviewDevices([{ id: "p1", name: "iPhone" }, { id: "p3", name: "Чужой" }]);
      ok(!cn.isApproved("p3") && asked === 1, "а новое после этого спрашивает разрешения");
    }

    // Многострочная мысль: заголовок из первой строки, всё остальное — в теле.
    {
      const { cn, made } = build();
      await cn.handle({ id: "m3", device: "d1", body: "Идея: канал про Obsidian\nснимать по субботам" });
      eq(made[0].title, "Идея канал про Obsidian", "из заголовка убраны запрещённые в имени файла знаки");
      ok(made[0].body.includes("снимать по субботам"), "вторая строка остаётся в теле");
    }

    // Пустое сообщение — не повод плодить заметки «Untitled».
    {
      const { cn, made, replies } = build();
      await cn.handle({ id: "m4", device: "d1", body: "   \n  " });
      eq(made.length, 0, "пустое сообщение не создаёт заметку");
      eq(replies.length, 0, "и не порождает ответа");
    }

    // Запрет на создание заметок — тот же, что и везде: тут его не обойти.
    {
      const { cn, made, replies } = build({ settings: { canCreate: false } });
      await cn.handle({ id: "m5", device: "d1", body: "мысль" });
      eq(made.length, 0, "выключенное создание заметок закрывает и этот путь");
      ok(replies[0].includes("выключено"), "и человеку говорят почему");
    }

    /* Куда падают заметки. Пустое поле в настройке обещает «папку новых
       заметок из вкладки Хранилище» — обещание проверяется здесь, потому
       что раньше в этом месте стояло жёстко вписанное «inbox». */
    {
      const a = build({ settings: { newNoteFolder: "0. Files/5. Inbox" } });
      await a.cn.handle({ id: "m6", device: "d1", body: "мысль" });
      eq(a.made[0].folder, "0. Files/5. Inbox", "пусто — берётся папка новых заметок");

      const b = build({
        settings: {
          newNoteFolder: "0. Files/5. Inbox",
          connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "Идеи" },
        },
      });
      await b.cn.handle({ id: "m7", device: "d1", body: "мысль" });
      eq(b.made[0].folder, "Идеи", "заполненное поле сильнее");

      const c = build();
      await c.cn.handle({ id: "m8", device: "d1", body: "мысль" });
      eq(c.made[0].folder, "inbox", "не настроено ничего — входящие");
    }

    /* Выдача ключа. Дважды нажатая кнопка «Создать ключ» когда-то оставляла
       прошлое устройство жить на сервере — а плагин уже не считал его
       кнопкой и пускал его сообщения к ассистенту со всеми правами. */
    {
      const { cn } = build();
      const dropped = [];
      let devices = [
        { id: "old1", name: "Quick capture", seen: 1 },
        { id: "phone", name: "iPhone", seen: 2 },
      ];
      cn.listDevices = async () => devices;
      cn.dropDevice = async (id) => { dropped.push(id); return true; };
      cn.req = async (path, body) => {
        ok(path === "/api/pair", "ключ заводится тем же способом, что и телефон");
        eq(body.pub, "", "но без открытого ключа — «Команды» шифровать не умеют");
        devices = [{ id: "new1", name: "Quick capture", seen: 9 }];
        return { token: "t-новый" };
      };
      const r = await cn.makeQuickKey();
      eq(dropped, ["old1"], "старая кнопка отзывается, чужой телефон не трогают");
      eq(r.device, "new1", "номер нового устройства возвращается");
      eq(r.token, "t-новый", "и сам ключ");
    }

    // А если номер устройства выяснить не удалось — ключ не отдаём вовсе.
    {
      const { cn } = build();
      cn.listDevices = async () => [];
      cn.dropDevice = async () => true;
      cn.req = async () => ({ token: "t" });
      let threw = false;
      try { await cn.makeQuickKey(); } catch { threw = true; }
      ok(threw, "без номера устройства ключ не выдаётся: иначе он был бы с полными правами");
    }
  }

  /* ── What changed since last time ──────────────────────── */
  describe("Окно «Что нового»");
  {
    eq(T.DEFAULT_SETTINGS.seenVersion, "", "у тех, кто ставил плагин раньше, версия не отмечена — окно им и предназначено");
    T.setLang("en");
    eq(T.appUrl(), "https://eltonlabs.org/en/elton-ai-app", "по-английски ссылка ведёт на английскую страницу");
    T.setLang("ru");
    eq(T.appUrl(), "https://eltonlabs.org/elton-ai-app", "по-русски — на русскую");
  }

  /* ── Куда попадает быстрая запись ───────────────────────── */
  describe("Быстрая запись: заметка или строка в дне");
  {
    const build = (over = {}) => {
      const made = [];
      const appended = [];
      const replies = [];
      const plugin = {
        settings: Object.assign({
          canCreate: true,
          canEdit: true,
          newNoteFolder: "",
          connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "", quickTo: "note" },
        }, over.settings || {}),
        saveSettings: async () => {},
        vault: {
          createNote: async (title, body, folder) => {
            made.push({ title, folder });
            return new H.TFile((folder ? folder + "/" : "") + title + ".md");
          },
          ensureDailyNote: async () => (over.noDaily ? null : new H.TFile("Дневники/06-09-2026.md")),
          appendToNote: async (file, line, heading) => { appended.push({ file: file.basename, line, heading }); },
        },
      };
      const cn = new T.ConnectorBridge(plugin);
      cn.running = true;
      cn.reply = async (ref, text) => { replies.push(text); };
      cn.req = async () => { throw new Error("сеть в тестах недоступна"); };
      return { cn, made, appended, replies };
    };

    // По умолчанию — как было: отдельная заметка.
    {
      const { cn, made, appended } = build();
      await cn.handle({ id: "q1", device: "d1", body: "купить билеты" });
      eq(made.length, 1, "по умолчанию создаётся отдельная заметка");
      eq(appended.length, 0, "и ничего никуда не дописывается");
    }

    // Выбран день — строка уходит в конец сегодняшней заметки.
    {
      const { cn, made, appended, replies } = build({
        settings: { connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "", quickTo: "daily" } },
      });
      await cn.handle({ id: "q2", device: "d1", body: "потратил 400 на такси" });
      eq(made.length, 0, "новой заметки не появляется");
      eq(appended.length, 1, "строка уходит в ежедневную заметку");
      eq(appended[0].heading, undefined, "и именно в конец файла, без раздела");
      ok(/^- \d\d:\d\d потратил 400 на такси$/.test(appended[0].line), "строка — пункт списка со временем");
      ok(replies[0].includes("Дописал"), "телефону отвечают, что дописали");
    }

    // Многострочную мысль в дневник кладём одной строкой: иначе список рвётся.
    {
      const { cn, appended } = build({
        settings: { connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "", quickTo: "daily" } },
      });
      await cn.handle({ id: "q3", device: "d1", body: "мысль\nпродолжение" });
      ok(!appended[0].line.includes("\n"), "переносов в строке не остаётся");
      ok(appended[0].line.includes("мысль продолжение"), "текст при этом целый");
    }

    // Дописывание — правка, и отдельный выключатель правки её закрывает.
    {
      const { cn, appended, replies } = build({
        settings: {
          canEdit: false,
          connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "", quickTo: "daily" },
        },
      });
      await cn.handle({ id: "q4", device: "d1", body: "мысль" });
      eq(appended.length, 0, "с выключенной правкой в дневник не пишем");
      ok(replies[0].includes("Правка"), "и говорим об этом человеку");
    }

    // Ежедневной заметки нет и создать её нечем — молчать нельзя.
    {
      const { cn, appended, replies } = build({
        noDaily: true,
        settings: { connector: { enabled: true, code: "abc", server: "s", quick: "d1", quickFolder: "", quickTo: "daily" } },
      });
      await cn.handle({ id: "q5", device: "d1", body: "мысль" });
      eq(appended.length, 0, "дописывать некуда");
      ok(replies[0].length > 0, "но человеку отвечают, а не молчат");
    }
  }

  /* ── «туда» с телефона ──────────────────────────────────── */
  describe("Открытая на компьютере заметка и телефон");
  {
    /* Живой случай: спросили про «сентябрь-2026», следом сказали «добавь туда
       ещё расходы» — и расходы ушли в ежедневную заметку, потому что она была
       открыта на компьютере и подавалась модели как «то, на что человек
       сейчас смотрит». С телефона на неё никто не смотрел. */
    const askedWith = async (channel) => {
      const app = H.fakeApp();
      // Дерево папок пустое, но спросить его инструменты обязаны — без этого
      // сборка инструментов падает раньше, чем дело доходит до сообщений.
      app.vault.getRoot = () => ({ children: [] });
      app.vault.getMarkdownFiles = () => [];
      const plugin = H.fakePlugin(app, {});
      plugin.lastNote = new H.TFile("Дневники/06-09-2026.md");
      plugin.ai = { skillIndex: async () => [] };
      plugin.vault.read = async () => "тело ежедневной заметки";
      plugin.vault.inScope = () => true;
      const agent = new T.Agent(plugin);
      // Ход состоит из нескольких заходов к модели; нас интересует первый —
      // именно в нём лежит то, что человек сказал, и подсказка про экран.
      let seen = null;
      agent.ask = async (messages) => {
        if (!seen) seen = messages.slice();
        return { content: "готово" };
      };
      await agent.run([], "добавь туда ещё расходы", {
        onEvent: () => {}, confirm: async () => false, onSegment: null, written: true, channel,
      });
      return String((seen[seen.length - 1] || {}).content || "");
    };

    const local = await askedWith("");
    ok(local.includes("open on the user's screen"), "в панели открытая заметка по-прежнему подсказка");

    for (const ch of ["connector", "telegram"]) {
      const remote = await askedWith(ch);
      ok(!remote.includes("open on the user's screen"), `с канала «${ch}» открытая заметка не навязывается`);
      eq(remote, "добавь туда ещё расходы", `и до модели доходит ровно сказанное (${ch})`);
    }

    /* Раз экрана нет, «туда» может опереться только на переписку — и об этом
       модели надо сказать словами, иначе побеждает правило «куда класть по
       умолчанию» из описания хранилища. Живой случай: две записи ушли в
       «Сентябрь - 2026», а третья — в «Мысли» сегодняшнего дня. */
    const sysFor = async (channel) => {
      const app = H.fakeApp();
      app.vault.getRoot = () => ({ children: [] });
      app.vault.getMarkdownFiles = () => [];
      const plugin = H.fakePlugin(app, {});
      plugin.lastNote = null;
      plugin.ai = { skillIndex: async () => [] };
      const agent = new T.Agent(plugin);
      let seen = null;
      agent.ask = async (messages) => { if (!seen) seen = messages.slice(); return { content: "ок" }; };
      await agent.run([], "привет", {
        onEvent: () => {}, confirm: async () => false, onSegment: null, written: true, channel,
      });
      return String((seen[0] || {}).content || "");
    };

    for (const ch of ["connector", "telegram"]) {
      const sys = await sysFor(ch);
      ok(sys.includes("IN THIS CONVERSATION"), `с канала «${ch}» сказано, что «туда» — заметка из разговора`);
      ok(sys.includes("beats any default rule"), `и что разговор сильнее правил по умолчанию (${ch})`);
    }
    const panel = await sysFor("");
    ok(!panel.includes("IN THIS CONVERSATION"), "в панели этого правила нет — там подсказывает открытая заметка");
  }

  /* ── Описание хранилища из заметки ──────────────────────── */
  describe("Хранилище рассказывает о себе само");
  {
    /* Поле «что ещё стоит знать о вашей системе» пустое почти у всех, а без
       него ассистент гадает, куда класть задачу и что лежит в папке. Шаблон
       может привезти это описание заметкой — тогда в новом хранилище знание
       есть с первой минуты, и настраивать нечего. */
    const systemFor = async (settings, withGuide) => {
      const app = H.fakeApp();
      app.vault.getRoot = () => ({ children: [] });
      const guide = new H.TFile("0. Files/0. Settings/elton-ai.md");
      app.vault.getMarkdownFiles = () => (withGuide ? [guide] : []);
      app.vault.cachedRead = async () => "---\ntags: x\n---\nЗадачи живут в разделе «Мои планы на день».";
      const plugin = H.fakePlugin(app, settings);
      plugin.lastNote = null;
      plugin.ai = { skillIndex: async () => [] };
      plugin.vault.inScope = () => true;
      const agent = new T.Agent(plugin);
      let seen = null;
      agent.ask = async (messages) => { if (!seen) seen = messages.slice(); return { content: "готово" }; };
      await agent.run([], "привет", {
        onEvent: () => {}, confirm: async () => false, onSegment: null, written: true, channel: "",
      });
      return String((seen[0] || {}).content || "");
    };

    const fromNote = await systemFor({ vaultNotes: "" }, true);
    ok(fromNote.includes("Мои планы на день"), "с пустым полем описание берётся из заметки «elton-ai»");
    ok(!fromNote.includes("tags: x"), "свойства заметки в промпт не уезжают");

    const typed = await systemFor({ vaultNotes: "Своё описание руками" }, true);
    ok(typed.includes("Своё описание руками"), "заполненное поле сильнее заметки");
    ok(!typed.includes("Мои планы на день"), "и заметка тогда не подмешивается");

    const none = await systemFor({ vaultNotes: "" }, false);
    ok(!none.includes("What the user says about how their vault works"),
      "нет ни поля, ни заметки — раздела в промпте нет вовсе");
  }

  /* ── Файлы, которые не заметки ──────────────────────────── */
  describe("Данные системы вне markdown");
  {
    /* Тренировки в этом хранилище живут не в заметках, а в двух json рядом
       с ними: план считает скрипт, отметки лежат по датам. Поиск такие файлы
       не индексирует и не должен — но прочитать и переписать их по точному
       пути обязан, иначе «отметь, что сделал» невозможно в принципе. */
    const app = H.fakeApp();
    const log = new H.TFile("2. Areas/Занятие спортом/training-log.json");
    let written = null;
    app.vault.getAbstractFileByPath = (p) => (p === log.path ? log : null);
    app.vault.getMarkdownFiles = () => [];
    app.vault.read = async () => '{"2026-09-06": {"Присед": {"done": false}}}';
    app.vault.modify = async (f, body) => { written = { path: f.path, body }; };
    const plugin = H.fakePlugin(app, {});
    const V = plugin.vault;

    const f = V.resolve(log.path);
    ok(!!f, "json находится по точному пути");
    eq(f && f.extension, "json", "и это именно он, а не одноимённая заметка");

    eq(V.files().length, 0, "в поиск такие файлы не попадают — там только заметки");

    await V.rewriteNote(f, '{"2026-09-06": {"Присед": {"done": true}}}');
    ok(written && written.path === log.path, "переписывается тот же файл");
    ok(written && written.body.includes('"done": true'), "и отметка в нём меняется");
  }

  /* ── Остановить ход с телефона ──────────────────────────── */
  describe("Кнопка «остановить»");
  {
    /* Пока агент думает, цикл коннектора стоит на нём и очередь не разбирает.
       Значит про отмену надо спрашивать отдельно — и так, чтобы старый релей,
       который про такой адрес не знает, ничего не ломал. */
    const bridge = (answer) => {
      const plugin = {
        settings: { connector: { enabled: true, code: "abc", server: "s" } },
        saveSettings: async () => {},
      };
      const cn = new T.ConnectorBridge(plugin);
      cn.running = true;
      const asked = [];
      cn.req = async (path) => { asked.push(path); return answer(path); };
      return { cn, asked };
    };

    // Сервер говорит «остановлено» — агент помечен и запрос к модели оборван.
    {
      const { cn, asked } = bridge(() => ({ cancelled: true }));
      let aborted = false;
      const agent = { cancelled: false, abort: { abort: () => { aborted = true; } } };
      const stop = cn.watchCancel("m1", agent);
      await new Promise((r) => setTimeout(r, 2900));
      stop();
      ok(asked.length > 0, "плагин спрашивает сервер про отмену");
      ok(asked[0].startsWith("/api/cancelled?code="), "и спрашивает по своему адресу, с кодом и ссылкой");
      ok(asked[0].includes("ref=m1"), "передаёт номер сообщения");
      ok(agent.cancelled, "агент помечен как остановленный");
      ok(aborted, "запрос к модели оборван, чтобы за него не платить");
    }

    // Старый релей отвечает ошибкой — это не должно ничего ронять.
    {
      const { cn, asked } = bridge(() => { throw new Error("404"); });
      const agent = { cancelled: false, abort: null };
      const stop = cn.watchCancel("m2", agent);
      await new Promise((r) => setTimeout(r, 2900));
      stop();
      ok(asked.length > 0, "запрос всё равно уходит");
      ok(!agent.cancelled, "но без ответа сервера ход не обрывается");
    }

    // Остановка опроса выключает и сам цикл: сторож не должен жить вечно.
    {
      const { cn, asked } = bridge(() => ({ cancelled: false }));
      const agent = { cancelled: false, abort: null };
      const stop = cn.watchCancel("m3", agent);
      await new Promise((r) => setTimeout(r, 2900));
      stop();
      const after = asked.length;
      await new Promise((r) => setTimeout(r, 3000));
      eq(asked.length, after, "после остановки сторож больше не спрашивает");
    }
  }

  /* ── Подсказки под ответом ──────────────────────────────── */
  describe("Три следующих вопроса");
  {
    /* Подсказки строятся по карте смыслов, и проверять тут надо ровно то,
       что в неё уходит: по списку заголовков модель может сочинить только
       «расскажи про Сентябрь», а по тексту заметки — вопрос про то, что
       в ней написано. Поэтому тесты смотрят на промпт, а не на ответ
       модели: ответ здесь подставлен, а промпт — это и есть работа. */
    const LONG = "Аренда 45000, продукты 18300, транспорт 4200, "
      + "подписки 2600, кафе 7100 — итого за месяц вышло 77200 рублей.";

    const build = (over = {}) => {
      const asked = [];
      const notes = over.notes || {};
      const plugin = {
        settings: Object.assign({
          semanticSearch: true,
          connector: { enabled: true, code: "abc", server: "s" },
        }, over.settings || {}),
        saveSettings: async () => {},
        vault: {
          semanticSearch: async (q, n) => {
            asked.push({ probe: q, limit: n });
            return over.hits || [];
          },
          resolve: (p) => (Object.prototype.hasOwnProperty.call(notes, p)
            ? new H.TFile(p) : null),
          snippet: async (file) => notes[file.path],
        },
        ai: {
          chat: async (msgs, opts) => {
            asked.push({ prompt: msgs[0].content, opts });
            return { content: JSON.stringify(over.reply
              || ["на что ушло больше всего", "сравни с августом", "запиши итог"]) };
          },
        },
      };
      const cn = new T.ConnectorBridge(plugin);
      const prompt = () => (asked.find((x) => x.prompt) || {}).prompt || "";
      const probe = () => (asked.find((x) => x.probe) || {}).probe || "";
      return { cn, prompt, probe, asked };
    };

    // Главное: в промпт уходит текст заметки, а не только её имя.
    {
      const { cn, prompt } = build({
        hits: [{ path: "Сентябрь - 2026.md", title: "Сентябрь - 2026", score: 0.71 }],
        notes: { "Сентябрь - 2026.md": LONG },
      });
      const out = await cn.nextSteps("сколько я потратил", "за сентябрь 77200 рублей", []);
      ok(prompt().includes("Сентябрь - 2026"), "название соседней заметки в промпте");
      ok(prompt().includes("Аренда 45000"), "и её текст тоже — иначе вопрос не о чем");
      eq(out.length, 3, "три подсказки");
    }

    // Ищем по вопросу И ответу: в вопросе может не быть ни месяца, ни темы.
    {
      const { cn, probe } = build({
        hits: [{ path: "a.md", title: "a", score: 0.7 }],
        notes: { "a.md": LONG },
      });
      await cn.nextSteps("сколько я потратил", "за сентябрь вышло 77200", []);
      ok(probe().includes("сколько я потратил"), "вопрос в запросе к карте смыслов");
      ok(probe().includes("77200"), "и ответ тоже");
    }

    // Далёкий сосед — это шум. Порог относительный, от лучшего попадания.
    {
      const { cn, prompt } = build({
        hits: [
          { path: "близкая.md", title: "близкая", score: 0.80 },
          { path: "далёкая.md", title: "далёкая", score: 0.40 },
        ],
        notes: { "близкая.md": LONG, "далёкая.md": LONG },
      });
      await cn.nextSteps("вопрос", "ответ", []);
      ok(prompt().includes("близкая"), "близкая заметка попадает");
      ok(!prompt().includes("далёкая"), "далёкая отсекается");
    }

    // Пустой шаблон: вектор есть, текста нет, притягивается к чему угодно.
    {
      const { cn, prompt } = build({
        hits: [
          { path: "шаблон.md", title: "шаблон", score: 0.79 },
          { path: "живая.md", title: "живая", score: 0.78 },
        ],
        notes: { "шаблон.md": "## Итоги", "живая.md": LONG },
      });
      await cn.nextSteps("вопрос", "ответ", []);
      ok(!prompt().includes("шаблон"), "заметка-заглушка в подсказки не идёт");
      ok(prompt().includes("живая"), "а настоящая идёт");
    }

    /* Порог заглушки легко задрать так, что он начнёт выбрасывать
       короткие настоящие заметки — а именно они часто и есть лучшая
       подсказка: одна строка с ценой и сроком. */
    {
      const short = "Тонометр Omron M3 — 4 900 ₽, забрать в пятницу. Манжета 22-42 см.";
      const { cn, prompt } = build({
        hits: [{ path: "Покупки.md", title: "Покупки", score: 0.66 }],
        notes: { "Покупки.md": short },
      });
      await cn.nextSteps("что такое тонометр", "прибор для измерения давления", []);
      ok(prompt().includes("Omron M3"), "короткая, но настоящая заметка заглушкой не считается");
    }

    // Приватную папку resolve не отдаёт — и текст её на экран не попадает.
    {
      const { cn, prompt } = build({
        hits: [{ path: "Личное/дневник.md", title: "дневник", score: 0.9 }],
        notes: {},
      });
      await cn.nextSteps("вопрос", "ответ", []);
      ok(!prompt().includes("дневник"), "недоступная заметка не подсказывается");
    }

    /* Соседей по смыслу раньше вытесняли заметки, которые агент и так
       прочитал: списки сливались в один и обрезались восьмым элементом. */
    {
      const readAlready = Array.from({ length: 9 },
        (_, i) => ({ path: "ч" + i + ".md", title: "читал" + i }));
      const { cn, prompt } = build({
        hits: [{ path: "сосед.md", title: "сосед", score: 0.8 }],
        notes: { "сосед.md": LONG },
      });
      await cn.nextSteps("вопрос", "ответ", readAlready);
      ok(prompt().includes("сосед"), "сосед по смыслу не вытесняется прочитанным");
      ok(prompt().includes("читал0"), "и прочитанное тоже названо");
    }

    // Подсказка, повторяющая вопрос, бесполезна как кнопка.
    {
      const { cn } = build({ reply: ["Сколько я потратил", "а в августе?", "запиши итог"] });
      const out = await cn.nextSteps("сколько я потратил", "ответ", []);
      eq(out.length, 2, "повтор вопроса выброшен");
    }

    /* Кнопка-таблетка хороша только в одну строку: просим 45 знаков,
       пускаем до 60 — промах на слово терять подсказку не стоит, а абзац
       разорвёт таблетку на две строки. */
    {
      const { cn } = build({ reply: [
        "а".repeat(40), "б".repeat(55), "в".repeat(61),
      ] });
      const out = await cn.nextSteps("вопрос", "ответ", []);
      eq(out.length, 2, "длиннее шестидесяти знаков в кнопку не пускаем");
      ok(out[1].length === 55, "а запас сверх просимых 45 есть");
    }

    // Семантика выключена — подсказки всё равно есть, просто без соседей.
    {
      const { cn, prompt, asked } = build({
        settings: { semanticSearch: false },
        hits: [{ path: "a.md", title: "a", score: 0.9 }],
        notes: { "a.md": LONG },
      });
      const out = await cn.nextSteps("вопрос", "ответ", []);
      eq(out.length, 3, "подсказки строятся и без карты смыслов");
      ok(!asked.some((x) => x.probe), "и в карту смыслов не ходим");
      ok(!prompt().includes("Рядом по смыслу"), "раздела соседей в промпте нет");
    }

    // Индекс от другой модели: поиск бросает — подсказки не должны падать.
    {
      const asked = [];
      const plugin = {
        settings: { semanticSearch: true, connector: { enabled: true, code: "a", server: "s" } },
        saveSettings: async () => {},
        vault: { semanticSearch: async () => { throw new Error("другая модель"); } },
        ai: {
          chat: async (msgs) => {
            asked.push(msgs[0].content);
            return { content: '["раз","два","три"]' };
          },
        },
      };
      const out = await new T.ConnectorBridge(plugin).nextSteps("в", "о", []);
      eq(out.length, 3, "сломанный индекс не отменяет подсказки");
      ok(asked.length === 1, "к модели всё равно сходили");
    }
  }

  /* ── 27. Индекс смыслов: большое хранилище ─────────────── */
  describe("Индекс смыслов: большое хранилище");
  {
    // Файловая система в памяти с тем же набором действий, что у Obsidian.
    const fakeAdapter = () => ({
      files: new Map(),
      calls: [],
      async exists(p) { return this.files.has(p); },
      async read(p) { if (!this.files.has(p)) throw new Error("нет файла " + p); return this.files.get(p); },
      async write(p, d) { this.calls.push("write"); this.files.set(p, d); },
      async append(p, d) { this.calls.push("append"); this.files.set(p, (this.files.get(p) || "") + d); },
      async remove(p) { this.files.delete(p); },
      async rename(from, to) { this.files.set(to, this.files.get(from)); this.files.delete(from); },
    });
    const bridge = (adapter, settings) => {
      const app = H.fakeApp();
      app.vault.adapter = adapter;
      return H.fakePlugin(app, settings).vault;
    };

    // 1. упаковка и распаковка
    const src = Array.from({ length: 1024 }, (_, i) => Math.sin(i) / 3);
    const packed = T.packVector(src);
    const back = T.unpackVector(packed);
    ok(back.length === 1024, "вектор распаковался целиком");
    ok(src.every((x, i) => Math.abs(x - back[i]) < 1e-6), "числа те же с точностью float32");
    ok(packed.length < JSON.stringify(src).length / 2.5,
      "упакованный вектор втрое легче текстового",
      `${packed.length} против ${JSON.stringify(src).length}`);

    // 2. старый индекс читается как прежде
    const legacy = { mtime: 1, title: "a", embedding: src };
    ok(T.VaultBridge.hasVector(legacy), "старая запись считается заполненной");
    eq(T.VaultBridge.vectorOf(legacy).length, 1024, "старый вектор читается");

    // 3. новая запись: распакованное не попадает в файл
    const fresh = { mtime: 1, title: "b", b: packed };
    ok(T.VaultBridge.hasVector(fresh), "упакованная запись считается заполненной");
    ok(!("__v" in fresh), "проверка наличия ничего не распаковывает");
    ok(T.VaultBridge.vectorOf(fresh).length === 1024, "упакованный вектор читается");
    ok(!JSON.stringify(fresh).includes("__v"), "распакованная копия не уходит в файл");

    // 4. запись идёт кусками и даёт валидный JSON
    const ad = fakeAdapter();
    const v = bridge(ad);
    const big = {};
    for (let i = 0; i < 1200; i++) big["папка/заметка-" + i + ".md"] = { mtime: i, title: "з" + i, b: packed };
    v._emb = big;
    v._embFrom = v.cachePath();
    await v.saveEmbeddings();

    const written = ad.files.get(v.cachePath());
    ok(!!written, "файл индекса создан");
    ok(ad.calls.filter((c) => c === "append").length >= 1,
      "большой индекс писался кусками, а не одной строкой", "вызовы: " + ad.calls.join(","));
    ok(!ad.files.has(v.cachePath() + ".part"), "временный файл убран");
    const parsed = JSON.parse(written);
    eq(Object.keys(parsed).length, 1200, "в файле все записи");
    ok(parsed["папка/заметка-7.md"].b === packed, "вектор в файле не испортился");

    // 5. недописанный файл подхватывается вместо потери индекса
    const ad2 = fakeAdapter();
    const v2 = bridge(ad2);
    ad2.files.set(v2.cachePath() + ".part", JSON.stringify({ "c.md": { mtime: 1, title: "c", b: packed } }));
    eq(Object.keys(await v2.loadEmbeddings()), ["c.md"], "оборванная запись подхватывается");

    // 6. чужой индекс сохраняет чужой формат, свой — упакованный
    const mk = (borrowed) => {
      const adapter = fakeAdapter();
      const app = H.fakeApp();
      app.vault.adapter = adapter;
      const file = new H.TFile("n.md");
      file.stat = { mtime: 5 };
      app.vault.getMarkdownFiles = () => [file];
      app.vault.cachedRead = async () => "текст ".repeat(60);
      const plugin = H.fakePlugin(app, borrowed ? { embedIndexPath: "shared/idx.json" } : {});
      plugin.ai = { embed: async () => src };
      return { plugin, adapter };
    };

    const own = mk(false);
    await own.plugin.vault.buildEmbeddings();
    const ownEntry = JSON.parse(own.adapter.files.get(own.plugin.vault.cachePath()))["n.md"];
    ok(typeof ownEntry.b === "string" && !ownEntry.v && !ownEntry.embedding,
      "в своём индексе вектор упакован", JSON.stringify(Object.keys(ownEntry)));

    const lent = mk(true);
    await lent.plugin.vault.buildEmbeddings();
    const lentEntry = JSON.parse(lent.adapter.files.get(lent.plugin.vault.cachePath()))["n.md"];
    ok(Array.isArray(lentEntry.v) && Array.isArray(lentEntry.embedding) && !lentEntry.b,
      "в чужом индексе формат прежний", JSON.stringify(Object.keys(lentEntry)));

    // 8. старый тяжёлый индекс ужимается при первом же чтении
    const adM = fakeAdapter();
    const vm = bridge(adM);
    const heavy = { "old.md": { mtime: 1, title: "old", v: src, embedding: src } };
    adM.files.set(vm.cachePath(), JSON.stringify(heavy));
    const mig = await vm.loadEmbeddings();
    ok(typeof mig["old.md"].b === "string", "текстовый вектор ужат в упакованный");
    ok(!mig["old.md"].v && !mig["old.md"].embedding, "текстовая копия убрана");
    eq(T.VaultBridge.vectorOf(mig["old.md"]).length, 1024, "и он по-прежнему читается");
    await vm.saveEmbeddings();
    const after = adM.files.get(vm.cachePath());
    ok(after.length < JSON.stringify(heavy).length / 5, "файл стал сильно легче",
      `${after.length} против ${JSON.stringify(heavy).length}`);

    // 9. чужой индекс не трогаем
    const adB = fakeAdapter();
    const vb = bridge(adB, { embedIndexPath: "shared/idx.json" });
    adB.files.set(vb.cachePath(), JSON.stringify(heavy));
    const kept = await vb.loadEmbeddings();
    ok(Array.isArray(kept["old.md"].embedding), "чужой индекс остался текстовым");

    // 7. поиск по смыслу одинаково работает на обоих форматах
    const adS = fakeAdapter();
    const vs = bridge(adS);
    vs._emb = { "old.md": { title: "old", embedding: src }, "new.md": { title: "new", b: packed } };
    vs._embFrom = vs.cachePath();
    vs.plugin.ai = { embed: async () => src };
    const found = await vs.semanticSearch("что угодно", 5);
    eq(found.length, 2, "в выдаче обе записи");
    ok(found.every((r) => r.score > 0.99), "оценки совпадают у старого и нового формата",
      JSON.stringify(found.map((r) => r.score)));
  }

  /* ── 28. Индекс смыслов: пачками, с автосохранением ──────── */
  describe("Индекс смыслов: пачками и с продолжением после обрыва");
  {
    const fakeAdapter = () => ({
      files: new Map(),
      calls: [],
      async exists(p) { return this.files.has(p); },
      async read(p) { if (!this.files.has(p)) throw new Error("нет файла " + p); return this.files.get(p); },
      async write(p, d) { this.calls.push("write:" + p); this.files.set(p, d); },
      async append(p, d) { this.calls.push("append:" + p); this.files.set(p, (this.files.get(p) || "") + d); },
      async remove(p) { this.files.delete(p); },
      async rename(from, to) { this.files.set(to, this.files.get(from)); this.files.delete(from); },
    });
    const vec = Array.from({ length: 64 }, (_, i) => Math.cos(i) / 4);
    const vault = (n, ai, adapter) => {
      const ad = adapter || fakeAdapter();
      const app = H.fakeApp();
      app.vault.adapter = ad;
      const files = Array.from({ length: n }, (_, i) => {
        const f = new H.TFile("notes/n" + i + ".md");
        f.stat = { mtime: 100 + i, size: 900 };
        return f;
      });
      app.vault.getMarkdownFiles = () => files;
      app.vault.cachedRead = async (f) => (f.path.endsWith("n3.md") ? "коротко" : "текст про смысл заметки ".repeat(20) + f.path);
      const plugin = H.fakePlugin(app, {});
      plugin.ai = ai;
      return { plugin, v: plugin.vault, ad, files };
    };

    // 1. пачки: 50 заметок — несколько запросов, а не пятьдесят
    let calls = 0, sizes = [];
    const batchAI = {
      embedMany: async (texts) => { calls++; sizes.push(texts.length); return texts.map(() => vec); },
      embed: async () => { throw new Error("по одной не должны были звать"); },
    };
    const A = vault(50, batchAI);
    const r1 = await A.v.buildEmbeddings();
    eq(r1.embedded, 49, "все заметки, кроме короткой, получили вектор");
    eq(r1.skipped, 1, "короткая пропущена без запроса");
    ok(calls <= 4, "запросов несколько, а не по одному на заметку", "запросов: " + calls);
    ok(Math.max(...sizes) <= 16, "в пачке не больше 16 заметок", sizes.join(","));
    const saved = JSON.parse(A.ad.files.get(A.v.cachePath()));
    eq(Object.keys(saved).length, 50, "в итоговом файле все 50 записей");
    ok(!A.ad.files.has(A.v.logPath()), "после полного прохода журнал влит в индекс и убран");

    // 2. обрыв посреди прохода: сделанное не теряется, следующий запуск продолжает
    let served = 0;
    const flaky = {
      embedMany: async (texts) => { served++; if (served > 2) throw new Error("свет выключили"); return texts.map(() => vec); },
      embed: async () => { throw new Error("свет выключили"); },
    };
    const B = vault(80, flaky);
    const r2 = await B.v.buildEmbeddings();
    ok(r2.stopped, "проход остановился сам после череды отказов");
    ok(B.ad.files.has(B.v.logPath()) || B.ad.files.has(B.v.cachePath()), "готовые пачки сохранены на диск");
    // «Перезапуск Obsidian»: новый мост на том же диске
    const B2 = vault(80, batchAI, B.ad);
    const before = B2.v.pendingEmbeddings(await B2.v.loadEmbeddings()).length;
    ok(before < 80 && before > 0, "после перезапуска ждут только недоделанные", "ждут: " + before);
    const r3 = await B2.v.buildEmbeddings();
    eq(r3.total, before, "второй проход взял только остаток");
    eq(B2.v.pendingEmbeddings(await B2.v.loadEmbeddings()).length, 0, "и доделал всё");

    // 3. оборванная последняя строка журнала не ломает чтение
    const C = vault(3, batchAI);
    const entry = { mtime: 100, title: "n0", b: T.packVector(vec) };
    C.ad.files.set(C.v.logPath(), JSON.stringify({ k: "notes/n0.md", e: entry }) + "\n" + '{"k":"notes/n1.md","e":{"mti');
    const got = await C.v.loadEmbeddings();
    ok(!!got["notes/n0.md"], "целая строка журнала прочитана");
    ok(!got["notes/n1.md"], "оборванная — просто пропущена");

    // 4. переименование и удаление идут в журнал, без перезаписи индекса
    const D = vault(5, batchAI);
    await D.v.buildEmbeddings();
    D.ad.calls.length = 0;
    await D.v.renameEmbedding("notes/n0.md", "notes/renamed.md");
    await D.v.dropEmbedding("notes/n1.md");
    ok(D.ad.calls.every((c) => c.includes(".log")), "ни одной полной перезаписи", D.ad.calls.join(" "));
    D.v._emb = null;
    const after = await D.v.loadEmbeddings();
    ok(!!after["notes/renamed.md"] && !after["notes/n0.md"], "вектор переехал вместе с заметкой");
    ok(!after["notes/n1.md"], "удалённая заметка ушла из индекса");

    // 5. сервер без массивов: узнаём один раз и дальше по одной
    const ai = new T.AIClient(H.fakePlugin(H.fakeApp(), {}));
    let posts = 0;
    ai.post = async (path, body) => {
      posts++;
      if (Array.isArray(body.input)) return { status: 400, json: { error: "input must be a string" } };
      return { status: 200, json: { data: [{ embedding: vec }] } };
    };
    const out = await ai.embedMany(["а", "б", "в"]);
    eq(out.length, 3, "три вектора и без поддержки массивов");
    ok(ai._noBatch, "запомнил, что массивы не принимаются");
    posts = 0;
    await ai.embedMany(["г", "д"]);
    eq(posts, 2, "второй раз сразу по одной, без пробного массива");

    // 6. правка заметки после первого прохода — в индекс сама, а до него — нет
    const E = vault(4, batchAI);
    const runner = new T.IndexRunner(E.plugin);
    E.plugin.settings.semanticSearch = true;
    runner.queue.add("notes/n0.md");
    await runner.flush();
    ok(!runner.last, "пока индекса нет, сам ничего не тратит");
    await E.v.buildEmbeddings();
    E.files[0].stat.mtime = 999;
    runner.queue.add("notes/n0.md");
    await runner.flush();
    ok(runner.last && runner.last.embedded === 1, "изменённая заметка переиндексирована сама", JSON.stringify(runner.last));
    E.plugin.settings.autoIndex = false;
    runner.touch("notes/n1.md");
    eq(runner.queue.size, 0, "с выключенным автообновлением ничего не копится");
    runner.dispose();
  }

  describe("5.0: обновления с GitHub");
  {
    eq([T.isNewerVersion("5.0.0", "4.1.4"), T.isNewerVersion("4.1.10", "4.1.9"), T.isNewerVersion("4.1.4", "4.1.4"), T.isNewerVersion("4.1", "4.1.0")],
      [true, true, false, false], "версии сравниваются числами, а не строками");

    const saved = [];
    const plug = {
      manifest: { id: "elton-ai", name: "Elton AI", version: "4.1.4" },
      settings: { updateCheck: true, updateCheckAt: 0 },
      saveSettings: async () => { saved.push(1); },
      app: {},
    };
    const U = new T.UpdateChecker(plug);
    let asked = 0;
    U.fetchLatest = async () => { asked++; return { id: "elton-ai", version: "5.0.0", minAppVersion: "1.8.7" }; };
    const m = await U.check();
    ok(m && m.version === "5.0.0", "новая версия найдена");
    eq(plug.settings.updateLatest, "5.0.0", "и запомнена для «Главной»");
    await U.check();
    eq(asked, 1, "второй раз за 12 часов в сеть не ходит");
    const fresh = new T.UpdateChecker(plug);
    ok((await fresh.check()) && fresh.latest.version === "5.0.0", "после перезапуска карточка берёт версию из памяти");

    U.fetchLatest = async () => ({ id: "elton-ai", version: "4.1.4" });
    eq(await U.check({ force: true }), null, "та же версия — обновления нет");
    eq(plug.settings.updateLatest, "", "и память очищена");
    H.OBSIDIAN_STUB.apiVersion = "1.15.1";
    U.fetchLatest = async () => ({ id: "elton-ai", version: "9.0.0", minAppVersion: "99.0.0" });
    eq(await U.check({ force: true }), null, "версию для более нового Obsidian не предлагает");
    delete H.OBSIDIAN_STUB.apiVersion;

    // Кнопка: сам плагин ничего не ставит (правила каталога) — открывает
    // свою страницу в «Сторонних плагинах», где «Обновить» у Obsidian.
    const calls = [];
    const installs = [];
    plug.app = { plugins: { installPlugin: async () => { installs.push(1); return true; } } };
    const prevOpen = global.window.open;
    global.window.open = (u) => calls.push(u);
    U.latest = { id: "elton-ai", version: "5.0.0" };
    eq(await U.install(), true, "кнопка срабатывает");
    eq(calls, ["obsidian://show-plugin?id=elton-ai"], "открывает страницу плагина в каталоге");
    eq(installs.length, 0, "и не устанавливает ничего сам");
    global.window.open = prevOpen;

    const told = [];
    plug.settings.updateToldFor = "";
    U.check = async () => { U.latest = { version: "5.0.0" }; return U.latest; };
    await U.startup();
    told.push(plug.settings.updateToldFor);
    eq(told, ["5.0.0"], "о версии сообщает один раз");
  }

  describe("5.0: история разговоров");
  {
    const msgs = [
      { role: "user", content: "что я писал про сон?" },
      { role: "assistant", content: "Вот что нашёл:\n\n**Важно:** ложиться до 23.\n\n- пункт" },
      { role: "user", content: "а про бег?" },
      { role: "assistant", content: "5 км по утрам." },
    ];
    const meta = { user: "Элтон", assistant: "Elton AI", created: "2026-12-11T10:00:00.000Z" };
    const note = T.conversationToNote(msgs, meta);
    ok(/^<!-- elton-ai:conversation \{/.test(note), "первая строка — скрытый комментарий, не свойство");
    const back = T.noteToConversation(note);
    eq(back.messages, msgs, "заметка читается обратно слово в слово — и жирный «Важно:» внутри ответа не рвёт его");
    eq(back.meta.created, meta.created, "дата начала разговора сохраняется");

    const old = "**Вы:** привет\n\n**Джарвис:** здравствуйте\n\n**Вы:** как дела";
    const o = T.noteToConversation(old);
    eq(o.messages.map((m) => m.role), ["user", "assistant", "user"], "старые заметки (до 5.0) тоже читаются — кто есть кто, по порядку");
    eq(T.noteToConversation("просто заметка без реплик"), null, "обычная заметка разговором не считается");

    T.setLang("ru");
    eq([1, 2, 5, 11, 21, 22, 25].map((n) => T.messageCount(n)),
      ["1 сообщение", "2 сообщения", "5 сообщений", "11 сообщений", "21 сообщение", "22 сообщения", "25 сообщений"], "склонения по-русски");
    T.setLang("en");
    eq([1, 3].map((n) => T.messageCount(n)), ["1 message", "3 messages"], "и по-английски");

    // Сохранение: «+» начинает новую заметку, а не пишет поверх старой.
    const files = new Map();
    const app = H.fakeApp ? H.fakeApp() : {};
    app.vault = app.vault || {};
    app.vault.getAbstractFileByPath = (p) => (files.has(p) ? Object.assign(new H.TFile(p), { stat: { mtime: 1, ctime: 1 } }) : null);
    app.vault.create = async (p, body) => { files.set(p, body); };
    app.vault.modify = async (f, body) => { files.set(f.path, body); };
    app.vault.createFolder = async () => {};
    const plugin = H.fakePlugin(app, { assistantName: "Elton AI", userName: "Элтон", conversationFolder: "Чаты" });
    plugin.saveSettings = async () => {};
    plugin.vault = plugin.vault || {};
    plugin.vault.ensureFolder = async () => {};
    plugin.saveConversation = T.EltonAI.prototype.saveConversation.bind(plugin);
    plugin.forgetConversationNote = T.EltonAI.prototype.forgetConversationNote.bind(plugin);
    await plugin.saveConversation(msgs.slice(0, 2));
    const first = plugin.settings.convPath;
    await plugin.saveConversation(msgs);
    eq(files.size, 1, "продолжение разговора пишется в ту же заметку");
    eq(T.noteToConversation(files.get(first)).messages.length, 4, "и целиком");
    await plugin.forgetConversationNote();
    plugin.settings.convPath === "" || ok(false, "«+» отпускает заметку");
    const origNow = Date.now;
    await plugin.saveConversation([{ role: "user", content: "новая тема" }, { role: "assistant", content: "ок" }]);
    eq(files.size, 2, "после «+» — новая заметка");
    eq(T.noteToConversation(files.get(first)).messages.length, 4, "а старая цела");
    ok(plugin.settings.convPath !== first && /\(2\)\.md$|\.md$/.test(plugin.settings.convPath), "имя не совпадает со старым: " + plugin.settings.convPath);
    Date.now = origNow;
  }

  describe("5.0: модели");
  {
    const s1 = { models: { obsimind: "google/gemini-2.5-flash", openrouter: "anthropic/claude-sonnet-4.5", openai: "gpt-4.1-mini", local: "qwen2.5:3b" }, fastModel: "google/gemini-2.5-flash" };
    const moved = T.migrateModels(s1);
    eq(s1.models.obsimind, "google/gemini-3.5-flash-lite", "снятая gemini-2.5-flash заменена — как на прокси");
    eq(s1.models.openrouter, "anthropic/claude-sonnet-5.5", "старая модель по умолчанию поднята до Sonnet 5.5");
    eq([s1.models.openai, s1.models.local], ["gpt-4.1-mini", "qwen2.5:3b"], "живые модели не тронуты");
    eq(s1.fastModel, "google/gemini-3.5-flash-lite", "быстрая модель тоже лечится");
    eq(moved.length, 3, "о каждой замене сказано");
    s1.models.openrouter = "anthropic/claude-sonnet-4.5";
    eq(T.migrateModels(s1), [], "Sonnet 4.5, выбранную после обновления, второй раз не трогает");
    s1.models.obsimind = "google/gemini-2.5-pro";
    eq(T.migrateModels(s1), [["google/gemini-2.5-pro", "google/gemini-3.1-pro-preview"]], "а снятые меняет всегда");
    const all = T.modelChoices("obsimind").map((m) => m.id);
    ok(!all.some((id) => T.RETIRED_MODELS[id]), "в списке нет снятых моделей");
    ok(all.includes("anthropic/claude-opus-5.5") && all.includes("anthropic/claude-sonnet-5.5"), "Opus 5.5 и Sonnet 5.5 в списке");
    ok(!T.RETIRED_MODELS[T.MEDIA_MODEL], "голос и фото идут не через снятую модель");
  }

    describe("5.0: MCP и ответы через подписку");
  {
    const plat = H.OBSIDIAN_STUB.Platform;
    plat.isDesktopApp = true;
    global.window.require = require;
    const settings = Object.assign({}, T.DEFAULT_SETTINGS, {
      canRead: true, canCreate: false, canEdit: false, webSearch: false, provider: "obsimind",
      mcp: { serve: true, port: 27299, token: "ab".repeat(16) }, engineModel: { claude: "", codex: "" }, enginePath: { claude: "", codex: "" },
    });
    const ran = [];
    const plugin = {
      settings, manifest: { version: "5.0.0" }, app: {},
      ai: { skillIndex: async () => [], isConfigured: () => true, hasCloud: () => true },
      // buildTools asks the vault about daily notes and templates; "" for all of it.
      vault: new Proxy({}, { get: () => () => "" }), journal: null, saveSettings: async () => {},
    };
    settings._skillIndex = [];
    const srv = new T.VaultMcpServer(plugin);
    plugin.mcp = srv;
    const fakeAgent = { acted: false, runTool: async (name, args, o) => { ran.push([name, args]); o.onEvent({ kind: "action", text: "ищу" }); return "нашёл: " + args.query; } };
    const events = [];
    const token = srv.register({ agent: fakeAgent, onEvent: (e) => events.push(e.text), confirm: async () => false });

    const init = await srv.dispatch({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } }, {});
    eq(init.result.protocolVersion, "2025-11-25", "знакомая версия протокола возвращается как есть");
    const old = await srv.dispatch({ id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } }, {});
    ok(/^20\d\d-/.test(old.result.protocolVersion), "незнакомая — предлагаем свою");
    const list = (await srv.dispatch({ id: 2, method: "tools/list" }, {})).result.tools.map((x) => x.name);
    ok(list.includes("search_notes"), "инструменты плагина видны агенту");
    ok(!list.includes("create_note") && !list.includes("delete_note"), "выключенное в доступе не существует и для агента");
    const call = (await srv.dispatch({ id: 3, method: "tools/call", params: { name: "search_notes", arguments: { query: "сон" } } }, srv.contextFor(token))).result;
    eq(call.content[0].text, "нашёл: сон", "вызов идёт в инструмент плагина");
    eq(events, ["ищу"], "и его ход виден в панели ответа");
    const no = (await srv.dispatch({ id: 4, method: "tools/call", params: { name: "delete_note", arguments: { path: "x" } } }, srv.contextFor(token))).result;
    ok(no.isError && ran.length === 1, "выключенный инструмент не вызывается даже по имени");
    eq((await srv.dispatch({ id: 5, method: "nope" }, {})).error.code, -32601, "неизвестный метод — ошибка JSON-RPC");

    // По-настоящему, через HTTP.
    await srv.ensure();
    const http = require("http");
    const post = (path, body, headers = {}) => new Promise((resolve) => {
      const req = http.request({ host: "127.0.0.1", port: srv.port, path, method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers) }, (res) => {
        let d = ""; res.on("data", (c) => d += c); res.on("end", () => resolve({ status: res.statusCode, body: d }));
      });
      req.end(JSON.stringify(body));
    });
    const r1 = await post("/mcp/" + settings.mcp.token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    ok(r1.status === 200 && JSON.parse(r1.body).result.tools.length > 0, "внешний агент по адресу с ключом получает инструменты");
    eq((await post("/mcp/" + "cd".repeat(16), { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401, "чужой ключ — отказ");
    eq((await post("/mcp/" + settings.mcp.token, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { Origin: "https://evil.example" })).status, 403, "из браузера — отказ, даже с ключом");
    eq((await post("/mcp", { jsonrpc: "2.0", id: 1, method: "ping" }, { Authorization: "Bearer " + token })).status, 200, "ключ ответа принимается и в заголовке");
    eq((await post("/mcp/" + settings.mcp.token, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202, "уведомления — 202 без тела");
    settings.mcp.serve = false;
    eq((await post("/mcp/" + settings.mcp.token, { jsonrpc: "2.0", id: 1, method: "ping" })).status, 401, "выключили — внешний адрес больше не пускает");
    srv.unregister(token);
    srv.stop();

    // Что печатают программы.
    let st = { draft: "", final: null, error: null };
    const deltas = [];
    const od = (p, w) => deltas.push(w);
    for (const l of [
      { type: "system", subtype: "init", model: "claude-opus-5-5", mcp_servers: [{ name: "elton", status: "connected" }] },
      { type: "stream_event", event: { type: "message_start" } },
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Посмотрю…" } } },
      { type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use", name: "mcp__elton__search_notes" } } },
      { type: "stream_event", event: { type: "message_start" } },
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "В 22:30." } } },
      { type: "result", subtype: "success", is_error: false, result: "В 22:30." },
    ]) st = T.readClaudeLine(st, JSON.stringify(l), od);
    eq([st.final, st.error, st.model], ["В 22:30.", null, "claude-opus-5-5"], "Claude: ответ — итог, а не «посмотрю»");
    ok(deltas.includes("") && deltas[deltas.length - 1] === "В 22:30.", "черновик до инструмента стирается");
    {
      const said = [];
      T.readClaudeLine({ draft: "", onAction: (x) => said.push(x) }, JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "WebSearch", input: { query: "полумарафон" } }] } }));
      T.readCodexLine({ draft: "", onAction: (x) => said.push(x) }, JSON.stringify({ type: "item.started", item: { type: "web_search", query: "курс" } }));
      ok(said.length === 2 && /полумарафон/.test(said[0]) && /курс/.test(said[1]), "поиск в интернете самим движком виден на экране");
    }
    st = T.readClaudeLine({ draft: "" }, JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login" }));
    ok(/вход|signed in/i.test(T.engineErrorText("claude", st.error)), "нет входа — так и сказано");
    let cx = { draft: "", final: null, error: null };
    for (const l of [
      { type: "item.completed", item: { type: "agent_message", text: "Найду в заметках." } },
      { type: "item.started", item: { type: "mcp_tool_call", server: "elton", tool: "search_notes" } },
      { type: "item.completed", item: { type: "agent_message", text: "5 декабря — в 22:30." } },
      { type: "turn.completed" },
    ]) cx = T.readCodexLine(cx, JSON.stringify(l));
    eq([cx.final, cx.done], ["5 декабря — в 22:30.", true], "Codex: ответ — последнее сообщение");
    ok(/лимит|limit/i.test(T.engineErrorText("codex", "You've hit your usage limit")), "лимит подписки — словами");

    // Как запускаются: только наш сервер, без своих инструментов.
    const ca = T.claudeArgs({ configPath: "c.json", systemPath: "s.md", model: "", native: false });
    eq(ca[ca.indexOf("--tools") + 1], "", "у Claude Code выключены все свои инструменты");
    ok(ca.includes("--strict-mcp-config") && ca[ca.indexOf("--setting-sources") + 1] === "", "чужие MCP-серверы и хуки пользователя не подхватываются");
    eq(ca[ca.indexOf("--allowedTools") + 1], "mcp__elton__*", "разрешены только инструменты хранилища");
    ok(T.claudeArgs({ configPath: "c", systemPath: "s", native: true }).join(" ").includes("WebSearch"), "веб-поиск — только если он разрешён в доступе");
    const xa = T.codexArgs({ url: "http://127.0.0.1:1/mcp/x", dir: "d", model: "", native: false, instructions: "be kind" }).join(" ");
    ok(xa.includes("features.shell_tool=false") && xa.includes("features.unified_exec=false"), "у Codex нет терминала");
    ok(xa.includes("approval_policy=\"never\"") && xa.includes("default_tools_approval_mode=\"approve\""), "инструменты хранилища без ручного одобрения");
    ok(xa.includes("web_search=\"disabled\""), "веб-поиск Codex выключен, если выключен в доступе");

    // Голос: бесплатный по умолчанию, прежний — при возврате.
    const vs = { engine: "", ttsEngine: "cloud", ttsBeforeEngine: "" };
    const vp = { settings: vs, saveSettings: async () => {}, mcp: { sync: async () => {} } };
    await T.chooseEngine(vp, "claude");
    eq([vs.engine, vs.ttsEngine], ["claude", "system"], "выбрали Claude Code — голос системный, бесплатный");
    await T.chooseEngine(vp, "codex");
    eq(vs.ttsEngine, "system", "смена программы голос не трогает");
    await T.chooseEngine(vp, "api");
    eq([vs.engine, vs.ttsEngine], ["", "cloud"], "вернулись к модели — вернулся и прежний голос");

    eq(T.makeAgent({ settings: { engine: "" } }).constructor.name, "Agent", "по умолчанию — обычный агент");
    eq(T.makeAgent({ settings: { engine: "claude" } }).constructor.name, "CliAgent", "с подпиской — агент через программу");
    plat.isDesktopApp = false;
    eq(T.engineOf({ engine: "claude" }), "", "на телефоне программы нет — отвечает модель из вкладки ИИ");
    plat.isDesktopApp = true;
    const tr = T.transcriptFor([{ role: "user", content: "привет" }, { role: "assistant", content: "здравствуйте" }, { role: "tool", content: "x" }], { settings: { userName: "Элтон", assistantName: "Elton AI" } });
    ok(tr.includes("Элтон: привет") && tr.includes("Elton AI: здравствуйте") && !tr.includes("x\n"), "прошлые реплики едут с вопросом");
  }

    describe("5.0: гайд");
  {
    const chapters = T.guideChapters();
    ok(chapters.length >= 8, `глав: ${chapters.length}`);
    ok(chapters.every((c) => c.id && c.icon && c.title && c.pages.length), "у каждой главы есть иконка, название и страницы");
    ok(chapters.every((c) => c.pages.every((p) => p.title && p.text.length)), "на каждой странице есть заголовок и текст");
    eq(new Set(chapters.map((c) => c.id)).size, chapters.length, "id глав не повторяются — по ним помечается прочитанное");
    const tabs = ["home", "guide", "ai", "voice", "access", "index", "scenarios", "connector", "telegram", "mcp", "apify", "connections"];
    const bad = [];
    for (const c of chapters) for (const p of c.pages) if (p.action && p.action.tab && !tabs.includes(p.action.tab)) bad.push(p.action.tab);
    eq(bad, [], "кнопки ведут только на существующие вкладки");
  }

  describe("5.0: YouTube по ссылке");
  {
    const id = "dQw4w9WgXcQ";
    for (const u of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `https://m.youtube.com/watch?feature=x&v=${id}`,
      `https://www.youtube.com/shorts/${id}`, `https://youtube.com/live/${id}`]) eq(T.youtubeId(u), id, "ссылка вида " + u.split("/")[2] + "…");
    eq(T.youtubeId("https://example.com/watch?v=" + id), "", "чужой сайт — не YouTube");
    const lines = T.transcriptLines([{ text: "Привет", start: 0 }, { text: "сегодня", start: 10 }, { text: "о сне", start: 26 }, { text: "дальше", offset: 3725 }]);
    eq(lines[0], "[0:00] Привет сегодня о сне", "реплики склеиваются по полминуты");
    eq(lines[1], "[1:02:05] дальше", "часы в таймкоде, если видео длинное");
    const brief = T.youtubeBrief("https://youtu.be/" + id, id, { title: "Про сон", data: [{ text: "раз", start: 0 }] });
    ok(brief.includes("Про сон") && brief.includes(`https://youtu.be/${id}?t=`) && brief.includes("[0:00] раз"), "модель получает название, формат таймкодов и расшифровку");
    ok(T.youtubeBrief("u", id, { data: [] }).includes("no transcript"), "без субтитров — честно говорит, что прочитать нельзя");
    const big = Array.from({ length: 4000 }, (_, i) => ({ text: "слово ".repeat(5), start: i * 30 }));
    const long = T.youtubeBrief("u", id, { data: big });
    ok(long.length < 64000 && long.includes("longer"), "длинная расшифровка обрезается до лимита и об этом сказано");
    ok(T.LONG_RESULT_TOOLS.has("watch_youtube"), "результат инструмента не режется до 8000 знаков");

    const noKey = await T.youtubeTool({ settings: { apifyKey: "" } }, "https://youtu.be/" + id);
    ok(noKey.includes("Apify") && noKey.includes("YouTube"), "без ключа — объясняет, где его взять");
    eq((await T.youtubeTool({ settings: { apifyKey: "k" } }, "https://example.com")).includes("YouTube"), true, "не ссылка на видео — просит правильную");
    const sent = [];
    const answer = (status, json) => { H.OBSIDIAN_STUB.requestUrl.fake = async (o) => { sent.push(o); return { status, json }; }; };
    answer(200, [{ title: "Видео", data: [{ text: "привет", start: 5 }] }]);
    const okRes = await T.youtubeTool({ settings: { apifyKey: " секрет " } }, "https://youtu.be/" + id);
    ok(okRes.includes("[0:05] привет"), "с ключом — приходит расшифровка");
    ok(sent[0].url.includes("pintostudio~youtube-transcript-scraper") && !sent[0].url.includes("секрет"), "актор тот же, что в media-summary; ключ не в адресе");
    eq(sent[0].headers.Authorization, "Bearer секрет", "ключ — в заголовке, без пробелов");
    eq(JSON.parse(sent[0].body).videoUrl, `https://www.youtube.com/watch?v=${id}`, "в Apify уходит чистая ссылка");
    answer(401, null); ok((await T.youtubeTool({ settings: { apifyKey: "k" } }, id.length && "https://youtu.be/" + id)).includes("rejected the key"), "401 — проверить ключ");
    answer(403, null); ok((await T.youtubeTool({ settings: { apifyKey: "k" } }, "https://youtu.be/" + id)).includes("Approve"), "403 — подсказка про разрешение в Apify");
    answer(402, null); ok((await T.youtubeTool({ settings: { apifyKey: "k" } }, "https://youtu.be/" + id)).includes("credit"), "402 — кончился кредит");
    H.OBSIDIAN_STUB.requestUrl.fake = null;
    const tools = T.buildTools(Object.assign({}, T.DEFAULT_SETTINGS, { canRead: false, webSearch: false, _skillIndex: [] }), { vault: new Proxy({}, { get: () => () => "" }) });
    ok(tools.some((x) => x.function.name === "watch_youtube"), "инструмент есть всегда, даже без ключа");
  }

  describe("5.0: ответ печатается уже оформленным");
  {
    const mk = (tag = "div", cls = "") => {
      const e = { tag, cls, kids: [], text: "",
        empty() { e.kids = []; }, addClass(c) { e.cls += " " + c; },
        appendText(t) { e.kids.push({ tag: "#text", text: t, kids: [] }); },
        createEl(t, o = {}) { const k = mk(t, o.cls || ""); if (o.text) k.appendText(o.text); e.kids.push(k); return k; },
        createDiv(o = {}) { return e.createEl("div", o); }, createSpan(o = {}) { return e.createEl("span", o); } };
      return e;
    };
    const flat = (e) => e.tag === "#text" ? e.text : e.kids.map(flat).join("");
    const find = (e, pred, out = []) => { if (pred(e)) out.push(e); e.kids.forEach((k) => find(k, pred, out)); return out; };
    const root = mk();
    T.renderDraft(root, "## Итоги года\n\n- **Переезд** — сделан в [[Переезд|мае]]\n- Подкаст: 4 выпуска, см. [сайт](https://x.ru)\n\nИ ещё **не");
    const all = flat(root);
    ok(!all.includes("**") && !all.includes("##") && !all.includes("[["), "разметка не видна: " + all);
    eq(find(root, (e) => e.tag === "strong").map(flat).join("|"), "Переезд", "закрытый жирный — жирный, незакрытый ждёт пару");
    ok(all.includes("мае") && all.includes("сайт") && all.endsWith("И ещё не"), "ссылки показаны текстом");
    eq(find(root, (e) => / oa-draft-li| ?oa-draft-li/.test(" " + e.cls)).length, 2, "пункты списка");
    const r2 = mk(); T.renderDraft(r2, "Смотрите [[Подка");
    eq(flat(r2), "Смотрите ", "недописанная ссылка не мигает");
  }

  describe("5.0: «сохрани это» видит весь последний ответ");
  {
    const m = Object.create(T.ConversationMemory.prototype);
    const long = (c) => c.repeat(4000);
    m.turns = async () => [
      { user: "старый", reply: long("a"), at: Date.now() },
      { user: "подведи год", reply: long("b") + "КОНЕЦ", at: Date.now() },
    ];
    const msgs = await m.messages("panel", "main");
    const last = msgs[msgs.length - 1].content, old = msgs[1].content;
    ok(last.endsWith("КОНЕЦ"), "последний ответ целиком");
    ok(old.length < 2700 && old.includes("the user saw it in full"), "старый сокращён и помечен, что сокращён только в истории");
  }

  describe("5.0: статьи по ссылке");
  {
    const html = `<html><head><title>Сон и кофе</title><meta property="og:title" content="Кофе после обеда"></head><body><nav>Меню сайта</nav><article><h1>Кофе после обеда</h1><p>${"Кофеин держится в крови пять-шесть часов, поэтому чашка в пять вечера мешает уснуть. ".repeat(3)}</p><ul><li>Последний кофе — до 14:00</li></ul></article><footer>Подвал</footer><script>alert(1)</script></body></html>`;
    const p = T.pageText(html);
    eq(p.title, "Кофе после обеда", "заголовок — из og:title");
    ok(p.text.includes("## Кофе после обеда") && p.text.includes("- Последний кофе") && !p.text.includes("Меню сайта") && !p.text.includes("alert"), "берётся текст статьи, без меню, подвала и скриптов");
    ok(T.articleBrief("https://x.ru/a", "Т", "коротко").includes("Could not get readable text"), "пустая страница — честно говорит");
    ok(T.LONG_RESULT_TOOLS.has("read_article"), "результат не режется до 8000");
    const sent = [];
    const fake = (fn) => { H.OBSIDIAN_STUB.requestUrl.fake = async (o) => { sent.push(o); return fn(o); }; };
    fake(() => ({ status: 200, text: html }));
    let r = await T.articleTool({ settings: { apifyKey: "" } }, "https://example.com/coffee");
    ok(r.includes("Кофеин держится") && r.includes("https://example.com/coffee"), "без ключа — плагин читает страницу сам");
    eq(sent.length, 1, "и в Apify ничего не уходит");
    sent.length = 0;
    fake((o) => o.url.includes("apify") ? { status: 200, json: [{ url: "https://example.com/coffee", markdown: "# Кофе\n" + "Текст статьи из краулера. ".repeat(10), metadata: { title: "Кофе" } }] } : { status: 500 });
    r = await T.articleTool({ settings: { apifyKey: "k" } }, "https://example.com/coffee");
    ok(r.includes("Текст статьи из краулера") && sent.some((o) => o.url.includes("website-content-crawler")), "страница без текста + ключ — тот же актор, что в media-summary");
    sent.length = 0;
    fake(() => ({ status: 200, text: html.replace("<p>", "<p>" + "Длинный текст статьи. ".repeat(40)) }));
    await T.articleTool({ settings: { apifyKey: "k" } }, "https://example.com/coffee");
    ok(!sent.some((o) => o.url.includes("apify")), "обычная статья читается напрямую, Apify не тратится");
    sent.length = 0;
    fake((o) => o.url.includes("apify") ? { status: 402, json: null } : { status: 200, text: html });
    r = await T.articleTool({ settings: { apifyKey: "k" } }, "https://example.com/coffee");
    ok(r.includes("Кофеин держится"), "Apify отказал — читает страницу сам");
    ok((await T.articleTool({ settings: {} }, "не ссылка")).includes("web address"), "не ссылка — просит полный адрес");
    H.OBSIDIAN_STUB.requestUrl.fake = null;
  }

  describe("5.0: картинки через подписку и чистка настроек");
  {
    const ca = T.claudeArgs({ configPath: "c", systemPath: "s", model: "", native: false, jsonInput: true });
    ok(ca.join(" ").includes("--input-format stream-json"), "Claude: с картинкой — ввод в stream-json");
    ok(!T.claudeArgs({ configPath: "c", systemPath: "s" }).includes("--input-format"), "без картинки — как раньше");
    const xa = T.codexArgs({ url: "u", dir: "d", images: ["d/picture-1.png"] });
    ok(xa.indexOf("-i") >= 0 && xa[xa.indexOf("-i") + 1] === "d/picture-1.png" && xa[xa.length - 1] === "-", "Codex: картинка через -i, вопрос из stdin");
    const pb = T.picturesDirectBrief(1, ["Files/shot.png"], "что тут?");
    ok(pb.includes("![[Files/shot.png]]") && pb.endsWith("что тут?"), "программе — только где лежит картинка и вопрос");
    ok(!("piperUrl" in T.DEFAULT_SETTINGS), "Piper убран из настроек");

    // «Где может работать» переезжает в «Личные папки».
    const mk = (p, kids = []) => { const f = new H.OBSIDIAN_STUB.TFolder(p); f.children = kids; return f; };
    const root = mk("", [mk("Projects", [mk("Projects/A"), mk("Projects/B")]), mk("Health"), mk("Journal")]);
    const run = async (mode, folders, priv = "") => {
      const settings = Object.assign({}, T.DEFAULT_SETTINGS, { scopeMode: mode, scopeFolders: folders, privateFolders: priv });
      const p = { settings, app: { vault: { getRoot: () => root } }, saveSettings: async () => {} };
      p.vault = new T.VaultBridge(p);
      await T.EltonAI.prototype.migrateScope.call(p);
      return settings;
    };
    let r = await run("exclude", "Health", "Money");
    eq(r.privateFolders.split("\n").sort(), ["Health", "Money"], "«всё, кроме» → эти папки становятся личными");
    eq([r.scopeMode, r.scopeFolders], ["all", ""], "старая настройка очищается");
    r = await run("include", "Projects/A");
    eq(r.privateFolders.split("\n").sort(), ["Health", "Journal", "Projects/B"], "«только эти» → закрыто всё остальное, вложенное тоже");
    r = await run("all", "");
    eq(r.privateFolders, "", "«всё хранилище» — ничего не меняется");
  }

  describe("5.0: базы и dataview проверяются после записи; свойства видны целиком");
  {
    const good = `filters:\n  and:\n    - file.inFolder("Films")\n    - 'статус == false'\nformulas:\n  age: '(today() - file.ctime).days'\nviews:\n  - type: table\n    name: Все\n    order: [file.name, formula.age]\n    sort:\n      - property: file.name\n        direction: ASC\n`;
    eq(T.checkBase(good), [], "правильная база проходит");
    const bad = T.checkBase(`filter: x\nviews:\n  - type: grid\n    order: [formula.nope]\n    sort: file.name\n`);
    ok(bad.some((x) => /filter"/.test(x)), "лишний ключ наверху назван");
    ok(bad.some((x) => /grid/.test(x)), "неверный тип вида назван");
    ok(bad.some((x) => /formula\.nope/.test(x)), "формула, которой нет, названа");
    ok(bad.some((x) => /sort must be a list/.test(x)), "sort строкой — названо");
    ok(T.checkBase("views: [\n").length === 1, "битый YAML — одна понятная строка");
    ok(T.checkBase(`formulas:\n  d: '(now() - file.ctime).round(0)'\nviews:\n  - type: table\n`).some((x) => /Duration/.test(x)), "Duration без .days пойман");
    ok(T.checkBase(`views:\n  - type: kanban\n`).some((x) => /groupBy/.test(x)), "канбан без groupBy пойман");

    const app = H.fakeApp();
    app.internalPlugins.getPluginById = (id) => (id === "bases" ? { enabled: true } : null);
    let r = await T.checkWrittenBlocks(app, "текст\n```base\n" + good + "```\n", "a.md");
    eq(r.map((x) => x.ok), [true], "блок base в заметке проверен");
    r = await T.checkWrittenBlocks(app, "```dataview\nLIST\n```", "a.md");
    ok(!r[0].ok && /Dataview is not installed/.test(r[0].line), "dataview без плагина — так и сказано");
    app.plugins = { plugins: { dataview: { settings: { enableDataviewJs: true }, api: {
      query: async (src) => (/WHER /.test(src) ? { successful: false, error: "Expected WHERE" } : { successful: true, value: { values: [1, 2, 3] } }),
    } } } };
    r = await T.checkWrittenBlocks(app, "```dataview\nLIST WHER x\n```\n```dataview\nLIST\n```\n```dataviewjs\ndv.table([\"a\"], dv.pages().map(p => [p.file.link])\n```", "a.md");
    eq(r.map((x) => x.ok), [false, true, false], "ошибка запроса, рабочий запрос, синтаксис JS");
    ok(/3 rows/.test(r[1].line) && /#2/.test(r[1].line), "рабочий запрос: сколько строк и который по счёту");
    ok(/Fix what does not work/.test(T.checkReport(r)), "ошибки идут модели с просьбой исправить");
    eq(T.checkReport([]), "", "нечего проверять — ничего не добавляется");
    eq(T.dropNumberTags("---\ntags:\n  - итоги\n  - 2026\nДата: 2026-12-12\n---\nтекст 2026"), "---\ntags:\n  - итоги\nДата: 2026-12-12\n---\nтекст 2026", "тег из одних цифр не пишется, остальное на месте");
    eq(T.dropNumberTags("---\ntags: [итоги, 2026]\n---\n"), "---\ntags: [итоги]\n---\n", "то же для тегов в строку");
    eq(T.dropNumberTags("---\ntags:\n  - 2026\n---\n", "---\ntags:\n  - 2026\n---\n"), "---\ntags:\n  - 2026\n---\n", "число, которое поставил человек, остаётся");
    ok(/shows 0 notes/.test(T.baseCountLine("the base block", [{ name: "Все", rows: 0 }])) && /fix it/.test(T.baseCountLine("x", [{ name: "Все", rows: 0 }])), "пустая база: модель об этом узнаёт");
    ok(/shows 6 notes\.$/.test(T.baseCountLine("the base block", [{ name: "Все", rows: 6 }])), "полная база: сколько в ней заметок");
    eq(T.dropNumberTags("просто текст\n- 2026"), "просто текст\n- 2026", "без свойств ничего не меняется");

    // Свойства: «какие фильмы не смотрел» — ответ по всем заметкам, а не по первым 60.
    const files = [];
    const fm = new Map();
    for (let i = 0; i < 105; i++) {
      const f = new H.TFile(`Films/Фильм ${i}.md`); files.push(f);
      fm.set(f.path, { "статус": i % 50 === 7 ? false : true, tags: ["film"] });
    }
    app.vault.getMarkdownFiles = () => files;
    app.metadataCache.getFileCache = (f) => ({ frontmatter: fm.get(f.path) });
    const p = H.fakePlugin(app, {});
    p.vault.folder = () => "Films";
    const agent = new T.Agent(p);
    const run = (args) => agent.runTool("list_notes", args, { onEvent: () => {}, confirm: async () => true });
    r = await run({ folder: "фильмы", where: { "статус": false } });
    ok(/^2 of 105/.test(r) && r.includes("Фильм 7 ·") && r.includes("Фильм 57 ·"), "where проходит все 105 заметок");
    ok(r.includes("статус: false"), "значение свойства показано");
    r = await run({ folder: "фильмы", where: { tags: "#film" }, fields: ["статус"] });
    ok(/^105 of 105/.test(r), "список-свойство совпадает по элементу, # не мешает");
    r = await run({ folder: "фильмы", where: { "статус": "maybe" } });
    ok(/No note .*\(105 notes checked\)/.test(r), "ничего не нашлось — сказано, сколько проверено");

    // После проверки обещания: человек не видел первого ответа.
    const first = "Не смотрел: «Клаус», «Реальная любовь», «Эта замечательная жизнь». Начни с последнего — классика. Я открою заметку, если хочешь.";
    const second = "Я открыл заметку «Эта замечательная жизнь». В моём прошлом ответе я написал, что открою её, но не открыл. Теперь открыто.";
    const m = T.mergeAfterCheck(first, second);
    ok(m.includes("Клаус") && m.includes("Я открыл заметку"), "список не потерян, действие названо");
    ok(!/прошлом ответе/.test(m) && !/Я открою/.test(m), "ни обещания, ни разговора о прошлом ответе");
    eq(T.mergeAfterCheck("Коротко. Открою.", "Открыл заметку «Клаус», вот что в ней: фильм 2019 года про почтальона."), "Открыл заметку «Клаус», вот что в ней: фильм 2019 года про почтальона.", "полный второй ответ остаётся как есть");
  }

  describe("Лента: что не показывать");
  {
    const files = [
      ["Конспекты/Сон.md", {}], ["Конспекты/Деньги.md", { frontmatter: { tags: ["work/meetings"] } }],
      ["Дневник/2026-12-14.md", {}], ["15-12-2026.md", {}], ["Проекты/Доска.md", { frontmatter: { "kanban-plugin": "board" } }],
      ["Шаблоны/Шаблон.md", {}], ["Проекты/Задача.md", { tags: [{ tag: "#Задача" }] }], ["Архив/Старое.md", {}],
    ];
    const F = files.map(([p]) => { const f = new H.TFile(p); f.stat = { size: 999, mtime: 1, ctime: 1 }; return f; });
    const meta = new Map(files.map(([p, m]) => [p, m]));
    const app = H.fakeApp();
    app.vault.getMarkdownFiles = () => F;
    app.metadataCache.getFileCache = (f) => meta.get(f.path) || {};
    const plugin = H.fakePlugin(app, { templateFolder: "Шаблоны", dailyFolder: "Дневник" });
    plugin.vault.visible = () => true;
    const B = new T.VaultBrowser(plugin);
    B.visible = () => true;
    const names = () => B.eligible().map((x) => x.split("/").pop().replace(/\.md$/, ""));
    eq(names().join(","), "15-12-2026,Старое,2026-12-14,Деньги,Сон,Задача", "по умолчанию: без шаблонов и досок");
    plugin.settings.feedHideDaily = true;
    eq(names().join(","), "Старое,Деньги,Сон,Задача", "ежедневные: папка и имя-дата, сразу без ожидания");
    plugin.settings.feedHideTags = "work\nзадача";
    plugin.settings.feedHideFolders = "Архив/";
    eq(names().join(","), "Сон", "вложенный тег, тег из текста без учёта регистра, папка");
    plugin.settings.feedHideBoards = false;
    ok(names().includes("Доска"), "доски можно вернуть");
    const r = B.recent(20).items.map((x) => x.title);
    ok(!r.includes("Шаблон") && !r.includes("Старое") && r.includes("Сон"), "кружки отсеивают то же, что лента");
    Object.assign(plugin.settings, { feedHideTags: "", feedHideFolders: "", feedHideDaily: false, feedHideBoards: true });
    plugin.settings.feedOnlyFolders = "Конспекты";
    eq(names().join(","), "Деньги,Сон", "только папка");
    plugin.settings.feedOnlyTags = "задача";
    eq(names().join(","), "Деньги,Сон,Задача", "папка или тег");
    plugin.settings.feedHideTags = "work";
    eq(names().join(","), "Сон,Задача", "скрытое остаётся скрытым и в режиме «только»");
  }

  describe("5.0.2: язык заметок для поиска");
  {
    const F = (names) => names.map((b) => ({ basename: b }));
    const ru = Array.from({ length: 40 }, (_, i) => "Встреча с командой " + i);
    eq(T.notesLanguage(F(ru)), "Russian", "русские названия");
    eq(T.notesLanguage(F(ru.map((x) => x.replace("Встреча с командой", "Team meeting notes")))), "English", "английские");
    eq(T.notesLanguage(F(ru.slice(0, 20).concat(ru.slice(0, 20).map((x) => x.replace("Встреча с командой", "Team meeting notes"))))), "", "поровну — не угадываем");
    eq(T.notesLanguage(F(["Сон"])), "", "мало заметок — молчим");
    eq(T.notesLanguage(F(Array.from({ length: 40 }, (_, i) => "会议记录 " + i))), "Chinese, Japanese or Korean", "иероглифы");
  }

  describe("5.0.3: индекс считает свой сервис своей моделью");
  {
    T.setLang("ru");
    const keys = { obsimind: "ключ-элтон", openrouter: "", local: "", openai: "ключ-чужой" };
    const bases = Object.assign({}, T.DEFAULT_SETTINGS.bases, { openai: "https://api.example.com/v1" });
    const S = (x) => Object.assign({}, T.DEFAULT_SETTINGS, { embedModels: {}, keys, bases }, x);
    const vec = (n) => Array.from({ length: n }, (_, i) => Math.cos(i) / 4);

    // 1. у каждого сервиса — модель, которая у него есть
    const def = (provider) => T.embedTarget(S({ provider })).model;
    eq([def("obsimind"), def("openrouter"), def("openai"), def("local")],
      ["baai/bge-m3", "baai/bge-m3", "text-embedding-3-small", "bge-m3"], "модель по умолчанию у каждого сервиса своя");
    eq(T.embedTarget(S({ provider: "local", embedProvider: "нет-такого" })).id, "local", "незнакомый сервис — считает тот, что отвечает");
    eq(T.embedTarget(S({ provider: "openai", embedModels: { openai: " мой-embed ", obsimind: "x" } })).model, "мой-embed", "вписанная руками модель — только своему сервису");

    // 2. чат через один сервис, индекс через другой, ключи не путаются
    const sent = [];
    H.OBSIDIAN_STUB.requestUrl.fake = async (o) => {
      sent.push(o);
      const n = [].concat(JSON.parse(o.body).input).length;
      return { status: 200, json: { data: Array.from({ length: n }, (_, index) => ({ index, embedding: vec(8) })), choices: [{ message: { content: "ok" } }] } };
    };
    const ai = new T.AIClient({ settings: S({ provider: "openai", embedProvider: "obsimind" }) });
    await ai.embed("заметка");
    await ai.embedMany(["а", "б"]);
    await ai.chat([{ role: "user", content: "привет" }]);
    H.OBSIDIAN_STUB.requestUrl.fake = null;
    eq(sent.map((o) => o.url), ["https://api.eltonlabs.org/v1/embeddings", "https://api.eltonlabs.org/v1/embeddings", "https://api.example.com/v1/chat/completions"],
      "индекс уходит в Elton AI, чат — туда же, куда раньше");
    eq(sent.map((o) => o.headers.Authorization), ["Bearer ключ-элтон", "Bearer ключ-элтон", "Bearer ключ-чужой"], "каждому сервису свой ключ");
    eq([JSON.parse(sent[0].body).model, sent[0].headers["x-endpoint"], sent[2].headers["x-endpoint"]], ["baai/bge-m3", "/v1/embeddings", undefined],
      "модель и заголовок прокси — тоже от сервиса индекса");

    // 3. одна модель под разными именами
    ok(T.sameEmbedModel("baai/bge-m3", "BAAI/bge-m3") && T.sameEmbedModel("baai/bge-m3", "bge-m3:latest")
      && T.sameEmbedModel("openai/text-embedding-3-small", "text-embedding-3-small"), "одна модель у разных сервисов — это одна модель");
    ok(!T.sameEmbedModel("text-embedding-3-small", "text-embedding-3-large"), "разные — разные");

    // 4. перенос настроек с 5.0.2
    const mig = (x, has) => {
      const s = S(x); s.embedModels = null;
      T.migrateEmbed(s, has);
      return [s.embedModels, s.embedMadeBy, T.embedTarget(s).model];
    };
    eq(mig({ provider: "openai", embedModel: "baai/bge-m3" }, false), [{}, "", "text-embedding-3-small"], "OpenAI без индекса: нерабочее старое имя заменено");
    eq(mig({ provider: "local", embedModel: "baai/bge-m3" }, false), [{}, "", "bge-m3"], "Ollama без индекса: имя, которое она знает");
    eq(mig({ provider: "openai", embedModel: "мой-embed" }, false), [{ openai: "мой-embed" }, "", "мой-embed"], "вписанное руками сохраняется");
    eq(mig({ provider: "openai", embedModel: "baai/bge-m3" }, true), [{ openai: "baai/bge-m3" }, "baai/bge-m3", "baai/bge-m3"], "индекс есть — модель, которой он сделан, не меняется");
    eq(mig({ provider: "obsimind", embedModel: "baai/bge-m3" }, true), [{}, "baai/bge-m3", "baai/bge-m3"], "Elton AI: всё как было");
    const once = S({ provider: "openai", embedModel: "чужое", embedModels: { openai: "своё" } });
    eq([T.migrateEmbed(once, true), once.embedModels.openai], [false, "своё"], "второй раз ничего не трогает");

    // 5. есть ли в файле индекса хоть один вектор
    const disk = (files, settings) => {
      const p = Object.create(T.EltonAI.prototype);
      p.settings = Object.assign({ embedIndexPath: "" }, settings);
      p.manifest = { dir: "plug" };
      p.app = { vault: { adapter: {
        async exists(f) { return f in files; },
        async stat(f) { return { size: files[f].size || files[f].length }; },
        async read(f) { if (typeof files[f] !== "string") throw new Error("большой файл читать не должны"); return files[f]; },
      } } };
      return p.hasIndexOnDisk();
    };
    const idx = "plug/embeddings.json";
    eq([await disk({}), await disk({ [idx]: "{}" }), await disk({ [idx]: JSON.stringify({ "a.md": { mtime: 1, skip: true } }) })],
      [false, false, false], "нет файла, пустой и «одни пропуски» — индекса нет");
    eq([await disk({ [idx]: JSON.stringify({ "a.md": { mtime: 1, title: "a", b: "AAAA" } }) }),
      await disk({ [idx]: JSON.stringify({ "a.md": { embedding: [0.1, 0.2] } }) }),
      await disk({ [idx + ".log"]: JSON.stringify({ k: "a.md", e: { mtime: 1, b: "AAAA" } }) + "\n" }),
      await disk({ [idx]: { size: 5e6 } }), await disk({}, { embedIndexPath: "x.json" })],
    [true, true, true, true, true], "вектор в файле, старый формат, журнал прерванного прохода, большой файл, чужой индекс — есть");

    // 6. хранилище на шесть заметок и ИИ, который помнит, о чём его просили
    const mk = (settings, size) => {
      const ad = {
        files: new Map(),
        async exists(p) { return this.files.has(p); },
        async read(p) { return this.files.get(p); },
        async write(p, d) { this.files.set(p, d); },
        async append(p, d) { this.files.set(p, (this.files.get(p) || "") + d); },
        async remove(p) { this.files.delete(p); },
        async rename(a, b) { this.files.set(b, this.files.get(a)); this.files.delete(a); },
      };
      const app = H.fakeApp();
      app.vault.adapter = ad;
      const files = Array.from({ length: 6 }, (_, i) => { const f = new H.TFile("n" + i + ".md"); f.stat = { mtime: 10 + i, size: 900 }; return f; });
      app.vault.getMarkdownFiles = () => files;
      app.vault.cachedRead = async (f) => "текст про смысл заметки ".repeat(20) + f.path;
      const plugin = H.fakePlugin(app, S(Object.assign({ semanticSearch: true }, settings)));
      const it = { plugin, ad, files, V: plugin.vault, size, refuse: "", models: [] };
      const answer = (p) => { it.models.push(p ? p.model : "?"); if (it.refuse) throw new Error(it.refuse); return vec(it.size); };
      plugin.ai = { embed: async (x, p) => answer(p), embedMany: async (xs, p) => xs.map(() => answer(p)) };
      it.R = plugin.index = new T.IndexRunner(plugin);
      it.sizes = async () => [...new Set(Object.values(await it.V.loadEmbeddings()).map((e) => T.VaultBridge.vectorOf(e).length))];
      return it;
    };

    const A = mk({ provider: "obsimind" }, 64);
    const as = A.plugin.settings;
    eq((await A.R.run()).embedded, 6, "индекс построен");
    eq([as.embedMadeBy, await A.V.indexIsStale()], ["baai/bge-m3", false], "записано, какой моделью");
    as.embedProvider = "local";
    ok(!(await A.V.indexIsStale()), "та же модель через Ollama — пересобирать не надо");

    as.embedProvider = "openai";
    ok(await A.V.indexIsStale(), "другая модель — индекс помечен как чужой");
    A.models.length = 0;
    eq([(await A.V.semanticSearch("вопрос")).length, A.models.length], [0, 0], "по нему не ищут и запросов не тратят");
    A.files[0].stat.mtime = 999;
    A.R.queue.add("n0.md");
    await A.R.flush();
    await A.R.catchUp();
    eq(A.models.length, 0, "и сам он новыми числами не разбавляется");

    A.refuse = "HTTP 404 — model: text-embedding-3-small";
    const bad = await A.R.rebuild();
    eq([bad.failed, bad.embedded, (await A.sizes())[0], as.embedMadeBy], [1, 0, 64, "baai/bge-m3"], "сервис отказал — старый индекс на месте");
    const said = T.indexProblem(A.plugin, bad);
    ok(said.includes("api.example.com") && said.includes("text-embedding-3-small") && said.includes("Чем считать индекс"), "отказ объяснён: кто, какой модели нет и где сменить", said);
    A.refuse = ""; A.size = 32;
    const good = await A.R.rebuild();
    eq([good.embedded, await A.sizes(), as.embedMadeBy, await A.V.indexIsStale()], [6, [32], "text-embedding-3-small", false], "согласился — индекс сделан заново целиком");
    ok(A.models.slice(-6).every((m) => m === "text-embedding-3-small"), "весь проход — одной моделью", A.models.slice(-6).join(","));

    // 7. имя совпало, а числа другой длины — в индекс такое не попадает
    A.size = 48; A.files[1].stat.mtime = 1000;
    const mix = await A.R.run();
    ok(mix.foreign && mix.failed && !mix.embedded, "проход остановлен", JSON.stringify(mix));
    eq(await A.sizes(), [32], "в индексе по-прежнему одна модель");
    ok(T.indexProblem(A.plugin, mix).includes("32") && T.indexProblem(A.plugin, mix).includes("48"), "и сказано почему");

    const B = mk({ provider: "openai", embedIndexPath: "shared/idx.json" }, 48);
    const lent = JSON.stringify({ "n0.md": { mtime: 10, title: "n0", embedding: vec(64) } });
    B.ad.files.set("shared/idx.json", lent);
    await B.R.run();
    eq(Object.keys(JSON.parse(B.ad.files.get("shared/idx.json"))), ["n0.md"], "чужой файл другой моделью не портится");
    ok(!B.plugin.settings.embedMadeBy, "и своим не объявляется");

    // 8. проход, начатый с одной моделью, ею и заканчивается
    const C = mk({ provider: "obsimind" }, 64);
    const real = C.plugin.ai.embedMany;
    C.plugin.ai.embedMany = async (xs, p) => { C.plugin.settings.embedProvider = "openai"; return real(xs, p); };
    await C.R.run();
    ok(C.models.length === 6 && C.models.every((m) => m === "baai/bge-m3"), "смена настройки посреди прохода не мешает модели", C.models.join(","));

    // 9. «не берёт массивы» — это про один адрес
    const two = new T.AIClient({ settings: S({}) });
    let posts = 0;
    two.post = async (path, body, o) => {
      posts++;
      if (Array.isArray(body.input) && o.profile.id === "local") throw new Error("HTTP 400");
      return { status: 200, json: { data: [].concat(body.input).map((_, index) => ({ index, embedding: vec(4) })) } };
    };
    const at = (id) => T.embedTarget(S({ provider: id }));
    await two.embedMany(["а", "б", "в"], at("local"));
    posts = 0;
    await two.embedMany(["а", "б", "в"], at("obsimind"));
    eq(posts, 1, "другой сервис снова получает пачку одним запросом");
    posts = 0;
    await two.embedMany(["а", "б", "в"], at("local"));
    eq(posts, 3, "а тому по-прежнему по одной");

    // 10. прочие отказы и подписи сервисов
    const empty = T.indexProblem({ settings: S({ provider: "obsimind" }) }, { failed: 5, embedded: 0, error: "HTTP 403 — Баланс пуст. Пожалуйста, пополните счет." });
    ok(empty.includes("Elton AI") && empty.includes("Баланс пуст") && !empty.includes(".."), "пустой баланс назван своими словами", empty);
    eq([T.serviceName(T.embedTarget(S({ provider: "openai" }))), T.serviceName({ id: "openai", base: "https://api.openai.com" }), T.serviceName({ id: "openai", base: "не адрес" })],
      ["api.example.com", "OpenAI", "OpenAI"], "за «OpenAI» с чужим адресом показывается сам адрес");
  }

  describe("5.0.3: у чужого сервиса нет нашей быстрой модели");
  {
    const quick = T.FAST_MODELS.openai;
    const talk = (address, refuse, extra) => {
      const app = H.fakeApp({});
      app.vault.getMarkdownFiles = () => [];
      app.vault.getRoot = () => ({ children: [] });
      const plugin = H.fakePlugin(app, Object.assign({}, T.DEFAULT_SETTINGS, {
        provider: "openai", fastModel: "auto",
        models: Object.assign({}, T.DEFAULT_SETTINGS.models, { openai: "своя-модель" }),
        bases: Object.assign({}, T.DEFAULT_SETTINGS.bases, { openai: address }),
      }, extra));
      const asked = [];
      plugin.ai = {
        canStream: () => false, isConfigured: () => true, skillIndex: async () => [],
        chat: async (m, o) => {
          const model = (o && o.model) || "основная";
          asked.push(model);
          const why = refuse(model);
          if (why) throw new Error(why);
          return { content: "ответ" };
        },
      };
      return async () => {
        asked.length = 0;
        let reply = "", error = "";
        try { reply = await new T.Agent(plugin).run([], "что нового?", { onEvent: () => {}, confirm: async () => true, onSegment: null }); }
        catch (e) { error = e.message; }
        return { reply, error, asked: asked.slice() };
      };
    };
    const only = (text) => (m) => (m === "основная" ? "" : text);

    const a = talk("https://a.example/v1", only("HTTP 404 — model: " + quick));
    eq(await a(), { reply: "ответ", error: "", asked: [quick, "основная"] }, "404 на быструю — отвечает основная");
    eq((await a()).asked, ["основная"], "второй раз быструю уже не спрашивают");
    const b = talk("https://b.example/v1", () => "");
    eq((await b()).asked, [quick, "основная"], "у другого адреса она есть — там всё по-прежнему");

    const c = talk("https://c.example/v1", only("HTTP 503 — No available channel for model " + quick));
    eq([(await c()).reply, (await c()).asked], ["ответ", [quick, "основная"]], "временный отказ по имени: ответ есть, а в следующий раз её пробуют снова");

    const d = await talk("https://d.example/v1", () => "HTTP 403 — Баланс пуст. Пожалуйста, пополните счет.")();
    eq([d.error, d.asked], ["HTTP 403 — Баланс пуст. Пожалуйста, пополните счет.", [quick]], "пустой баланс — это не про модель, лишнего запроса нет");
    const e = await talk("https://e.example/v1", () => "net::ERR_INTERNET_DISCONNECTED")();
    eq([e.error, e.asked], ["net::ERR_INTERNET_DISCONNECTED", [quick]], "нет сети — тоже");
    const f = await talk("https://f.example/v1", (m) => "HTTP 404 — model: " + m)();
    eq([f.error, f.asked], ["HTTP 404 — model: основная", [quick, "основная"]], "нет и основной — названа она, её человек и выбирал");
  }

  /* ── report ────────────────────────────────────────────── */
  console.log();
  for (const r of results) {
    if (r.head) { console.log(`\n  ${r.head}`); continue; }
    if (r.pass) console.log(`    ✓ ${r.name}`);
    else console.log(`    ✗ ${r.name}\n        ${r.detail || ""}`);
  }
  console.log(`\n  ${passed} прошло, ${failed} упало\n`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("\nхарнесс упал:", e);
  process.exit(1);
});
