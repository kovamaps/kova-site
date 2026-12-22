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

// On screens narrower than the plan, bring the busiest part of a highlight into view.
function reveal(kind) {
  const plan = view.querySelector('.plan').clientWidth;
  const room = view.clientWidth;
  const spots = marks(kind).map(([x]) => x * plan);
  const seenFrom = (left) => spots.filter((x) => x > left + 24 && x < left + room - 24).length;
  if (seenFrom(view.scrollLeft)) return;
  const starts = spots.map((x) => Math.max(0, Math.min(plan - room, x - room / 2)));
  const best = starts.reduce((a, b) => (seenFrom(b) > seenFrom(a) ? b : a));
  view.scrollTo({ left: best, behavior: calm.matches ? 'auto' : 'smooth' });
}

function highlight(button) {
  press([...browse.children], button);
  if (!button) {
    delete stage.dataset.browse;
    result.textContent = '';
    return;
  }
  const { kind } = button.dataset;
  stage.dataset.browse = kind;
  result.textContent = `${button.textContent}: ${marks(kind).length} highlighted on the plan.`;
  reveal(kind);
}

// Runs whenever the plan or floor changes: a floor with no mapped shops can't highlight them.
function refresh(floor) {
  place.textContent = `${current.dataset.name}, ${floor === null ? 'all floors' : `floor ${floor}`}`;
  view.querySelector('.plan').setAttribute('aria-label', `Floor plan of ${place.textContent}`);
  const buttons = [...browse.children];
  buttons.forEach((button) => { button.disabled = !marks(button.dataset.kind).length; });
  const active = buttons.find((button) => button.getAttribute('aria-pressed') === 'true');
  if (active) highlight(active.disabled ? null : active);
}

function showFloor(button) {
  const floor = button.textContent;
  press([...floors.children], button);
  view.querySelectorAll('[data-floor]').forEach((g) => g.toggleAttribute('hidden', g.dataset.floor !== floor));
  refresh(floor);
}

function setUpPlan() {
  const plan = view.querySelector('.plan');
  view.scrollLeft = plan.clientWidth * plan.dataset.focus - view.clientWidth / 2;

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
  if (groups.length) showFloor(floors.children[groups.findIndex((group) => !group.hasAttribute('hidden'))]);
  else refresh(null);
}

async function fetchPlan(code) {
  const response = await fetch(`/assets/plans/${code}.svg${stage.dataset.version}`);
  if (!response.ok) throw new Error(`Plan ${code}: ${response.status}`);
  const svg = await response.text();
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (!root.matches('svg.plan[viewBox][data-focus]')) throw new Error(`Plan ${code} is incomplete`);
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

// Say that the plan pans, until someone pans it.
const checkPan = () => {
  const pans = view.scrollWidth > view.clientWidth;
  if (pans) view.tabIndex = 0;
  else view.removeAttribute('tabindex');
  hint.hidden = !pans || hint.dataset.done === 'true';
};
const panned = () => { hint.dataset.done = 'true'; checkPan(); };
['touchmove', 'wheel', 'keydown'].forEach((type) => view.addEventListener(type, panned, { passive: true, once: true }));
new ResizeObserver(checkPan).observe(view);

press(airports, current);
setUpPlan();
browse.hidden = false;
