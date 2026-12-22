// The homepage's airport explorer: switch airport, switch floor, highlight one kind of place.
// Plans are the SVGs in /assets/plans, written by scripts/build_homepage_plans.py. Without this
// script the page shows O'Hare and a plain list of airports.
const stage = document.getElementById('stage');
const view = stage.querySelector('.stage-view');
const floors = stage.querySelector('.floors');
const browse = stage.querySelector('.browse');
const place = stage.querySelector('.place');
const result = stage.querySelector('.result');
const hint = stage.querySelector('.hint');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const plans = new Map([['ord', Promise.resolve(view.innerHTML)]]);
const airports = [...document.querySelectorAll('.airports [data-plan]')].map((item) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = item.firstElementChild.innerHTML;
  Object.assign(button.dataset, item.dataset);
  item.firstElementChild.replaceWith(button);
  return button;
});

let current = airports[0];
let request = 0;
let pan = { target: 0, distance: 0 };
let panned = false;
let shownWidth = view.clientWidth;

const press = (buttons, active) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === active)));

// Where each place of a kind sits on the floor being shown, in the plan's own units.
function marks(kind) {
  const { width, height } = view.querySelector('.plan').viewBox.baseVal;
  return [...view.querySelectorAll(`.${kind}`)]
    .filter((shape) => !shape.closest('[hidden]'))
    .flatMap((shape) => (shape.matches('path') ? [shape] : [...shape.querySelectorAll('path')]))
    .flatMap((path) => [...path.getAttribute('d').matchAll(/M(-?[\d.]+)[ ]?(-?[\d.]+)/g)])
    .map(([, x, y]) => [Number(x) / width, Number(y) / height])
    .filter(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1);
}

// Moves the plan without counting as the reader panning it.
function panTo(left, behavior = 'auto') {
  const target = Math.max(0, Math.min(view.scrollWidth - view.clientWidth, left));
  pan = { target, distance: Math.abs(view.scrollLeft - target) };
  view.scrollTo({ left: target, behavior });
}

// On screens narrower than the plan, bring the busiest part into view, clear of the floor picker.
function reveal(kinds) {
  const { clientWidth: width, clientHeight: height } = view.querySelector('.plan');
  const room = view.clientWidth;
  const picker = floors.hidden ? null : { left: floors.offsetLeft, bottom: floors.offsetTop + floors.offsetHeight };
  const spots = kinds.flatMap(marks).map(([x, y]) => [x * width, y * height]);
  const seenFrom = (left) => spots.filter(([x, y]) => {
    const at = x - left;
    return at > 12 && at < room - 12 && !(picker && at > picker.left - 12 && y < picker.bottom + 12);
  }).length;
  // A pan still under way would carry on past what is in view now, so it always gets a new target.
  const resting = Math.abs(view.scrollLeft - pan.target) <= 2;
  if (!spots.length || (resting && seenFrom(view.scrollLeft))) return;
  const starts = spots.map(([x]) => Math.max(0, Math.min(width - room, x - room / 2)));
  const best = starts.reduce((a, b) => (seenFrom(b) > seenFrom(a) ? b : a));
  panTo(best, calm.matches ? 'auto' : 'smooth');
}

// After the plan, floor or screen changes: keep the highlight in view, or anything at all.
function settle() {
  const { browse: kind } = stage.dataset;
  reveal(kind ? [kind] : [...browse.children].map((button) => button.dataset.kind));
}

function highlight(button) {
  press([...browse.children], button);
  if (!button) {
    delete stage.dataset.browse;
    result.textContent = '';
    checkPan();
    settle();
    return;
  }
  const { kind } = button.dataset;
  stage.dataset.browse = kind;
  result.textContent = `${button.textContent}: ${marks(kind).length} highlighted on the plan.`;
  checkPan();
  settle();
}

// Runs whenever the plan or floor changes: a floor with no mapped shops can't highlight them.
function refresh(floor) {
  place.textContent = `${current.dataset.name}, ${floor === null ? 'all floors' : `floor ${floor}`}`;
  view.querySelector('.plan').setAttribute('aria-label', `Floor plan of ${place.textContent}`);
  const buttons = [...browse.children];
  buttons.forEach((button) => { button.disabled = !marks(button.dataset.kind).length; });
  const active = buttons.find((button) => button.getAttribute('aria-pressed') === 'true');
  if (active) highlight(active.disabled ? null : active);
  else settle();
}

function showFloor(button) {
  const floor = button.textContent;
  press([...floors.children], button);
  view.querySelectorAll('[data-floor]').forEach((g) => g.toggleAttribute('hidden', g.dataset.floor !== floor));
  refresh(floor);
}

function setUpPlan() {
  const plan = view.querySelector('.plan');
  const groups = [...view.querySelectorAll('[data-floor]')].reverse();
  floors.replaceChildren(...groups.map((group) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = group.dataset.floor;
    button.setAttribute('aria-label', `Floor ${group.dataset.floor}`);
    button.addEventListener('click', () => showFloor(button));
    return button;
  }));
  floors.hidden = !groups.length;
  panTo(plan.clientWidth * plan.dataset.focus - view.clientWidth / 2);
  if (groups.length) showFloor(floors.children[groups.findIndex((group) => !group.hasAttribute('hidden'))]);
  else refresh(null);
}

// Whole and drawable: a cut-off file parses with an error, and floors need exactly one open.
function isPlan(svg) {
  const file = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const plan = file.documentElement;
  const [, , width, height] = (plan.getAttribute('viewBox') ?? '').split(' ').map(Number);
  const levels = [...file.querySelectorAll('[data-floor]')];
  return !file.querySelector('parsererror')
    && plan.matches('svg.plan')
    && width > 0 && height > 0
    && Number(plan.dataset.focus) > 0
    && Boolean(file.querySelector('path.terminal')?.getAttribute('d'))
    && (!levels.length || levels.filter((level) => !level.hasAttribute('hidden')).length === 1);
}

async function fetchPlan(code) {
  const response = await fetch(`/assets/plans/${code}.svg${stage.dataset.version}`);
  if (!response.ok) throw new Error(`Plan ${code}: ${response.status}`);
  const svg = await response.text();
  if (!isPlan(svg)) throw new Error(`Plan ${code} is incomplete`);
  return svg;
}

function load(code) {
  if (!plans.has(code)) {
    const plan = fetchPlan(code);
    plan.catch(() => plans.delete(code));
    plans.set(code, plan);
  }
  return plans.get(code);
}

// The plan on screen stays until its replacement has arrived and parsed.
async function showAirport(button) {
  const mine = ++request;
  press(airports, button);
  stage.setAttribute('aria-busy', 'true');
  try {
    const svg = await load(button.dataset.plan);
    if (mine !== request) return;
    view.innerHTML = svg;
    current = button;
    setUpPlan();
    if (!calm.matches) view.animate({ opacity: [0, 1] }, 200);
  } catch {
    if (mine !== request) return;
    press(airports, current);
    place.textContent = `${button.dataset.name} didn't load. Try again.`;
  }
  stage.removeAttribute('aria-busy');
}

airports.forEach((button) => {
  button.addEventListener('click', () => showAirport(button));
  button.addEventListener('pointerenter', () => load(button.dataset.plan).catch(() => {}), { once: true });
});

browse.addEventListener('click', ({ target }) => {
  const button = target.closest('button');
  if (button) highlight(button.getAttribute('aria-pressed') === 'true' ? null : button);
});

// Say that the plan pans, until someone pans it. Highlights get the space to themselves.
function checkPan() {
  const pans = view.scrollWidth > view.clientWidth;
  if (pans) view.tabIndex = 0;
  else view.removeAttribute('tabindex');
  hint.hidden = !pans || panned || 'browse' in stage.dataset;
}
view.addEventListener('scroll', () => {
  if (view.clientWidth !== shownWidth) return;
  // Closing in on where the page sent it, or resting there, is not the reader panning.
  const distance = Math.abs(view.scrollLeft - pan.target);
  if (distance <= pan.distance + 2) {
    pan.distance = distance;
    return;
  }
  pan = { target: view.scrollLeft, distance: 0 };
  panned = true;
  checkPan();
}, { passive: true });
new ResizeObserver(() => {
  if (view.clientWidth === shownWidth) return;
  shownWidth = view.clientWidth;
  pan = { target: view.scrollLeft, distance: 0 }; // the browser may have clamped the position
  checkPan();
  settle();
}).observe(view);

// Keyboard focus in a strip that scrolls: keep the whole button clear of the edge.
[browse, document.querySelector('.airports')].forEach((strip) => {
  const follow = () => strip.querySelector(':focus-visible')
    ?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'instant' });
  strip.addEventListener('focusin', follow);
  new ResizeObserver(follow).observe(strip);
});

press(airports, current);
setUpPlan();
browse.hidden = false;
checkPan();
