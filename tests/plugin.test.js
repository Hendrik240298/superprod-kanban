const equal = (a, b) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
  }
};

Deno.test("view toggle persists per project and restores List on project switch", async () => {
  const source = await Deno.readTextFile(
    new URL("../src/plugin.js", import.meta.url),
  );
  const callbacks = new Map();
  const stored = new Map();
  const shown = [];
  let button;
  let shortcut;
  let active = { id: "a", type: "PROJECT" };
  const api = {
    Hooks: {
      WORK_CONTEXT_CHANGE: "workContextChange",
      PERSISTED_DATA_CHANGED: "persistedDataChanged",
    },
    registerWorkContextHeaderButton: (cfg) => {
      button = cfg;
    },
    registerShortcut: (cfg) => {
      shortcut = cfg;
    },
    registerHook: (name, handler) => callbacks.set(name, handler),
    onReady: (handler) => handler(),
    getActiveWorkContext: async () => active,
    loadSyncedData: async (key) => stored.get(key) || null,
    persistDataSynced: async (value, key) => {
      stored.set(key, value);
    },
    showInWorkContext: () => shown.push(`board:${active.id}`),
    closeWorkContextView: () => shown.push(`list:${active?.id}`),
    showSnack: () => {
      throw new Error("Unexpected failure");
    },
    log: {
      err: (message) => {
        throw new Error(message);
      },
    },
  };
  new Function("PluginAPI", source)(api);
  const flush = async () => {
    for (let i = 0; i < 6; ++i) await Promise.resolve();
  };
  await flush();
  equal(button.showFor, ["PROJECT"]);
  equal(shortcut.id, "toggle-project-view");
  button.onClick(active);
  await flush();
  equal(stored.get("view-a"), "kanban");
  active = { id: "b", type: "PROJECT" };
  callbacks.get("workContextChange")(active);
  await flush();
  equal(shown.at(-1), "list:b");
  active = { id: "a", type: "PROJECT" };
  callbacks.get("workContextChange")(active);
  await flush();
  equal(shown.at(-1), "board:a");
  button.onClick(active);
  await flush();
  equal(stored.get("view-a"), "list");
  equal(shown.at(-1), "list:a");
  shortcut.onExec();
  await flush();
  equal(stored.get("view-a"), "kanban");
  equal(shown.at(-1), "board:a");
  active = { id: "TODAY", type: "TODAY" };
  shortcut.onExec();
  await flush();
  equal(stored.get("view-a"), "kanban");
});

Deno.test("the host grants search focus only to the current Kanban iframe", async () => {
  const source = await Deno.readTextFile(
    new URL("../src/plugin.js", import.meta.url),
  );
  const origin = "https://fixture.invalid";
  const href = `${origin}/#/project/p/tasks?focusItem=b&isFromSearch=true`;
  const sender = {};
  const focused = [];
  const window = {
    origin,
    location: { protocol: "https:", href },
    addEventListener: (_type, callback) => window.message = callback,
    removeEventListener: (_type, callback) => {
      if (window.message === callback) window.message = undefined;
    },
  };
  let unload;
  const noop = () => {};
  const api = {
    Hooks: {},
    registerWorkContextHeaderButton: noop,
    registerShortcut: noop,
    registerHook: noop,
    onReady: noop,
    onUnload: (callback) => unload = callback,
  };
  let ready = true;
  const frame = {
    contentWindow: sender,
    contentDocument: {
      documentElement: { dataset: { kanbanKeyboardCommands: "1" } },
      querySelector: () =>
        ready
          ? {
            dataset: { searchFocus: href },
            focus: () => focused.push("card"),
          }
          : null,
    },
    focus: () => focused.push("iframe"),
  };
  new Function("PluginAPI", "window", "document", source)(api, window, {
    querySelectorAll: () => [frame],
  });
  const event = {
    source: sender,
    origin,
    data: { type: "project-kanban:focus-search" },
  };
  window.message?.({ ...event, source: {} });
  window.message?.({ ...event, origin: "null" });
  window.location.href = `${href}x`;
  window.message?.(event);
  window.location.href = href;
  ready = false;
  window.message?.(event);
  equal(focused, []);
  ready = true;
  window.message?.(event);
  equal(focused, ["iframe", "card"]);
  unload();
  equal(window.message, undefined);
});
