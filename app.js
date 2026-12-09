'use strict';

// ===== Настройки =====
const KUZ = 'https://portal.kuzstu.ru/api/';
const TEACHER_CODE = 'PREP2026'; // только для демонстрации, это не настоящая защита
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
        const back = () => course(root, c);
        if (m.modname === 'page') box.append(button('📖 Читать', () => lecture(root, c, m, back)));
        else if (m.modname === 'book') box.append(button('📖 Читать', () => book(root, c, m, back)));
        else if (m.modname === 'quiz') box.append(button('📝 Тест и результаты', () => quizInfo(root, c, m, back)));
        else if (!files.length && m.url) {
          box.append(el('div', 'Тип: ' + (m.modname || 'неизвестен'), 'muted'),
            button('Открыть на сайте', () => openSite(m.url), 'ghost'));
        }
        root.append(box);
      });
    });
  } catch (e) {
    root.replaceChildren(back, el('p', 'Ошибка: ' + e.message, 'muted'));
  }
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

async function lecture(root, c, m, back) {
  const top = button('← К курсу', back, 'ghost');
  root.replaceChildren(top, el('p', 'Загружаю лекцию...', 'muted'));
  scrollTo(0, 0);
  try {
    const data = await moodle('mod_page_get_pages_by_courses', { 'courseids[0]': c.id });
    const page = data.pages.find(p => p.coursemodule === m.id);
    if (!page) throw new Error('лекция не найдена');
    root.replaceChildren(top, el('h1', plain(page.name)));
    if (plain(page.intro)) root.append(el('p', plain(page.intro), 'muted'));
    root.append(safeHtml(page.content), button('← К курсу', back, 'ghost'));
  } catch (e) {
    root.replaceChildren(top, el('p', 'Ошибка: ' + e.message, 'muted'), button('Открыть на сайте', () => openSite(m.url), 'ghost'));
  }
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
      const level = !point.rating || Number.isNaN(value) ? '' : value >= 90 ? 'top' : value >= 75 ? 'good' : value >= 60 ? 'mid' : 'low';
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

  app.append(el('h2', 'Звонки'));
  bellsCard();

  app.append(el('h2', 'Связь с сайтами'));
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

// ===== Переключение вкладок =====
const tabs = { schedule: scheduleTab, search: searchTab, moodle: moodleTab, kt: ktTab, tasks: tasksTab, profile: profileTab, settings: settingsTab };
function show(tab) {
  if (activeQuiz) {
    if (!confirm('Идёт тест. Несохранённые ответы пропадут, а таймер продолжит идти. Выйти?')) return;
    stopQuiz();
  }
  nav.hidden = false;
  app.replaceChildren();
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === (tab === 'settings' ? 'profile' : tab)));
  tabs[tab]();
  scrollTo(0, 0);
}
nav.querySelectorAll('button').forEach(b => { b.onclick = () => show(b.dataset.tab); });

if (user) show('schedule'); else register();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
