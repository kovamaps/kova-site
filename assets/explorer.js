// The homepage's airport explorer: switch airport, switch floor, highlight one kind of place.
// Plans are the SVGs in /assets/plans, written by scripts/build_homepage_plans.py.
const stage = document.getElementById('stage');
const view = stage.querySelector('.stage-view');
const floors = stage.querySelector('.floors');
const browse = stage.querySelector('.browse');
const place = stage.querySelector('.place');
const airports = [...document.querySelectorAll('.airports button')];
const plans = new Map([['ord', Promise.resolve(view.innerHTML)]]);

let current = airports.find((button) => button.dataset.plan === 'ord');
let request = 0;

const press = (buttons, active) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === active)));

function showFloor(button) {
  const floor = button.textContent;
  press([...floors.children], button);
  view.querySelectorAll('[data-floor]').forEach((g) => g.toggleAttribute('hidden', g.dataset.floor !== floor));
  place.textContent = `${current.dataset.name}, floor ${floor}`;
  setUpBrowse();
}

// A floor without, say, any mapped shops can't highlight them.
function setUpBrowse() {
  [...browse.children].forEach((button) => {
    const kind = button.dataset.kind;
    button.disabled = !view.querySelector(`.plan > .${kind}, [data-floor]:not([hidden]) .${kind}`);
    if (button.disabled && button.getAttribute('aria-pressed') === 'true') highlight(null);
  });
}

function highlight(button) {
  press([...browse.children], button);
  if (button) stage.dataset.browse = button.dataset.kind;
  else delete stage.dataset.browse;
}

function setUpFloors() {
  const groups = [...view.querySelectorAll('[data-floor]')].reverse();
  floors.replaceChildren(...groups.map((group) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = group.dataset.floor;
    button.setAttribute('aria-label', `Floor ${group.dataset.floor}`);
    button.addEventListener('click', () => showFloor(button));
    return button;
  }));
  floors.hidden = groups.length < 2;
  showFloor(floors.children[groups.findIndex((group) => !group.hasAttribute('hidden'))]);
}

// On screens narrower than the plan, start at the busiest part; the rest is a swipe away.
function centre() {
  const plan = view.querySelector('.plan');
  view.scrollLeft = plan.clientWidth * plan.dataset.focus - view.clientWidth / 2;
}

function load(code) {
  if (!plans.has(code)) {
    const plan = fetch(`/assets/plans/${code}.svg${stage.dataset.version}`).then((response) => {
      if (!response.ok) throw new Error(`Plan ${code}: ${response.status}`);
      return response.text();
    });
    plan.catch(() => plans.delete(code));
    plans.set(code, plan);
  }
  return plans.get(code);
}

async function showAirport(button) {
  const mine = ++request;
  press(airports, button);
  stage.classList.add('loading');
  try {
    const [svg] = await Promise.all([load(button.dataset.plan), new Promise((done) => setTimeout(done, 200))]);
    if (mine !== request) return;
    view.innerHTML = svg;
    current = button;
    setUpFloors();
    centre();
  } catch {
    if (mine !== request) return;
    press(airports, current);
    place.textContent = `${button.dataset.name} didn't load. Try again.`;
  }
  stage.classList.remove('loading');
}

airports.forEach((button) => {
  button.addEventListener('click', () => showAirport(button));
  button.addEventListener('pointerenter', () => load(button.dataset.plan).catch(() => {}), { once: true });
});

browse.addEventListener('click', ({ target }) => {
  const button = target.closest('button');
  if (button) highlight(button.getAttribute('aria-pressed') === 'true' ? null : button);
});

setUpFloors();
centre();
browse.hidden = false;
