'use strict';

// ===== Настройки =====
const KUZ = 'https://portal.kuzstu.ru/api/';
const MOODLE = 'https://el.kuzstu.ru';
// Звонки с расписания на kuzstu.ru; можно изменить в настройках
const BELLS = [['09:00', '10:35'], ['10:50', '12:25'], ['13:20', '14:55'], ['15:10', '16:45'], ['17:00', '18:35'], ['18:45', '20:20'], ['20:25', '22:00']];
const DAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

// ===== Память телефона =====
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} },
  del(key) { try { localStorage.removeItem(key); } catch (e) {} }
};

const app = document.getElementById('app');
const nav = document.getElementById('nav');
let user = store.get('user');
let lastRaw = '';
store.del('aiKey'); // ключ из старой версии больше не нужен
store.del('ktId'); // КТ теперь только после входа

// ===== Помощники для экрана =====
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function card(...items) {
  const box = el('div', '', 'card');
  box.append(...items);
  app.append(box);
  return box;
}
function input(placeholder, type) {
  const node = el('input');
  node.placeholder = placeholder;
  if (type) node.type = type;
  return node;
}
function select(options) {
  const node = el('select');
  options.forEach((text, i) => node.add(new Option(text, i)));
  return node;
}
function button(text, action, cls) {
  const node = el('button', text, cls);
  node.onclick = action;
  return node;
}

// ===== Тема оформления =====
function applyTheme() {
  const t = store.get('theme') || { mode: 'auto', color: 'violet' };
  const dark = t.mode === 'dark' || (t.mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.color = t.color;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
applyTheme();

function chips(items, active, action) {
  const row = el('div', '', 'chips');
  items.forEach(([value, text]) => row.append(button(text, () => action(value), value === active ? '' : 'ghost')));
  return row;
}

// ===== Сайт КузГТУ =====
async function kuz(path) {
  const res = await fetch(KUZ + path, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (!res.ok) throw new Error('сайт ответил ' + res.status);
  const data = await res.json();
  lastRaw = path + '\n' + JSON.stringify(data).slice(0, 3000);
  return data;
}
function asList(data) {
  if (Array.isArray(data)) return data;
  return data && typeof data === 'object' ? Object.values(data).flat() : [];
}
// Берём первое непустое поле из возможных названий
function pick(item, ...names) {
  for (const name of names) if (item[name] !== undefined && item[name] !== null && item[name] !== '') return String(item[name]);
  return '';
}
const KINDS = {
  group: { title: 'Группа', hint: 'Например ИТб-251', find: 'group?group=', load: 'student_schedule?group_id=' },
  teacher: { title: 'Преподаватель', hint: 'Фамилия', find: 'teachers?teacher=', load: 'teacher_schedule?teacher_id=' },
  room: { title: 'Аудитория', hint: 'Номер аудитории', find: 'classrooms?classroom=', load: 'classroom_schedule?classroom=' }
};
function toOption(item, kind) {
  if (typeof item !== 'object') return { id: String(item), name: String(item) };
  const idKey = Object.keys(item).find(k => /(^|_)id$/i.test(k));
  const name = pick(item, 'name', 'person', 'fio', 'title', 'group', 'classroom');
  return { id: kind === 'room' ? name : (idKey ? String(item[idKey]) : ''), name };
}

// Поле поиска: используется и при регистрации, и на вкладке «Поиск»
function finder(kind, onPick) {
  const box = el('div');
  const query = input(KINDS[kind].hint);
  const results = el('div');
  const go = button('Найти', async () => {
    const text = query.value.trim();
    if (!text) return;
    go.disabled = true;
    onPick(null);
    results.replaceChildren(el('p', 'Ищу...', 'muted'));
    try {
      const options = asList(await kuz(KINDS[kind].find + encodeURIComponent(text)))
        .map(x => toOption(x, kind)).filter(o => o.id && o.name);
      if (!options.length) results.replaceChildren(el('p', 'Ничего не найдено', 'muted'));
      else {
        const list = select(options.map(o => o.name));
        list.onchange = () => onPick(options[list.value]);
        results.replaceChildren(list);
        onPick(options[0]);
      }
    } catch (e) {
      results.replaceChildren(el('p', 'Нет связи с сайтом: ' + e.message, 'muted'));
    }
    go.disabled = false;
  }, 'ghost');
  query.onkeydown = e => { if (e.key === 'Enter') go.click(); };
  box.append(query, go, results);
  return box;
}

// ===== Регистрация =====
function register() {
  nav.hidden = true;
  dots.hidden = true;
  scrim.hidden = true;
  app.replaceChildren(el('h1', '👋 Регистрация'));
  const role = select(['Я студент', 'Я преподаватель']);
  const org = select(['КузГТУ']);
  const fio = input('Твоё ФИО');
  const proof = el('div', '', 'card');
  const proofLogin = input('Логин Moodle (el.kuzstu.ru)');
  const proofPass = input('Пароль Moodle', 'password');
  proof.append(el('p', 'Чтобы войти как преподаватель, подтверди, что это ты: войди своим логином и паролем от Moodle. Пароль уходит только на el.kuzstu.ru, приложение его не запоминает.', 'muted'), proofLogin, proofPass);
  proof.hidden = true;
  const slot = el('div');
  let chosen = null;
  const kind = () => role.value === '1' ? 'teacher' : 'group';
  const reset = () => {
    chosen = null;
    proof.hidden = role.value !== '1';
    fio.placeholder = role.value === '1' ? 'ФИО (можно не писать, возьмём из списка)' : 'Твоё ФИО (можно не писать, возьмём из списка)';
    slot.replaceChildren(el('p', kind() === 'group' ? 'Твоя группа' : 'Найди себя по фамилии', 'muted'), finder(kind(), o => { chosen = o; }));
  };
  role.onchange = reset;

  // совпадает ли имя из Moodle с преподавателем, выбранным из списка
  const norm = s => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я ]/g, ' ').split(/\s+/).filter(Boolean);
  const sameName = (listName, moodleName) => {
    const [surname, ...rest] = norm(listName);
    const words = norm(moodleName);
    if (!surname || !words.includes(surname)) return false;
    const initial = rest.length ? rest[0][0] : '';
    return !initial || words.some(w => w !== surname && w[0] === initial);
  };
  const enter = async () => {
    const teacher = role.value === '1';
    if (!chosen) return alert('Сначала нажми «Найти» и выбери себя из списка');
    if (teacher) {
      if (!proofLogin.value.trim() || !proofPass.value) return alert('Введи логин и пароль от Moodle для подтверждения');
      enterBtn.disabled = true;
      try {
        const data = await moodlePost('/login/token.php', { username: proofLogin.value.trim(), password: proofPass.value, service: 'moodle_mobile_app' });
        if (!data.token) throw new Error('неверный логин или пароль');
        const info = await moodlePost('/webservice/rest/server.php', { wstoken: data.token, wsfunction: 'core_webservice_get_site_info', moodlewsrestformat: 'json' });
        if (!info.fullname || !sameName(chosen.name, info.fullname)) throw new Error('этот аккаунт Moodle принадлежит не выбранному преподавателю');
      } catch (e) {
        enterBtn.disabled = false;
        return alert('Вход преподавателя не выполнен: ' + e.message);
      }
      proofPass.value = '';
      enterBtn.disabled = false;
    }
    user = { teacher, verified: teacher, org: 'КузГТУ', name: fio.value.trim() || chosen.name, id: chosen.id, label: chosen.name };
    store.set('user', user);
    show('schedule');
  };
  const enterBtn = button('Войти', enter);
  card(role, org, fio, proof, slot, enterBtn);
  reset();
}

// ===== Расписание =====
const isoToday = () => new Date().toLocaleDateString('sv-SE');

function lessonDate(item) {
  const date = pick(item, 'date_lesson', 'date').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
}
function weekDay(item) {
  const date = lessonDate(item);
  if (date) return (new Date(date + 'T00:00:00').getDay() + 6) % 7;
  return Number(pick(item, 'day_number', 'day', 'weekday')) - 1;
}
function dayName(item) {
  const date = lessonDate(item);
  const name = DAYS[weekDay(item)] || 'Занятия';
  return date ? name + ', ' + new Date(date + 'T00:00:00').toLocaleDateString('ru-RU') : name;
}

// Все даты по порядку, чтобы дни без пар тоже были видны (пустые воскресенья пропускаем)
function dateRange(lessons) {
  const dates = lessons.map(lessonDate).filter(Boolean).sort();
  const result = [];
  if (!dates.length) return result;
  const d = new Date(dates[0] + 'T12:00:00');
  for (let day = dates[0]; day <= dates[dates.length - 1]; d.setDate(d.getDate() + 1), day = d.toLocaleDateString('sv-SE')) {
    if (d.getDay() !== 0 || dates.includes(day)) result.push(day);
  }
  return result;
}
function noLessons(box, date) {
  box.append(el('h2', dayName({ date })), el('div', 'Пар нет 🎉', 'card muted'));
}

function bells() {
  const own = store.get('bells') || [];
  return BELLS.map((def, i) => own[i] && own[i][0] && own[i][1] ? own[i] : def);
}

function drawLessons(box, lessons) {
  box.replaceChildren();
  if (!lessons.length) return box.append(el('p', 'Пар не найдено 🎉', 'muted'));
  const empty = dateRange(lessons).filter(date => !lessons.some(x => lessonDate(x) === date));
  const order = x => (lessonDate(x) || String(weekDay(x))) + pick(x, 'lesson_number', 'number', 'time').padStart(5, '0');
  let day = '';
  [...lessons].sort((a, b) => order(a).localeCompare(order(b))).forEach(item => {
    while (empty.length && lessonDate(item) && empty[0] < lessonDate(item)) noLessons(box, empty.shift());
    if (dayName(item) !== day) box.append(el('h2', day = dayName(item)));
    const row = el('div', '', 'card lesson');
    const subject = pick(item, 'subject', 'discipline', 'dis_name', 'lesson');
    if (subject) {
      const number = pick(item, 'lesson_number', 'number', 'time');
      const place = pick(item, 'place', 'classroom', 'room', 'auditory');
      const sub = pick(item, 'subgroup');
      const time = bells()[Number(number) - 1];
      if (time) row.append(el('div', '🕒 ' + time[0] + ' – ' + time[1], 'time'));
      row.append(el('b', (number ? number + '. ' : '') + subject), el('div', [
        pick(item, 'type', 'lesson_type'),
        place && 'ауд. ' + place,
        pick(item, 'education_group_name', 'group_name'),
        pick(item, 'teacher_name', 'teacher'),
        sub && sub !== '0' ? 'подгруппа ' + sub : ''
      ].filter(Boolean).join(' · '), 'muted'));
    } else {
      // Незнакомые названия полей: показываем всё, чтобы ничего не потерялось
      row.append(el('div', Object.entries(item).map(([k, v]) => k + ': ' + v).join('\n'), 'pre'));
    }
    box.append(row);
  });
}

// Показывает расписание: сначала сохранённое, потом свежее с сайта
function scheduleView(parent, kind, id) {
  const cacheKey = 'sch:' + kind + ':' + id;
  const bar = el('div');
  const status = el('p', '', 'muted');
  const list = el('div');
  const refresh = button('🔄 Обновить', load, 'ghost');
  parent.append(refresh, status, bar, list);
  let lessons = [];
  let filter = 'all';

  function draw() {
    const today = (new Date().getDay() + 6) % 7;
    bar.replaceChildren(chips([['all', 'Все'], ['today', 'Сегодня'], ['tomorrow', 'Завтра']], filter, v => { filter = v; draw(); }));
    if (filter === 'all') return drawLessons(list, lessons);
    const shift = filter === 'tomorrow' ? 1 : 0;
    const date = new Date(Date.now() + shift * 864e5).toLocaleDateString('sv-SE');
    const found = lessons.filter(x => lessonDate(x) ? lessonDate(x) === date : weekDay(x) === (today + shift) % 7);
    if (found.length) return drawLessons(list, found);
    list.replaceChildren();
    noLessons(list, date);
  }
  async function load() {
    const saved = store.get(cacheKey);
    if (saved) { lessons = saved.lessons; status.textContent = 'Сохранено ' + saved.time; draw(); }
    else status.textContent = 'Загружаю...';
    refresh.disabled = true;
    try {
      const data = await kuz(KINDS[kind].load + encodeURIComponent(id));
      lessons = asList(data).filter(x => x && typeof x === 'object');
      const time = new Date().toLocaleString('ru-RU');
      store.set(cacheKey, { lessons, time });
      status.textContent = 'Обновлено ' + time;
      draw();
    } catch (e) {
      status.textContent = 'Не удалось обновить: ' + e.message + (saved ? '. Показано сохранённое от ' + saved.time : '');
    }
    refresh.disabled = false;
  }
  load();
}

function scheduleTab() {
  app.append(el('h1', 'Расписание'), el('p', user.label, 'muted'));
  scheduleView(app, user.teacher ? 'teacher' : 'group', user.id);
}

let searchKind = 'group';
function searchTab() {
  app.append(el('h1', 'Поиск'), chips(Object.entries(KINDS).map(([k, v]) => [k, v.title]), searchKind, k => { searchKind = k; show('search'); }));
  const result = el('div');
  let chosen = null;
  const open = button('Показать расписание', () => {
    result.replaceChildren(el('h1', chosen.name));
    scheduleView(result, searchKind, chosen.id);
  });
  open.disabled = true;
  card(finder(searchKind, o => { chosen = o; open.disabled = !o; }), open);
  app.append(result);
}

// ===== Moodle внутри приложения =====
const plain = html => new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent.trim();
const openSite = url => { if (/^https?:\/\//.test(url)) window.open(url, '_blank', 'noopener'); };

async function moodlePost(path, params) {
  const res = await fetch(MOODLE + path, { method: 'POST', body: new URLSearchParams(params), signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('Moodle ответил ' + res.status);
  return res.json();
}
async function moodle(fn, params = {}) {
  const data = await moodlePost('/webservice/rest/server.php', { wstoken: store.get('moodle'), wsfunction: fn, moodlewsrestformat: 'json', ...params });
  if (data && data.exception) {
    if (data.errorcode === 'invalidtoken') { store.del('moodle'); throw new Error('вход устарел, открой Moodle заново'); }
    throw new Error(data.message);
  }
  return data;
}

function moodleTab() {
  const root = el('div');
  app.append(el('h1', 'Moodle'), root);
  if (store.get('moodle')) courses(root); else moodleLogin(root);
}

function moodleLogin(root) {
  const login = input('Логин Moodle');
  const pass = input('Пароль', 'password');
  const status = el('p', '', 'muted');
  const go = button('Войти', async () => {
    go.disabled = true;
    status.textContent = 'Вхожу...';
    try {
      const data = await moodlePost('/login/token.php', { username: login.value.trim(), password: pass.value, service: 'moodle_mobile_app' });
      if (!data.token) throw new Error(data.error || 'вход не выполнен');
      store.set('moodle', data.token);
      show('moodle');
    } catch (e) {
      status.textContent = 'Не получилось: ' + e.message;
      go.disabled = false;
    }
  });
  const box = el('div', '', 'card');
  box.append(el('p', 'Пароль уходит напрямую на el.kuzstu.ru и нигде не сохраняется. На телефоне остаётся только пропуск (токен).', 'muted'),
    login, pass, go, status, button('Открыть сайт Moodle', () => openSite(MOODLE), 'ghost'));
  root.append(box);
}

function itemCard(title, note, action) {
  const box = el('div', '', 'card');
  box.append(el('b', title));
  if (note) box.append(el('div', note, 'muted'));
  if (action) box.append(button('Открыть', action, 'ghost'));
  return box;
}

// Семестр определяем по дате начала курса: август–январь — первый, февраль–июль — второй
function semester(c) {
  if (!c.startdate) return '0000';
  const d = new Date(c.startdate * 1000);
  const m = d.getMonth();
  return (m >= 7 ? d.getFullYear() : d.getFullYear() - 1) + '-' + (m >= 7 || m === 0 ? 1 : 2);
}
function semesterName(key) {
  if (key === '0000') return 'Без даты';
  const [year, number] = key.split('-');
  return year + '/' + (Number(year) + 1) + ' · ' + number + '-й семестр';
}

async function courses(root) {
  root.replaceChildren(el('p', 'Загружаю курсы...', 'muted'));
  try {
    const me = await moodle('core_webservice_get_site_info');
    const list = await moodle('core_enrol_get_users_courses', { userid: me.userid });
    root.replaceChildren(el('p', plain(me.fullname), 'muted'));
    const deadlines = el('div');
    root.append(deadlines, el('h2', 'Мои курсы'));
    const groups = {};
    list.forEach(c => (groups[semester(c)] = groups[semester(c)] || []).push(c));
    Object.keys(groups).sort().reverse().forEach(key => {
      root.append(el('h2', semesterName(key)));
      groups[key].sort((a, b) => plain(a.fullname).localeCompare(plain(b.fullname), 'ru'))
        .forEach(c => root.append(itemCard(plain(c.fullname), '', () => course(root, c))));
    });
    if (!list.length) root.append(el('p', 'Курсов нет', 'muted'));
    root.append(button('Выйти из Moodle', () => { store.del('moodle'); show('moodle'); }, 'ghost'));
    moodle('core_calendar_get_action_events_by_timesort', { timesortfrom: Math.floor(Date.now() / 1000), limitnum: 5 })
      .then(data => {
        if (!data.events.length) return;
        deadlines.append(el('h2', 'Ближайшие сроки'));
        data.events.forEach(ev => deadlines.append(itemCard(plain(ev.name), new Date(ev.timesort * 1000).toLocaleString('ru-RU'))));
      }).catch(() => {});
  } catch (e) {
    root.replaceChildren(el('p', 'Ошибка: ' + e.message, 'muted'),
      button('Повторить', () => show('moodle')),
      button('Выйти из Moodle', () => { store.del('moodle'); show('moodle'); }, 'ghost'));
  }
}

async function course(root, c, scroll) {
  const up = button('← К курсам', () => courses(root), 'ghost');
  root.replaceChildren(up, el('p', 'Загружаю...', 'muted'));
  try {
    c.sections = c.sections || await moodle('core_course_get_contents', { courseid: c.id });
    root.replaceChildren(up, el('h1', plain(c.fullname)));
    c.sections.forEach(section => {
      root.append(el('h2', plain(section.name)));
      if (plain(section.summary)) root.append(rich(section.summary, 'card lecture'));
      (section.modules || []).forEach(m => root.append(moduleCard(root, c, m)));
    });
    scrollTo(0, scroll || 0);
  } catch (e) {
    root.replaceChildren(up, el('p', 'Ошибка: ' + e.message, 'muted'), button('Повторить', () => course(root, c)));
  }
}

// Текст с сайта с оформлением (после очистки)
function rich(html, cls) {
  const box = safeHtml(html);
  box.className = cls || 'lecture';
  return box;
}

function moduleCard(root, c, m) {
  const box = el('div', '', 'card');
  const files = (m.contents || []).filter(f => f.type === 'file');
  if (m.modname === 'label') {
    box.append(rich(m.description || m.name));
    return box;
  }
  box.append(el('b', plain(m.name)));
  if (plain(m.description)) box.append(rich(m.description));

  // Открыть на отдельном экране и потом вернуться на то же место курса
  const read = (build, text) => box.append(button(text || '📖 Читать', () => {
    const y = scrollY;
    viewer(root, plain(m.name), build, () => course(root, c, y), m.url);
  }));
  const site = text => { if (m.url) box.append(button(text || 'Открыть на сайте', () => openSite(m.url), 'ghost')); };
  const practical = /практич|лаборатор/i.test(m.name);

  if (m.modname === 'page') {
    if (practical) toggle(box, out => pageText(out, c, m));
    else read(out => pageText(out, c, m));
  } else if (m.modname === 'book') box.append(button('📖 Читать', () => book(root, c, m, () => course(root, c))));
  else if (m.modname === 'quiz') box.append(button('📝 Тест и результаты', () => quizInfo(root, c, m, () => course(root, c))));
  else if (m.modname === 'assign') toggle(box, out => assignText(out, c, m));
  else if (m.modname === 'lesson') read(out => lessonText(out, c, m));
  else if (m.modname === 'forum') toggle(box, out => forumText(out, c, m));
  else if (m.modname === 'url' && files.length) box.append(button('🔗 Открыть ссылку', () => openSite(files[0].fileurl)));
  else if ((m.modname === 'resource' || m.modname === 'folder') && files.length) {
    const list = m.modname === 'folder' ? files : [files[0]];
    list.forEach(f => {
      const label = m.modname === 'folder' ? '📄 ' + f.filename : '';
      if (!kindOf(f)) box.append(el('div', f.filename + ': такой формат приложение показать не может', 'muted'), button('Скачать файл', () => openSite(tokenUrl(f.fileurl)), 'ghost'));
      else if (practical) toggle(box, out => showFile(out, f, files), label);
      else read(out => showFile(out, f, files), label);
    });
  } else {
    box.append(el('div', 'Это работает только на сайте (тип: ' + (m.modname || 'неизвестен') + ')', 'muted'));
    site();
  }
  return box;
}

// Кнопка «Развернуть»: текст появляется прямо под названием
function toggle(box, build, name) {
  const out = el('div');
  out.hidden = true;
  let loaded = false;
  const title = open => (open ? '▲ Свернуть' : '▼ Развернуть') + (name ? ' · ' + name : '');
  const b = button(title(false), async () => {
    out.hidden = !out.hidden;
    b.textContent = title(!out.hidden);
    if (out.hidden || loaded) return;
    loaded = true;
    out.replaceChildren(el('p', 'Загружаю...', 'muted'));
    try { await build(out); }
    catch (e) {
      loaded = false;
      out.replaceChildren(el('p', 'Не получилось: ' + e.message + '. Сверни и разверни ещё раз.', 'muted'));
    }
  }, 'ghost');
  box.append(b, out);
}

async function viewer(root, title, build, back, siteUrl) {
  const out = el('div', '', 'card');
  out.append(el('p', 'Загружаю...', 'muted'));
  root.replaceChildren(button('← К курсу', back, 'ghost'), el('h1', title), out, button('← К курсу', back, 'ghost'));
  scrollTo(0, 0);
  try { await build(out); }
  catch (e) {
    out.replaceChildren(el('p', 'Не получилось показать: ' + e.message, 'muted'));
    if (siteUrl) out.append(button('Открыть на сайте', () => openSite(siteUrl), 'ghost'));
  }
}

async function pageText(out, c, m) {
  const data = await moodle('mod_page_get_pages_by_courses', { 'courseids[0]': c.id });
  const page = data.pages.find(p => p.coursemodule === m.id);
  if (!page) throw new Error('текст не найден');
  out.replaceChildren(rich(page.content));
}

// ===== Файлы: PDF, Word, картинки, текст =====
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.2.108/legacy/build/';
const MAMMOTH = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';

function tokenUrl(address) {
  const url = new URL(address);
  if (url.origin === MOODLE) url.searchParams.set('token', store.get('moodle'));
  return url.href;
}
function kindOf(f) {
  const ext = String(f.filename).toLowerCase().split('.').pop();
  if (ext === 'pdf' || ext === 'docx' || ext === 'txt') return ext;
  if (ext === 'html' || ext === 'htm') return 'html';
  return ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext) ? 'image' : '';
}
async function getBytes(address) {
  const url = new URL(address);
  if (url.origin !== MOODLE) throw new Error('файл лежит не на сайте Moodle');
  url.searchParams.set('token', store.get('moodle'));
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error('сайт ответил ' + res.status);
    return await res.arrayBuffer();
  } catch (e) {
    if (!isApk()) throw e;
    // в APK есть запасной «родной» способ скачивания
    const res = await window.Capacitor.Plugins.CapacitorHttp.get({ url: url.href, responseType: 'arraybuffer' });
    if (res.status !== 200) throw new Error('сайт ответил ' + res.status);
    return Uint8Array.from(atob(res.data), ch => ch.charCodeAt(0)).buffer;
  }
}
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const node = el('script');
    node.src = src;
    node.onload = resolve;
    node.onerror = () => { node.remove(); reject(new Error('не загрузился модуль чтения файлов, проверь интернет')); };
    document.head.append(node);
  });
}

async function showFile(out, f, all) {
  const kind = kindOf(f);
  if (kind === 'image') {
    const img = el('img');
    img.src = tokenUrl(f.fileurl);
    img.alt = f.filename;
    const box = el('div', '', 'lecture');
    box.append(img);
    return out.replaceChildren(box);
  }
  const bytes = await getBytes(f.fileurl);
  if (kind === 'txt') out.replaceChildren(el('div', new TextDecoder().decode(bytes), 'pre'));
  else if (kind === 'html') {
    const box = rich(new TextDecoder().decode(bytes));
    box.querySelectorAll('img').forEach(img => {
      const name = decodeURIComponent(img.src.split('?')[0].split('/').pop());
      const found = (all || []).find(x => x.filename === name);
      if (found) img.src = tokenUrl(found.fileurl);
    });
    out.replaceChildren(box);
  } else if (kind === 'docx') {
    if (!window.mammoth) await loadScript(MAMMOTH);
    const result = await window.mammoth.convertToHtml({ arrayBuffer: bytes });
    // картинки из Word приходят внутри самого текста
    const doc = new DOMParser().parseFromString(result.value, 'text/html');
    const pictures = [...doc.images].map(img => { const src = img.getAttribute('src'); img.setAttribute('src', 'picture'); return src; });
    const box = rich(doc.body.innerHTML);
    box.querySelectorAll('img').forEach((img, i) => { if (/^data:image\//.test(pictures[i])) img.src = pictures[i]; });
    out.replaceChildren(box);
  } else await showPdf(out, bytes);
}

// Страницы PDF рисуются по мере прокрутки, чтобы телефон не тормозил
async function showPdf(out, bytes) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
  const first = await pdf.getPage(1);
  const base = first.getViewport({ scale: 1 });
  const watcher = new IntersectionObserver(entries => entries.forEach(async entry => {
    if (!entry.isIntersecting) return;
    watcher.unobserve(entry.target);
    const canvas = entry.target;
    const page = await pdf.getPage(Number(canvas.dataset.page));
    const view = page.getViewport({ scale: 1 });
    const scale = canvas.clientWidth * Math.min(devicePixelRatio, 2) / view.width;
    const viewport = page.getViewport({ scale });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.aspectRatio = view.width + ' / ' + view.height;
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  }), { rootMargin: '600px' });
  out.replaceChildren();
  for (let n = 1; n <= pdf.numPages; n++) {
    const canvas = el('canvas', '', 'pdfpage');
    canvas.dataset.page = n;
    canvas.style.aspectRatio = base.width + ' / ' + base.height;
    out.append(canvas);
    watcher.observe(canvas);
  }
}

// ===== Практические задания, уроки, форумы =====
async function assignText(out, c, m) {
  const data = await moodle('mod_assign_get_assignments', { 'courseids[0]': c.id });
  const task = data.courses.flatMap(x => x.assignments).find(x => x.cmid === m.id);
  if (!task) throw new Error('задание не найдено');
  out.replaceChildren();
  if (task.duedate) out.append(el('p', 'Сдать до: ' + new Date(task.duedate * 1000).toLocaleString('ru-RU'), 'muted'));
  const text = [task.intro, task.activity].filter(x => plain(x) || /<img/i.test(x || '')).join('');
  const files = [...(task.introattachments || []), ...(task.activityattachments || [])];
  if (text) out.append(rich(text));
  else if (!files.length) out.append(el('p', 'Преподаватель не добавил текст задания', 'muted'));
  files.forEach(f => {
    if (kindOf(f)) toggle(out, box => showFile(box, f, files), f.filename);
    else out.append(button('Скачать ' + f.filename, () => openSite(tokenUrl(f.fileurl)), 'ghost'));
  });
  out.append(button('Сдать работу на сайте', () => openSite(m.url), 'ghost'));
}

async function forumText(out, c, m) {
  const forums = await moodle('mod_forum_get_forums_by_courses', { 'courseids[0]': c.id });
  const forum = forums.find(x => x.cmid === m.id);
  if (!forum) throw new Error('форум не найден');
  const { discussions } = await moodle('mod_forum_get_forum_discussions', { forumid: forum.id });
  out.replaceChildren();
  if (!discussions.length) out.append(el('p', 'Сообщений пока нет', 'muted'));
  discussions.forEach(d => out.append(el('h2', plain(d.name)), el('p', plain(d.userfullname), 'muted'), rich(d.message)));
  out.append(button('Написать на сайте', () => openSite(m.url), 'ghost'));
}

// Урок: читаем страницы с текстом по порядку, на вопросы приложение не отвечает
async function lessonText(out, c, m) {
  const data = await moodle('mod_lesson_get_lessons_by_courses', { 'courseids[0]': c.id });
  const lesson = data.lessons.find(x => x.coursemodule === m.id);
  if (!lesson) throw new Error('урок не найден');
  if (lesson.timelimit || lesson.usepassword) throw new Error('у урока таймер или пароль');
  let launched = false;
  const ask = async (fn, params) => {
    try { return await moodle(fn, params); }
    catch (e) {
      if (launched) throw e;
      launched = true;
      await moodle('mod_lesson_launch_attempt', { lessonid: lesson.id });
      return moodle(fn, params);
    }
  };
  const pages = (await ask('mod_lesson_get_pages', { lessonid: lesson.id })).pages.map(x => x.page);
  const byId = new Map(pages.map(p => [p.id, p]));
  const ordered = [];
  for (let p = pages.find(x => !x.prevpageid); p && !ordered.includes(p); p = byId.get(p.nextpageid)) ordered.push(p);
  const texts = ordered.filter(p => p.qtype === 20);
  if (!texts.length) throw new Error('в уроке нет страниц с текстом');
  const parts = [];
  for (const p of texts) {
    const page = await ask('mod_lesson_get_page_data', { lessonid: lesson.id, pageid: p.id, returncontents: 1 });
    parts.push(el('h2', plain(p.title)), rich((page.page && page.page.contents) || page.pagecontent));
  }
  out.replaceChildren(...parts);
  if (ordered.length > texts.length) out.append(el('p', 'В уроке есть вопросы, на них отвечают на сайте.', 'muted'), button('Открыть на сайте', () => openSite(m.url), 'ghost'));
}

// Очищаем HTML с сайта: без скриптов и обработчиков, файлы получают токен
function safeHtml(html, question) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const fields = ['name', 'value', 'type', 'checked', 'selected', 'id', 'for'];
  doc.querySelectorAll('script,style,iframe,object,embed,form,button,link,meta,base,svg,math').forEach(n => n.remove());
  if (question) {
    // служебные блоки Moodle: номер, флажок вопроса, «очистить выбор»
    doc.querySelectorAll('.info,.accesshide,.qtype_multichoice_clearchoice,.im-controls').forEach(n => n.remove());
    doc.querySelectorAll('input').forEach(n => {
      if (!['radio', 'checkbox', 'text', 'number', 'hidden'].includes(n.type)) n.remove();
    });
  } else doc.querySelectorAll('input,select,textarea').forEach(n => n.remove());
  doc.body.querySelectorAll('*').forEach(node => {
    [...node.attributes].forEach(a => {
      if (!['href', 'src', 'alt', 'colspan', 'rowspan'].includes(a.name) && !(question && fields.includes(a.name))) node.removeAttribute(a.name);
    });
    ['href', 'src'].forEach(name => {
      const value = node.getAttribute(name);
      if (value === null) return;
      let url;
      try { url = new URL(value, MOODLE); } catch (e) { return node.removeAttribute(name); }
      if (!/^https?:$/.test(url.protocol)) return node.removeAttribute(name);
      if (url.origin === MOODLE && url.pathname.startsWith('/webservice/pluginfile.php')) url.searchParams.set('token', store.get('moodle'));
      node.setAttribute(name, url.href);
    });
    if (node.tagName === 'A') { node.target = '_blank'; node.rel = 'noopener noreferrer'; }
  });
  const box = el('div', '', question ? 'card lecture question' : 'card lecture');
  box.append(...doc.body.childNodes);
  return box;
}

// Лекции типа «книга»: загружаем все главы подряд
async function book(root, c, m, back) {
  const top = button('← К курсу', back, 'ghost');
  root.replaceChildren(top, el('p', 'Загружаю все главы...', 'muted'));
  scrollTo(0, 0);
  try {
    const parts = (m.contents || []).filter(f => f.type === 'file' && f.filename === 'index.html');
    const pages = await Promise.all(parts.map(async f => {
      const url = new URL(f.fileurl);
      if (url.origin !== MOODLE) throw new Error('чужой адрес файла');
      url.searchParams.set('token', store.get('moodle'));
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error('сайт ответил ' + res.status);
      return { title: f.content, html: await res.text(), files: (m.contents || []).filter(x => x.filepath === f.filepath && x !== f) };
    }));
    if (!pages.length) throw new Error('главы не найдены');
    root.replaceChildren(top, el('h1', plain(m.name)));
    pages.forEach(page => {
      if (page.title) root.append(el('h2', plain(page.title)));
      const box = safeHtml(page.html);
      box.querySelectorAll('img').forEach(img => {
        const name = decodeURIComponent(img.src.split('?')[0].split('/').pop());
        const file = page.files.find(x => x.filename === name);
        if (file) {
          const url = new URL(file.fileurl);
          if (url.origin === MOODLE) url.searchParams.set('token', store.get('moodle'));
          img.src = url.href;
        }
      });
      root.append(box);
    });
    root.append(button('← К курсу', back, 'ghost'));
  } catch (e) {
    root.replaceChildren(top, el('p', 'Ошибка: ' + e.message, 'muted'), button('Открыть на сайте', () => openSite(m.url), 'ghost'));
  }
}

const STATES = { finished: 'Завершена', inprogress: 'Не закончена', overdue: 'Просрочена', abandoned: 'Не отправлена' };
const num = value => Number(value).toLocaleString('ru-RU', { maximumFractionDigits: 2 });

// Экран теста до начала: сам по себе ничего не запускает и не тратит попытки
async function quizInfo(root, c, m, back) {
  const top = button('← К курсу', back, 'ghost');
  root.replaceChildren(top, el('p', 'Загружаю...', 'muted'));
  scrollTo(0, 0);
  try {
    const data = await moodle('mod_quiz_get_quizzes_by_courses', { 'courseids[0]': c.id });
    const quiz = data.quizzes.find(q => q.coursemodule === m.id);
    if (!quiz) throw new Error('тест не найден');
    const { attempts } = await moodle('mod_quiz_get_user_attempts', { quizid: quiz.id, status: 'all' });
    const best = await moodle('mod_quiz_get_user_best_grade', { quizid: quiz.id });
    root.replaceChildren(top, el('h1', plain(quiz.name)));
    root.append(itemCard(best.hasgrade ? 'Высшая оценка: ' + num(best.grade) + ' из ' + num(quiz.grade) : 'Оценки пока нет',
      ['Попыток разрешено: ' + (quiz.attempts || 'без ограничений'), quiz.timelimit ? 'Время: ' + Math.round(quiz.timelimit / 60) + ' мин' : ''].filter(Boolean).join(' · ')));
    attempts.forEach(a => root.append(itemCard('Попытка ' + a.attempt + ': ' + (STATES[a.state] || a.state),
      a.timefinish ? new Date(a.timefinish * 1000).toLocaleString('ru-RU') : '')));
    await startBlock(root, c, m, back, quiz, attempts);
    root.append(button('Пройти на сайте', () => openSite(m.url), 'ghost'));
  } catch (e) {
    root.replaceChildren(top, el('p', 'Ошибка: ' + e.message, 'muted'), button('Открыть на сайте', () => openSite(m.url), 'ghost'));
  }
}

// Типы вопросов, которые приложение умеет отправлять правильно
const SUPPORTED = ['multichoice', 'truefalse', 'shortanswer', 'numerical', 'calculated', 'calculatedsimple', 'calculatedmulti', 'match', 'randomsamatch', 'gapselect', 'multianswer', 'description', 'random'];
let activeQuiz = null; // идёт ли сейчас тест

async function startBlock(root, c, m, back, quiz, attempts) {
  const open = attempts.find(a => a.state === 'inprogress' || a.state === 'overdue');
  const { questiontypes } = await moodle('mod_quiz_get_quiz_required_qtypes', { quizid: quiz.id });
  const hard = questiontypes.filter(t => !SUPPORTED.includes(t));
  if (hard.length) return root.append(itemCard('Этот тест решается только на сайте', 'В нём есть вопросы, которые приложение пока не умеет: ' + hard.join(', ')));
  if (!open && quiz.attempts && attempts.length >= quiz.attempts) return root.append(itemCard('Попыток не осталось', ''));

  const access = await moodle('mod_quiz_get_attempt_access_information', { quizid: quiz.id });
  const password = input('Пароль теста', 'password');
  password.hidden = !access.ispreflightcheckrequired;
  const status = el('p', '', 'muted');
  const go = button(open ? '▶️ Продолжить попытку' : '▶️ Начать тест', async () => {
    const limit = quiz.timelimit ? ' Сразу пойдёт таймер на ' + Math.round(quiz.timelimit / 60) + ' мин.' : '';
    if (!open && !confirm('Начнётся настоящая попытка, она будет засчитана.' + limit + ' Начать?')) return;
    go.disabled = true;
    const preflight = password.value ? { 'preflightdata[0][name]': 'quizpassword', 'preflightdata[0][value]': password.value } : {};
    try {
      let attempt = open;
      if (!attempt) {
        const started = await moodle('mod_quiz_start_attempt', { quizid: quiz.id, ...preflight });
        attempt = started.attempt;
        if (!attempt || !attempt.id) throw new Error((started.warnings || []).map(w => w.message).join(' ') || 'попытка не началась');
      }
      activeQuiz = { root, c, m, back, quiz, attempt, preflight, page: attempt.currentpage || 0, busy: false, timer: null };
      startTimer();
      await loadPage(activeQuiz.page);
    } catch (e) {
      stopQuiz();
      status.textContent = 'Не получилось: ' + e.message;
      go.disabled = false;
    }
  });
  root.append(password, go, status);
}

function stopQuiz() {
  if (activeQuiz) clearInterval(activeQuiz.timer);
  activeQuiz = null;
}

function startTimer() {
  const q = activeQuiz;
  const ends = [q.quiz.timelimit && q.attempt.timestart + q.quiz.timelimit, q.quiz.timeclose].filter(Boolean);
  q.clock = el('div', '', 'timer');
  if (!ends.length) { q.clock.hidden = true; return; }
  const end = Math.min(...ends) * 1000;
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    q.clock.textContent = '⏱ ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    // за 20 секунд до конца отправляем всё, что отмечено
    if (left <= 20 && !q.busy && activeQuiz === q) finishQuiz(true);
  };
  q.timer = setInterval(tick, 1000);
  tick();
}

// Собираем ответы так же, как их отправила бы форма на сайте
function answers() {
  const data = new Map();
  activeQuiz.root.querySelectorAll('.question [name]').forEach(field => {
    if ((field.type === 'radio' || field.type === 'checkbox') && !field.checked) return;
    data.set(field.name, field.value);
  });
  const params = {};
  [...data].forEach(([name, value], i) => {
    params['data[' + i + '][name]'] = name;
    params['data[' + i + '][value]'] = value;
  });
  return params;
}

async function save() {
  const q = activeQuiz;
  // Если прошлый раз ответы ушли, а страница не обновилась, берём свежие служебные номера
  if (q.stale) {
    const fresh = await moodle('mod_quiz_get_attempt_data', { attemptid: q.attempt.id, page: q.page, ...q.preflight });
    fresh.questions.forEach(item => safeHtml(item.html, true).querySelectorAll('[name$="sequencecheck"]').forEach(n => {
      const old = q.root.querySelector('[name="' + n.name + '"]');
      if (old) old.value = n.value;
    }));
  }
  const result = await moodle('mod_quiz_save_attempt', { attemptid: q.attempt.id, ...answers(), ...q.preflight });
  if (!result.status) throw new Error((result.warnings || []).map(w => w.message).join(' ') || 'сайт не принял ответы');
  q.stale = true;
}

async function loadPage(page) {
  const q = activeQuiz;
  await moodle('mod_quiz_view_attempt', { attemptid: q.attempt.id, page, ...q.preflight });
  const data = await moodle('mod_quiz_get_attempt_data', { attemptid: q.attempt.id, page, ...q.preflight });
  if (activeQuiz !== q) return;
  q.page = page;
  q.stale = false;
  const status = el('p', '', 'muted');
  const buttons = [];
  // Одно действие за раз; при ошибке остаёмся на странице, ответы не пропадают с экрана
  const act = (text, job, cls) => {
    const b = button(text, async () => {
      if (q.busy) return;
      q.busy = true;
      buttons.forEach(x => { x.disabled = true; });
      status.textContent = 'Отправляю...';
      try { await job(); } catch (e) { (activeQuiz || q).status.textContent = '❌ Не получилось: ' + e.message + '. Проверь интернет и нажми ещё раз.'; }
      q.busy = false;
      buttons.forEach(x => { x.disabled = false; });
    }, cls);
    buttons.push(b);
    return b;
  };
  q.status = status;
  q.root.replaceChildren(q.clock, el('h1', plain(q.quiz.name)));
  (data.messages || []).forEach(text => q.root.append(el('p', plain(text), 'muted')));
  data.questions.forEach((item, i) => {
    q.root.append(el('h2', item.number ? 'Вопрос ' + item.number : item.type === 'description' ? 'Пояснение' : 'Вопрос ' + (i + 1)), safeHtml(item.html, true));
  });
  q.root.append(status);
  if (data.nextpage !== -1) q.root.append(act('Сохранить и дальше →', async () => { await save(); await loadPage(data.nextpage); scrollTo(0, 0); }));
  if (page > 0 && q.quiz.navmethod !== 'sequential') q.root.append(act('← Сохранить и назад', async () => { await save(); await loadPage(page - 1); scrollTo(0, 0); }, 'ghost'));
  q.root.append(act('💾 Сохранить', async () => {
    await save();
    await loadPage(page);
    activeQuiz.status.textContent = '✅ Сохранено на сайте в ' + new Date().toLocaleTimeString('ru-RU');
  }, 'ghost'));
  q.root.append(act('✅ Закончить тест', () => finishQuiz(false), data.nextpage === -1 ? '' : 'ghost'));
}

async function finishQuiz(timeUp) {
  const q = activeQuiz;
  q.busy = true;
  try {
    if (!timeUp) {
      await save();
      await loadPage(q.page);
      const summary = await moodle('mod_quiz_get_attempt_summary', { attemptid: q.attempt.id, ...q.preflight });
      const list = summary.questions.filter(x => x.type !== 'description').map(x => (x.number || x.slot) + ': ' + plain(x.status)).join('\n');
      if (!confirm('Отправить тест на проверку? Изменить ответы будет нельзя.\n\n' + list)) {
        activeQuiz.status.textContent = 'Ответы сохранены, тест не отправлен.';
        return;
      }
    }
    const result = await moodle('mod_quiz_process_attempt', { attemptid: q.attempt.id, finishattempt: 1, timeup: timeUp ? 1 : 0, ...(timeUp ? answers() : {}), ...q.preflight });
    if (result.state !== 'finished' && !timeUp) throw new Error('сайт не подтвердил завершение (' + result.state + ')');
    stopQuiz();
    await quizInfo(q.root, q.c, q.m, q.back);
    alert(result.state === 'finished' ? 'Тест отправлен и засчитан на сайте' : 'Время вышло. Проверь состояние попытки: ' + result.state);
  } catch (e) {
    if (!timeUp) throw e;
    if (activeQuiz) activeQuiz.status.textContent = '❌ Не отправлено: ' + e.message;
  } finally {
    q.busy = false;
  }
}

// ===== Контрольные точки (КТ) =====
const PORTAL = 'https://portal.kuzstu.ru/';
const KT_REPORT = PORTAL + 'learning/progress/current/report/cp3?student_post_id=';
const isApk = () => !!(window.Capacitor && window.Capacitor.isNativePlatform());

// Запросы к порталу идут только из APK: обычному браузеру портал их не разрешает.
// Пароль уходит прямо на сайт вуза и нигде не сохраняется.
async function portalRequest(url, form) {
  const options = { url, responseType: 'text', connectTimeout: 15000, readTimeout: 15000 };
  const http = window.Capacitor.Plugins.CapacitorHttp;
  const res = form
    ? await http.post({ ...options, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: new URLSearchParams(form).toString() })
    : await http.get(options);
  // 401 и 403 портал присылает вместе со страницей входа, это не поломка
  if (res.status >= 400 && res.status !== 401 && res.status !== 403) throw new Error('портал ответил ' + res.status);
  return { html: String(res.data), url: res.url || url, status: res.status };
}
const parseHtml = html => new DOMParser().parseFromString(html, 'text/html');
async function portalForget() {
  try { await window.Capacitor.Plugins.CapacitorCookies.clearCookies({ url: PORTAL }); } catch (e) {}
}
function isOurSite(url) {
  return url.protocol === 'https:' && (url.hostname === 'kuzstu.ru' || url.hostname.endsWith('.kuzstu.ru'));
}
function reportId(page) {
  for (const a of parseHtml(page.html).querySelectorAll('a[href]')) {
    const found = a.getAttribute('href').match(/progress\/current[^"]*student_post_id=(\d+)/);
    if (found) return found[1];
  }
  return '';
}

// Входим так же, как через форму на сайте, и находим ссылку на СВОЙ отчёт
async function portalLogin(login, password) {
  await portalForget();
  const start = await portalRequest(PORTAL);
  const form = [...parseHtml(start.html).querySelectorAll('form')].find(f => f.querySelector('input[type=password]'));
  if (!form) throw new Error('не нашлась форма входа');
  const action = new URL(form.getAttribute('action') || '', start.url);
  if (!isOurSite(action)) throw new Error('форма ведёт на чужой адрес, пароль не отправлен');
  const data = {};
  form.querySelectorAll('input[name]').forEach(field => {
    const type = (field.getAttribute('type') || 'text').toLowerCase();
    if (type === 'password') data[field.name] = password;
    else if (type === 'text' || type === 'email') data[field.name] = login;
    else if (type !== 'checkbox' && type !== 'radio') data[field.name] = field.getAttribute('value') || '';
  });
  const page = await portalRequest(action.href, data);
  if (parseHtml(page.html).querySelector('input[type=password]')) throw new Error('неверный логин или пароль');
  if (page.status >= 400) throw new Error('портал не пустил (код ' + page.status + ')');

  let id = reportId(page);
  const links = [...parseHtml(page.html).querySelectorAll('a[href]')].map(a => {
    try { return new URL(a.getAttribute('href'), page.url); } catch (e) { return null; }
  }).filter(url => url && isOurSite(url));
  // Если ссылки на главной нет, ищем её в профиле (страницы выхода не трогаем)
  const profiles = [...new Set(links.filter(u => /profile|person|user\/(view|info)/i.test(u.pathname) && !/logout|exit/i.test(u.href)).map(u => u.href))];
  for (const url of profiles.slice(0, 4)) {
    if (id) break;
    id = reportId(await portalRequest(url));
  }
  if (!id) {
    const error = new Error('вход прошёл, но ссылка на успеваемость не найдена');
    error.paths = [...new Set(links.map(u => u.pathname))].join('\n'); // только адреса разделов, без личных данных
    throw error;
  }
  return id;
}

async function getReport(id) {
  return (await portalRequest(KT_REPORT + id)).html;
}

// Строка предмета в таблице: название, 4 пары «пропуски + рейтинг», оценка
function parseReport(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const result = [];
  let semesterTitle = '';
  doc.querySelectorAll('tr').forEach(tr => {
    const cells = [...tr.cells].map(td => td.textContent.replace(/\s+/g, ' ').trim());
    const title = cells.join(' ').trim();
    if (/семестр \d{4}/i.test(title) && cells.filter(Boolean).length === 1) semesterTitle = title;
    else if (cells.length === 10 && cells[0] && cells[0] !== 'Дисциплина') {
      result.push({
        semester: semesterTitle, name: cells[0], grade: cells[9],
        points: [0, 1, 2, 3].map(i => ({ missed: cells[1 + i * 2], rating: cells[2 + i * 2] }))
      });
    }
  });
  return result;
}

function drawReport(box, rows) {
  box.replaceChildren();
  let current = null;
  rows.forEach(row => {
    if (row.semester !== current) box.append(el('h2', current = row.semester));
    const item = el('div', '', 'card');
    const grid = el('div', '', 'kt');
    row.points.forEach((point, i) => {
      const value = Number(point.rating);
      const level = !point.rating || Number.isNaN(value) ? '' : value >= 90 ? 'top' : value >= 80 ? 'good' : value >= 60 ? 'mid' : 'low';
      const cell = el('div', '', 'point ' + level);
      cell.append(el('small', 'КТ ' + (i + 1)), el('b', point.rating || '–'), el('small', point.missed ? 'проп. ' + point.missed : ' '));
      grid.append(cell);
    });
    item.append(el('b', row.name), grid);
    if (row.grade) item.append(el('div', 'Рекомендуемая оценка: ' + row.grade, 'muted'));
    box.append(item);
  });
}

function ktTab() {
  app.append(el('h1', 'КТ'));
  if (!isApk()) {
    card(el('p', 'КТ показываются только в приложении APK. В браузере можно открыть портал.'),
      button('Открыть портал', () => openSite(PORTAL), 'ghost'));
    return;
  }
  const id = store.get('ktAccount');
  if (!id) {
    const login = input('Логин (как в Moodle)');
    const pass = input('Пароль', 'password');
    const status = el('p', '', 'muted');
    const extra = el('div');
    const go = button('Войти', async () => {
      if (!login.value.trim() || !pass.value) return;
      go.disabled = true;
      status.textContent = 'Вхожу...';
      extra.replaceChildren();
      try {
        store.del('kt');
        store.set('ktAccount', await portalLogin(login.value.trim(), pass.value));
        show('kt');
      } catch (e) {
        status.textContent = 'Не получилось: ' + e.message;
        if (e.paths) extra.append(button('Скопировать для разработчика', () => navigator.clipboard.writeText(e.paths), 'ghost'));
        go.disabled = false;
      }
    });
    card(el('p', 'Войди в свой аккаунт портала, и появятся твои КТ.'),
      el('p', 'Пароль уходит прямо на portal.kuzstu.ru и не сохраняется.', 'muted'),
      login, pass, go, status, extra);
    return;
  }
  const status = el('p', '', 'muted');
  const list = el('div');
  const refresh = button('🔄 Обновить', load, 'ghost');
  app.append(refresh, status, list,
    button('Выйти из портала', async () => { store.del('ktAccount'); store.del('kt'); await portalForget(); show('kt'); }, 'ghost'));

  async function load() {
    const saved = store.get('kt');
    if (saved) { drawReport(list, saved.rows); status.textContent = 'Сохранено ' + saved.time; }
    else status.textContent = 'Загружаю...';
    refresh.disabled = true;
    try {
      const rows = parseReport(await getReport(id));
      if (!rows.length) throw new Error('в странице не нашлась таблица оценок');
      const time = new Date().toLocaleString('ru-RU');
      store.set('kt', { rows, time });
      drawReport(list, rows);
      status.textContent = 'Обновлено ' + time;
    } catch (e) {
      status.textContent = 'Не удалось получить: ' + e.message + (saved ? '. Показано сохранённое от ' + saved.time : '');
    }
    refresh.disabled = false;
  }
  load();
}

// ===== Дела (работают без интернета) =====
function tasksTab() {
  const tasks = store.get('tasks') || [];
  const save = () => { store.set('tasks', tasks); show('tasks'); };
  app.append(el('h1', 'Дела'), el('p', 'Домашка и дедлайны. Работает без интернета.', 'muted'));
  const text = input('Что сделать');
  const date = input('', 'date');
  card(text, date, button('Добавить', () => {
    if (!text.value.trim()) return;
    tasks.push({ text: text.value.trim(), date: date.value, done: false });
    save();
  }));
  [...tasks].sort((a, b) => a.done - b.done || (a.date || '9').localeCompare(b.date || '9')).forEach(task => {
    const late = !task.done && task.date && task.date < isoToday();
    const box = card(el('b', task.text), el('div', task.date ? (late ? 'Просрочено: ' : 'Срок: ') + new Date(task.date + 'T00:00:00').toLocaleDateString('ru-RU') : 'Без срока', 'muted'),
      button(task.done ? 'Вернуть' : 'Готово ✓', () => { task.done = !task.done; save(); }, 'ghost'),
      button('Удалить', () => { tasks.splice(tasks.indexOf(task), 1); save(); }, 'ghost'));
    if (late) box.classList.add('late');
    if (task.done) box.classList.add('done');
  });
}

// ===== Кабинет =====
function avatarView() {
  const src = store.get('avatar');
  const box = el(src ? 'img' : 'div', src ? '' : user.name.slice(0, 1).toUpperCase(), 'avatar');
  if (src) { box.src = src; box.alt = 'Аватарка'; }
  return box;
}
// Уменьшаем фото до 240×240, чтобы оно поместилось в память телефона
function saveAvatar(file) {
  const img = new Image();
  img.onload = () => {
    const canvas = el('canvas');
    canvas.width = canvas.height = 240;
    const side = Math.min(img.width, img.height);
    canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 240, 240);
    URL.revokeObjectURL(img.src);
    store.set('avatar', canvas.toDataURL('image/jpeg', 0.85));
    show('profile');
  };
  img.onerror = () => alert('Не получилось открыть это фото, выбери другое');
  img.src = URL.createObjectURL(file);
}

function profileTab() {
  app.append(el('h1', 'Кабинет'));
  const file = input('', 'file');
  file.accept = 'image/*';
  file.hidden = true;
  file.onchange = () => { if (file.files[0]) saveAvatar(file.files[0]); };
  card(avatarView(), el('b', user.name), el('p', (user.teacher ? 'Преподаватель' : 'Студент') + ' · ' + user.label), el('p', user.org, 'muted'),
    file, button('Сменить аватарку', () => file.click(), 'ghost'));
  app.append(button('⚙️ Настройки', () => show('settings'), 'ghost'));
  app.append(button('Выйти из аккаунта', () => {
    if (!confirm('Выйти? Список дел останется на телефоне.')) return;
    store.del('user');
    store.del('avatar');
    store.del('ktId');
    store.del('ktAccount');
    if (isApk()) portalForget();
    store.del('kt');
    store.del('moodle');
    user = null;
    register();
  }));
}

// ===== Настройки =====
function settingsTab() {
  app.append(el('h1', 'Настройки'), button('← В кабинет', () => show('profile'), 'ghost'), el('h2', 'Оформление'));
  const theme = store.get('theme') || { mode: 'auto', color: 'violet' };
  const set = change => { store.set('theme', { ...theme, ...change }); applyTheme(); show('settings'); };
  card(el('b', 'Тема'),
    chips([['auto', 'Как в телефоне'], ['light', 'Светлая'], ['dark', 'Тёмная']], theme.mode, mode => set({ mode })),
    el('b', 'Цвет'),
    chips([['violet', 'Фиолетовый'], ['blue', 'Синий'], ['green', 'Зелёный'], ['pink', 'Розовый'], ['orange', 'Оранжевый']], theme.color, color => set({ color })));

  app.append(el('h2', 'Связь с ScreenHUD'));
  hudCard();

  app.append(el('h2', 'Звонки'));
  bellsCard();
}

function bellsCard() {
  const saved = bells();
  const box = card(el('p', 'Время начала и конца пар. Если звонки изменятся, поправь здесь.', 'muted'));
  const rows = [];
  for (let i = 0; i < BELLS.length; i++) {
    const row = el('div', '', 'bell');
    const from = input('', 'time');
    const to = input('', 'time');
    [from.value, to.value] = saved[i];
    row.append(el('span', i + 1 + ' пара'), from, to);
    rows.push([from, to]);
    box.append(row);
  }
  box.append(button('Сохранить звонки', () => {
    store.set('bells', rows.map(([from, to]) => [from.value, to.value]));
    alert('Сохранено');
  }));
}

// ===== Меню-панель: три точки в углу =====
const dots = document.getElementById('dots');
const scrim = document.getElementById('scrim');
function menuOpen(open) {
  nav.classList.toggle('open', open);
  dots.classList.toggle('on', open);
  scrim.hidden = !open;
}
dots.onclick = () => menuOpen(!nav.classList.contains('open'));
scrim.onclick = () => menuOpen(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') menuOpen(false); });

// ===== Тесты: что ещё не решено =====
let testsFilter = 'todo';
let testsCourse = 'all';
const fmtDate = sec => new Date(sec * 1000).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

// Все курсы, все тесты и твои попытки. Запросы идут по 4 сразу, чтобы не ждать долго
async function loadQuizzes(onProgress) {
  const me = await moodle('core_webservice_get_site_info');
  const courseList = await moodle('core_enrol_get_users_courses', { userid: me.userid });
  const params = {};
  courseList.forEach((c, i) => { params['courseids[' + i + ']'] = c.id; });
  const data = courseList.length ? await moodle('mod_quiz_get_quizzes_by_courses', params) : { quizzes: [] };
  const byId = new Map(courseList.map(c => [c.id, c]));
  const quizzes = (data.quizzes || []).filter(q => byId.has(q.course));
  const items = [];
  const queue = [...quizzes];
  let done = 0;
  async function worker() {
    while (queue.length) {
      const q = queue.shift();
      let attempts = [];
      try {
        attempts = (await moodle('mod_quiz_get_user_attempts', { quizid: q.id, status: 'all' })).attempts || [];
      } catch (e) {
        if (/вход устарел/.test(e.message)) throw e;
      }
      items.push({
        cm: q.coursemodule, name: plain(q.name), course: q.course, courseName: plain(byId.get(q.course).fullname),
        open: q.timeopen || 0, close: q.timeclose || 0, limit: q.timelimit || 0, maxAttempts: q.attempts || 0,
        states: attempts.map(a => a.state)
      });
      if (onProgress) onProgress(++done, quizzes.length);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { items };
}

function quizState(it) {
  if (it.states.includes('finished')) return 'done';
  if (it.states.includes('inprogress')) return 'progress';
  return 'todo';
}

function openQuiz(it) {
  const root = el('div');
  app.replaceChildren(root);
  const c = { id: it.course, fullname: it.courseName };
  const m = { id: it.cm, name: it.name, modname: 'quiz', url: MOODLE + '/mod/quiz/view.php?id=' + it.cm };
  quizInfo(root, c, m, () => show('tests'));
}

function quizCard(it) {
  const now = Date.now() / 1000;
  const st = quizState(it);
  const box = el('div', '', 'card');
  box.append(el('span', { todo: 'Не решён', progress: 'Начат, не завершён', done: 'Решён' }[st], 'badge ' + st), el('div'), el('b', it.name));
  const parts = [];
  if (it.close) parts.push((it.close < now ? 'Закрыт ' : 'До ') + fmtDate(it.close));
  if (it.open > now) parts.push('Откроется ' + fmtDate(it.open));
  if (it.limit) parts.push(Math.round(it.limit / 60) + ' мин');
  if (it.maxAttempts) parts.push('попыток: ' + it.maxAttempts);
  if (parts.length) box.append(el('div', parts.join(' · '), 'muted'));
  box.append(button('Открыть', () => openQuiz(it), 'ghost'));
  if (st === 'todo' && it.close && it.close < now) box.classList.add('late');
  return box;
}

function testsTab() {
  app.append(el('h1', 'Тесты'));
  if (!store.get('moodle')) {
    card(el('p', 'Чтобы видеть тесты по своим курсам, войди в Moodle.'), button('Войти в Moodle', () => show('moodle')));
    return;
  }
  const status = el('p', '', 'muted');
  const summary = el('div');
  const bar = el('div');
  const list = el('div');
  const refresh = button('🔄 Обновить', load, 'ghost');
  app.append(refresh, status, summary, bar, list);
  let data = store.get('quizzes');

  function draw() {
    const items = data.items;
    const todo = items.filter(it => quizState(it) === 'todo');
    const left = new Set(todo.map(it => it.course)).size;
    summary.replaceChildren(card(el('b', 'Не решено тестов: ' + todo.length), el('div', left ? 'в курсах: ' + left : 'Всё решено 🎉', 'muted')));
    const courses = [...new Map(items.map(it => [it.course, it.courseName])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
    const pick = select(['Все курсы', ...courses.map(c => c[1])]);
    pick.value = String(Math.max(0, courses.findIndex(c => c[0] === testsCourse) + 1));
    pick.onchange = () => { testsCourse = pick.value === '0' ? 'all' : courses[Number(pick.value) - 1][0]; draw(); };
    bar.replaceChildren(chips([['todo', 'Не решённые'], ['progress', 'Начатые'], ['done', 'Решённые'], ['all', 'Все']], testsFilter, v => { testsFilter = v; draw(); }), pick);
    list.replaceChildren();
    const shown = items.filter(it => (testsFilter === 'all' || quizState(it) === testsFilter) && (testsCourse === 'all' || it.course === testsCourse));
    if (!shown.length) return list.append(el('p', testsFilter === 'todo' ? 'Нерешённых тестов нет 🎉' : 'Тестов не найдено', 'muted'));
    const order = it => (it.close || 9e12) + it.name;
    courses.forEach(([id, name]) => {
      const mine = shown.filter(it => it.course === id).sort((a, b) => String(order(a)).localeCompare(String(order(b)), 'ru'));
      if (!mine.length) return;
      list.append(el('h2', name + ' · ' + mine.length));
      mine.forEach(it => list.append(quizCard(it)));
    });
  }

  async function load() {
    refresh.disabled = true;
    status.textContent = data ? 'Сохранено ' + data.time + '. Обновляю...' : 'Загружаю курсы...';
    try {
      const fresh = await loadQuizzes((n, total) => { status.textContent = 'Проверяю тесты: ' + n + ' из ' + total; });
      data = { ...fresh, time: new Date().toLocaleString('ru-RU'), ts: Date.now() };
      store.set('quizzes', data);
      status.textContent = 'Обновлено ' + data.time;
      draw();
    } catch (e) {
      status.textContent = 'Не удалось обновить: ' + e.message + (data ? '. Показано сохранённое от ' + data.time : '');
    }
    refresh.disabled = false;
  }
  if (data) draw();
  if (!data || Date.now() - data.ts > 10 * 60 * 1000) load();
}

// ===== Учебный план =====
const PLAN_VIEW = PORTAL + 'learning/curriculum/plan/view/';
let planSemester = 0;

// Номер текущего семестра по году создания группы (сентябрь — начало нечётного семестра)
function currentSemester(groupYear) {
  const now = new Date();
  const years = now.getFullYear() - Number(groupYear);
  const month = now.getMonth() + 1;
  return Math.max(1, month >= 9 ? years * 2 + 1 : month >= 2 ? years * 2 : years * 2 - 1);
}

// Находим учебный план группы и берём из публичного API его дисциплины, практики и ГИА
async function loadPlan(groupId) {
  const link = asList(await kuz('group_to_direction?field=group&id=' + encodeURIComponent(groupId)))[0];
  if (!link || !link.plan_id) throw new Error('для группы не найден учебный план');
  const planId = String(link.plan_id);
  const [subjects, practice, exam] = await Promise.all([
    kuz('disciplines?plan=' + planId).then(asList),
    kuz('plan_practice?plan_id=' + planId).then(asList).catch(() => []),
    kuz('plan_exam?plan_id=' + planId).then(asList).catch(() => [])
  ]);
  return { planId, groupYear: link.group_year || '', subjects, practice, exam, time: new Date().toLocaleString('ru-RU') };
}

// Ссылка на PDF плана лежит на странице плана на портале (читаем её только из APK)
async function planPdfUrl(planId) {
  const saved = store.get('planPdf:' + planId);
  if (saved) return saved;
  const page = await portalRequest(PLAN_VIEW + planId);
  const link = [...parseHtml(page.html).querySelectorAll('a[href]')]
    .find(a => /\/file\/get\/\d+\.pdf/.test(a.getAttribute('href')) && /учебный план/i.test(a.textContent));
  if (!link) throw new Error('на странице плана нет ссылки на PDF');
  const url = new URL(link.getAttribute('href'), page.url).href;
  store.set('planPdf:' + planId, url);
  return url;
}
async function portalBytes(address) {
  const url = new URL(address);
  if (!isOurSite(url)) throw new Error('файл лежит не на сайте КузГТУ');
  const res = await window.Capacitor.Plugins.CapacitorHttp.get({ url: url.href, responseType: 'arraybuffer', connectTimeout: 20000, readTimeout: 60000 });
  if (res.status !== 200) throw new Error('портал ответил ' + res.status);
  return Uint8Array.from(atob(res.data), ch => ch.charCodeAt(0)).buffer;
}
// Название специальности и профиль со страницы плана (необязательно, только в APK)
async function planTitle(planId) {
  const page = await portalRequest(PLAN_VIEW + planId);
  const text = parseHtml(page.html).body.textContent.replace(/\s+/g, ' ');
  const find = re => (text.match(re) || [])[1] || '';
  return [find(/Направление подготовки\/специальность:\s*«([^»]+)»/), find(/Направленность\(профиль\)\/специализация:\s*«([^»]+)»/), find(/Год набора:\s*(\d{4})/)]
    .filter(Boolean).join(' · ');
}

function planTab() {
  app.append(el('h1', 'Учебный план'), el('p', user.label, 'muted'));
  const status = el('p', '', 'muted');
  const title = el('p', '', 'muted');
  const extra = el('div');
  const bar = el('div');
  const list = el('div');
  const refresh = button('🔄 Обновить', load, 'ghost');
  app.append(refresh, status, title, extra, bar, list);
  const key = 'plan:' + user.id;
  let data = store.get(key);

  function pdf() {
    viewer(app, 'Учебный план', async out => showPdf(out, await portalBytes(await planPdfUrl(data.planId))), () => show('plan'), PLAN_VIEW + data.planId);
  }
  function draw() {
    const all = [...data.subjects, ...data.practice, ...data.exam];
    const sems = [...new Set(all.map(x => Number(pick(x, 'semester'))).filter(Boolean))].sort((a, b) => a - b);
    const now = currentSemester(data.groupYear);
    if (!sems.includes(planSemester)) planSemester = sems.includes(now) ? now : sems[0];
    title.textContent = data.title || '';
    extra.replaceChildren(
      isApk() ? button('📄 Открыть учебный план (PDF)', pdf) : el('div'),
      button('Страница плана на портале', () => openSite(PLAN_VIEW + data.planId), 'ghost'));
    bar.replaceChildren(chips(sems.map(s => [s, s + (s === now ? ' ★' : '')]), planSemester, v => { planSemester = v; draw(); }));
    list.replaceChildren();
    const inSem = rows => rows.filter(x => Number(pick(x, 'semester')) === planSemester);
    const subjects = inSem(data.subjects).sort((a, b) => pick(a, 'unit').localeCompare(pick(b, 'unit'), 'ru', { numeric: true }));
    list.append(el('h2', 'Семестр ' + planSemester + ' · дисциплин: ' + subjects.length));
    subjects.forEach(x => card(el('div', pick(x, 'unit'), 'time'), el('b', pick(x, 'discipline_name', 'name'))));
    const practice = inSem(data.practice);
    if (practice.length) list.append(el('h2', 'Практики'));
    practice.forEach(x => card(el('b', pick(x, 'practice')), el('div', pick(x, 'kathedra'), 'muted')));
    const exam = inSem(data.exam);
    if (exam.length) list.append(el('h2', 'Итоговая аттестация'));
    exam.forEach(x => card(el('b', pick(x, 'discipline_name', 'name')), el('div', pick(x, 'kathedra'), 'muted')));
    // card() добавляет в конец страницы — переносим внутрь списка
    [...app.children].filter(n => n.classList.contains('card') && n.parentNode === app && !n.dataset.keep).forEach(n => list.append(n));
  }
  async function load() {
    refresh.disabled = true;
    status.textContent = data ? 'Сохранено ' + data.time + '. Обновляю...' : 'Загружаю...';
    try {
      const fresh = await loadPlan(user.id);
      fresh.title = (data && data.planId === fresh.planId && data.title) || '';
      data = fresh;
      store.set(key, data);
      status.textContent = 'Обновлено ' + data.time;
      draw();
      if (isApk() && !data.title) {
        planTitle(data.planId).then(t => { data.title = t; store.set(key, data); title.textContent = t; }).catch(() => {});
      }
    } catch (e) {
      status.textContent = 'Не удалось обновить: ' + e.message + (data ? '. Показано сохранённое от ' + data.time : '');
    }
    refresh.disabled = false;
  }
  if (data) draw();
  load();
}

// ===== Связь с ScreenHUD =====
function hudCard() {
  const link = 'screenhud://schedule?kind=' + (user.teacher ? 'teacher' : 'group') +
    '&id=' + encodeURIComponent(user.id) + '&name=' + encodeURIComponent(user.label) +
    '&bells=' + encodeURIComponent(bells().map(b => b.join('-')).join(','));
  card(el('b', 'ScreenHUD'),
    el('p', 'В приложении-оверлее ScreenHUD при открытии панели показываются пары твоей группы на сегодня. Нажми кнопку, чтобы передать ему группу и время звонков.', 'muted'),
    button('📲 Подключить ScreenHUD', () => { location.href = link; }),
    el('p', 'Если ничего не открылось, установи свежую версию ScreenHUD.', 'muted'));
}

// ===== Переключение вкладок =====
const tabs = { schedule: scheduleTab, search: searchTab, tests: testsTab, plan: planTab, moodle: moodleTab, kt: ktTab, tasks: tasksTab, profile: profileTab, settings: settingsTab };
const STUDENT_ONLY = ['moodle', 'kt', 'tests', 'plan'];
function show(tab) {
  if (activeQuiz) {
    if (!confirm('Идёт тест. Несохранённые ответы пропадут, а таймер продолжит идти. Выйти?')) return;
    stopQuiz();
  }
  if (user && (user.demo || !user.id || (user.teacher && !user.verified))) { user = null; store.del('user'); return register(); }
  if (user && user.teacher && STUDENT_ONLY.includes(tab)) tab = 'schedule';
  nav.hidden = false;
  dots.hidden = false;
  menuOpen(false);
  nav.querySelectorAll('button').forEach(b => { b.hidden = !!(user && user.teacher && STUDENT_ONLY.includes(b.dataset.tab)); });
  app.replaceChildren();
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === (tab === 'settings' ? 'profile' : tab)));
  tabs[tab]();
  scrollTo(0, 0);
}
nav.querySelectorAll('button').forEach(b => { b.onclick = () => show(b.dataset.tab); });

if (user) show('schedule'); else register();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
