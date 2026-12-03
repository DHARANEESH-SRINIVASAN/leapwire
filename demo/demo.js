const CALLS = [
  { key: "session", test: /^\/api\/session$/ },
  { key: "user", test: /^\/api\/users\/[^/]+$/ },
  { key: "order", test: /^\/api\/orders\/[^/]+$/ },
  { key: "customer", test: /^\/api\/customers\/[^/]+$/ },
  { key: "lines", test: /^\/api\/orders\/[^/]+\/lines$/ },
  { key: "products", test: /^\/api\/products/ },
];
const SPEEDS = [
  { label: "Real time", factor: 1 },
  { label: "4× slower", factor: 4 },
  { label: "10× slower", factor: 10 },
];
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const money = (n) => Number(n).toFixed(2);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
};

const recording = await (await fetch("recording.json")).json();
const latencies = Object.keys(recording.recordings).map(Number).sort((a, b) => a - b);
const state = { rtt: latencies.includes(150) ? 150 : latencies[0], speed: 4, frame: 0 };

function radios(container, options, current, onPick) {
  container.replaceChildren();
  for (const option of options) {
    const button = el("button", null, option.label);
    button.type = "button";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(option.value === current));
    button.addEventListener("click", () => {
      for (const other of container.children) {
        other.setAttribute("aria-checked", String(other === button));
      }
      onPick(option.value);
    });
    container.append(button);
  }
}

function calls(run) {
  return CALLS.map((call) => ({ ...call, ...run.timeline.find((t) => call.test.test(t.url)) }));
}

function buildPanel(root, mode, run, scale) {
  const leapwire = mode === "leapwire";
  root.replaceChildren();
  const head = el("div", "panel-head");
  head.append(el("h2", null, leapwire ? "With Leapwire" : "Without Leapwire"));
  const timer = el("div", "timer", "0 ms");
  timer.setAttribute("aria-hidden", "true");
  head.append(timer);
  const sub = el("p", "sub");
  sub.append(`${run.timeline.length} fetch calls in the app, `);
  sub.append(el("b", null, `${run.api} network request${run.api === 1 ? "" : "s"}`));
  root.append(head, sub);

  const { account, order, customer, lines, products } = run.screen;
  const screen = el("div", "screen");
  const fields = [];
  const field = (label, after, render) => {
    const row = el("div", "field");
    row.append(el("span", "label", label));
    const value = el("span", "value");
    row.append(value);
    screen.append(row);
    fields.push({ value, after, render, shown: null });
  };
  field("Signed in as", ["user"], () => account.name);
  field("Order", ["order"], () => {
    const span = el("span", null, `#${order.id} · ${money(order.total)}`);
    span.append(el("span", "chip", order.status));
    return span;
  });
  field("Customer", ["customer"], () => `${customer.name}, ${customer.city}`);
  for (const line of lines) {
    field("Item", ["lines", "products"], (t, ready) => {
      const product = products.find((p) => p.id === line.productId);
      return ready.products ? `${product.name} × ${line.quantity} · ${money(product.price)}` : `product ${line.productId} × ${line.quantity}`;
    });
  }
  root.append(screen);

  const waterfall = el("div", "waterfall");
  const bars = [];
  const bar = (track, start, end, kind) => {
    const node = el("span", `bar ${kind}`);
    track.append(node);
    bars.push({ node, start, end });
  };
  const networkRow = el("div", "row network");
  networkRow.append(el("span", "path", "Network"));
  const networkTrack = el("span", "track");
  networkRow.append(networkTrack);
  for (const request of run.network) {
    bar(networkTrack, request.start, request.end ?? run.ms, leapwire ? "lw" : "net");
  }
  waterfall.append(networkRow, el("div", "divider"));
  const timed = calls(run);
  for (const call of timed) {
    const row = el("div", "row");
    const path = el("span", "path", call.url);
    path.title = call.url;
    row.append(path);
    const track = el("span", "track");
    row.append(track);
    bar(track, call.start, call.end, !leapwire ? "net" : call.key === "session" ? "lw" : "part");
    waterfall.append(row);
  }
  root.append(waterfall);
  const done = el("p", "done");
  done.setAttribute("aria-live", "polite");
  root.append(done);

  const finished = leapwire
    ? [`Screen complete after `, el("b", null, `${run.ms} ms`), `: 1 network request, ${run.stats.parts} answers came from the bundle.`]
    : [`Screen complete after `, el("b", null, `${run.ms} ms`), `: ${run.api} network requests, each step waiting for the one before.`];

  return (t) => {
    timer.textContent = `${Math.round(Math.min(t, run.ms))} ms`;
    for (const b of bars) {
      const width = Math.max(0, Math.min(t, b.end) - b.start);
      b.node.style.left = `${(b.start / scale) * 100}%`;
      b.node.style.width = t < b.start ? "0" : `${(width / scale) * 100}%`;
      b.node.style.visibility = t < b.start ? "hidden" : "visible";
    }
    const ready = Object.fromEntries(timed.map((c) => [c.key, t >= c.end]));
    for (const f of fields) {
      const show = f.after.some((key) => ready[key]);
      const key = show ? JSON.stringify(f.after.map((k) => ready[k])) : "none";
      if (f.shown === key) {
        continue;
      }
      f.shown = key;
      if (show) {
        const content = f.render(t, ready);
        f.value.replaceChildren(typeof content === "string" ? document.createTextNode(content) : content);
      } else {
        f.value.replaceChildren(el("span", "skeleton"));
      }
    }
    if (t >= run.ms) {
      if (!done.childNodes.length) {
        done.append(...finished.map((part) => (typeof part === "string" ? document.createTextNode(part) : part.cloneNode(true))));
      }
    } else if (done.childNodes.length) {
      done.replaceChildren();
    }
  };
}

let draws = [];
let total = 0;

function setup() {
  const pair = recording.recordings[state.rtt];
  const scale = Math.max(pair.plain.ms, pair.leapwire.ms) * 1.02;
  const ends = [pair.plain, pair.leapwire].flatMap((run) => [run.ms, ...run.timeline.map((c) => c.end)]);
  total = Math.ceil(Math.max(...ends));
  draws = [
    buildPanel(document.getElementById("plain"), "plain", pair.plain, scale),
    buildPanel(document.getElementById("leapwire"), "leapwire", pair.leapwire, scale),
  ];
  draws.forEach((draw) => draw(0));
}

function play() {
  cancelAnimationFrame(state.frame);
  let began = null;
  const tick = (now) => {
    began ??= now;
    const t = Math.max(0, (now - began) / state.speed);
    draws.forEach((draw) => draw(t));
    if (t < total) {
      state.frame = requestAnimationFrame(tick);
    }
  };
  state.frame = requestAnimationFrame(tick);
}

function showEnd() {
  cancelAnimationFrame(state.frame);
  draws.forEach((draw) => draw(total));
}

radios(document.getElementById("rtt"), latencies.map((ms) => ({ label: `${ms} ms`, value: ms })), state.rtt, (value) => {
  state.rtt = value;
  setup();
  if (reduced) {
    showEnd();
  } else {
    play();
  }
});
radios(document.getElementById("speed"), SPEEDS.map((s) => ({ label: s.label, value: s.factor })), state.speed, (value) => {
  state.speed = value;
  play();
});
document.getElementById("play").addEventListener("click", play);

const method = document.getElementById("method");
method.textContent = `Recorded on ${recording.recordedAt} in headless ${recording.browser.replace("/", " ")} against the leapwire-example Spring Boot app: Spring Security with HTTP basic, H2, 25 ms of work per handler. A TCP proxy adds the round trip and Chrome is throttled to 1.6 Mbps down and 750 kbps up. Medians of ${recording.runs} page loads per row, alternating two users, after ${recording.train} training loads. Loads whose data differed from the same user's load without Leapwire: ${recording.mismatches}.`;
const table = document.getElementById("rows");
const header = el("tr");
for (const title of ["Round trip", "Without Leapwire", "With Leapwire", "Faster", "Network requests"]) {
  header.append(el("th", null, title));
}
table.append(header);
for (const row of recording.rows) {
  const tr = el("tr");
  for (const value of [`${row.rttMs} ms`, `${row.plainMs.toLocaleString("en-US")} ms`, `${row.leapwireMs} ms`, `${Number(row.speedup).toFixed(1)}×`, `${row.requestsPlain} → ${row.requestsLeapwire}`]) {
    tr.append(el("td", null, value));
  }
  table.append(tr);
}

setup();
if (reduced) {
  showEnd();
} else {
  setTimeout(play, 500);
}
