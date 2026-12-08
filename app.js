'use strict';

// ===== Настройки =====
const KUZ = 'https://portal.kuzstu.ru/api/';
const TEACHER_CODE = 'PREP2026'; // только для демонстрации, это не настоящая защита
const MOODLE = 'https://el.kuzstu.ru';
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
  app.replaceChildren(el('h1', '👋 Регистрация'));
  const role = select(['Я студент', 'Я преподаватель']);
  const org = select(['КузГТУ']);
  const fio = input('Твоё ФИО');
  const code = input('Код преподавателя', 'password');
  code.hidden = true;
  const slot = el('div');
  let chosen = null;
  const kind = () => role.value === '1' ? 'teacher' : 'group';
  const reset = () => {
    chosen = null;
    code.hidden = role.value !== '1';
    slot.replaceChildren(el('p', kind() === 'group' ? 'Твоя группа' : 'Найди себя по фамилии', 'muted'), finder(kind(), o => { chosen = o; }));
  };
  role.onchange = reset;
  reset();

  const enter = demo => {
    const teacher = role.value === '1';
    if (!fio.value.trim()) return alert('Напиши ФИО');
    if (teacher && code.value !== TEACHER_CODE) return alert('Неверный код преподавателя');
    if (!demo && !chosen) return alert('Сначала нажми «Найти» и выбери из списка');
    user = { teacher, demo, org: 'КузГТУ', name: fio.value.trim(), id: demo ? '' : chosen.id, label: demo ? 'Демо' : chosen.name };
    store.set('user', user);
    show('schedule');
  };
  card(role, org, fio, code, slot,
    button('Войти', () => enter(false)),
    button('Демо-режим (без сайта)', () => enter(true), 'ghost'));
}

// ===== Расписание =====
const DEMO = [
  { day_number: 1, lesson_number: 1, subject: 'Информатика', place: '1201' },
  { day_number: 1, lesson_number: 2, subject: 'Математика', place: '1305' },
  { day_number: 2, lesson_number: 1, subject: 'Физика', place: '2104' },
  { day_number: 4, lesson_number: 3, subject: 'Базы данных', place: '1210' }
];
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
function scheduleView(parent, kind, id, demo) {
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
    if (demo) { lessons = DEMO; status.textContent = 'ДЕМО: пары выдуманы'; refresh.hidden = true; return draw(); }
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
  scheduleView(app, user.teacher ? 'teacher' : 'group', user.id, user.demo);
}

let searchKind = 'group';
function searchTab() {
  app.append(el('h1', 'Поиск'), chips(Object.entries(KINDS).map(([k, v]) => [k, v.title]), searchKind, k => { searchKind = k; show('search'); }));
  const result = el('div');
  let chosen = null;
  const open = button('Показать расписание', () => {
    result.replaceChildren(el('h1', chosen.name));
    scheduleView(result, searchKind, chosen.id, false);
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

async function courses(root) {
  root.replaceChildren(el('p', 'Загружаю курсы...', 'muted'));
  try {
    const me = await moodle('core_webservice_get_site_info');
    const list = await moodle('core_enrol_get_users_courses', { userid: me.userid });
    root.replaceChildren(el('p', plain(me.fullname), 'muted'));
    const deadlines = el('div');
    root.append(deadlines, el('h2', 'Мои курсы'));
    list.forEach(c => root.append(itemCard(plain(c.fullname), '', () => course(root, c))));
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

async function course(root, c) {
  const back = button('← К курсам', () => courses(root), 'ghost');
  root.replaceChildren(back, el('p', 'Загружаю...', 'muted'));
  try {
    const sections = await moodle('core_course_get_contents', { courseid: c.id });
    root.replaceChildren(back, el('h1', plain(c.fullname)));
    sections.forEach(section => {
      root.append(el('h2', plain(section.name)));
      if (section.summary) root.append(el('p', plain(section.summary), 'pre'));
      (section.modules || []).forEach(m => {
        const box = itemCard(plain(m.name), plain(m.description));
        const files = (m.contents || []).filter(f => f.type === 'file' && f.filename !== 'index.html');
        files.forEach(f => box.append(button('📄 ' + f.filename, () => {
          const url = new URL(f.fileurl);
          if (url.origin === MOODLE) url.searchParams.set('token', store.get('moodle'));
          openSite(url.href);
        }, 'ghost')));
        if (!files.length && m.url) box.append(button('Открыть на сайте', () => openSite(m.url), 'ghost'));
        root.append(box);
      });
    });
  } catch (e) {
    root.replaceChildren(back, el('p', 'Ошибка: ' + e.message, 'muted'));
  }
}

// ===== Контрольные точки (КТ) =====
const PORTAL = 'https://portal.kuzstu.ru/';
function ktTab() {
  app.append(el('h1', 'КТ'));
  card(el('p', 'Контрольные точки смотрят на Портале КузГТУ. Логин и пароль те же, что от Moodle. Вводи их на странице самого портала.'),
    button('Открыть портал', () => {
      // В APK портал открывается прямо внутри приложения, назад — кнопкой «Назад» телефона
      if (window.Capacitor && window.Capacitor.isNativePlatform()) location.href = PORTAL;
      else openSite(PORTAL);
    }));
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
function profileTab() {
  app.append(el('h1', 'Кабинет'));
  card(el('b', user.name), el('p', (user.teacher ? 'Преподаватель' : 'Студент') + ' · ' + user.label), el('p', user.org, 'muted'));

  const theme = store.get('theme') || { mode: 'auto', color: 'violet' };
  const set = change => { store.set('theme', { ...theme, ...change }); applyTheme(); show('profile'); };
  card(el('b', 'Тема'),
    chips([['auto', 'Как в телефоне'], ['light', 'Светлая'], ['dark', 'Тёмная']], theme.mode, mode => set({ mode })),
    el('b', 'Цвет'),
    chips([['violet', 'Фиолетовый'], ['blue', 'Синий'], ['green', 'Зелёный'], ['pink', 'Розовый'], ['orange', 'Оранжевый']], theme.color, color => set({ color })));

  const report = el('div', '', 'pre muted');
  card(el('b', 'Проверка связи'), button('Проверить', async () => {
    report.textContent = 'Проверяю...';
    const lines = [];
    const check = async (name, job) => {
      try { lines.push('✅ ' + name + ': ' + await job()); }
      catch (e) { lines.push('❌ ' + name + ': ' + e.message); }
      report.textContent = lines.join('\n');
    };
    if (user.id) await check('Расписание', async () => 'получено записей: ' + asList(await kuz(KINDS[user.teacher ? 'teacher' : 'group'].load + encodeURIComponent(user.id))).length);
    else lines.push('Расписание: в демо-режиме не проверяется');
    await check('Moodle', async () => {
      const data = await moodlePost('/login/token.php', { username: '', password: '', service: 'moodle_mobile_app' });
      if (!data.token && data.errorcode !== 'invalidlogin') throw new Error(data.error || 'неожиданный ответ');
      return 'связь есть';
    });
  }, 'ghost'), report,
    button('Скопировать ответ сайта', async () => {
      const raw = lastRaw || 'нет данных';
      try { await navigator.clipboard.writeText(raw); alert('Скопировано'); }
      catch (e) { prompt('Скопируй вручную', raw); }
    }, 'ghost'));

  app.append(button('Выйти из аккаунта', () => {
    if (!confirm('Выйти? Список дел останется на телефоне.')) return;
    store.del('user');
    store.del('moodle');
    user = null;
    register();
  }));
}

// ===== Переключение вкладок =====
const tabs = { schedule: scheduleTab, search: searchTab, moodle: moodleTab, kt: ktTab, tasks: tasksTab, profile: profileTab };
function show(tab) {
  nav.hidden = false;
  app.replaceChildren();
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  tabs[tab]();
  scrollTo(0, 0);
}
nav.querySelectorAll('button').forEach(b => { b.onclick = () => show(b.dataset.tab); });

if (user) show('schedule'); else register();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
